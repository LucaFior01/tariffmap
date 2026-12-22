"""Tariff scenarios: a list of rules, each adding points to some tariffs.

Written as text, a scenario is a list of rules joined by ";", as in the site's
links: `USA>CHN:all:18;CHN>USA:food,metals:13` reads "the US adds 18 points on
all goods from China, and China adds 13 points on food and metals from the US".
`WLD` is everyone; a customs union's name (`EU`) is its members. `zero` removes
every tariff first. `war2019` adds the points the US and China had on each other's
goods in 2019, industry by industry.
"""

from dataclasses import dataclass

import numpy as np

from tariffmap.economy import Array, Economy

WORLD = "WLD"
ALL = "all"
ZERO = "zero"
WAR = "war2019"


@dataclass(frozen=True)
class Rule:
    importers: tuple[str, ...]  # who charges the tariff
    exporters: tuple[str, ...]  # whose goods pay it
    industries: tuple[str, ...]  # industry keys, or ("all",)
    points: float  # added to the 2017 tariff, in percentage points; negative cuts it


@dataclass(frozen=True)
class Scenario:
    rules: tuple[Rule, ...] = ()
    from_zero: bool = False  # start from no tariffs at all instead of those of 2017
    trade_war: bool = False  # add the US and Chinese tariffs of 2019, by industry


def parse(text: str) -> Scenario:
    rules: list[Rule] = []
    from_zero = trade_war = False
    for part in filter(None, text.split(";")):
        if part == ZERO:
            from_zero = True
            continue
        if part == WAR:
            trade_war = True
            continue
        sides, goods, points = part.split(":")
        importers, exporters = sides.split(">")
        rules.append(
            Rule(
                tuple(importers.split(",")),
                tuple(exporters.split(",")),
                tuple(goods.split(",")),
                float(points),
            )
        )
    return Scenario(tuple(rules), from_zero, trade_war)


def members(economy: Economy, names: tuple[str, ...]) -> Array:
    """1 for each country named, directly or through a group, and 0 for the others."""
    chosen = np.zeros(len(economy.codes))
    for name in names:
        if name == WORLD:
            chosen[:] = 1.0
        else:
            for code in economy.customs_unions.get(name, (name,)):
                chosen[economy.index(code)] = 1.0
    return chosen


def apply(economy: Economy, scenario: Scenario) -> Array:
    """The tariffs under a scenario.

    Rules add up where they overlap, and no tariff goes below zero. Rules never
    touch a country's own goods, nor trade inside a customs union, whose
    members cannot tax each other.
    """
    tariff = np.zeros_like(economy.tariff) if scenario.from_zero else economy.tariff.copy()
    free = np.eye(len(economy.codes))
    for name in economy.customs_unions:
        inside = members(economy, (name,))
        free = np.maximum(free, np.outer(inside, inside))
    if scenario.trade_war:
        for pair, points in economy.trade_war.items():
            importer, exporter = pair.split(">")
            tariff[:, economy.index(exporter), economy.index(importer)] += points / 100.0
    for rule in scenario.rules:
        pairs = np.outer(members(economy, rule.exporters), members(economy, rule.importers))
        for s, key in enumerate(economy.industries):
            if ALL in rule.industries or key in rule.industries:
                tariff[s] += pairs * (1.0 - free) * rule.points / 100.0
    return np.maximum(tariff, 0.0)
