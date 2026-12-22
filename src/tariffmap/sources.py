"""Download the source files into data/raw/ (a local cache, never committed)."""

from pathlib import Path

import httpx

TRADEPROD_URL = "https://www.cepii.fr/DATA_DOWNLOAD/tradeprod/V202606/TPc_V202606_csv.zip"
GDP_URL = "https://raw.githubusercontent.com/datasets/gdp/main/data/gdp.csv"
# OECD Inter-Country Input-Output tables, 2023 edition, 2016 to 2020.
ICIO_URL = "https://stats.oecd.org/wbos/fileview2.aspx?IDFile=d1ab2315-298c-4e93-9a81-c6f2273139fe"

TRADEPROD_FILE = "TPc_V202606_csv.zip"
GDP_FILE = "gdp.csv"
ICIO_FILE = "ICIO_2023_2016-2020_SML.zip"


def fetch(folder: Path) -> None:
    """Download whatever is not there yet. 220 MB in all."""
    folder.mkdir(parents=True, exist_ok=True)
    files = ((TRADEPROD_URL, TRADEPROD_FILE), (GDP_URL, GDP_FILE), (ICIO_URL, ICIO_FILE))
    for url, name in files:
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
