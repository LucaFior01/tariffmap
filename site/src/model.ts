// The trade model, solved in the browser. It is the same model as
// src/tariffmap/model.py, which explains the economics; a test checks that the
// two give the same answers on shared cases (site/data/cases.json).
//
// Names: i exporter, j importer, s industry, n countries. A "hat" is new
// value / old value. All money is a share of world income from work.

import type { Economy } from "./economy";

export const TOLERANCE = 1e-11;
const MAX_ROUNDS = 60;
const MAX_STEP = 0.3;

export interface Baseline {
  n: number;
  spending: Float64Array; // [s, i, j]: share of j's spending on industry s that goes to i, duty included
  weights: Float64Array; // [s, j]: share of j's spending that goes to industry s
  localWeight: Float64Array; // [j]: share that goes to the sector that is not traded
  labour: Float64Array; // [j]: income from work
  revenue: Float64Array; // [j]: tariff revenue
  deficit: Float64Array; // [j]: imports minus exports
  tariff: Float64Array; // [s, i, j]
  theta: number[];
  unit: number; // million US dollars that make 1 here
  dollarsPerFlow: number; // million US dollars of recorded trade that make 1 of `flows`
}

export interface Outcome {
  realIncome: Float64Array; // [j]: change, 0.01 is +1%
  fromWages: Float64Array; // [j]: the part of `realIncome` due to what wages can buy
  fromRevenue: Float64Array; // [j]: the part due to what tariff revenue can buy
  fromDeficit: Float64Array; // [j]: the part due to what the trade deficit can buy
  wage: Float64Array; // [j]: hat, relative to the world's average wage
  price: Float64Array; // [j]: hat of the price of what households buy
  tradeChange: Float64Array; // [i, j]: change in trade before duty, all industries, million US dollars
  world: number; // change in real income of the whole world, weighting countries by their income
  gap: number;
  rounds: number;
}

export function baseline(economy: Economy): Baseline {
  const n = economy.codes.length;
  const industries = economy.industries.length;
  const share = economy.valueAddedShare;
  const revenue = new Float64Array(n);
  const sales = new Float64Array(n);
  const imports = new Float64Array(n); // home sales included, as in `sales`
  const byIndustry = new Float64Array(industries * n);
  const spending = new Float64Array(economy.trade.length);
  for (let s = 0; s < industries; s += 1) {
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        const cell = (s * n + i) * n + j;
        const flow = economy.trade[cell]! * share;
        const duty = flow * economy.tariff[cell]!;
        revenue[j]! += duty;
        sales[i]! += flow;
        imports[j]! += flow;
        byIndustry[s * n + j]! += flow + duty;
        spending[cell] = flow + duty;
      }
    }
  }
  for (let cell = 0; cell < spending.length; cell += 1) {
    const s = Math.floor(cell / (n * n));
    spending[cell]! /= byIndustry[s * n + (cell % n)]!;
  }
  const labour = Float64Array.from(economy.gdp, (gdp, j) => gdp - revenue[j]!);
  const unit = labour.reduce((a, b) => a + b, 0);
  const weights = byIndustry.slice();
  const localWeight = new Float64Array(n);
  for (let j = 0; j < n; j += 1) {
    const local = labour[j]! - sales[j]!;
    let income = local;
    for (let s = 0; s < industries; s += 1) income += byIndustry[s * n + j]!;
    for (let s = 0; s < industries; s += 1) weights[s * n + j]! /= income;
    localWeight[j] = local / income;
  }
  return {
    n,
    spending,
    weights,
    localWeight,
    labour: labour.map((x) => x / unit),
    revenue: revenue.map((x) => x / unit),
    deficit: imports.map((x, j) => (x - sales[j]!) / unit),
    tariff: economy.tariff,
    theta: economy.theta,
    unit,
    dollarsPerFlow: unit / share,
  };
}

export function solve(base: Baseline, tariff: Float64Array): Outcome {
  const { n, theta, weights, localWeight, deficit } = base;
  const industries = theta.length;
  const cells = industries * n * n;

  // How much a tariff change alone moves each supplier's competitiveness.
  const push = new Float64Array(cells);
  for (let s = 0; s < industries; s += 1) {
    for (let k = s * n * n; k < (s + 1) * n * n; k += 1) {
      push[k] = base.spending[k]! * ((1 + tariff[k]!) / (1 + base.tariff[k]!)) ** -theta[s]!;
    }
  }

  const logWage = new Float64Array(n);
  const wage = new Float64Array(n);
  const labour = new Float64Array(n);
  const income = new Float64Array(n);
  const total = new Float64Array(industries * n); // price index of industry s in j, to the power -theta
  const shares = new Float64Array(cells);
  const paid = new Float64Array(cells); // share of j's spending that reaches exporter i before duty
  const reach = new Float64Array(n * n); // the same, all industries together
  const kept = new Float64Array(n); // part of spending that is not tariff revenue
  const excess = new Float64Array(n);
  let gap = 0;
  let rounds = 0;

  for (;;) {
    rounds += 1;
    total.fill(0);
    reach.fill(0);
    kept.set(localWeight);
    for (let i = 0; i < n; i += 1) {
      wage[i] = Math.exp(logWage[i]!);
      labour[i] = wage[i]! * base.labour[i]!;
    }
    for (let s = 0; s < industries; s += 1) {
      for (let i = 0; i < n; i += 1) {
        const cost = wage[i]! ** -theta[s]!;
        const row = (s * n + i) * n;
        for (let j = 0; j < n; j += 1) {
          shares[row + j] = push[row + j]! * cost;
          total[s * n + j]! += shares[row + j]!;
        }
      }
      for (let i = 0; i < n; i += 1) {
        const row = (s * n + i) * n;
        for (let j = 0; j < n; j += 1) {
          shares[row + j]! /= total[s * n + j]!;
          const value = (shares[row + j]! / (1 + tariff[row + j]!)) * weights[s * n + j]!;
          paid[row + j] = value;
          reach[i * n + j]! += value;
          kept[j]! += value;
        }
      }
    }
    gap = 0;
    for (let j = 0; j < n; j += 1) income[j] = (labour[j]! + deficit[j]!) / kept[j]!;
    for (let i = 0; i < n; i += 1) {
      let sales = localWeight[i]! * income[i]!;
      for (let j = 0; j < n; j += 1) sales += reach[i * n + j]! * income[j]!;
      excess[i] = sales - labour[i]!;
      gap = Math.max(gap, Math.abs(excess[i]!));
    }
    if (gap < TOLERANCE) break;
    if (rounds === MAX_ROUNDS || !Number.isFinite(gap)) throw new Error(`No equilibrium found, gap ${gap}`);

    const slope = marketSlope(base, shares, paid, reach, kept, labour, income);
    // The gaps always sum to zero, so one equation is spare. Use it to keep
    // world income from work, the unit of account, at 1.
    let world = -1;
    for (let j = 0; j < n; j += 1) {
      slope[(n - 1) * n + j] = labour[j]!;
      world += labour[j]!;
    }
    excess[n - 1] = world;
    const step = solveLinear(slope, excess.map((x) => -x));
    const largest = step.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
    const damping = Math.min(1, MAX_STEP / largest);
    for (let j = 0; j < n; j += 1) logWage[j]! += step[j]! * damping;
  }

  const price = new Float64Array(n);
  const [realIncome, fromWages, fromRevenue, fromDeficit] = [0, 1, 2, 3].map(() => new Float64Array(n)) as [
    Float64Array,
    Float64Array,
    Float64Array,
    Float64Array,
  ];
  let [before, after] = [0, 0];
  for (let j = 0; j < n; j += 1) {
    let logPrice = localWeight[j]! * logWage[j]!;
    for (let s = 0; s < industries; s += 1) logPrice -= (weights[s * n + j]! * Math.log(total[s * n + j]!)) / theta[s]!;
    const p = Math.exp(logPrice);
    const old = base.labour[j]! + base.revenue[j]! + deficit[j]!;
    const revenue = income[j]! - labour[j]! - deficit[j]!;
    price[j] = p;
    realIncome[j] = income[j]! / old / p - 1;
    fromWages[j] = (labour[j]! / p - base.labour[j]!) / old;
    fromRevenue[j] = (revenue / p - base.revenue[j]!) / old;
    fromDeficit[j] = (deficit[j]! / p - deficit[j]!) / old;
    before += old;
    after += income[j]! / p;
  }
  return {
    realIncome,
    fromWages,
    fromRevenue,
    fromDeficit,
    wage,
    price,
    tradeChange: tradeChange(base, reach, income),
    world: after / before - 1,
    gap,
    rounds,
  };
}

function tradeChange(base: Baseline, reach: Float64Array, income: Float64Array): Float64Array {
  const { n } = base;
  const change = reach.map((value, k) => value * income[k % n]!);
  for (let k = 0; k < base.spending.length; k += 1) {
    const j = k % n;
    const s = Math.floor(k / (n * n));
    const old = base.labour[j]! + base.revenue[j]! + base.deficit[j]!;
    change[k % (n * n)]! -= ((base.spending[k]! * base.weights[s * n + j]!) / (1 + base.tariff[k]!)) * old;
  }
  return change.map((x) => x * base.dollarsPerFlow);
}

/** How each country's market gap [row] moves with the log of each wage [column]. */
function marketSlope(
  base: Baseline,
  shares: Float64Array,
  paid: Float64Array,
  reach: Float64Array,
  kept: Float64Array,
  labour: Float64Array,
  income: Float64Array,
): Float64Array {
  const { n, theta, localWeight } = base;
  const slope = new Float64Array(n * n);
  const lost = new Float64Array(n * n); // how `kept` in j [column] moves with the wage of k [row]
  const sold = new Float64Array(n);
  for (let s = 0; s < theta.length; s += 1) {
    const elasticity = theta[s]!;
    const block = s * n * n;
    const reached = new Float64Array(n);
    for (let k = 0; k < n * n; k += 1) reached[k % n]! += paid[block + k]!;
    for (let k = 0; k < n * n; k += 1) lost[k]! -= elasticity * (paid[block + k]! - shares[block + k]! * reached[k % n]!);
    for (let i = 0; i < n; i += 1) {
      let own = 0;
      for (let j = 0; j < n; j += 1) {
        sold[j] = elasticity * paid[block + i * n + j]! * income[j]!;
        own += sold[j]!;
      }
      slope[i * n + i]! -= own; // a dearer i sells less itself
      for (let k = 0; k < n; k += 1) {
        const row = block + k * n;
        let gained = 0; // and a dearer k leaves room for i
        for (let j = 0; j < n; j += 1) gained += sold[j]! * shares[row + j]!;
        slope[i * n + k]! += gained;
      }
    }
  }
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) sold[j] = ((reach[i * n + j]! + (i === j ? localWeight[i]! : 0)) * income[j]!) / kept[j]!;
    for (let k = 0; k < n; k += 1) {
      let sum = 0;
      for (let j = 0; j < n; j += 1) sum += sold[j]! * lost[k * n + j]!;
      const spend = reach[i * n + k]! + (i === k ? localWeight[i]! : 0);
      slope[i * n + k]! += (spend * labour[k]!) / kept[k]! - sum;
    }
    slope[i * n + i]! -= labour[i]!;
  }
  return slope;
}

/** Solve matrix · x = right by Gaussian elimination, swapping rows for the largest pivot. */
export function solveLinear(matrix: Float64Array, right: Float64Array): Float64Array {
  const n = right.length;
  const a = matrix.slice();
  const x = right.slice();
  for (let c = 0; c < n; c += 1) {
    let pivot = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(a[r * n + c]!) > Math.abs(a[pivot * n + c]!)) pivot = r;
    if (a[pivot * n + c] === 0) throw new Error("The equations have no single solution");
    if (pivot !== c) {
      for (let k = c; k < n; k += 1) [a[c * n + k], a[pivot * n + k]] = [a[pivot * n + k]!, a[c * n + k]!];
      [x[c], x[pivot]] = [x[pivot]!, x[c]!];
    }
    for (let r = c + 1; r < n; r += 1) {
      const factor = a[r * n + c]! / a[c * n + c]!;
      if (factor === 0) continue;
      for (let k = c; k < n; k += 1) a[r * n + k]! -= factor * a[c * n + k]!;
      x[r]! -= factor * x[c]!;
    }
  }
  for (let r = n - 1; r >= 0; r -= 1) {
    for (let k = r + 1; k < n; k += 1) x[r]! -= a[r * n + k]! * x[k]!;
    x[r]! /= a[r * n + r]!;
  }
  return x;
}
