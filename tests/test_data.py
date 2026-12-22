"""The committed data file makes sense, and the steps that fill it behave."""

from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from tariffmap import economy as store
from tariffmap import model
from tariffmap.build import MAX_BOUGHT_BY_FIRMS, fill_tariffs, fit_inputs, to_fold
from tariffmap.industries import INDUSTRIES

DATA = Path(__file__).parents[1] / "site" / "data"


@pytest.fixture(scope="module")
def world():
    return store.load(DATA)


def test_shape_and_signs(world):
    n = len(world.codes)
    assert world.trade.shape == world.tariff.shape == (9, n, n)
    assert np.isfinite(world.trade).all() and np.isfinite(world.tariff).all()
    assert (world.trade >= 0).all() and (world.tariff >= 0).all()
    assert (np.einsum("sjj->sj", world.trade) > 0).all()


def test_inputs_leave_room_for_wages_and_households(world):
    assert (world.inputs >= 0).all()
    assert (world.inputs.sum(axis=2) < 1).all()
    assert (model.baseline(world).weights > 0).all()


def test_manufacturing_is_a_sixth_of_the_world_economy(world):
    """The World Bank has 16.3% for 2017. Nothing in the build aims at that figure."""
    base = model.baseline(world)
    made = (base.value_added * base.sales)[:, :-1].sum()
    assert made == pytest.approx(0.163, abs=0.02)


def test_2017_tariffs_are_from_before_the_trade_war(world):
    machines = world.industries.index("machines")
    assert world.tariff[machines, world.index("CHN"), world.index("USA")] < 0.02


def test_no_tariffs_inside_the_eu(world):
    inside = [world.index(c) for c in world.customs_unions["EU"]]
    assert world.tariff[:, inside][:, :, inside].max() == 0


def test_elasticities_match_the_file(world):
    np.testing.assert_allclose(world.theta, [i.theta for i in INDUSTRIES], atol=1e-6)


def test_missing_tariffs_take_the_importers_average_then_the_worlds():
    nan = np.nan
    trade = np.array([[[9.0, 1, 1], [3, 9, 1], [4, 1, 9]]])
    tariff = np.array([[[0, nan, 0.4], [0.1, 0, 0.2], [nan, nan, 0]]])
    filled, mask = fill_tariffs(trade, tariff)
    assert filled[0, 2, 0] == pytest.approx(0.1)  # importer 0 has one known tariff
    world = (3 * 0.1 + 0.4 + 0.2) / 5
    assert filled[0, 0, 1] == filled[0, 2, 1] == pytest.approx(world)  # importer 1 has none
    assert mask.sum() == 3


def test_every_country_imports_something(world):
    home = np.einsum("sjj->j", world.trade)
    assert (world.trade.sum(axis=(0, 1)) - home > 0).all()


def test_countries_without_gdp_or_imports_join_the_rest_of_the_world():
    rows = pd.DataFrame(
        [("AAA", "BBB", 5.0), ("BBB", "AAA", 0.0), ("AAA", "CCC", 1.0), ("BBB", "DDD", 1.0)],
        columns=["exporter", "importer", "trade"],
    )
    gdp = pd.Series({"AAA": 1.0, "BBB": 1.0, "CCC": 1.0})
    assert to_fold(rows, gdp) == ["AAA", "DDD"]  # no recorded imports; no GDP


def test_firms_never_buy_more_than_there_is():
    inputs = np.array([[[0.5, 0.1], [0.4, 0.1]]])  # one country: goods, then everything else
    sales, bought, labour = np.array([[100.0]]), np.array([[90.0]]), np.array([140.0])
    fitted, moved = fit_inputs(inputs, sales, bought, labour)
    local = (140 - 0.4 * 100) / 0.5  # value added is untouched, so this is too
    assert 100 * fitted[0, 0, 0] + local * fitted[0, 1, 0] == pytest.approx(
        MAX_BOUGHT_BY_FIRMS * 90
    )
    np.testing.assert_allclose(fitted.sum(axis=2), inputs.sum(axis=2))
    assert moved[0, 0] == pytest.approx(130 - MAX_BOUGHT_BY_FIRMS * 90)
