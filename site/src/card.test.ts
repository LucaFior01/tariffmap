import { describe, expect, it } from "vitest";
import { biggestIndustries, biggestShifts } from "./card";
import { hitBack } from "./editor";

describe("the country card", () => {
  it("lists the partners whose trade moves most, in either direction", () => {
    const change = Float64Array.from([0, -5, 9, 1, 0, 2, 3, -40, 0]);
    expect(biggestShifts(change, 3, 0, "exports")).toEqual([
      { partner: 2, change: 9 },
      { partner: 1, change: -5 },
    ]);
    expect(biggestShifts(change, 3, 1, "imports", 1)).toEqual([{ partner: 2, change: -40 }]);
  });

  it("ranks industries by money but reports the change in amounts", () => {
    expect(biggestIndustries([1.5, 0.75, 1], [1, 100, 1000])).toEqual([
      { industry: 1, change: -0.25 },
      { industry: 0, change: 0.5 },
    ]);
  });
});

describe("hitting back", () => {
  it("swaps the two sides and keeps the rest", () => {
    expect(hitBack({ importer: "USA", exporter: "EU", industry: "food", points: 7 })).toEqual({
      importer: "EU",
      exporter: "USA",
      industry: "food",
      points: 7,
    });
  });
});
