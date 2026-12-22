from pathlib import Path

import numpy as np
import pytest

from tariffmap import economy as store
from tariffmap import scenario

DATA = Path(__file__).parents[1] / "site" / "data"


@pytest.fixture(scope="module")
def world():
    return store.load(DATA)


def apply(world, text):
    return scenario.apply(world, scenario.parse(text))


def test_a_rule_changes_only_its_own_cells(world):
    change = apply(world, "USA>CHN:metals:25") - world.tariff
    s, i, j = world.industries.index("metals"), world.index("CHN"), world.index("USA")
    assert change[s, i, j] == pytest.approx(0.25)
    change[s, i, j] = 0
    assert np.abs(change).max() == 0


def test_rules_add_up_and_never_go_below_zero(world):
    twice = apply(world, "USA>CHN:all:10;USA>WLD:all:5") - world.tariff
    i, j = world.index("CHN"), world.index("USA")
    np.testing.assert_allclose(twice[:, i, j], 0.15)
    assert apply(world, "WLD>WLD:all:-1000").max() == 0


def test_nobody_taxes_home_goods_or_partners_in_a_customs_union(world):
    tariff = apply(world, "WLD>WLD:all:10;ITA>DEU:all:50")
    assert np.abs(np.einsum("sjj->sj", tariff)).max() == 0
    i, j = world.index("DEU"), world.index("ITA")
    np.testing.assert_allclose(tariff[:, i, j], world.tariff[:, i, j])


def test_zero_removes_every_tariff(world):
    assert apply(world, "zero").max() == 0


def test_the_2019_tariffs_hit_only_the_us_and_china_and_differ_by_industry(world):
    change = apply(world, "war2019") - world.tariff
    us, china = world.index("USA"), world.index("CHN")
    clothes, food = world.industries.index("textiles"), world.industries.index("food")
    # Clothes were still spared in the middle of 2019, food was not.
    assert change[food, china, us] > 3 * change[clothes, china, us] > 0
    # China had suspended its extra tariff on American cars.
    assert change[world.industries.index("vehicles"), us, china] < 0.01
    change[:, china, us] = change[:, us, china] = 0
    assert np.abs(change).max() == 0
