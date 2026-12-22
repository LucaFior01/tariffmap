"""The starting point of the model: the world economy of 2017, as arrays.

`site/data/economy.json` holds the lists and settings; `site/data/economy.bin`
holds four blocks of little-endian 32-bit floats:

- trade, ordered industry, exporter, importer
- tariffs, in the same order
- inputs, ordered country, buyer, what is bought (the nine industries, then
  everything that is not traded)
- the starting slope of the solver, country by country (model.py)

The browser reads the same two files.
"""

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray

Array = NDArray[np.float64]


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

    def index(self, code: str) -> int:
        return self.codes.index(code)


def save(economy: Economy, folder: Path, slope: Array, extra: dict[str, Any]) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    meta = {
        "countries": [
            {"code": code, "gdp": round(float(gdp), 3)}
            for code, gdp in zip(economy.codes, economy.gdp, strict=True)
        ],
        "industries": [
            {"key": key, "theta": round(float(theta), 6)}
            for key, theta in zip(economy.industries, economy.theta, strict=True)
        ],
        "customs_unions": {name: list(codes) for name, codes in economy.customs_unions.items()},
        **extra,
    }
    text = json.dumps(meta, indent=1, ensure_ascii=False) + "\n"
    (folder / "economy.json").write_text(text, encoding="utf-8")
    blocks = [economy.trade, economy.tariff, economy.inputs, slope]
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
    )
