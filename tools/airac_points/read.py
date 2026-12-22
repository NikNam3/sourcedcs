"""Reads the waypoints of AIP Türkiye, ENR 4.4, into a JSON file for sot/tools/import-points.ts (docs/adr/0192).

    nix develop -c python3 -I tools/airac_points/read.py <LT_ENR_4_4_en.pdf> <out.json>

The PDF is read as a table, cell by cell: in its text a wrapped remark ends up beside the wrong name. The output is
published data of unchecked terms, so it is refused inside the repo.
"""

import json
import re
import sys
from pathlib import Path

import fitz

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I leaves the script's directory out

from rows import ReadError, newest_date, points_of  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
SOURCE = "AIP-TR"
USAGE = "usage: python3 -I tools/airac_points/read.py <pdf> <out.json>"

HEADERS = (
    ["Name-code designator", "Coordinates", "ATS route or other route", "Remarks"],
    ["1", "2", "3", "4"],
)
PAGE_DATE = re.compile(r"\b\d{1,2} [A-Z]{3} \d{2}\b")
COORDINATES = re.compile(r"\d{6}N\s*-\s*\d{7}E")


def rows_of(page) -> list[list[str]]:
    """The page's table rows without the headers. A coordinate printed outside every row is a row the table lost."""
    rows = [row for table in page.find_tables().tables for row in table.extract()]
    rows = [row for row in rows if [" ".join((cell or "").split()) for cell in row] not in HEADERS]
    printed = len(COORDINATES.findall(page.get_text()))
    if printed != len(rows):
        raise ReadError(f"page {page.number + 1}: {len(rows)} table rows, but {printed} coordinates")
    return rows


def read(path: str) -> dict:
    with fitz.open(path) as document:
        rows = [row for page in document for row in rows_of(page)]
        dates = [date for page in document for date in PAGE_DATE.findall(page.get_text())]
    if not rows:
        raise ReadError("no waypoint row in the document")
    return {"source": SOURCE, "cycle": newest_date(dates), "points": points_of(rows)}


def main(args: list[str]) -> int:
    if len(args) != 2:
        print(USAGE, file=sys.stderr)
        return 2
    out = Path(args[1]).resolve()
    if out.is_relative_to(REPO):
        print(f"{out}: the output must be outside the repo", file=sys.stderr)
        return 2
    try:
        result = read(args[0])
    except ReadError as error:
        print(f"{args[0]}: {error}", file=sys.stderr)
        return 1
    out.write_text(json.dumps(result, indent=1) + "\n")
    points = result["points"].values()
    boundary = sum(point["boundary"] for point in points)
    print(f"{len(points)} points, {boundary} on a boundary, cycle {result['cycle']}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
