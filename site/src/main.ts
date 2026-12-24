// Puts the page together: load the data, solve scenarios in the worker, and
// keep the map, the panels and the link in step with one state.

import type { Topology } from "topojson-specification";
import { feature } from "topojson-client";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import economyBytesUrl from "../data/economy.bin?url";
import economyMetaUrl from "../data/economy.json?url";
import countriesUrl from "../data/country.topo.json?url";
import { aboutHtml } from "./about";
import { cardHtml } from "./card";
import { colourDomain, colourScale, type Theme } from "./colour";
import { readEconomy, type Economy, type EconomyMeta, type Run } from "./economy";
import { Editor, sortedByName } from "./editor";
import { formatPercent, t, type StringKey } from "./i18n";
import { drawLegend } from "./legend";
import { WORLD_VIEW, WorldMap, type Palette } from "./map";
import type { Outcome } from "./model";
import { formatScenario, parseScenario, vocabulary, type Scenario } from "./scenario";
import { decodeState, encodeState, type AppState, type Language } from "./state";
import { storeHidden, storedHidden } from "./notes";
import { STORIES, scenarioOf, storyOf } from "./stories";
import { THEME_CHOICES, resolveTheme, storeChoice, storedChoice, watchSystemTheme } from "./theme";
import type { Reply, Request } from "./worker";

interface CountryProperties {
  code: string;
  name: string;
  name_en?: string;
  name_it?: string;
}

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`No element #${id}`);
  return element as T;
}

/** The map file has the long official names. */
const SHORT_NAMES: Record<string, Record<Language, string>> = {
  USA: { en: "United States", it: "Stati Uniti" },
  CHN: { en: "China", it: "Cina" },
};

const app = byId("app");
const browserLanguage: Language = navigator.language.toLowerCase().startsWith("it") ? "it" : "en";

/** One column, with the map above the panels rather than under them (style.css). */
const isNarrow = (): boolean => window.matchMedia("(max-width: 900px)").matches;

function edge(selector: string, side: "left" | "right"): number {
  return document.querySelector(selector)?.getBoundingClientRect()[side] ?? 0;
}

async function load<T>(url: string, read: (response: Response) => Promise<T>): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return read(response);
}

async function start(): Promise<void> {
  const [meta, bytes, topology] = await Promise.all([
    load(economyMetaUrl, (r) => r.json() as Promise<EconomyMeta>),
    load(economyBytesUrl, (r) => r.arrayBuffer()),
    load(countriesUrl, (r) => r.json() as Promise<Topology>),
  ]);
  const economy = readEconomy(meta, bytes);
  const units = topology.objects["units"];
  if (units === undefined) throw new Error("The map file has no countries");
  const shapes = (feature(topology, units) as FeatureCollection<Geometry, CountryProperties>).features;
  run(economy, meta, shapes);
}

function run(economy: Economy, meta: EconomyMeta, shapes: Feature<Geometry, CountryProperties>[]): void {
  const words = vocabulary(economy);
  const properties = new Map(shapes.map((shape) => [shape.properties.code, shape.properties]));
  const defaults: AppState = {
    scenario: parseScenario(STORIES[0]?.scenario ?? "", words),
    run: "long",
    lang: browserLanguage,
    country: null,
  };
  let state = decodeState(window.location.search, words, defaults);
  let theme: Theme = "light";
  let outcome: Outcome | null = null;
  let hovered: string | null = null;
  let notesHidden = storedHidden();

  const placeName = (lang: Language, code: string): string => {
    if (code === "WLD" || code === "EU" || code === "ROW") return t(lang, `place_${code}`);
    const short = SHORT_NAMES[code];
    if (short !== undefined) return short[lang];
    const known = properties.get(code);
    return (lang === "it" ? known?.name_it : known?.name_en) ?? known?.name ?? code;
  };
  const name = (code: string): string => placeName(state.lang, code);

  // ---- Solving ----

  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const send = (request: Request): void => worker.postMessage(request);
  let asked = 0;
  let busy = false;
  let waiting: { scenario: Scenario; run: Run } | null = null;
  const ask = (question: { scenario: Scenario; run: Run }): void => {
    // While one scenario is being solved only the newest of the next ones is kept.
    if (busy) {
      waiting = question;
      return;
    }
    busy = true;
    asked += 1;
    app.dataset["busy"] = "";
    send({ id: asked, ...question });
  };
  worker.onmessage = ({ data }: MessageEvent<Reply>): void => {
    busy = false;
    if (waiting !== null) {
      const next = waiting;
      waiting = null;
      ask(next);
    } else delete app.dataset["busy"];
    outcome = "outcome" in data ? data.outcome : null;
    showOutcome();
  };
  worker.onerror = (): void => {
    busy = false;
    outcome = null;
    showOutcome();
  };
  send({ economy });

  // ---- Showing ----

  byId("loading").remove();
  const map = new WorldMap(
    byId("map"),
    shapes.map((shape) => ({ code: shape.properties.code, feature: shape })),
    {
      onHover: (code) => {
        hovered = code;
        showCard();
      },
      onSelect: (code) => choose(code === state.country ? null : code),
    },
    isNarrow,
    () => (isNarrow() ? [0, 0] : [edge(".left", "right"), window.innerWidth - edge(".right", "left")]),
  );
  const editor = new Editor(byId("editor"), {
    economy,
    placeName,
    onChange: (scenario) => {
      state = { ...state, scenario };
      scenarioChanged();
    },
  });

  function valueOf(code: string | null): number | null {
    const k = code === null ? -1 : economy.codes.indexOf(code);
    return outcome === null || k < 0 ? null : (outcome.realIncome[k] ?? null);
  }

  function showOutcome(): void {
    const summary = byId("summary");
    if (outcome === null) {
      map.setColours(new Map());
      byId("legend").replaceChildren();
      summary.textContent = t(state.lang, "failed");
      showCard();
      return;
    }
    const result = outcome;
    const colour = colourScale(colourDomain([...result.realIncome]), theme);
    map.setColours(new Map(economy.codes.map((code, k) => [code, colour(result.realIncome[k] ?? 0)])));
    // The rest of the world is not a place, so it is not ranked.
    const ranked = economy.codes
      .map((code, k) => ({ code, value: result.realIncome[k] ?? 0 }))
      .filter(({ code }) => code !== "ROW")
      .sort((a, b) => b.value - a.value);
    const line = (key: StringKey, entry: { code: string; value: number } | undefined, shown: boolean): string =>
      entry === undefined || !shown
        ? ""
        : `<button type="button" data-country="${entry.code}"><span>${t(state.lang, key)}</span> <b>${name(entry.code)}</b> ${formatPercent(state.lang, entry.value)}</button>`;
    const [first, last] = [ranked[0], ranked.at(-1)];
    summary.innerHTML =
      line("gains_most", first, (first?.value ?? 0) > 1e-6) +
      line("loses_most", last, (last?.value ?? 0) < -1e-6) +
      `<p>${t(state.lang, "world_line", { value: formatPercent(state.lang, result.world, 3) })}</p>`;
    showCard();
  }

  function showCard(): void {
    const code = hovered ?? state.country;
    const card = byId("card");
    if (outcome === null || code === null) card.innerHTML = `<p class="card-hint">${t(state.lang, "choose_country")}</p>`;
    else {
      const colour = colourScale(colourDomain([...outcome.realIncome]), theme);
      card.innerHTML = cardHtml({ lang: state.lang, code, name, economy, meta, outcome, colour, notesHidden });
    }
    byId("card-close").hidden = state.country === null;
    byId<HTMLSelectElement>("find").value = state.country ?? "";
    if (outcome !== null) {
      drawLegend(byId("legend"), colourDomain([...outcome.realIncome]), theme, state.lang, valueOf(code));
    }
  }

  function choose(code: string | null): void {
    state = { ...state, country: code };
    map.select(code);
    showCard();
    saveLink();
  }

  function saveLink(): void {
    window.history.replaceState(null, "", `?${encodeState(state)}`);
  }

  function scenarioChanged(): void {
    const text = formatScenario(state.scenario);
    const story = storyOf(text, state.run);
    for (const button of document.querySelectorAll<HTMLElement>("[data-story]")) {
      button.setAttribute("aria-pressed", String(button.dataset["story"] === story?.id));
    }
    const note = byId("story-note");
    note.hidden = story === undefined;
    note.textContent = story === undefined ? "" : t(state.lang, story.id === "tradewar" && state.run === "short" ? "note_tradewar_short" : `note_${story.id}`);
    for (const button of document.querySelectorAll<HTMLElement>("[data-run]")) {
      button.setAttribute("aria-pressed", String(button.dataset["run"] === state.run));
    }
    byId("run-note").textContent = t(state.lang, `note_run_${state.run}`);
    saveLink();
    ask({ scenario: state.scenario, run: state.run });
  }

  function setScenario(text: string): void {
    state = { ...state, scenario: parseScenario(text, words) };
    editor.show(state.scenario, state.lang);
    scenarioChanged();
  }

  function showLanguage(): void {
    const { lang } = state;
    document.documentElement.lang = lang;
    document.title = t(lang, "headline");
    for (const element of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
      element.textContent = t(lang, element.dataset["i18n"] as StringKey);
    }
    for (const element of document.querySelectorAll<HTMLElement>("[data-i18n-label]")) {
      element.setAttribute("aria-label", t(lang, element.dataset["i18nLabel"] as StringKey));
    }
    for (const button of document.querySelectorAll<HTMLElement>("[data-lang]")) {
      button.setAttribute("aria-pressed", String(button.dataset["lang"] === lang));
    }
    map.canvas.setAttribute("aria-label", t(lang, "map_label"));
    byId("about-body").innerHTML = aboutHtml(lang, economy, meta, name);
    const codes = economy.codes.filter((code) => code !== "ROW");
    byId<HTMLSelectElement>("find").replaceChildren(
      new Option("–", ""),
      ...sortedByName(codes, name, lang).map((code) => new Option(name(code), code)),
    );
    editor.show(state.scenario, lang);
  }

  function showTheme(): void {
    app.dataset["theme"] = theme;
    document.body.style.background = getComputedStyle(app).getPropertyValue("--bg");
    map.setPalette(readPalette());
    for (const button of document.querySelectorAll<HTMLElement>("[data-theme-choice]")) {
      button.setAttribute("aria-pressed", String(button.dataset["themeChoice"] === themeChoice));
    }
    if (outcome !== null) showOutcome();
  }

  // ---- Controls ----

  let themeChoice = storedChoice();
  let systemDark = watchSystemTheme((prefersDark) => {
    systemDark = prefersDark;
    theme = resolveTheme(themeChoice, systemDark);
    showTheme();
  });
  theme = resolveTheme(themeChoice, systemDark);

  app.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest("button");
    if (button === null) return;
    const { story, run, lang, themeChoice: chosen, country } = button.dataset;
    if (story !== undefined) {
      const chosenStory = STORIES.find(({ id }) => id === story);
      if (chosenStory !== undefined) setScenario(scenarioOf(chosenStory, state.run));
    } else if (run === "long" || run === "short") {
      // A story stays the same story, but may use other tariffs.
      const told = storyOf(formatScenario(state.scenario), state.run);
      state = { ...state, run };
      if (told !== undefined) setScenario(scenarioOf(told, run));
      else scenarioChanged();
    } else if (lang === "en" || lang === "it") {
      state = { ...state, lang };
      showLanguage();
      scenarioChanged();
    } else if (chosen !== undefined) {
      themeChoice = THEME_CHOICES.find((choice) => choice === chosen) ?? "system";
      storeChoice(themeChoice);
      theme = resolveTheme(themeChoice, systemDark);
      showTheme();
    } else if (button.dataset["notes"] !== undefined) {
      notesHidden = !notesHidden;
      storeHidden(notesHidden);
      showCard();
      document.querySelector<HTMLElement>("[data-notes]")?.focus({ preventScroll: true });
    } else if (country !== undefined) choose(country);
  });
  byId("card-close").addEventListener("click", () => choose(null));
  byId<HTMLSelectElement>("find").addEventListener("change", (event) => {
    choose((event.target as HTMLSelectElement).value || null);
  });
  byId("zoom-in").addEventListener("click", () => map.zoomBy(1.6));
  byId("zoom-out").addEventListener("click", () => map.zoomBy(1 / 1.6));
  byId("zoom-reset").addEventListener("click", () => map.flyTo(WORLD_VIEW));
  const about = byId<HTMLDialogElement>("about");
  byId("open-about").addEventListener("click", () => about.showModal());
  byId("close-about").addEventListener("click", () => about.close());
  byId("copy-link").addEventListener("click", () => {
    void navigator.clipboard.writeText(window.location.href).then(() => {
      byId("copy-link").textContent = t(state.lang, "copied");
      window.setTimeout(() => (byId("copy-link").textContent = t(state.lang, "copy_link")), 1500);
    });
  });
  byId("download-csv").addEventListener("click", () => {
    if (outcome !== null) download("tariffmap.csv", resultsCsv(economy, outcome, (code) => name(code)));
  });

  showTheme();
  showLanguage();
  map.select(state.country);
  scenarioChanged();
}

/** One row per economy, in fractions: 0.01 is +1%. */
function resultsCsv(economy: Economy, outcome: Outcome, name: (code: string) => string): string {
  const columns = [outcome.realIncome, outcome.fromWages, outcome.fromRevenue, outcome.fromDeficit];
  const rows = economy.codes.map((code, k) => [code, `"${name(code)}"`, ...columns.map((c) => (c[k] ?? 0).toFixed(8))].join(","));
  return ["code,name,real_income,from_wages,from_tariff_revenue,from_trade_balance", ...rows].join("\n") + "\n";
}

function download(file: string, text: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  link.download = file;
  link.click();
  URL.revokeObjectURL(link.href);
}

function readPalette(): Palette {
  const style = getComputedStyle(app);
  const colour = (key: string): string => style.getPropertyValue(`--map-${key}`).trim();
  return {
    sea: colour("sea"),
    graticule: colour("graticule"),
    border: colour("border"),
    highlight: colour("highlight"),
    noData: colour("nodata"),
    noDataLine: colour("nodata-line"),
  };
}

start().catch((error: unknown) => {
  console.error(error);
  const message = document.getElementById("loading");
  if (message !== null) message.textContent = t(browserLanguage, "load_failed");
});
