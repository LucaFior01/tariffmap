// Tariff scenarios: a list of rules, each adding points to some tariffs.
// The same text form as the Python side (src/tariffmap/scenario.py), used in links:
// "USA>CHN:all:18;CHN>USA:food:13" "zero" to start from no tariffs, and
// "war2019" for what the US and China had added on each other's goods in 2019.

import type { Economy } from "./economy";

export const WORLD = "WLD";
export const ALL = "all";
export const MIN_POINTS = -100;
export const MAX_POINTS = 500;
/** More rules than this in a link are ignored. */
export const MAX_RULES = 40;

export interface Rule {
  importer: string; // who charges the tariff: a country, a customs union or WLD
  exporter: string; // whose goods pay it
  industry: string; // an industry key, or "all"
  points: number; // percentage points added to the 2017 tariff; negative cuts it
}

export interface Scenario {
  rules: Rule[];
  fromZero: boolean; // start from no tariffs at all instead of those of 2017
  tradeWar: boolean; // add the US and Chinese tariffs of 2019, industry by industry
}

/** What a rule may name. */
export interface Vocabulary {
  places: ReadonlySet<string>;
  industries: ReadonlySet<string>;
}

export function vocabulary(economy: Pick<Economy, "codes" | "industries" | "customsUnions">): Vocabulary {
  return {
    places: new Set([WORLD, ...Object.keys(economy.customsUnions), ...economy.codes]),
    industries: new Set([ALL, ...economy.industries]),
  };
}

export function formatScenario(scenario: Scenario): string {
  const rules = scenario.rules.map((r) => `${r.importer}>${r.exporter}:${r.industry}:${r.points}`);
  return [...(scenario.fromZero ? ["zero"] : []), ...(scenario.tradeWar ? ["war2019"] : []), ...rules].join(";");
}

/**
 * Read a scenario from a link. A rule naming several places or industries
 * ("USA,CAN>CHN:food,metals:10") becomes one rule for each combination.
 * Anything that is not understood is left out, so an edited link still opens.
 */
export function parseScenario(text: string, words: Vocabulary): Scenario {
  const scenario: Scenario = { rules: [], fromZero: false, tradeWar: false };
  for (const part of text.split(";")) {
    if (part === "zero") {
      scenario.fromZero = true;
      continue;
    }
    if (part === "war2019") {
      scenario.tradeWar = true;
      continue;
    }
    const match = /^([\w,]+)>([\w,]+):([\w,]+):(-?\d+(?:\.\d+)?)$/.exec(part);
    if (match === null) continue;
    const [, importers = "", exporters = "", industries = "", amount = ""] = match;
    const points = Number(amount);
    if (points < MIN_POINTS || points > MAX_POINTS) continue;
    for (const importer of importers.split(",")) {
      for (const exporter of exporters.split(",")) {
        for (const industry of industries.split(",")) {
          const known = words.places.has(importer) && words.places.has(exporter) && words.industries.has(industry);
          if (known && scenario.rules.length < MAX_RULES) scenario.rules.push({ importer, exporter, industry, points });
        }
      }
    }
  }
  return scenario;
}

function members(economy: Economy, name: string): boolean[] {
  const inside = economy.customsUnions[name] ?? [name];
  return economy.codes.map((code) => name === WORLD || inside.includes(code));
}

/**
 * The tariffs under a scenario. Rules add up where they overlap, and no
 * tariff goes below zero. Rules never touch a country's own goods, nor trade
 * inside a customs union, whose members cannot tax each other.
 */
export function applyScenario(economy: Economy, scenario: Scenario): Float64Array {
  const n = economy.codes.length;
  const tariff = scenario.fromZero ? new Float64Array(economy.tariff.length) : economy.tariff.slice();
  const unions = Object.keys(economy.customsUnions).map((name) => members(economy, name));
  const free = (i: number, j: number): boolean => i === j || unions.some((inside) => inside[i] && inside[j]);
  if (scenario.tradeWar) {
    for (const [pair, points] of Object.entries(economy.tradeWar)) {
      const [j = -1, i = -1] = pair.split(">").map((code) => economy.codes.indexOf(code));
      points.forEach((added, s) => (tariff[(s * n + i) * n + j]! += added / 100));
    }
  }
  for (const rule of scenario.rules) {
    const importers = members(economy, rule.importer);
    const exporters = members(economy, rule.exporter);
    for (let i = 0; i < n; i += 1) {
      if (!exporters[i]) continue;
      for (let j = 0; j < n; j += 1) {
        if (!importers[j] || free(i, j)) continue;
        economy.industries.forEach((key, s) => {
          if (rule.industry === ALL || rule.industry === key) tariff[(s * n + i) * n + j]! += rule.points / 100;
        });
      }
    }
  }
  return tariff.map((rate) => Math.max(rate, 0));
}
