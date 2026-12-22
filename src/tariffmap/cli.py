"""Command line: `tariffmap fetch`, `build`, `cases`, `compare` and `run`."""

import argparse
import json
from pathlib import Path

import numpy as np

from tariffmap import economy as store
from tariffmap import model, scenario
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
)


def _build() -> None:
    economy, extra = build(RAW)
    store.save(economy, SITE_DATA, extra)
    print(json.dumps(extra, indent=1))
    print(f"value added share {economy.value_added_share:.4f}")


def _cases() -> None:
    economy = store.load(SITE_DATA)
    base = model.baseline(economy)
    cases = []
    for text in SHARED_CASES:
        result = model.solve(base, scenario.apply(economy, scenario.parse(text)))
        cases.append(
            {
                "scenario": text,
                "real_income": [float(f"{x:.12e}") for x in result.real_income],
                "from_revenue": [float(f"{x:.12e}") for x in result.from_revenue],
            }
        )
    CASES.write_text(json.dumps(cases) + "\n", encoding="utf-8")


def _compare() -> None:
    """The 2018 tariffs, against Fajgelbaum and others (2020), who found -0.04% for the US.

    Their averages: US tariffs up 14 points on 12.7% of imports, of which China
    12.5 points on 48.8% of its goods; partners' tariffs up 13.1 points on 8.2%
    of US exports. Spread evenly over all goods, that is 6.1 points on China,
    0.6 on everyone else, and 1.1 on US exports.
    """
    economy = store.load(SITE_DATA)
    base = model.baseline(economy)
    us = economy.index("USA")
    for name, text in (
        ("with retaliation", "USA>WLD:all:0.6;USA>CHN:all:5.5;WLD>USA:all:1.1"),
        ("US tariffs only", "USA>WLD:all:0.6;USA>CHN:all:5.5"),
    ):
        result = model.solve(base, scenario.apply(economy, scenario.parse(text)))
        print(
            f"{name}: US real income {100 * result.real_income[us]:+.4f}%"
            f" (wages {100 * result.from_wages[us]:+.4f},"
            f" tariff revenue {100 * result.from_revenue[us]:+.4f},"
            f" deficit {100 * result.from_deficit[us]:+.4f})"
        )


def _run(text: str) -> None:
    economy = store.load(SITE_DATA)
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
    commands.add_parser("fetch", help="download the source files into data/raw/ (130 MB)")
    commands.add_parser("build", help="turn them into site/data/economy.{json,bin}")
    commands.add_parser("cases", help="solve the cases the browser's solver is checked against")
    commands.add_parser("compare", help="the 2018 tariffs, next to a published study")
    run = commands.add_parser("run", help='solve a scenario, such as "USA>CHN:all:18"')
    run.add_argument("scenario")
    args = parser.parse_args()
    if args.command == "fetch":
        fetch(RAW)
    elif args.command == "build":
        _build()
    elif args.command == "cases":
        _cases()
    elif args.command == "compare":
        _compare()
    else:
        _run(args.scenario)
