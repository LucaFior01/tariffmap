import { describe, expect, it } from "vitest";
import { FLOOR, colourDomain, colourScale } from "./colour";

describe("the colour scale", () => {
  it("gives each side its own range", () => {
    expect(colourDomain([-0.01, 0.005])).toEqual([-0.01, 0.005]);
  });
  it("never paints rounding noise", () => {
    expect(colourDomain([-1e-15, 1e-15])).toEqual([-FLOOR, FLOOR]);
  });
  it("does not let one outlier wash out the rest", () => {
    const [low] = colourDomain([...Array.from({ length: 100 }, () => -0.01), -1]);
    expect(low).toBe(-0.01);
  });
  it("is neutral at no change, and the same on both sides of it", () => {
    const colour = colourScale([-0.01, 0.01], "light");
    expect(colour(0)).toBe(colour(-0));
    expect(colour(0)).toBe("rgb(236, 230, 218)");
    expect(colour(-0.5)).toBe(colour(-0.01));
  });
});
