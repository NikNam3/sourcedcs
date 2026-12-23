"""The text of AIP Türkiye (pdftotext -layout) to shapes (docs/adr/0202). Pure: text in, shapes out.

A shape is read when its whole outline is printed: a list of points, a circle, or a circle cut by a line between two printed
points. One that follows something not printed (an FIR boundary, a coast) goes on the list of what was left out, with the
reason: never a guess. Points are (lat, lon).
"""

import math
import re

POINT = re.compile(r"(\d{2})(\d{2})(\d{2}(?:\.\d+)?) ?N\s*-?\s*(\d{3})(\d{2})(\d{2}(?:\.\d+)?)E")
FOLLOWS = re.compile(r"\bFIR\b|FIR’|[Jj]oined|[Bb]oundar|hudu[dt]")
RADIUS = re.compile(r"[Rr]adius:?\s*(?:of )?([\d.]+) ?(NM|M)\b")
LEVEL = r"(FL ?\d+|\d+ ?FT(?: AMSL)?|UNL)"
CELL = r"(?:^|\s{{3,}}){}(?=\s{{3,}}|$)"
UPPER = re.compile(CELL.format(LEVEL), re.MULTILINE)
LOWER = re.compile(CELL.format(r"(FL ?\d+|\d+ ?FT(?: AMSL| AGL)?|SFC|GND|MSL)"), re.MULTILINE)
CIRCLE_POINTS = 72
NM_M = 1852


class LeftOut(Exception):
    """The outline is not all there; the message says why."""


def points_in(text: str) -> list[tuple[float, float]]:
    def degrees(d, m, s):
        return round(int(d) + int(m) / 60 + float(s) / 3600, 5)

    return [(degrees(*m[:3]), degrees(*m[3:])) for m in POINT.findall(text)]


def circle(centre, nm: float, count=CIRCLE_POINTS):
    lat, lon = centre
    turns = [2 * math.pi * k / count for k in range(count)]
    return [(round(lat + nm / 60 * math.cos(t), 5), round(lon + nm / 60 * math.sin(t) / math.cos(math.radians(lat)), 5)) for t in turns]


def cut(ring, centre, a, b):
    """The part of the ring on the centre's side of the line from a to b."""
    def side(p):
        return (b[1] - a[1]) * (p[0] - a[0]) - (b[0] - a[0]) * (p[1] - a[1])

    home, out = side(centre), []
    for i, p in enumerate(ring):
        q = ring[(i + 1) % len(ring)]
        at_p, at_q = side(p) * home, side(q) * home
        if at_p >= 0:
            out.append(p)
        if at_p * at_q < 0:
            t = at_p / (at_p - at_q)
            out.append((round(p[0] + (q[0] - p[0]) * t, 5), round(p[1] + (q[1] - p[1]) * t, 5)))
    return out


def _once(points):
    """The points without a repeated list (the Turkish text and the English one) and without a closing point."""
    half = len(points) // 2
    if half >= 3 and points[:half] == points[half:]:
        points = points[:half]
    return points[:-1] if len(points) > 3 and points[0] == points[-1] else points


def outline(text: str):
    points, radius = _once(points_in(text)), RADIUS.search(text)
    if radius is None:
        if FOLLOWS.search(text):
            raise LeftOut("follows a boundary that is not printed")
        if len(points) < 3:
            raise LeftOut(f"{len(points)} points")
        return points
    nm = float(radius[1]) / (NM_M if radius[2] == "M" else 1)
    distinct = list(dict.fromkeys(points))
    if len(distinct) == 1:
        return circle(distinct[0], nm)
    if len(distinct) == 3 and not re.search(r"FIR", text):
        return cut(circle(distinct[0], nm), *distinct)
    raise LeftOut(f"a circle joined to {len(distinct) - 1} points")


def limits(text: str) -> tuple[str, str]:
    """(lower, upper) as printed, without the spaces: the first two limits that stand alone in their column."""
    if re.search(r"\* (?:FL ?\d|\d+ ?FT|UNL)", text):
        raise LeftOut("two sets of limits")
    upper = UPPER.search(text)
    lower = upper and LOWER.search(text, upper.end())
    if not lower:
        raise LeftOut("no limits")
    return tuple(re.sub(r"\s+|AMSL", "", m[1]) for m in (lower, upper))


def limit_record(printed: str):
    """A printed limit as the SOT writes one; None is the surface or no limit."""
    if printed in ("SFC", "GND", "MSL", "UNL"):
        return None
    if printed.startswith("FL"):
        return {"value": int(printed[2:]), "unit": "FL"}
    feet = re.fullmatch(r"(\d+)FT(AGL)?", printed)
    if feet is None:
        raise LeftOut(f"limit {printed!r}")
    return {"value": int(feet[1]), "unit": "AGL" if feet[2] else "MSL"}


def split_entries(text: str, start: re.Pattern) -> list[tuple[re.Match, str]]:
    """Each entry from its first line to the next one's."""
    marks = list(start.finditer(text))
    return [(m, text[m.start():(marks[i + 1].start() if i + 1 < len(marks) else len(text))]) for i, m in enumerate(marks)]


AIRWAY = re.compile(r" {0,8}([A-Z]{1,2}\d{1,3})(?: \(RNAV ?\d?.*?\))?\s*$")


def airways(text: str) -> dict[str, list[tuple[float, float]]]:
    """Designator to its points in the printed order."""
    ways: dict[str, list] = {}
    current = None
    for line in text.split("\n"):
        if head := AIRWAY.match(line):
            current = ways.setdefault(head[1], [])
        elif current is not None:
            for point in points_in(line)[:1]:
                if not current or current[-1] != point:
                    current.append(point)
    return ways


NAVAID = re.compile(r"(?:D?VOR/DME|VORTAC|TACAN|NDB|D?VOR|DME)\b")


def navaids(text: str) -> tuple[list[tuple[str, str, tuple[float, float]]], list[str]]:
    """(ident, type, place) per station, and the lines that name one but give no ident or place near them."""
    lines, found, left = text.split("\n"), [], []

    def near(i, pattern, order=(0, -1, -2, 1)):
        return next((m[0] for d in order if 0 <= i + d < len(lines) and (m := re.search(pattern, lines[i + d]))), None)

    for i, line in enumerate(lines):
        kind = NAVAID.match(line)
        if not kind:
            continue
        ident = re.search(r"^ {12,30}([A-Z]{2,3})\b", "\n".join(lines[max(0, i - 3):i + 2]), re.MULTILINE)
        lat, lon = near(i, r"\b\d{6}(?:\.\d+)?N"), near(i, r"\b\d{7}(?:\.\d+)?E")
        if ident and lat and lon:
            found.append((ident[1], kind[0].removeprefix("D") if kind[0].startswith("DVOR") else kind[0], points_in(f"{lat} {lon}")[0]))
        else:
            left.append(" ".join(line.split())[:60])
    return found, left
