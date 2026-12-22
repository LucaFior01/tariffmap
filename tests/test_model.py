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


_baselines: dict[int, tuple[Economy, model.Baseline]] = {}


def solve(economy: Economy, text: str) -> tuple[model.Baseline, model.Outcome]:
    # Measuring the slope takes seconds, so each economy's starting point is kept.
    if id(economy) not in _baselines:
        _baselines[id(economy)] = (economy, model.baseline(economy))
    base = _baselines[id(economy)][1]
    return base, model.solve(base, scenario.apply(economy, scenario.parse(text)))


def test_no_change_has_no_effect(world):
    _, result = solve(world, "")
    assert np.abs(result.real_income).max() < 1e-12


@pytest.mark.parametrize("text", SCENARIOS)
def test_markets_clear_and_the_world_adds_up(world, text):
    base, result = solve(world, text)
    labour = result.wage * base.labour
    np.testing.assert_allclose((base.value_added * result.sales).sum(axis=1), labour, atol=1e-10)
    np.testing.assert_allclose(result.flows.sum(axis=2).T, result.sales[:, :-1], atol=1e-10)
    # What is not traded is sold at home: to firms as inputs, and to households.
    by_firms = (base.inputs[:, :, -1] * result.sales).sum(axis=1)
    by_households = base.weights[:, -1] * result.income
    np.testing.assert_allclose(result.sales[:, -1], by_firms + by_households, atol=1e-10)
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
    """What a wage can buy depends only on how much each industry's buyers buy at home,
    passed on through the input table (the formula of
    Costinot and Rodríguez-Clare 2014, with inputs).
    The solver never uses this."""
    base, result = solve(world, text)
    spending = result.flows * (1 + scenario.apply(world, scenario.parse(text)))
    shares = spending / spending.sum(axis=1, keepdims=True)
    home = np.einsum("sjj->sj", shares) / np.einsum("sjj->sj", base.spending)
    pressure = np.column_stack([np.log(home.T) / base.theta, np.zeros(len(base.labour))])
    chain = np.linalg.inv(np.eye(base.inputs.shape[1]) - base.inputs)  # one table per country
    price_over_wage = np.exp((base.weights * (chain @ pressure[:, :, None])[:, :, 0]).sum(axis=1))
    np.testing.assert_allclose(result.wage / result.price, 1 / price_over_wage, rtol=1e-9)


def test_relabelling_countries_changes_nothing(world):
    order = np.random.default_rng(1).permutation(len(world.codes))
    shuffled = replace(
        world,
        codes=tuple(world.codes[k] for k in order),
        gdp=world.gdp[order],
        trade=world.trade[:, order][:, :, order],
        tariff=world.tariff[:, order][:, :, order],
        inputs=world.inputs[order],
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
        trade=there.flows,
        tariff=tariff,
    )
    back = model.solve(model.baseline(moved), world.tariff)
    np.testing.assert_allclose((1 + there.real_income) * (1 + back.real_income), 1, atol=1e-9)


def twins(own_input: float) -> Economy:
    """Two identical countries. Their one industry spends `own_input` of its sales on itself."""
    inputs = np.zeros((2, 2, 2))
    inputs[:, 0, 0] = own_input
    return Economy(
        codes=("AAA", "BBB"),
        industries=("goods",),
        theta=np.array([4.0]),
        gdp=np.array([200.0, 200.0]),
        trade=np.array([[[60.0, 40.0], [40.0, 60.0]]]),
        tariff=np.zeros((1, 2, 2)),
        inputs=inputs,
        customs_unions={},
    )


@pytest.mark.parametrize("own_input", [0.0, 0.3, 0.6])
def test_two_identical_countries_match_the_closed_form(own_input):
    """With the same tariff on both sides wages cannot move, so it solves by hand."""
    theta, duty = 4.0, 0.25
    _, result = solve(twins(own_input), "WLD>WLD:all:25")
    weight = (100 - own_input * 100) / 200  # of the industry in household spending
    index = 0.6 + 0.4 * (1 + duty) ** -theta
    lost = 0.4 * (1 + duty) ** -theta / index * duty / (1 + duty)  # duty in each unit spent
    bought = weight / (1 - weight * lost - own_input * (1 - lost))
    income = 1 + lost * bought
    # Dearer goods make goods dearer to make, again and again: hence 1 - own_input.
    price = index ** (-weight / theta / (1 - own_input))
    np.testing.assert_allclose(result.real_income, income / price - 1, rtol=1e-9)


def test_huge_tariffs_still_find_an_answer(world):
    _, result = solve(world, "WLD>WLD:all:300")
    assert result.gap < model.TOLERANCE


def test_a_tariff_on_metals_hurts_the_industries_that_use_them(world):
    _, result = solve(world, "USA>WLD:metals:25")
    us = world.index("USA")
    change = dict(zip(world.industries, result.output[us, :-1] - 1, strict=True))
    assert change["metals"] > 0
    assert change["machines"] < 0
    assert change["vehicles"] < 0


def test_trade_moves_less_in_the_short_run(world):
    s, us, china = slice(None), world.index("USA"), world.index("CHN")
    text = "USA>CHN:all:18"
    base, late = solve(world, text)
    _, soon = solve(world.short_run(), text)
    before = world.trade[s, china, us].sum() / base.unit
    long_drop = 1 - late.flows[s, china, us].sum() / before
    short_drop = 1 - soon.flows[s, china, us].sum() / before
    assert 0.2 * long_drop < short_drop < 0.6 * long_drop
