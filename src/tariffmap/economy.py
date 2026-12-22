"""The starting point of the model: the world economy of 2017, as arrays.

`site/data/economy.json` holds the lists and settings; `site/data/economy.bin`
holds two blocks of little-endian 32-bit floats, trade then tariffs, each
ordered industry, exporter, importer. The browser reads the same two files.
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
    value_added_share: float  # the part of each dollar of sales that is income
    customs_unions: dict[str, tuple[str, ...]]

    def index(self, code: str) -> int:
        return self.codes.index(code)


def save(economy: Economy, folder: Path, extra: dict[str, Any]) -> None:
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
        "value_added_share": round(economy.value_added_share, 6),
        "customs_unions": {name: list(codes) for name, codes in economy.customs_unions.items()},
        **extra,
    }
    text = json.dumps(meta, indent=1, ensure_ascii=False) + "\n"
    (folder / "economy.json").write_text(text, encoding="utf-8")
    blocks = np.concatenate([economy.trade.ravel(), economy.tariff.ravel()]).astype("<f4")
    (folder / "economy.bin").write_bytes(blocks.tobytes())


def load(folder: Path) -> Economy:
    meta = json.loads((folder / "economy.json").read_text(encoding="utf-8"))
    codes = tuple(c["code"] for c in meta["countries"])
    industries = tuple(i["key"] for i in meta["industries"])
    values = np.frombuffer((folder / "economy.bin").read_bytes(), dtype="<f4").astype(np.float64)
    shape = (2, len(industries), len(codes), len(codes))
    trade, tariff = values.reshape(shape)
    return Economy(
        codes=codes,
        industries=industries,
        theta=np.array([i["theta"] for i in meta["industries"]]),
        gdp=np.array([c["gdp"] for c in meta["countries"]]),
        trade=trade,
        tariff=tariff,
        value_added_share=meta["value_added_share"],
        customs_unions={k: tuple(v) for k, v in meta["customs_unions"].items()},
    )
