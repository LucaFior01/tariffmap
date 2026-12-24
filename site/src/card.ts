// The card that explains one country's result.

import type { Economy, EconomyMeta } from "./economy";
import { formatDollars, formatPercent, industryName, t, type StringKey } from "./i18n";
import type { Outcome } from "./model";
import { toggleLabel } from "./notes";
import type { Language } from "./state";

/** Partners whose trade with `country` changes most, largest first, in million dollars. */
export function biggestShifts(
  change: Float64Array,
  n: number,
  country: number,
  side: "exports" | "imports",
  count = 3,
): { partner: number; change: number }[] {
  return Array.from({ length: n }, (_, partner) => ({
    partner,
    change: (side === "exports" ? change[country * n + partner] : change[partner * n + country]) ?? 0,
  }))
    .filter((shift) => shift.partner !== country && Math.abs(shift.change) >= 1)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, count);
}

/** Industries whose output moves most in money terms, as changes in the amount produced. */
export function biggestIndustries(
  output: ArrayLike<number>,
  sales: ArrayLike<number>,
  count = 3,
): { industry: number; change: number }[] {
  return Array.from(output, (hat, industry) => ({ industry, change: hat - 1 }))
    .filter(({ change }) => Math.abs(change) >= 5e-5)
    .sort((a, b) => Math.abs(b.change) * (sales[b.industry] ?? 0) - Math.abs(a.change) * (sales[a.industry] ?? 0))
    .slice(0, count);
}

/** Why the map has no figure for a place. */
export function noDataReason(meta: EconomyMeta, code: string): StringKey {
  if (code === "TWN") return "nodata_TWN";
  return meta.checks.folded_into_rest_of_world.includes(code) ? "nodata_folded" : "nodata_other";
}

interface CardContent {
  lang: Language;
  code: string;
  name: (code: string) => string;
  economy: Economy;
  meta: EconomyMeta;
  outcome: Outcome;
  colour: (value: number) => string;
  notesHidden: boolean;
}

export function cardHtml(content: CardContent): string {
  const { lang, code, name, economy, meta, outcome, colour, notesHidden } = content;
  const k = economy.codes.indexOf(code);
  if (k < 0) return `<h2 class="card-name">${name(code)}</h2><p class="card-note">${t(lang, noDataReason(meta, code))}</p>`;
  const total = outcome.realIncome[k] ?? 0;
  const parts: [StringKey, number][] = [
    ["part_wages", outcome.fromWages[k] ?? 0],
    ["part_revenue", outcome.fromRevenue[k] ?? 0],
    ["part_deficit", outcome.fromDeficit[k] ?? 0],
  ];
  const widest = Math.max(1e-9, ...parts.map(([, value]) => Math.abs(value)));
  const bars = parts
    .map(([key, value]) => {
      const width = (50 * Math.abs(value)) / widest;
      const left = value < 0 ? 50 - width : 50;
      return `<div class="part"><dt>${t(lang, key)}</dt><dd>${formatPercent(lang, value, 3)}</dd>
        <span class="part-bar" aria-hidden="true"><i class="${value < 0 ? "loss" : "gain"}" style="left:${left}%;width:${width}%"></i></span></div>`;
    })
    .join("");
  const shifts = (side: "exports" | "imports"): string => {
    const rows = biggestShifts(outcome.tradeChange, economy.codes.length, k, side)
      .map(({ partner, change }) => `<div><dt>${name(economy.codes[partner] ?? "")}</dt><dd>${formatDollars(lang, change)}</dd></div>`)
      .join("");
    return rows === "" ? "" : `<h3>${t(lang, `${side}_shift`)}</h3><dl class="card-rows">${rows}</dl>`;
  };
  const m = economy.industries.length + 1;
  const sales = economy.industries.map((_, s) => {
    let sold = 0;
    for (let j = 0; j < economy.codes.length; j += 1) sold += economy.trade[(s * economy.codes.length + k) * economy.codes.length + j] ?? 0;
    return sold;
  });
  const industries = biggestIndustries(outcome.output.slice(k * m, (k + 1) * m - 1), sales)
    .map(({ industry, change }) => `<div><dt>${industryName(lang, economy.industries[industry] ?? "")}</dt><dd>${formatPercent(lang, change)}</dd></div>`)
    .join("");
  const warnings = [
    meta.checks.home_sales_all_estimated.includes(code) ? t(lang, "warn_home") : "",
    meta.checks.inputs_borrowed.includes(code) ? t(lang, "warn_inputs") : "",
    meta.checks.tariff_filled_importers.includes(code) ? t(lang, "warn_tariff") : "",
  ].filter(Boolean);
  const gdp = economy.gdp[k] ?? 0;
  return `
    <h2 class="card-name">${name(code)}</h2>
    <p class="card-value"><span class="card-swatch" style="background:${colour(total)}"></span>${formatPercent(lang, total, 3)}</p>
    <p class="card-money">${formatDollars(lang, total * gdp)} ${t(lang, "per_year")}</p>
    <h3>${t(lang, "why")}</h3>
    <dl class="parts">${bars}</dl>
    <h3>${t(lang, "behind")}</h3>
    <dl class="card-rows">
      <div><dt>${t(lang, "wage")}</dt><dd>${formatPercent(lang, (outcome.wage[k] ?? 1) - 1)}</dd></div>
      <div><dt>${t(lang, "price")}</dt><dd>${formatPercent(lang, (outcome.price[k] ?? 1) - 1)}</dd></div>
    </dl>
    ${industries === "" ? "" : `<h3>${t(lang, "output_shift")}</h3><dl class="card-rows">${industries}</dl>`}
    ${shifts("exports")}${shifts("imports")}
    ${warnings.length === 0 ? "" : `<button type="button" class="notes-toggle" data-notes aria-expanded="${!notesHidden}">${toggleLabel(lang, notesHidden, warnings.length)}</button>`}
    ${notesHidden ? "" : warnings.map((text) => `<p class="card-warning">${text}</p>`).join("")}`;
}
