// The list of tariffs the visitor edits. Each row is one rule of the scenario.

import type { Economy } from "./economy";
import { formatNumber, industryName, t } from "./i18n";
import { ALL, MAX_POINTS, MAX_RULES, MIN_POINTS, WORLD, type Rule, type Scenario } from "./scenario";
import type { Language } from "./state";

export interface EditorContext {
  economy: Economy;
  placeName: (lang: Language, code: string) => string;
  onChange: (scenario: Scenario) => void;
}

const FIRST_RULE: Rule = { importer: "USA", exporter: "EU", industry: ALL, points: 20 };

/** The other side answers the last tariff in kind. */
export function hitBack(rule: Rule): Rule {
  return { ...rule, importer: rule.exporter, exporter: rule.importer };
}

export class Editor {
  private scenario: Scenario = { rules: [], fromZero: false, tradeWar: false };
  private lang: Language = "en";

  constructor(
    private readonly element: HTMLElement,
    private readonly context: EditorContext,
  ) {}

  /** Show a scenario that was set elsewhere (a story, a link, another language). */
  show(scenario: Scenario, lang: Language): void {
    this.scenario = scenario;
    this.lang = lang;
    this.render();
  }

  private change(scenario: Scenario, redraw = true): void {
    this.scenario = scenario;
    if (redraw) this.render();
    this.context.onChange(scenario);
  }

  private replace(index: number, part: Partial<Rule>): void {
    const rules = this.scenario.rules.map((rule, k) => (k === index ? { ...rule, ...part } : rule));
    this.change({ ...this.scenario, rules }, false);
  }

  private render(): void {
    const { lang, scenario } = this;
    const list = document.createElement("div");
    list.className = "rules";
    if (scenario.tradeWar) list.append(this.tradeWarRow());
    scenario.rules.forEach((rule, index) => list.append(this.row(rule, index)));
    const empty = scenario.rules.length === 0 && !scenario.fromZero && !scenario.tradeWar;
    if (empty) {
      const hint = document.createElement("p");
      hint.className = "rules-empty";
      hint.textContent = t(lang, "no_rules");
      list.append(hint);
    }

    const zero = document.createElement("label");
    zero.className = "check";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = scenario.fromZero;
    box.addEventListener("change", () => this.change({ ...this.scenario, fromZero: box.checked }));
    zero.append(box, t(lang, "from_zero"));

    const actions = document.createElement("div");
    actions.className = "rule-actions";
    // Read when clicked: edits inside a row do not redraw the list, to keep the keyboard focus.
    const append = (rule: Rule): void => this.change({ ...this.scenario, rules: [...this.scenario.rules, rule] });
    const full = scenario.rules.length >= MAX_RULES;
    actions.append(
      this.button(t(lang, "add_rule"), full, () => append(this.scenario.rules.at(-1) ?? FIRST_RULE)),
      this.button(t(lang, "hit_back"), full || scenario.rules.length === 0, () => {
        const last = this.scenario.rules.at(-1);
        if (last !== undefined) append(hitBack(last));
      }),
      this.button(t(lang, "clear"), empty, () =>
        this.change({ rules: [], fromZero: false, tradeWar: false }),
      ),
    );
    this.element.replaceChildren(list, actions, zero);
  }

  private button(label: string, disabled: boolean, action: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.textContent = label;
    button.disabled = disabled;
    button.addEventListener("click", action);
    return button;
  }

  /** The tariffs of 2019 differ by industry, so they are one block rather than eighteen rows. */
  private tradeWarRow(): HTMLElement {
    const { economy } = this.context;
    const row = document.createElement("div");
    row.className = "rule rule-war";
    const title = document.createElement("p");
    title.textContent = t(this.lang, "war_title");
    const table = document.createElement("table");
    const head = table.createTHead().insertRow();
    const pairs = Object.values(economy.tradeWar);
    for (const text of ["", ...Object.keys(economy.tradeWar).map((pair) => t(this.lang, pair.startsWith("USA") ? "war_us" : "war_china"))]) {
      const cell = document.createElement("th");
      cell.scope = "col";
      cell.textContent = text;
      head.append(cell);
    }
    const body = table.createTBody();
    economy.industries.forEach((key, s) => {
      const line = body.insertRow();
      line.insertCell().textContent = industryName(this.lang, key);
      for (const points of pairs) line.insertCell().textContent = formatNumber(this.lang, points[s] ?? 0);
    });
    row.append(title, this.removeButton(() => this.change({ ...this.scenario, tradeWar: false })), table);
    return row;
  }

  private removeButton(action: () => void): HTMLButtonElement {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "rule-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", t(this.lang, "remove_rule"));
    remove.addEventListener("click", action);
    return remove;
  }

  private row(rule: Rule, index: number): HTMLElement {
    const { lang } = this;
    const row = document.createElement("div");
    row.className = "rule";

    const points = document.createElement("input");
    points.type = "number";
    points.min = String(MIN_POINTS);
    points.max = String(MAX_POINTS);
    points.step = "any";
    points.value = String(rule.points);
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "-20";
    slider.max = "100";
    slider.value = String(rule.points);
    slider.setAttribute("aria-label", t(lang, "points"));
    points.addEventListener("input", () => {
      const value = points.valueAsNumber;
      if (!Number.isFinite(value) || value < MIN_POINTS || value > MAX_POINTS) return;
      slider.value = String(value);
      this.replace(index, { points: value });
    });
    slider.addEventListener("input", () => {
      points.value = slider.value;
      this.replace(index, { points: Number(slider.value) });
    });

    const remove = this.removeButton(() =>
      this.change({ ...this.scenario, rules: this.scenario.rules.filter((_, k) => k !== index) }),
    );

    row.append(
      this.field("importer", this.places(rule.importer, (importer) => this.replace(index, { importer }))),
      this.field("exporter", this.places(rule.exporter, (exporter) => this.replace(index, { exporter }))),
      this.field("industry", this.goods(rule.industry, (industry) => this.replace(index, { industry }))),
      this.field("points", points),
      slider,
      remove,
    );
    return row;
  }

  private field(key: "importer" | "exporter" | "industry" | "points", control: HTMLElement): HTMLElement {
    const label = document.createElement("label");
    label.className = `field field-${key}`;
    const name = document.createElement("span");
    name.textContent = t(this.lang, key);
    label.append(name, control);
    return label;
  }

  private select(chosen: string, pick: (value: string) => void): HTMLSelectElement {
    const select = document.createElement("select");
    select.addEventListener("change", () => pick(select.value));
    queueMicrotask(() => (select.value = chosen));
    return select;
  }

  private places(chosen: string, pick: (code: string) => void): HTMLSelectElement {
    const { economy, placeName } = this.context;
    const select = this.select(chosen, pick);
    const group = (label: string, codes: string[]): void => {
      const element = document.createElement("optgroup");
      element.label = label;
      for (const code of codes) element.append(new Option(placeName(this.lang, code), code));
      select.append(element);
    };
    group(t(this.lang, "groups"), [WORLD, ...Object.keys(economy.customsUnions)]);
    group(t(this.lang, "countries"), sortedByName(economy.codes, (code) => placeName(this.lang, code), this.lang));
    return select;
  }

  private goods(chosen: string, pick: (industry: string) => void): HTMLSelectElement {
    const select = this.select(chosen, pick);
    for (const key of [ALL, ...this.context.economy.industries]) select.append(new Option(industryName(this.lang, key), key));
    return select;
  }
}

/** Alphabetical in the given language, with the rest of the world last. */
export function sortedByName(codes: readonly string[], name: (code: string) => string, lang: Language): string[] {
  return [...codes].sort((a, b) => Number(a === "ROW") - Number(b === "ROW") || name(a).localeCompare(name(b), lang));
}
