// What a link holds: the scenario, how long after, the language and the chosen country.

import type { Run } from "./economy";
import { formatScenario, parseScenario, type Scenario, type Vocabulary } from "./scenario";

export type Language = "en" | "it";

export interface AppState {
  scenario: Scenario;
  run: Run;
  lang: Language;
  country: string | null; // the country whose card is open
}

export function encodeState(state: AppState): string {
  // Written by hand rather than with URLSearchParams, so ">" and ":" stay readable where they can.
  const parts = [`s=${encodeURIComponent(formatScenario(state.scenario)).replace(/%3A/g, ":").replace(/%2C/g, ",")}`];
  if (state.run === "short") parts.push("run=short");
  if (state.country !== null) parts.push(`c=${state.country}`);
  parts.push(`lang=${state.lang}`);
  return parts.join("&");
}

/** Anything missing or not understood falls back to `defaults`. An empty `s` is a choice: no change. */
export function decodeState(query: string, words: Vocabulary, defaults: AppState): AppState {
  const params = new URLSearchParams(query);
  const text = params.get("s");
  const lang = params.get("lang");
  const country = params.get("c");
  return {
    scenario: text === null ? defaults.scenario : parseScenario(text, words),
    run: params.get("run") === "short" ? "short" : "long",
    lang: lang === "en" || lang === "it" ? lang : defaults.lang,
    country: country !== null && /^[A-Z]{3}$/.test(country) ? country : defaults.country,
  };
}
