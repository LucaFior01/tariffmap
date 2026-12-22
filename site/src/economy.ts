// The world economy of 2017 that the model starts from, read from the two
// files the Python step writes (src/tariffmap/economy.py).
//
// Tables of [industry, exporter, importer] are flat arrays in that order:
// the cell (s, i, j) is at (s * n + i) * n + j.

export interface EconomyMeta {
  countries: { code: string; gdp: number }[];
  industries: { key: string; theta: number }[];
  value_added_share: number;
  customs_unions: Record<string, string[]>;
  year: number;
  checks: {
    folded_into_rest_of_world: string[];
    tariff_filled_share_of_trade: number;
    tariff_filled_importers: string[];
    home_sales_estimated_share: number;
    home_sales_all_estimated: string[];
  };
}

export interface Economy {
  codes: string[]; // ISO 3166 alpha-3, plus "ROW" for the rest of the world
  industries: string[];
  theta: number[];
  gdp: number[]; // million US dollars
  trade: Float64Array; // million US dollars, before duty
  tariff: Float64Array; // 0.1 is 10%
  valueAddedShare: number;
  customsUnions: Record<string, string[]>;
}

export function readEconomy(meta: EconomyMeta, bytes: ArrayBuffer): Economy {
  const n = meta.countries.length;
  const cells = meta.industries.length * n * n;
  if (bytes.byteLength !== 2 * 4 * cells) throw new Error("economy.bin does not match economy.json");
  const view = new DataView(bytes);
  const block = (start: number): Float64Array =>
    Float64Array.from({ length: cells }, (_, k) => view.getFloat32(4 * (start + k), true));
  return {
    codes: meta.countries.map((c) => c.code),
    industries: meta.industries.map((i) => i.key),
    theta: meta.industries.map((i) => i.theta),
    gdp: meta.countries.map((c) => c.gdp),
    trade: block(0),
    tariff: block(cells),
    valueAddedShare: meta.value_added_share,
    customsUnions: meta.customs_unions,
  };
}
