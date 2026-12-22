// The trade model, solved in the browser. It is the same model as
// src/tariffmap/model.py, which explains the economics; a test checks that the
// two give the same answers on shared cases (site/data/cases.json).
//
// Names: i exporter, j importer, s industry, k what is bought, n countries,
// m sectors (the industries, then everything that is not traded). A "hat" is
// new value / old value. All money is a share of world income from work.

import type { Economy } from "./economy";

export const TOLERANCE = 1e-11;
const INNER_TOLERANCE = 1e-14;
const MAX_ROUNDS = 100;
const MEASURE_AGAIN = 25; // after this many rounds without an answer, measure the slope afresh
const MAX_INNER_ROUNDS = 2000;
const MAX_STEP = 0.3;
const NUDGE = 1e-5;

export interface Baseline {
  n: number;
  m: number;
  spending: Float64Array; // [s, i, j]: share of j's spending on industry s that goes to i, duty included
  inputs: Float64Array; // [j, s, k]: share of the sales of j's industry s spent on k
  valueAdded: Float64Array; // [j, s]: share of sales that pays for work
  weights: Float64Array; // [j, k]: share of households' spending that goes to k
  sales: Float64Array; // [j, s]
  flows: Float64Array; // [i, j]: trade before duty, all industries
  labour: Float64Array; // [j]: income from work
  revenue: Float64Array; // [j]: tariff revenue
  deficit: Float64Array; // [j]: imports minus exports
  tariff: Float64Array; // [s, i, j]
  theta: number[];
  unit: number; // million US dollars that make 1 here
  slope: Float64Array; // [i, j]: how the gap of i moves with the log wage of j
}

export interface Outcome {
  realIncome: Float64Array; // [j]: change, 0.01 is +1%
  fromWages: Float64Array; // [j]: the part of `realIncome` due to what wages can buy
  fromRevenue: Float64Array; // [j]: the part due to what tariff revenue can buy
  fromDeficit: Float64Array; // [j]: the part due to what the trade deficit can buy
  wage: Float64Array; // [j]: hat, relative to the world's average wage
  price: Float64Array; // [j]: hat of the price of what households buy
  output: Float64Array; // [j, s]: hat of the amount produced
  tradeChange: Float64Array; // [i, j]: change in trade before duty, all industries, million US dollars
  world: number; // change in real income of the whole world, weighting countries by their income
  gap: number;
  rounds: number;
}

const sum = (values: Float64Array): number => values.reduce((a, b) => a + b, 0);
const largest = (values: Float64Array): number => values.reduce((a, b) => Math.max(a, Math.abs(b)), 0);

export function baseline(economy: Economy): Baseline {
  const { inputs, slope, theta, tariff } = economy;
  const n = economy.codes.length;
  const industries = theta.length;
  const m = industries + 1;
  const local = m - 1; // the sector that is not traded
  const spending = new Float64Array(economy.trade.length);
  const flows = new Float64Array(n * n);
  const sales = new Float64Array(n * m);
  const bought = new Float64Array(n * m);
  const revenue = new Float64Array(n);
  const deficit = new Float64Array(n);
  for (let s = 0; s < industries; s += 1) {
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        const cell = (s * n + i) * n + j;
        const flow = economy.trade[cell]!;
        const duty = flow * tariff[cell]!;
        spending[cell] = flow + duty;
        flows[i * n + j]! += flow;
        sales[i * m + s]! += flow;
        bought[j * m + s]! += flow + duty;
        revenue[j]! += duty;
        deficit[j]! += flow;
        deficit[i]! -= flow;
      }
    }
  }
  for (let cell = 0; cell < spending.length; cell += 1) {
    spending[cell]! /= bought[(cell % n) * m + Math.floor(cell / (n * n))]!;
  }
  const labour = Float64Array.from(economy.gdp, (gdp, j) => gdp - revenue[j]!);
  const valueAdded = new Float64Array(n * m).fill(1);
  const weights = new Float64Array(n * m);
  for (let j = 0; j < n; j += 1) {
    // The sector that is not traded earns whatever GDP the industries do not.
    let rest = labour[j]!;
    for (let s = 0; s < m; s += 1) {
      for (let k = 0; k < m; k += 1) valueAdded[j * m + s]! -= inputs[(j * m + s) * m + k]!;
      if (s !== local) rest -= valueAdded[j * m + s]! * sales[j * m + s]!;
    }
    sales[j * m + local] = rest / valueAdded[j * m + local]!;
    bought[j * m + local] = sales[j * m + local]!;
    // Households buy what firms do not.
    let income = 0;
    for (let k = 0; k < m; k += 1) {
      let left = bought[j * m + k]!;
      for (let s = 0; s < m; s += 1) left -= inputs[(j * m + s) * m + k]! * sales[j * m + s]!;
      weights[j * m + k] = left;
      income += left;
    }
    for (let k = 0; k < m; k += 1) weights[j * m + k]! /= income;
  }
  const unit = sum(labour);
  const scaled = (values: Float64Array): Float64Array => values.map((x) => x / unit);
  return {
    n,
    m,
    spending,
    inputs,
    valueAdded,
    weights,
    sales: scaled(sales),
    flows: scaled(flows),
    labour: scaled(labour),
    revenue: scaled(revenue),
    deficit: scaled(deficit),
    tariff,
    theta,
    unit,
    slope,
  };
}

/**
 * Prices, sales and gaps under one set of tariffs, for any wages asked for.
 * Each search starts from the last answer, so nearby wages are quick.
 */
class World {
  readonly labour: Float64Array;
  readonly income: Float64Array;
  readonly logPrice: Float64Array; // [j, k]
  readonly logCost: Float64Array; // [j, s]
  sales: Float64Array; // [j, s]
  private nextSales: Float64Array;
  private readonly push: Float64Array; // [s, i, j]
  private readonly paid: Float64Array; // [s, i, j]: share of spending that reaches the exporter
  private readonly bought: Float64Array; // [j, k]
  private readonly appeal: Float64Array; // [i, s]
  private readonly total: Float64Array; // [j]

  constructor(
    private readonly base: Baseline,
    private readonly tariff: Float64Array,
  ) {
    const { n, m, theta } = base;
    // How much a tariff change alone moves each supplier's competitiveness.
    this.push = base.spending.map(
      (share, cell) => share * ((1 + tariff[cell]!) / (1 + base.tariff[cell]!)) ** -theta[Math.floor(cell / (n * n))]!,
    );
    this.sales = base.sales.slice();
    this.nextSales = new Float64Array(n * m);
    this.logPrice = new Float64Array(n * m);
    this.logCost = new Float64Array(n * m);
    this.appeal = new Float64Array(n * m);
    this.bought = new Float64Array(n * m);
    this.paid = new Float64Array(this.push.length);
    this.labour = new Float64Array(n);
    this.income = new Float64Array(n);
    this.total = new Float64Array(n);
  }

  /** What each country's sales pay for work, minus its wage bill. */
  gaps(logWage: Float64Array): Float64Array {
    const { n, m, labour, valueAdded } = this.base;
    this.findPrices(logWage);
    for (let j = 0; j < n; j += 1) this.labour[j] = Math.exp(logWage[j]!) * labour[j]!;
    this.findSales();
    return Float64Array.from({ length: n }, (_, j) => {
      let gap = -this.labour[j]!;
      for (let s = 0; s < m; s += 1) gap += valueAdded[j * m + s]! * this.sales[j * m + s]!;
      return gap;
    });
  }

  private findPrices(logWage: Float64Array): void {
    const { n, m, theta, inputs, valueAdded } = this.base;
    const { logPrice, logCost, appeal, push, total, paid } = this;
    const local = m - 1;
    for (let round = 0; ; round += 1) {
      if (round === MAX_INNER_ROUNDS) throw new Error("Prices did not settle");
      for (let j = 0; j < n; j += 1) {
        for (let s = 0; s < m; s += 1) {
          const row = j * m + s;
          let cost = valueAdded[row]! * logWage[j]!;
          for (let k = 0; k < m; k += 1) cost += inputs[row * m + k]! * logPrice[j * m + k]!;
          logCost[row] = cost;
          if (s !== local) appeal[row] = Math.exp(-theta[s]! * cost);
        }
      }
      let moved = 0;
      const settle = (cell: number, value: number): void => {
        moved = Math.max(moved, Math.abs(value - logPrice[cell]!));
        logPrice[cell] = value;
      };
      for (let s = 0; s < local; s += 1) {
        this.addUp(s);
        for (let j = 0; j < n; j += 1) settle(j * m + s, -Math.log(total[j]!) / theta[s]!);
      }
      for (let j = 0; j < n; j += 1) settle(j * m + local, logCost[j * m + local]!);
      if (moved < INNER_TOLERANCE) break;
    }
    for (let s = 0; s < local; s += 1) {
      this.addUp(s);
      for (let i = 0; i < n; i += 1) {
        for (let j = 0; j < n; j += 1) {
          const cell = (s * n + i) * n + j;
          paid[cell] = (push[cell]! * appeal[i * m + s]!) / total[j]! / (1 + this.tariff[cell]!);
        }
      }
    }
  }

  /** For industry s, add up the appeal of all suppliers to each importer. */
  private addUp(s: number): void {
    const { n, m } = this.base;
    this.total.fill(0);
    for (let i = 0; i < n; i += 1) {
      const row = (s * n + i) * n;
      const appeal = this.appeal[i * m + s]!;
      for (let j = 0; j < n; j += 1) this.total[j]! += this.push[row + j]! * appeal;
    }
  }

  private findSales(): void {
    const { n, m, inputs, weights, deficit } = this.base;
    const { bought, paid, income, labour } = this;
    const local = m - 1;
    // Share of j's spending on k that is tariff revenue.
    const duty = new Float64Array(n * m);
    const kept = new Float64Array(n).fill(1);
    for (let s = 0; s < local; s += 1) {
      for (let j = 0; j < n; j += 1) duty[j * m + s] = 1;
      for (let cell = 0; cell < n * n; cell += 1) duty[(cell % n) * m + s]! -= paid[s * n * n + cell]!;
      for (let j = 0; j < n; j += 1) kept[j]! -= weights[j * m + s]! * duty[j * m + s]!;
    }
    for (let round = 0; ; round += 1) {
      if (round === MAX_INNER_ROUNDS) throw new Error("Sales did not settle");
      const { sales, nextSales } = this;
      bought.fill(0);
      for (let j = 0; j < n; j += 1) {
        for (let s = 0; s < m; s += 1) {
          const row = j * m + s;
          for (let k = 0; k < m; k += 1) bought[j * m + k]! += inputs[row * m + k]! * sales[row]!;
        }
        // Households spend the revenue, including the revenue on their own purchases.
        let earned = labour[j]! + deficit[j]!;
        for (let k = 0; k < local; k += 1) earned += bought[j * m + k]! * duty[j * m + k]!;
        income[j] = earned / kept[j]!;
        for (let k = 0; k < m; k += 1) bought[j * m + k]! += weights[j * m + k]! * income[j]!;
      }
      let moved = 0;
      for (let i = 0; i < n; i += 1) {
        for (let s = 0; s < m; s += 1) {
          let sold = 0;
          if (s === local) sold = bought[i * m + local]!;
          else for (let j = 0; j < n; j += 1) sold += paid[(s * n + i) * n + j]! * bought[j * m + s]!;
          nextSales[i * m + s] = sold;
          moved = Math.max(moved, Math.abs(sold - sales[i * m + s]!));
        }
      }
      [this.sales, this.nextSales] = [nextSales, sales];
      if (moved < INNER_TOLERANCE) break;
    }
  }

  /** Trade before duty, all industries together, [i, j]. */
  flows(): Float64Array {
    const { n, m } = this.base;
    const flows = new Float64Array(n * n);
    this.paid.forEach((share, cell) => {
      const [s, j] = [Math.floor(cell / (n * n)), cell % n];
      flows[cell % (n * n)]! += share * this.bought[j * m + s]!;
    });
    return flows;
  }
}

/** Nudge each wage in turn, and see how every gap moves. */
function measureSlope(world: World, logWage: Float64Array): Float64Array {
  const n = logWage.length;
  const start = world.gaps(logWage);
  const slope = new Float64Array(n * n);
  for (let k = 0; k < n; k += 1) {
    const nudged = logWage.slice();
    nudged[k]! += NUDGE;
    const gaps = world.gaps(nudged);
    for (let i = 0; i < n; i += 1) slope[i * n + k] = (gaps[i]! - start[i]!) / NUDGE;
  }
  return slope;
}

/**
 * The inverse of the slope, with one equation swapped. The gaps always sum to
 * zero, so one equation is spare. The last one keeps world income from work,
 * the unit of account, at 1 instead.
 */
function invertSlope(slope: Float64Array, labour: Float64Array): Float64Array {
  const swapped = slope.slice();
  swapped.set(labour, slope.length - labour.length);
  return invert(swapped, labour.length);
}

export function solve(base: Baseline, tariff: Float64Array): Outcome {
  const { n, m, weights, deficit } = base;
  const world = new World(base, tariff);
  const residual = (logWage: Float64Array): Float64Array => {
    const gaps = world.gaps(logWage);
    gaps[n - 1] = sum(world.labour) - 1;
    return gaps;
  };
  let inverse = invertSlope(base.slope, base.labour);
  let logWage: Float64Array = new Float64Array(n);
  let gaps = residual(logWage);
  let rounds = 1;
  while (!(largest(gaps) <= TOLERANCE)) {
    if (rounds === MAX_ROUNDS) throw new Error("Wages did not settle");
    if (rounds % MEASURE_AGAIN === 0) inverse = invertSlope(measureSlope(world, logWage), world.labour);
    rounds += 1;
    let step = times(inverse, gaps).map((x) => -x);
    const damping = Math.min(1, MAX_STEP / largest(step));
    step = step.map((x) => x * damping);
    logWage = logWage.map((x, j) => x + step[j]!);
    const next = residual(logWage);
    // Broyden's update: the smallest change to the slope that explains what just happened.
    const seen = times(inverse, next.map((x, j) => x - gaps[j]!));
    const across = new Float64Array(n);
    let scale = 0;
    for (let i = 0; i < n; i += 1) {
      scale += step[i]! * seen[i]!;
      for (let j = 0; j < n; j += 1) across[j]! += step[i]! * inverse[i * n + j]!;
    }
    for (let i = 0; i < n; i += 1) {
      const factor = (step[i]! - seen[i]!) / scale;
      for (let j = 0; j < n; j += 1) inverse[i * n + j]! += factor * across[j]!;
    }
    gaps = next;
  }

  const { labour, income, logPrice } = world;
  const before = base.labour.map((x, j) => x + base.revenue[j]! + deficit[j]!);
  const price = Float64Array.from({ length: n }, (_, j) => {
    let total = 0;
    for (let k = 0; k < m; k += 1) total += weights[j * m + k]! * logPrice[j * m + k]!;
    return Math.exp(total);
  });
  const part = (now: (j: number) => number, then: Float64Array): Float64Array =>
    then.map((old, j) => (now(j) / price[j]! - old) / before[j]!);
  return {
    realIncome: income.map((x, j) => x / before[j]! / price[j]! - 1),
    fromWages: part((j) => labour[j]!, base.labour),
    fromRevenue: part((j) => income[j]! - labour[j]! - deficit[j]!, base.revenue),
    fromDeficit: part((j) => deficit[j]!, deficit),
    wage: logWage.map(Math.exp),
    price,
    output: world.sales.map((x, k) => x / base.sales[k]! / Math.exp(world.logCost[k]!)),
    tradeChange: world.flows().map((x, k) => (x - base.flows[k]!) * base.unit),
    world: sum(income.map((x, j) => x / price[j]!)) / sum(before) - 1,
    gap: largest(gaps),
    rounds,
  };
}

function times(matrix: Float64Array, vector: Float64Array): Float64Array {
  const n = vector.length;
  return vector.map((_, i) => {
    let total = 0;
    for (let j = 0; j < n; j += 1) total += matrix[i * n + j]! * vector[j]!;
    return total;
  });
}

/** The inverse of an n by n matrix, by Gauss-Jordan elimination, swapping rows for the largest pivot. */
export function invert(matrix: Float64Array, n: number): Float64Array {
  const a = matrix.slice();
  const b = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) b[i * n + i] = 1;
  for (let c = 0; c < n; c += 1) {
    let pivot = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(a[r * n + c]!) > Math.abs(a[pivot * n + c]!)) pivot = r;
    const size = a[pivot * n + c]!;
    if (size === 0) throw new Error("The matrix has no inverse");
    for (const x of [a, b]) {
      for (let k = 0; k < n; k += 1) {
        const value = x[pivot * n + k]!;
        x[pivot * n + k] = x[c * n + k]!;
        x[c * n + k] = value / size;
      }
    }
    for (let r = 0; r < n; r += 1) {
      const factor = a[r * n + c]!;
      if (r === c || factor === 0) continue;
      for (let k = 0; k < n; k += 1) {
        a[r * n + k]! -= factor * a[c * n + k]!;
        b[r * n + k]! -= factor * b[c * n + k]!;
      }
    }
  }
  return b;
}
