// Interface strings and number formats in English and Italian.
// The strings live in site/i18n/<lang>.json; a test checks both files have the same keys.

import en from "../i18n/en.json";
import it from "../i18n/it.json";
import type { Language } from "./state";

export type StringKey = keyof typeof en;

export const STRINGS: Record<Language, Record<StringKey, string>> = { en, it };

const LOCALES: Record<Language, string> = { en: "en-GB", it: "it-IT" };

/** The string `key` in `lang`, with `{name}` placeholders filled from `values`. */
export function t(lang: Language, key: StringKey, values: Record<string, string | number> = {}): string {
  return STRINGS[lang][key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));
}

/** The name of an industry, by its key in the data file. */
export function industryName(lang: Language, key: string): string {
  return STRINGS[lang][`industry_${key}` as StringKey] ?? key;
}

/** A change such as 0.00123 as "+0.12%". Changes too small to show read "0.00%", without a sign. */
export function formatPercent(lang: Language, value: number, digits = 2): string {
  return new Intl.NumberFormat(LOCALES[lang], {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: "exceptZero",
  })
    .format(value)
    .replace("-", "−");
}

export function formatNumber(lang: Language, value: number, digits = 1): string {
  return new Intl.NumberFormat(LOCALES[lang], {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  }).format(value);
}

/** An amount in million dollars as "−$12.3 bn" or "−12,3 mld $". */
export function formatDollars(lang: Language, millions: number): string {
  if (Math.abs(millions) < 0.05) millions = 0; // solver rounding, not money
  const billions = Math.abs(millions) >= 1000;
  const value = billions ? millions / 1000 : millions;
  const number = new Intl.NumberFormat(LOCALES[lang], {
    maximumSignificantDigits: 3,
    signDisplay: "never",
  }).format(value);
  const sign = number === "0" ? "" : value < 0 ? "−" : "+";
  if (lang === "it") return `${sign}${number} ${billions ? "mld" : "mln"} $`;
  return `${sign}$${number} ${billions ? "bn" : "m"}`;
}
