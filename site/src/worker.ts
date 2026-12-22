// Solves scenarios away from the page's own thread, so the map never freezes.

import { economyIn, type Economy, type Run } from "./economy";
import { baseline, solve, type Baseline, type Outcome } from "./model";
import { applyScenario, type Scenario } from "./scenario";

export type Request = { economy: Economy } | { id: number; scenario: Scenario; run: Run };
export type Reply = { id: number; outcome: Outcome } | { id: number; error: string };

let economy: Economy | null = null;
const bases = new Map<Run, Baseline>();

self.onmessage = ({ data }: MessageEvent<Request>): void => {
  if ("economy" in data) {
    economy = data.economy;
    bases.clear();
    return;
  }
  if (economy === null) return;
  let reply: Reply;
  try {
    const base = bases.get(data.run) ?? baseline(economyIn(data.run, economy));
    bases.set(data.run, base);
    reply = { id: data.id, outcome: solve(base, applyScenario(economy, data.scenario)) };
  } catch (error) {
    reply = { id: data.id, error: String(error) };
  }
  self.postMessage(reply);
};
