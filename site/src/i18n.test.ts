import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { STRINGS, formatDollars, formatPercent, t, type StringKey } from "./i18n";

describe("translations", () => {
  it("have the same keys and placeholders in both languages", () => {
    expect(Object.keys(STRINGS.it).sort()).toEqual(Object.keys(STRINGS.en).sort());
    const holes = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
    for (const key of Object.keys(STRINGS.en) as StringKey[]) expect(holes(STRINGS.it[key])).toEqual(holes(STRINGS.en[key]));
  });
  it("cover every string the page asks for", () => {
    const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    for (const [, key] of page.matchAll(/data-i18n(?:-label)?="(\w+)"/g)) expect(STRINGS.en).toHaveProperty(key!);
  });
  it("fill placeholders", () => {
    expect(t("en", "world_line", { value: "−1%" })).toContain("−1%");
  });
});

describe("numbers", () => {
  it("carry a sign unless they round to zero", () => {
    expect(formatPercent("en", 0.00123)).toBe("+0.12%");
    expect(formatPercent("en", -0.0000001)).toBe("0.00%");
  });
  it("write money the way each language does", () => {
    expect(formatDollars("en", -12_340)).toBe("−$12.3 bn");
    expect(formatDollars("it", 12_340)).toBe("+12,3 mld $");
    expect(formatDollars("en", 275)).toBe("+$275 m");
    expect(formatDollars("en", 1e-9)).toBe("$0 m");
  });
});
