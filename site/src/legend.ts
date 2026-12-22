// The legend: the colour bar drawn to scale, so "no change" may sit off-centre.

import { colourScale, type Domain, type Theme } from "./colour";
import { formatPercent, t } from "./i18n";
import type { Language } from "./state";

const STEPS = 60;

/** Decimals that tell the ends of the scale apart from zero. */
export function digitsFor([low, high]: Domain): number {
  const smallest = Math.min(-low, high) * 100;
  return Math.min(4, Math.max(1, Math.ceil(-Math.log10(smallest)) + 1));
}

export function drawLegend(
  element: HTMLElement,
  domain: Domain,
  theme: Theme,
  lang: Language,
  marked: number | null,
): void {
  const [low, high] = domain;
  const colour = colourScale(domain, theme);
  const place = (value: number): number => (100 * (Math.min(high, Math.max(low, value)) - low)) / (high - low);
  const zero = place(0);
  // The square root changes fastest near zero, so the stops crowd there.
  const stops: string[] = [];
  for (let k = STEPS; k > 0; k -= 1) stops.push(`${colour(low * (k / STEPS) ** 2)} ${place(low * (k / STEPS) ** 2)}%`);
  for (let k = 0; k <= STEPS; k += 1) stops.push(`${colour(high * (k / STEPS) ** 2)} ${place(high * (k / STEPS) ** 2)}%`);
  const digits = digitsFor(domain);
  const marker = marked === null ? "" : `<span class="legend-marker" style="left:${place(marked)}%"></span>`;
  // The zero label gives way when it would touch the label of the shorter side.
  const zeroLabel = zero > 24 && zero < 76 ? `<span class="legend-tick" style="left: ${zero}%">0</span>` : "";
  element.innerHTML = `
    <p class="legend-title">${t(lang, "legend_title")}</p>
    <div class="legend-bar" style="background: linear-gradient(90deg, ${stops.join(", ")})">${marker}</div>
    <div class="legend-ticks">
      <span class="legend-tick legend-end" style="left: 0%">${formatPercent(lang, low, digits)}</span>
      ${zeroLabel}
      <span class="legend-tick legend-end" style="left: 100%">${formatPercent(lang, high, digits)}</span>
    </div>
    <div class="legend-words"><span>${t(lang, "legend_loss")}</span><span class="legend-nodata">${t(lang, "legend_nodata")}</span><span>${t(lang, "legend_gain")}</span></div>`;
}
