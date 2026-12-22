"""Properties that must hold for any tariffs, checked on the real economy of 2017."""

from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest

from tariffmap import economy as store
from tariffmap import model, scenario
from tariffmap.economy import Economy

DATA = Path(__file__).parents[1] / "site" / "data"

SCENARIOS = [
    "USA>CHN:all:18;CHN>USA:all:13.1",
    "WLD>WLD:all:10",
    "zero",
    "USA>WLD:all:60;WLD>USA:all:60",
    "ITA>TUN:textiles:200",
]


@pytest.fixture(scope="module")
def world() -> Economy:
    return store.load(DATA)


def solve(economy: Economy, text: str) -> tuple[model.Baseline, model.Outcome]:
    base = model.baseline(economy)
    return base, model.solve(base, scenario.apply(economy, scenario.parse(text)))


def test_no_change_has_no_effect(world):
    _, result = solve(world, "")
    assert np.abs(result.real_income).max() < 1e-12


@pytest.mark.parametrize("text", SCENARIOS)
def test_markets_clear_and_the_world_adds_up(world, text):
    base, result = solve(world, text)
    labour = result.wage * base.labour
    sales = result.flows.sum(axis=(0, 2)) + base.local_weight * result.income
    np.testing.assert_allclose(sales, labour, atol=1e-10)
    # Each country's deficit keeps its size.
    imports = result.flows.sum(axis=(0, 1))
    exports = result.flows.sum(axis=(0, 2))
    np.testing.assert_allclose(imports - exports, base.deficit, atol=1e-10)
    # What the world spends is what it earns, and income from work is the unit of account.
    assert result.income.sum() == pytest.approx(labour.sum() + result.revenue.sum(), abs=1e-10)
    assert labour.sum() == pytest.approx(1.0, abs=1e-10)


@pytest.mark.parametrize("text", SCENARIOS)
def test_the_three_parts_add_up(world, text):
    _, result = solve(world, text)
    parts = result.from_wages + result.from_revenue + result.from_deficit
    np.testing.assert_allclose(parts, result.real_income, atol=1e-12)


@pytest.mark.parametrize("text", SCENARIOS)
def test_real_wages_follow_the_home_share_formula(world, text):
    """Arkolakis, Costinot and Rodríguez-Clare (2012): what a wage can buy depends
    only on how much a country buys from itself. The solver never uses this."""
    base, result = solve(world, text)
    tariff = scenario.apply(world, scenario.parse(text))
    spending = result.flows * (1 + tariff)
    shares = spending / spending.sum(axis=1, keepdims=True)
    home = np.einsum("sjj->sj", shares) / np.einsum("sjj->sj", base.spending)
    expected = np.exp(-(base.weights / base.theta[:, None] * np.log(home)).sum(axis=0))
    np.testing.assert_allclose(result.wage / result.price, expected, rtol=1e-10)


def test_relabelling_countries_changes_nothing(world):
    order = np.random.default_rng(1).permutation(len(world.codes))
    shuffled = replace(
        world,
        codes=tuple(world.codes[k] for k in order),
        gdp=world.gdp[order],
        trade=world.trade[:, order][:, :, order],
        tariff=world.tariff[:, order][:, :, order],
    )
    _, first = solve(world, SCENARIOS[0])
    _, second = solve(shuffled, SCENARIOS[0])
    np.testing.assert_allclose(second.real_income, first.real_income[order], atol=1e-11)


def test_the_size_of_the_currency_unit_changes_nothing(world):
    in_thousands = replace(world, gdp=world.gdp * 1000, trade=world.trade * 1000)
    _, first = solve(world, SCENARIOS[1])
    _, second = solve(in_thousands, SCENARIOS[1])
    np.testing.assert_allclose(second.real_income, first.real_income, atol=1e-11)


def test_undoing_a_change_returns_to_the_start(world):
    """Solve a scenario, make its result the new starting point, and go back."""
    base, there = solve(world, SCENARIOS[0])
    tariff = scenario.apply(world, scenario.parse(SCENARIOS[0]))
    moved = replace(
        world,
        gdp=there.wage * base.labour + there.revenue,
        trade=there.flows / world.value_added_share,
        tariff=tariff,
    )
    back = model.solve(model.baseline(moved), world.tariff)
    np.testing.assert_allclose((1 + there.real_income) * (1 + back.real_income), 1, atol=1e-9)


def test_two_identical_countries_match_the_closed_form():
    """Same size, one industry, same tariff: wages cannot move, so it solves by hand."""
    home, away, gdp, theta, duty = 60.0, 40.0, 200.0, 4.0, 0.25
    twins = Economy(
        codes=("AAA", "BBB"),
        industries=("goods",),
        theta=np.array([theta]),
        gdp=np.array([gdp, gdp]),
        trade=np.array([[[home, away], [away, home]]]),
        tariff=np.zeros((1, 2, 2)),
        value_added_share=1.0,
        customs_unions={},
    )
    _, result = solve(twins, "WLD>WLD:all:25")
    weight = (home + away) / gdp
    index = 0.6 + 0.4 * (1 + duty) ** -theta
    foreign = 0.4 * (1 + duty) ** -theta / index
    income = 1 / (1 - weight * foreign * duty / (1 + duty))
    price = index ** (-weight / theta)
    np.testing.assert_allclose(result.real_income, income / price - 1, rtol=1e-10)


def test_newton_uses_the_right_slope(world):
    """With the exact slope the gap squares every round, so few rounds are needed."""
    _, result = solve(world, SCENARIOS[3])
    assert result.rounds <= 8
