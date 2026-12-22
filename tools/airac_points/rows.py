"""The AIP's table of waypoints (ENR 4.4), row by row, to points (docs/adr/0192). Pure: cells in, points out.

A row is [name, coordinates, routes, remarks]. The remarks say how free route traffic uses the point, one part per use:
FRA (I) inside, (A), (D) and (AD) for arrivals and departures of the airports named, (E) entry, (X) exit, (EX) both, the
last three with the flight levels. Anything the parts here do not cover is a ReadError that names the row: never a guess.
"""

import re

NAME = re.compile(r"[A-Z][A-Z0-9]{1,4}")
COORDINATES = re.compile(r"(\d{2})(\d{2})(\d{2})N-(\d{3})(\d{2})(\d{2})E")
BOUNDARY = re.compile(r"\bFIR BDRY?\b")  # BDR is a misprint in the document
LAT_RANGE = (34, 44)
LON_RANGE = (24, 46)

PART = re.compile(r"FRA ?\(([A-Z]+)\)(?:: ?((?:(?!FRA ?\().)*))?")
AIRPORTS = re.compile(r"[A-Z]{4}(?:, ?[A-Z]{4})*")
ENTRY = re.compile(r"(ODD|EVEN) FL(?: for entering aircraft)?")
EXIT = re.compile(r"(ODD|EVEN) FL(?: for exiting aircraft)?")
BOTH = re.compile(r"(ODD|EVEN) FL for entering aircraft,? (ODD|EVEN) FL for exiting aircraft")

MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]


class ReadError(Exception):
    """The document holds something this reader does not know."""


def _clean(cell) -> str:
    return re.sub(r"\s+", " ", cell or "").strip()


def _degrees(d: str, m: str, s: str) -> float | None:
    if int(m) > 59 or int(s) > 59:
        return None
    return round(int(d) + int(m) / 60 + int(s) / 3600, 6)


def _place(text: str) -> tuple[float, float]:
    match = COORDINATES.fullmatch(text)
    lat, lon = (_degrees(*match.group(1, 2, 3)), _degrees(*match.group(4, 5, 6))) if match else (None, None)
    if lat is None or lon is None:
        raise ReadError(f"coordinates {text!r}")
    if not (LAT_RANGE[0] <= lat <= LAT_RANGE[1] and LON_RANGE[0] <= lon <= LON_RANGE[1]):
        raise ReadError(f"coordinates {text!r} are outside the region")
    return lat, lon


def _part(use: str, rest: str) -> dict:
    """What one FRA part says of entry and exit: {} for a use that is neither."""
    if use == "I" and not rest:
        return {}
    if use in ("A", "D", "AD") and AIRPORTS.fullmatch(rest):
        return {}
    if use in ("E", "X", "EX") and not rest:
        return {way: "ANY" for way, letter in (("entry", "E"), ("exit", "X")) if letter in use}
    if use == "E" and (m := ENTRY.fullmatch(rest)):
        return {"entry": m[1]}
    if use == "X" and (m := EXIT.fullmatch(rest)):
        return {"exit": m[1]}
    if use == "EX" and (m := BOTH.fullmatch(rest)):
        return {"entry": m[1], "exit": m[2]}
    raise ReadError(f"unknown remark 'FRA ({use}){': ' + rest if rest else ''}'")


def _levels(remarks: str) -> dict:
    levels = {"entry": None, "exit": None}
    at = 0
    while at < len(remarks):
        match = PART.match(remarks, at)
        if not match:
            raise ReadError(f"unknown remark {remarks[at:]!r}")
        for way, rule in _part(match[1], (match[2] or "").strip()).items():
            if levels[way] is not None:
                raise ReadError(f"{way} given twice in {remarks!r}")
            levels[way] = rule
        at = match.end()
        while at < len(remarks) and remarks[at] == " ":
            at += 1
    return levels


def _point(cells: list[str]) -> dict:
    if len(cells) != 4:
        raise ReadError(f"{len(cells)} cells, not 4")
    name, coordinates, routes, remarks = cells
    if not NAME.fullmatch(name):
        raise ReadError("the name is not 2 to 5 capital letters or digits, a letter first")
    lat, lon = _place(coordinates)
    return {"lat": lat, "lon": lon, "boundary": BOUNDARY.search(routes) is not None, **_levels(remarks)}


def points_of(rows: list[list[str]]) -> dict[str, dict]:
    """The points by name; ReadError at the first row that cannot be read."""
    points = {}
    for row in rows:
        cells = [_clean(cell) for cell in row]
        name = cells[0] if cells else ""
        try:
            point = _point(cells)
        except ReadError as error:
            raise ReadError(f"row {name!r}: {error}") from None
        if name in points:
            raise ReadError(f"row {name!r}: the name is there twice")
        points[name] = point
    return points


def newest_date(dates: list[str]) -> str:
    """The newest of the pages' dates ('26 NOV 26'), as YYYY-MM-DD."""
    found = []
    for text in dates:
        day, month, year = text.split()
        if month not in MONTHS:
            raise ReadError(f"date {text!r}")
        found.append(f"20{year}-{MONTHS.index(month) + 1:02d}-{int(day):02d}")
    if not found:
        raise ReadError("no page carries a date")
    return max(found)
