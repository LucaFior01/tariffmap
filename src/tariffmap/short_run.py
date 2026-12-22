"""What differs in the short run: how strongly trade reacts, and the real tariffs of 2019."""

import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

from tariffmap.economy import Array
from tariffmap.industries import INDUSTRIES

# Import tariffs, in %, before the trade war and with the measures in force by June
# 2019, weighted by trade. From Ferraro and Van Leemput, "Long-Run Effects on Chinese
# GDP from U.S.-China Tariff Hikes", FEDS Notes, July 2019, Figure 1. By industry of
# the OECD tables. The note splits C26 in three (office machines, communication
# equipment, medical and precision instruments) and has one figure for C20 and C21.
Rates = dict[str, tuple[tuple[float, float], ...]]
US_ON_CHINA: Rates = {
    "C10T12": ((2.9631, 26.12019),),
    "C13T15": ((10.98087, 15.60892),),
    "C16": ((2.846681, 19.38211),),
    "C17_18": ((0.001044, 14.99991),),
    "C19": ((1.083434, 22.90671),),
    "C20": ((2.245065, 20.356),),
    "C21": ((2.245065, 20.356),),
    "C22": ((3.536635, 18.54746),),
    "C23": ((4.815741, 20.61001),),
    "C24": ((2.759572, 26.17762),),
    "C25": ((2.137408, 19.14184),),
    "C26": ((0.09548, 10.78192), (0.287827, 11.56064), (1.040153, 18.88974)),
    "C27": ((1.915757, 25.33072),),
    "C28": ((1.139169, 19.77078),),
    "C29": ((0.892722, 25.2034),),
    "C30": ((0.584063, 5.022069),),
    "C31T33": ((1.372372, 13.8294),),
}
CHINA_ON_US: Rates = {
    "C10T12": ((9.029158, 29.75322),),
    "C13T15": ((9.068884, 24.07017),),
    "C16": ((0.097089, 20.29155),),
    "C17_18": ((1.083279, 16.03937),),
    "C19": ((2.232013, 26.71617),),
    "C20": ((5.730885, 16.23711),),
    "C21": ((5.730885, 16.23711),),
    "C22": ((7.838351, 22.35287),),
    "C23": ((10.31437, 21.96014),),
    "C24": ((1.487559, 22.6052),),
    "C25": ((9.402736, 26.68896),),
    "C26": ((1.345105, 19.41142), (0.433552, 5.335185), (3.37281, 13.98576)),
    "C27": ((4.995356, 22.35772),),
    "C28": ((4.612501, 15.9422),),
    # The note counts 23 points on cars, but China suspended them for all of 2019
    # (Bown, "The Guns of August", Peterson Institute).
    "C29": ((0.0, 0.0),),
    "C30": ((2.642874, 2.845734),),
    "C31T33": ((11.66603, 24.12033),),
}


def _points(rates: Rates, table: pd.DataFrame, exporter: str, importer: str) -> Array:
    """The rise in the tariff on each of the nine industries, in points.

    Each is the average over the OECD industries inside it, weighted by what the
    importer bought from the exporter in 2017.
    """
    buyers = [name for name in table.columns if name.startswith(f"{importer}_")]
    points = []
    for item in INDUSTRIES:
        rise = [np.mean([after - before for before, after in rates[code]]) for code in item.icio]
        bought = [
            float(table.loc[f"{exporter}_{code}", buyers].to_numpy(dtype=float).sum())
            for code in item.icio
        ]
        points.append(round(float(np.average(rise, weights=bought)), 1))
    return np.array(points)


def trade_war_2019(path: Path) -> dict[str, Array]:
    """Points added in 2019, by industry. The keys are "importer>exporter"."""
    with zipfile.ZipFile(path) as archive, archive.open("2017_SML.csv") as file:
        table = pd.read_csv(file, index_col=0)
    return {
        "USA>CHN": _points(US_ON_CHINA, table, exporter="CHN", importer="USA"),
        "CHN>USA": _points(CHINA_ON_US, table, exporter="USA", importer="CHN"),
    }
