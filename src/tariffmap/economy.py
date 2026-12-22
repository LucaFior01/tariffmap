"""The starting point of the model: the world economy of 2017, as arrays.

`site/data/economy.json` holds the lists and settings; `site/data/economy.bin`
holds five blocks of little-endian 32-bit floats:

- trade, ordered industry, exporter, importer
- tariffs, in the same order
- inputs, ordered country, buyer, what is bought (the nine industries, then
  everything that is not traded)
- the starting slope of the solver, country by country (model.py)
- the same slope for the short run

The browser reads the same two files.
"""

import json
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray

Array = NDArray[np.float64]

# How strongly trade reacts to a tariff after one year, as a share of its reaction
# after ten: 0.76 against 2.12 in Boehm, Levchenko and Pandalai-Nayar, "The Long and
# Short (Run) of Trade Elasticities", American Economic Review 2023.
SHORT_RUN_REACTION = 0.76 / 2.12


@dataclass(frozen=True)
class Economy:
    codes: tuple[str, ...]  # ISO 3166 alpha-3, plus "ROW" for the rest of the world
    industries: tuple[str, ...]
    theta: Array  # [industry]
    gdp: Array  # [country], million US dollars
    trade: Array  # [industry, exporter, importer], million US dollars, before duty
    tariff: Array  # [industry, exporter, importer], 0.1 is 10%
    inputs: Array  # [country, buyer, bought]: share of the buyer's sales spent on it
    customs_unions: dict[str, tuple[str, ...]]
    # Points the US and China added on each other's goods in 2019, by industry.
    # The keys are "importer>exporter".
    trade_war: dict[str, Array] = field(default_factory=dict)

    def index(self, code: str) -> int:
        return self.codes.index(code)

    def short_run(self) -> "Economy":
        """The same economy about a year after a change, when buyers have hardly moved.

        `theta` governs spending including duty. Trade before duty, which the source
        measures, reacts by one more.
        """
        return replace(self, theta=(self.theta + 1.0) * SHORT_RUN_REACTION - 1.0)


def save(
    economy: Economy, folder: Path, slope: Array, slope_short: Array, extra: dict[str, Any]
) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    # Rounded first, so that the short run is worked out from the same numbers a reader sees.
    economy = replace(economy, theta=economy.theta.round(6))
    meta = {
        "countries": [
            {"code": code, "gdp": round(float(gdp), 3)}
            for code, gdp in zip(economy.codes, economy.gdp, strict=True)
        ],
        "industries": [
            {"key": key, "theta": float(theta), "theta_short": round(float(short), 12)}
            for key, theta, short in zip(
                economy.industries, economy.theta, economy.short_run().theta, strict=True
            )
        ],
        "customs_unions": {name: list(codes) for name, codes in economy.customs_unions.items()},
        "trade_war": {pair: points.tolist() for pair, points in economy.trade_war.items()},
        **extra,
    }
    text = json.dumps(meta, indent=1, ensure_ascii=False) + "\n"
    (folder / "economy.json").write_text(text, encoding="utf-8")
    blocks = [economy.trade, economy.tariff, economy.inputs, slope, slope_short]
    values = np.concatenate([block.ravel() for block in blocks]).astype("<f4")
    (folder / "economy.bin").write_bytes(values.tobytes())


def load(folder: Path) -> Economy:
    meta = json.loads((folder / "economy.json").read_text(encoding="utf-8"))
    codes = tuple(c["code"] for c in meta["countries"])
    industries = tuple(i["key"] for i in meta["industries"])
    values = np.frombuffer((folder / "economy.bin").read_bytes(), dtype="<f4").astype(np.float64)
    n, sectors = len(codes), len(industries) + 1
    cells = len(industries) * n * n
    trade, tariff, inputs, _ = np.split(values, np.cumsum([cells, cells, n * sectors**2]))
    shape = (len(industries), n, n)
    return Economy(
        codes=codes,
        industries=industries,
        theta=np.array([i["theta"] for i in meta["industries"]]),
        gdp=np.array([c["gdp"] for c in meta["countries"]]),
        trade=trade.reshape(shape),
        tariff=tariff.reshape(shape),
        inputs=inputs.reshape(n, sectors, sectors),
        customs_unions={k: tuple(v) for k, v in meta["customs_unions"].items()},
        trade_war={k: np.array(v) for k, v in meta["trade_war"].items()},
    )
