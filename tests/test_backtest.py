import numpy as np
import pandas as pd
import pytest

from tariffmap import economy as store
from tariffmap.backtest import import_shares, to_flows
from tariffmap.cli import SITE_DATA


def test_shares_leave_out_sales_at_home() -> None:
    flows = np.array(
        [[[90.0, 0.0], [10.0, 0.0], [20.0, 0.0]], [[5.0, 0.0], [10.0, 0.0], [0.0, 0.0]]]
    )
    assert import_shares(flows, 0) == pytest.approx([0.0, 50.0, 50.0])
    assert flows[0, 0, 0] == 90.0  # the input is left alone


def test_a_country_not_on_the_map_joins_the_rest_of_the_world() -> None:
    economy = store.load(SITE_DATA)
    rows = pd.DataFrame(
        {"exporter": ["CHN", "IRQ", "ROW"], "importer": ["USA"] * 3, "trade": [5.0, 2.0, 1.0]}
    )
    flows = to_flows(rows, economy)
    us = economy.index("USA")
    assert flows[0, economy.index("CHN"), us] == 5.0
    assert flows[0, economy.index("ROW"), us] == 3.0
    assert flows.sum() == 8.0
