// The browser's solver must agree with the Python one, and keep the same properties.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { economyIn, readEconomy, type EconomyMeta, type Run } from "./economy";
import { TOLERANCE, baseline, invert, solve } from "./model";
import { applyScenario, parseScenario, vocabulary } from "./scenario";

const file = (name: string) => readFileSync(new URL(`../data/${name}`, import.meta.url));
const bytes = file("economy.bin");
const economy = readEconomy(
  JSON.parse(file("economy.json").toString()) as EconomyMeta,
  new Uint8Array(bytes).buffer,
);
const base = baseline(economy);
const bases: Record<Run, typeof base> = { long: base, short: baseline(economyIn("short", economy)) };
const words = vocabulary(economy);
const cases = JSON.parse(file("cases.json").toString()) as {
  run: Run;
  scenario: string;
  real_income: number[];
  from_revenue: number[];
  output_of_vehicles: number[];
}[];

const largest = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  Math.max(...Array.from(a, (x, k) => Math.abs(x - (b[k] ?? Number.NaN))));

describe("the browser's solver", () => {
  it.each(cases)("agrees with Python on '$scenario' in the $run run", (known) => {
    const result = solve(bases[known.run], applyScenario(economy, parseScenario(known.scenario, words)));
    expect(largest(result.realIncome, known.real_income)).toBeLessThan(1e-9);
    expect(largest(result.fromRevenue, known.from_revenue)).toBeLessThan(1e-9);
    const vehicles = economy.industries.indexOf("vehicles");
    const output = economy.codes.map((_, j) => result.output[j * base.m + vehicles]!);
    expect(largest(output, known.output_of_vehicles)).toBeLessThan(1e-8);
  });

  it("reports trade changes that leave every deficit as it was", () => {
    const { n } = base;
    const { tradeChange } = solve(base, applyScenario(economy, parseScenario("USA>CHN:all:18", words)));
    for (let k = 0; k < n; k += 1) {
      let net = 0;
      for (let other = 0; other < n; other += 1) net += tradeChange[other * n + k]! - tradeChange[k * n + other]!;
      expect(Math.abs(net)).toBeLessThan(1); // million dollars
    }
    const [us, china] = [economy.codes.indexOf("USA"), economy.codes.indexOf("CHN")];
    expect(tradeChange[china * n + us]).toBeLessThan(-100_000);
  });

  it.each(["long", "short"] as const)("still finds an answer for huge tariffs in the %s run", (run) => {
    const result = solve(bases[run], applyScenario(economy, parseScenario("WLD>WLD:all:300", words)));
    expect(result.gap).toBeLessThan(TOLERANCE);
  }, 30_000);

  it("inverts a matrix, swapping rows when it must", () => {
    expect([...invert(Float64Array.from([0, 2, 1, 1]), 2)]).toEqual([-0.5, 1, 0.5, 0]);
  });
});
