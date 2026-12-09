"""Extract ZIP-area coordinates from the Census Gazetteer using Python 3.

Source: https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_zcta_national.zip
Usage: python3 scripts/generate-zip-centers.py path/to/2025_Gaz_zcta_national.zip
"""

import csv
import io
import sys
from pathlib import Path
from zipfile import ZipFile

destination = Path(__file__).resolve().parents[1] / "src/lib/zip-centers"
destination.mkdir(parents=True, exist_ok=True)

groups = {digit: [] for digit in "0123456789"}
with ZipFile(sys.argv[1]) as archive:
    with archive.open(archive.namelist()[0]) as source:
        for row in csv.DictReader(io.TextIOWrapper(source), delimiter="|"):
            zip_code = row["GEOID"]
            lat, lng = (float(row[key]) for key in ("INTPTLAT", "INTPTLONG"))
            groups[zip_code[0]].append(f"{zip_code},{lat:.4f},{lng:.4f}\n")

for digit, rows in groups.items():
    (destination / f"{digit}.csv").write_text("".join(sorted(rows)))
