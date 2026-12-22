// The ready-made scenarios.
//
// The trade war uses average tariffs, spread evenly over all goods, from Chad
// Bown at the Peterson Institute: the US average on Chinese goods went from
// 3.0% in January 2018 to 21.0% in September 2019, and China's on US goods
// from 8.0% to 21.1%. In the short run it uses the tariffs in force during 2019,
// industry by industry (src/tariffmap/short_run.py).

import type { Run } from "./economy";

export interface Story {
  id: "tradewar" | "metals" | "everyone" | "zero";
  scenario: string;
  short?: string; // the scenario in the short run, where it differs
}

export const STORIES: readonly Story[] = [
  { id: "tradewar", scenario: "USA>CHN:all:18;CHN>USA:all:13.1", short: "war2019" },
  { id: "metals", scenario: "USA>WLD:metals:25" },
  { id: "everyone", scenario: "WLD>WLD:all:10" },
  { id: "zero", scenario: "zero" },
];

export const scenarioOf = (story: Story, run: Run): string => (run === "short" ? story.short : undefined) ?? story.scenario;

/** The story a scenario tells, if it is one of them. */
export const storyOf = (scenario: string, run: Run): Story | undefined =>
  STORIES.find((story) => scenarioOf(story, run) === scenario);
