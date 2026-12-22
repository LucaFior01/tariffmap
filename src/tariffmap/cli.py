"""Command line: `tariffmap fetch`, `build`, `cases`, `compare`, `backtest` and `run`."""

import argparse
import json
from pathlib import Path

import numpy as np

from tariffmap import backtest, model, scenario
from tariffmap import economy as store
from tariffmap.build import build
from tariffmap.sources import fetch

RAW = Path("data/raw")
SITE_DATA = Path("site/data")
CASES = Path("site/data/cases.json")

# Solved here and again by the browser's solver, which must agree (site/src/model.test.ts).
SHARED_CASES = (
    "",
    "USA>CHN:all:18;CHN>USA:all:13.1",
    "WLD>WLD:all:10",
    "zero",
    "zero;EU>WLD:food,vehicles:25",
    "USA>WLD:all:60;WLD>USA:all:60",
    "ITA>TUN:textiles:200",
    "USA>WLD:metals:25",
)
SHORT_RUN_CASES = ("war2019", "WLD>WLD:all:10", "zero;USA>WLD:all:60")


def _build() -> None:
    economy, extra = build(RAW)
    slope, slope_short = (model.baseline(world).slope for world in (economy, economy.short_run()))
    store.save(economy, SITE_DATA, slope, slope_short, extra)
    print(json.dumps(extra, indent=1))


def _cases() -> None:
    economy = store.load(SITE_DATA)
    vehicles = economy.industries.index("vehicles")
    long_run, short_run = model.baseline(economy), model.baseline(economy.short_run())
    cases = []
    for base, run, text in (
        *((long_run, "long", text) for text in SHARED_CASES),
        *((short_run, "short", text) for text in SHORT_RUN_CASES),
    ):
        result = model.solve(base, scenario.apply(economy, scenario.parse(text)))
        cases.append(
            {
                "run": run,
                "scenario": text,
                "real_income": [float(f"{x:.12e}") for x in result.real_income],
                "from_revenue": [float(f"{x:.12e}") for x in result.from_revenue],
                "output_of_vehicles": [float(f"{x:.12e}") for x in result.output[:, vehicles]],
            }
        )
    CASES.write_text(json.dumps(cases) + "\n", encoding="utf-8")


def _compare() -> None:
    """The trade war, next to two published studies of what it did to the US.

    Fajgelbaum and others (2020), the tariffs of 2018: US tariffs up 14 points on
    12.7% of imports, of which China 12.5 points on 48.8% of its goods, and
    partners' tariffs up 13.1 points on 8.2% of US exports. Spread evenly over all
    goods, that is 6.1 points on China, 0.6 on the others, and 1.1 on US exports.

    Caliendo and Parro (2022), the tariffs up to 2019, with a model like this one:
    US tariffs up 22.1 points on 17.6% of imports, nearly all of it on China, and
    partners' up 13.1 points on 8.7% of US exports. Spread evenly, 18 points on
    China and 1.1 on US exports.
    """
    economy = store.load(SITE_DATA)
    base = model.baseline(economy)
    us = economy.index("USA")
    print("US, % of income                         here: real income   real wages   published")
    for name, text, published in (
        (
            "2018, Fajgelbaum and others",
            "USA>WLD:all:0.6;USA>CHN:all:5.5;WLD>USA:all:1.1",
            "income -0.04, not distinguishable from zero",
        ),
        (
            "2018 without retaliation",
            "USA>WLD:all:0.6;USA>CHN:all:5.5",
            "income +0.003",
        ),
        (
            "2018-19, Caliendo and Parro",
            "USA>CHN:all:18;WLD>USA:all:1.1",
            "income -0.14, wages -0.16",
        ),
    ):
        result = model.solve(base, scenario.apply(economy, scenario.parse(text)))
        wages = result.wage[us] / result.price[us] - 1
        print(
            f"{name:<45}{100 * result.real_income[us]:+.3f}       {100 * wages:+.3f}   {published}"
        )


def _backtest() -> None:
    """The trade war, next to how import shares really moved from 2017 to 2019."""
    economy = store.load(SITE_DATA)
    for buyer, shift in backtest.shifts(economy, RAW, ("USA", "CHN")).items():
        print(f"share of {buyer} imports, in points     2017    long   short    real")
        largest = np.argsort(-shift.start)
        for k in largest[:16]:
            changes = (shift.long_run[k], shift.short_run[k], shift.real[k])
            line = "".join(f"{change:+8.1f}" for change in changes)
            print(f"{economy.codes[k]:<38}{shift.start[k]:6.1f}{line}")
        others = [k for k in largest if economy.codes[k] not in ("USA", "CHN")][:30]
        for name, change in (
            ("long run", shift.long_run),
            ("short run", shift.short_run),
            ("real", shift.real),
        ):
            growth = 100 * change[others] / shift.start[others]
            print(
                f"{name}: {(growth > 0).sum()} of the 30 largest others gain, "
                f"by {growth.min():+.0f}% to {growth.max():+.0f}%"
            )


def _run(text: str, short: bool) -> None:
    economy = store.load(SITE_DATA)
    if short:
        economy = economy.short_run()
    base = model.baseline(economy)
    result = model.solve(base, scenario.apply(economy, scenario.parse(text)))
    print(f"solved in {result.rounds} rounds, largest gap {result.gap:.1e}")
    print("change in % of 2017 income: total = what wages buy + what tariff revenue buys + deficit")
    order = np.argsort(result.real_income)
    for k in [*order[:12], *order[-12:]]:
        parts = (result.real_income, result.from_wages, result.from_revenue, result.from_deficit)
        print(economy.codes[k], *(f"{100 * part[k]:+8.3f}" for part in parts))


def entry_point() -> None:
    parser = argparse.ArgumentParser(prog="tariffmap", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("fetch", help="download the source files into data/raw/ (220 MB)")
    commands.add_parser("build", help="turn them into site/data/economy.{json,bin}")
    commands.add_parser("cases", help="solve the cases the browser's solver is checked against")
    commands.add_parser("compare", help="the trade war, next to published studies")
    commands.add_parser("backtest", help="the trade war, next to real trade in 2019")
    run = commands.add_parser("run", help='solve a scenario, such as "USA>CHN:all:18"')
    run.add_argument("scenario")
    run.add_argument("--short", action="store_true", help="about a year after the change")
    args = parser.parse_args()
    if args.command == "fetch":
        fetch(RAW)
    elif args.command == "build":
        _build()
    elif args.command == "cases":
        _cases()
    elif args.command == "compare":
        _compare()
    elif args.command == "backtest":
        _backtest()
    else:
        _run(args.scenario, args.short)
