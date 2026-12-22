import { describe, expect, it } from "vitest";
import type { Vocabulary } from "./scenario";
import { decodeState, encodeState, type AppState } from "./state";

const words: Vocabulary = { places: new Set(["USA", "CHN", "WLD"]), industries: new Set(["all", "food"]) };
const defaults: AppState = { scenario: { rules: [], fromZero: true, tradeWar: false }, run: "long", lang: "en", country: null };

describe("links", () => {
  it("bring back the same view", () => {
    const state: AppState = {
      scenario: { rules: [{ importer: "USA", exporter: "CHN", industry: "food", points: 18.5 }], fromZero: false, tradeWar: false },
      run: "short",
      lang: "it",
      country: "USA",
    };
    expect(decodeState(encodeState(state), words, defaults)).toEqual(state);
  });
  it("fall back to the defaults", () => {
    expect(decodeState("lang=xx&c=nowhere", words, defaults)).toEqual(defaults);
  });
  it("keep an empty scenario empty", () => {
    expect(decodeState("s=", words, defaults).scenario).toEqual({ rules: [], fromZero: false, tradeWar: false });
  });
});
