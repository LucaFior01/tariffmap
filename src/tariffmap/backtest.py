"""The trade war against what happened: predicted and real import shares, 2017 to 2019."""

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from tariffmap import model, scenario
from tariffmap.build import REST, read_tradeprod
from tariffmap.economy import Array, Economy
from tariffmap.sources import TRADEPROD_FILE

YEAR = 2019
TRADE_WAR = "USA>CHN:all:18;CHN>USA:all:13.1"  # the site's scenario, at September 2019 rates


@dataclass(frozen=True)
class Shift:
    """The sellers' shares of one country's manufactured imports, in %, by country."""

    start: Array  # in 2017
    predicted: Array  # change in the model, in points
    real: Array  # change in the data by 2019, in points


def import_shares(flows: Array, buyer: int) -> Array:
    """Each seller's share of what `buyer` imports, in %. `flows` is [industry, seller, buyer]."""
    bought = flows[:, :, buyer].sum(axis=0)
    bought[buyer] = 0.0  # sales at home are not imports
    return np.asarray(100.0 * bought / bought.sum())


def to_flows(rows: pd.DataFrame, economy: Economy) -> Array:
    """One year of TradeProd as [1, seller, buyer], with the same countries as `economy`."""
    position = {code: k for k, code in enumerate(economy.codes)}
    rest = position[REST]
    flows = np.zeros((1, len(position), len(position)))
    seller = rows["exporter"].map(lambda code: position.get(code, rest)).to_numpy()
    buyer = rows["importer"].map(lambda code: position.get(code, rest)).to_numpy()
    np.add.at(flows[0], (seller, buyer), rows["trade"].to_numpy(dtype=float))
    return flows


def shifts(economy: Economy, raw: Path, buyers: tuple[str, ...]) -> dict[str, Shift]:
    real = to_flows(read_tradeprod(raw / TRADEPROD_FILE, YEAR), economy)
    tariff = scenario.apply(economy, scenario.parse(TRADE_WAR))
    predicted = model.solve(model.baseline(economy), tariff).flows
    result = {}
    for code in buyers:
        buyer = economy.index(code)
        start = import_shares(economy.trade, buyer)
        result[code] = Shift(
            start=start,
            predicted=import_shares(predicted, buyer) - start,
            real=import_shares(real, buyer) - start,
        )
    return result
