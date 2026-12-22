// The map's colour scale: orange for a loss, neutral for no change, purple
// for a gain (the ends of ColorBrewer's PuOr, which stays readable with the
// common forms of colour blindness).
//
// Each side runs over its own range, so a scenario where nearly everyone loses
// does not waste half its colours on gains. Colour follows the square root of
// the change, because a few places always sit far beyond the rest. The legend
// is drawn to scale, so both choices can be seen.

import { interpolateLab, piecewise } from "d3-interpolate";

export type Theme = "light" | "dark";
export type Domain = [number, number]; // lowest and highest value coloured: below 0, above 0

const OUTLIER_QUANTILE = 0.98;
const OUTLIER_RATIO = 2;
const SHORT_SIDE_SHARE = 0.15;
/** Each side spans at least this much, so rounding noise is never painted: 0.005%. */
export const FLOOR = 0.00005;

/**
 * How far one side reaches: the largest change, or the 98th percentile when
 * the largest is more than twice that. Values beyond take the end's colour.
 */
export function sideExtent(sizes: readonly number[]): number {
  const sorted = sizes.filter((d) => d > 0).sort((a, b) => a - b);
  const largest = sorted.at(-1);
  if (largest === undefined) return 0;
  const typical = sorted[Math.min(sorted.length - 1, Math.floor(OUTLIER_QUANTILE * sorted.length))] ?? largest;
  return largest > OUTLIER_RATIO * typical ? typical : largest;
}

export function colourDomain(values: readonly number[]): Domain {
  const down = sideExtent(values.filter((v) => v < 0).map((v) => -v));
  const up = sideExtent(values.filter((v) => v > 0));
  return [-Math.max(down, FLOOR, SHORT_SIDE_SHARE * up), Math.max(up, FLOOR, SHORT_SIDE_SHARE * down)];
}

const RAMPS: Record<Theme, { loss: string[]; gain: string[] }> = {
  light: {
    loss: ["#ece6da", "#f6c88f", "#e08214", "#b35806", "#7f3b08"],
    gain: ["#ece6da", "#d0c9e6", "#998ec3", "#5e3c99", "#2d004b"],
  },
  dark: {
    loss: ["#2c3139", "#6e4125", "#b5652a", "#eb9646", "#ffc98a"],
    gain: ["#2c3139", "#463f74", "#7466ba", "#aa9df1", "#ded6ff"],
  },
};

export function colourScale([low, high]: Domain, theme: Theme): (value: number) => string {
  const loss = piecewise(interpolateLab, RAMPS[theme].loss);
  const gain = piecewise(interpolateLab, RAMPS[theme].gain);
  return (value) => {
    const share = Math.min(1, value < 0 ? value / low : value / high);
    return (value < 0 ? loss : gain)(Math.sqrt(share));
  };
}
