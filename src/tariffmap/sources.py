"""Download the two source files into data/raw/ (a local cache, never committed)."""

from pathlib import Path

import httpx

TRADEPROD_URL = "https://www.cepii.fr/DATA_DOWNLOAD/tradeprod/V202606/TPc_V202606_csv.zip"
GDP_URL = "https://raw.githubusercontent.com/datasets/gdp/main/data/gdp.csv"

TRADEPROD_FILE = "TPc_V202606_csv.zip"
GDP_FILE = "gdp.csv"


def fetch(folder: Path) -> None:
    """Download whatever is not there yet. TradeProd is 130 MB."""
    folder.mkdir(parents=True, exist_ok=True)
    for url, name in ((TRADEPROD_URL, TRADEPROD_FILE), (GDP_URL, GDP_FILE)):
        target = folder / name
        if target.exists():
            print(f"{name}: already here")
            continue
        print(f"{name}: downloading")
        partial = target.with_suffix(".partial")
        with httpx.stream("GET", url, follow_redirects=True, timeout=60) as response:
            response.raise_for_status()
            with partial.open("wb") as out:
                for block in response.iter_bytes():
                    out.write(block)
        partial.rename(target)
