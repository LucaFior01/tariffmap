// The world economy of 2017 that the model starts from, read from the two
// files the Python step writes (src/tariffmap/economy.py).
//
// Tables of [industry, exporter, importer] are flat arrays in that order:
// the cell (s, i, j) is at (s * n + i) * n + j.

export interface EconomyMeta {
  countries: { code: string; gdp: number }[];
  industries: { key: string; theta: number; theta_short: number }[];
  customs_unions: Record<string, string[]>;
  trade_war: Record<string, number[]>;
  year: number;
  checks: {
    folded_into_rest_of_world: string[];
    tariff_filled_share_of_trade: number;
    tariff_filled_importers: string[];
    home_sales_estimated_share: number;
    home_sales_all_estimated: string[];
    inputs_borrowed: string[];
    inputs_moved_share: number;
  };
}

export interface Economy {
  codes: string[]; // ISO 3166 alpha-3, plus "ROW" for the rest of the world
  industries: string[];
  theta: number[];
  gdp: number[]; // million US dollars
  trade: Float64Array; // million US dollars, before duty
  tariff: Float64Array; // 0.1 is 10%
  inputs: Float64Array; // [country, buyer, bought]: share of the buyer's sales spent on it
  slope: Float64Array; // [i, j]: how the market gap of i moves with the log wage of j, in 2017
  customsUnions: Record<string, string[]>;
  /** Points the US and China added on each other's goods in 2019, by industry. Keys are "importer>exporter". */
  tradeWar: Record<string, number[]>;
  /** What differs about a year after a change, when buyers have hardly moved. */
  short: { theta: number[]; slope: Float64Array };
}

/** The long run is where the economy comes to rest. The short run is about a year in. */
export type Run = "long" | "short";

export function economyIn(run: Run, economy: Economy): Economy {
  return run === "short" ? { ...economy, ...economy.short } : economy;
}

export function readEconomy(meta: EconomyMeta, bytes: ArrayBuffer): Economy {
  const n = meta.countries.length;
  const cells = meta.industries.length * n * n;
  const sectors = meta.industries.length + 1; // the last one is everything that is not traded
  const inputs = n * sectors * sectors;
  if (bytes.byteLength !== 4 * (2 * cells + inputs + 2 * n * n)) throw new Error("economy.bin does not match economy.json");
  const view = new DataView(bytes);
  const block = (start: number, length: number): Float64Array =>
    Float64Array.from({ length }, (_, k) => view.getFloat32(4 * (start + k), true));
  return {
    codes: meta.countries.map((c) => c.code),
    industries: meta.industries.map((i) => i.key),
    theta: meta.industries.map((i) => i.theta),
    gdp: meta.countries.map((c) => c.gdp),
    trade: block(0, cells),
    tariff: block(cells, cells),
    inputs: block(2 * cells, inputs),
    slope: block(2 * cells + inputs, n * n),
    customsUnions: meta.customs_unions,
    tradeWar: meta.trade_war,
    short: {
      theta: meta.industries.map((i) => i.theta_short),
      slope: block(2 * cells + inputs + n * n, n * n),
    },
  };
}
