"""Turn the source files into the economy of 2017 that the model starts from.

Every choice made here is counted in the report that goes with the data
(`checks` in economy.json), and explained in the README.
"""

import zipfile
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from numpy.typing import NDArray

from tariffmap.economy import Array, Economy
from tariffmap.industries import INDUSTRIES
from tariffmap.short_run import trade_war_2019
from tariffmap.sources import GDP_FILE, ICIO_FILE, TRADEPROD_FILE

Mask = NDArray[np.bool_]

BASE_YEAR = 2017
REST = "ROW"

# The Marshall Islands' imports (ships registered there) come out at 59 times their GDP.
# Cambodia's factory sales, all estimated, come out at 1.6 times its GDP, and would need
# more services than the country produces.
NONSENSICAL = ("KHM", "MHL")

# The World Bank's world total leaves Taiwan out, and TradeProd has no separate
# Taiwan. IMF World Economic Outlook, October 2024, million US dollars.
TAIWAN_GDP = 590_733.0

# Firms buy at most this share of what a country has of any good, so that some is
# left for households. The excess is moved to goods and services that are not traded.
MAX_BOUGHT_BY_FIRMS = 0.95

EU_2017 = tuple(
    "AUT BEL BGR CYP CZE DEU DNK ESP EST FIN FRA GBR GRC HRV HUN IRL ITA LTU LUX LVA MLT NLD "
    "POL PRT ROU SVK SVN SWE".split()
)

COLUMNS = [
    "year",
    "iso3_tp_o",
    "iso3_tp_d",
    "industry",
    "tariff",
    "trade_sq_yr",
    "flag_extra_neg",
    "flag_extra_cty",
    "flag_extra_avg",
]


def read_tradeprod(path: Path, year: int = BASE_YEAR) -> pd.DataFrame:
    """The rows of one year: exporter, importer, industry, trade, tariff."""
    parts: list[pd.DataFrame] = []
    with zipfile.ZipFile(path) as archive:
        name = next(n for n in archive.namelist() if n.endswith(".csv"))
        with archive.open(name) as table:
            for chunk in pd.read_csv(table, usecols=COLUMNS, chunksize=1_000_000):
                parts.append(chunk[chunk["year"] == year])
    rows = pd.concat(parts).rename(
        columns={"iso3_tp_o": "exporter", "iso3_tp_d": "importer", "trade_sq_yr": "trade"}
    )
    return rows[rows["trade"].notna()].reset_index(drop=True)


def read_gdp(path: Path, year: int = BASE_YEAR) -> pd.Series:
    """GDP by country code, in million US dollars."""
    table = pd.read_csv(path)
    table = table[table["Year"] == year]
    return pd.Series(table["Value"].to_numpy() / 1e6, index=table["Country Code"])


def fill_tariffs(trade: Array, tariff: Array) -> tuple[Array, Mask]:
    """Fill the missing tariffs, and return them with a mask of what was filled.

    A missing tariff takes the importer's average for that industry, weighted by
    trade. An importer with none at all takes the world's average instead.
    """
    known = ~np.isnan(tariff)
    abroad = ~np.eye(trade.shape[1], dtype=bool)
    weight = np.where(known & abroad, trade, 0.0)
    paid = weight * np.nan_to_num(tariff)
    by_importer = weight.sum(axis=1)
    world = paid.sum(axis=(1, 2)) / weight.sum(axis=(1, 2))
    average = np.where(
        by_importer > 0, paid.sum(axis=1) / np.maximum(by_importer, 1e-300), world[:, None]
    )
    filled = np.where(known, tariff, average[:, None, :])
    return np.where(abroad, filled, 0.0), ~known & abroad & (trade > 0)


def read_inputs(path: Path, year: int = BASE_YEAR) -> tuple[list[str], Array]:
    """Who buys from whom, by country: [country, buyer, bought], as shares of the buyer's sales.

    Imported and home-made inputs are added together. Where they come from is
    TradeProd's job. Everything outside the nine industries is one sector, the last.
    """
    with zipfile.ZipFile(path) as archive, archive.open(f"{year}_SML.csv") as file:
        table = pd.read_csv(file, index_col=0)
    names = [name for name in table.index if "_" in name]  # leaves out taxes, value added, output
    codes = sorted({name.split("_", 1)[0] for name in names})
    sector = {icio: s for s, item in enumerate(INDUSTRIES) for icio in item.icio}
    s = np.array([sector.get(name.split("_", 1)[1], len(INDUSTRIES)) for name in names])
    c = np.array([codes.index(name.split("_", 1)[0]) for name in names])
    count = len(INDUSTRIES) + 1
    by_bought = np.zeros((count, len(names)))
    np.add.at(by_bought, s, table.loc[names, names].to_numpy(dtype=float))
    bought = np.zeros((len(codes), count, count))
    sales = np.zeros((len(codes), count))
    np.add.at(bought, (c, s), by_bought.T)
    np.add.at(sales, (c, s), table.loc["OUT", names].to_numpy(dtype=float))
    return codes, bought / sales[:, :, None]


def fit_inputs(inputs: Array, sales: Array, bought: Array, labour: Array) -> tuple[Array, Array]:
    """Trim the inputs so that firms never buy more of a good than the country has.

    The two sources differ a little, and nothing forces them to agree. Returns the
    new inputs and the part of each input that was moved, [country, bought].
    """
    value_added = 1.0 - inputs.sum(axis=2)
    local = (labour - (value_added[:, :-1] * sales).sum(axis=1)) / value_added[:, -1]
    by_firms = np.einsum("jsk,js->jk", inputs, np.column_stack([sales, local]))[:, :-1]
    keep = np.minimum(1.0, MAX_BOUGHT_BY_FIRMS * bought / by_firms)
    fitted = inputs.copy()
    fitted[:, :, :-1] *= keep[:, None, :]
    fitted[:, :, -1] += (inputs[:, :, :-1] - fitted[:, :, :-1]).sum(axis=2)
    return fitted, (1.0 - keep) * by_firms


def to_fold(rows: pd.DataFrame, gdp: pd.Series) -> list[str]:
    """Economies that cannot stand on their own, and join the rest of the world.

    Those with no GDP figure, and those whose recorded imports are zero: TradeProd
    fills absent reports with zeros, and nobody imports nothing.
    """
    abroad = rows[rows["exporter"] != rows["importer"]]
    imports = abroad.groupby("importer")["trade"].sum()
    codes = sorted((set(rows["exporter"]) | set(rows["importer"])) - {REST})
    return [
        c
        for c in codes
        if c in NONSENSICAL or not gdp.get(c, np.nan) > 0 or not imports.get(c, 0.0) > 0
    ]


def build(raw: Path) -> tuple[Economy, dict[str, Any]]:
    rows = read_tradeprod(raw / TRADEPROD_FILE)
    gdp = read_gdp(raw / GDP_FILE)
    codes_in_file = sorted(set(rows["exporter"]) | set(rows["importer"]))
    folded = to_fold(rows, gdp)
    codes = [c for c in codes_in_file if c != REST and c not in folded] + [REST]

    position = {code: k for k, code in enumerate(codes)}
    position.update({code: position[REST] for code in folded})
    industry = {item.source_label: s for s, item in enumerate(INDUSTRIES)}
    unknown = set(rows["industry"]) - set(industry)
    if unknown:
        raise ValueError(f"Unknown industries {unknown}")
    s = rows["industry"].map(industry).to_numpy()
    i = rows["exporter"].map(position).to_numpy()
    j = rows["importer"].map(position).to_numpy()
    value = rows["trade"].to_numpy(dtype=float)
    rate = rows["tariff"].to_numpy(dtype=float)

    shape = (len(INDUSTRIES), len(codes), len(codes))
    trade, duty, with_rate = np.zeros(shape), np.zeros(shape), np.zeros(shape)
    np.add.at(trade, (s, i, j), value)
    np.add.at(duty, (s, i, j), value * np.nan_to_num(rate))
    np.add.at(with_rate, (s, i, j), np.where(np.isnan(rate), 0.0, value))
    # Rows that were folded together share one tariff, weighted by trade.
    known = with_rate > 0
    tariff = np.where(known, duty / np.where(known, with_rate, 1.0), np.nan)
    inside = np.array([code in EU_2017 for code in codes])
    tariff[:, np.outer(inside, inside)] = 0.0  # there are none, so a missing one is zero
    tariff, filled = fill_tariffs(trade, tariff)

    named = np.array([float(gdp[c]) for c in codes[:-1]])
    world_gdp = float(gdp["WLD"]) + TAIWAN_GDP
    all_gdp = np.append(named, world_gdp - named.sum())

    icio_codes, table = read_inputs(raw / ICIO_FILE)
    # A country the OECD does not cover takes its average for the rest of the world.
    borrowed = [code for code in codes if code not in icio_codes]
    inputs = np.array([table[icio_codes.index(REST if c in borrowed else c)] for c in codes])
    duty_paid = trade * tariff
    inputs, moved = fit_inputs(
        inputs,
        sales=trade.sum(axis=2).T,
        bought=(trade + duty_paid).sum(axis=1).T,
        labour=all_gdp - duty_paid.sum(axis=(0, 1)),
    )

    economy = Economy(
        codes=tuple(codes),
        industries=tuple(item.key for item in INDUSTRIES),
        theta=np.array([item.theta for item in INDUSTRIES]),
        gdp=all_gdp,
        trade=trade,
        tariff=tariff,
        inputs=inputs,
        customs_unions={"EU": tuple(c for c in EU_2017 if c in position)},
        trade_war=trade_war_2019(raw / ICIO_FILE),
    )
    checks = _checks(rows, economy, filled, folded)
    checks["inputs_borrowed"] = [code for code in borrowed if code != REST]
    checks["inputs_moved_share"] = round(float(moved.sum() / (trade + duty_paid).sum()), 4)
    return economy, {"year": BASE_YEAR, "checks": checks}


def _checks(
    rows: pd.DataFrame, economy: Economy, filled: Mask, folded: list[str]
) -> dict[str, Any]:
    """What a reader should know about the quality of the data."""
    home = rows[rows["exporter"] == rows["importer"]]
    flags = ["flag_extra_neg", "flag_extra_cty", "flag_extra_avg"]
    estimated = home[flags].fillna(0).sum(axis=1) > 0
    all_estimated = estimated.groupby(home["exporter"]).all()
    abroad = float(economy.trade.sum() - np.einsum("sii->", economy.trade))
    return {
        "economies": len(economy.codes),
        "folded_into_rest_of_world": folded,
        "international_trade_musd": round(abroad),
        "tariff_filled_share_of_trade": round(float(economy.trade[filled].sum()) / abroad, 4),
        "tariff_filled_importers": [
            code
            for k, code in enumerate(economy.codes)
            if economy.trade[:, :, k][filled[:, :, k]].sum()
            > 0.5 * (economy.trade[:, :, k].sum() - economy.trade[:, k, k].sum())
        ],
        "home_sales_estimated_share": round(
            float(home.loc[estimated, "trade"].sum() / home["trade"].sum()), 4
        ),
        "home_sales_all_estimated": [str(c) for c in all_estimated.index[all_estimated]],
    }
