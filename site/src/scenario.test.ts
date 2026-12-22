import { describe, expect, it } from "vitest";
import type { Economy } from "./economy";
import { applyScenario, formatScenario, parseScenario, vocabulary } from "./scenario";

const economy: Economy = {
  codes: ["AAA", "BBB", "CCC"],
  industries: ["food", "metals"],
  theta: [4, 4],
  gdp: [1, 1, 1],
  trade: new Float64Array(18).fill(1),
  tariff: new Float64Array(18).fill(0.05),
  inputs: new Float64Array(27),
  slope: new Float64Array(9),
  customsUnions: { EU: ["BBB", "CCC"] },
};
const words = vocabulary(economy);

describe("scenarios", () => {
  it("survive a round trip through a link", () => {
    const text = "zero;AAA>BBB:food:12.5;EU>WLD:all:-3";
    expect(formatScenario(parseScenario(text, words))).toBe(text);
  });

  it("ignore what they do not understand", () => {
    const text = "AAA>XXX:all:5;AAA>BBB:tea:5;AAA>BBB:all:9999;nonsense;AAA>BBB:all:5";
    expect(parseScenario(text, words).rules).toHaveLength(1);
  });

  it("split rules that name several places", () => {
    expect(parseScenario("AAA,BBB>CCC:food,metals:5", words).rules).toHaveLength(4);
  });

  it("change only the cells they name", () => {
    const tariff = applyScenario(economy, parseScenario("AAA>BBB:metals:10", words));
    const changed = [...tariff].flatMap((rate, k) => (Math.abs(rate - 0.05) > 1e-12 ? [k] : []));
    expect(changed).toEqual([(1 * 3 + 1) * 3 + 0]);
    expect(tariff[changed[0]!]).toBeCloseTo(0.15);
  });

  it("never tax inside a customs union, nor below zero", () => {
    const up = applyScenario(economy, parseScenario("WLD>WLD:all:10", words));
    expect(up[1 * 3 + 2]).toBeCloseTo(0.05);
    expect(up[0 * 3 + 0]).toBeCloseTo(0.05);
    const down = applyScenario(economy, parseScenario("AAA>EU:all:-50", words));
    expect(down[1 * 3 + 0]).toBe(0);
  });
});
