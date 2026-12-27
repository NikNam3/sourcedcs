"""An ACC's sectors out of the AIP's text (ENR 2.1, `pdftotext -layout`), as outlines that fill its FIRs exactly, and which
of them touch (docs/superpowers/specs/2026-12-23-ankara-sectors-design.md §4, §6). A sector has one outline and two or three
layers; a layer is a Position `S<number><L|M|U>`."""

import re
from dataclasses import dataclass, replace

import shapely
from shapely.geometry import Polygon
from shapely.ops import substring

import geo
from cut import longest_neighbour
from spec import Fir, SECTOR_ACC

LAYERS = {"LOWER": "L", "MIDDLE": "M", "UPPER": "U"}
LAYER_NAMES = {tag: name for name, tag in LAYERS.items()}
MIN_SHARED_NM = 5
NEAR_FIR_M = 6000  # how far the AIP's rounded end points may lie off the FIR's border
EMERGENCY = (121.5, 243.0)
_HEAD = re.compile(r"(?=Ankara ACC SECTOR \d+ (?:LOWER|MIDDLE|UPPER))")
_POINT = re.compile(r"(\d{6}(?:\.\d+)?)N-?\s*(\d{7}(?:\.\d+)?)E")
_LIMIT = re.compile(r"^\s*(FL\d{3}|UNL|SFC)\b", re.M)  # at the start of a line: remarks name levels too
_MHZ = re.compile(r"(?<![\d.])(\d{3}\.\d{1,3})(?!\d)")


@dataclass(frozen=True)
class Layer:
    points: tuple[tuple[float, float], ...]  # (lat, lon)
    floor: int | None  # flight level, None for the surface
    ceiling: int | None  # None for unlimited
    along_fir: bool  # the outline is closed along the FIR's border
    mhz: tuple[float, ...]


def position_of(number: int, tag: str) -> str:
    return f"{SECTOR_ACC.code}{number}{tag}"


def _degrees(text: str, whole: int) -> float:
    return int(text[:whole]) + int(text[whole:whole + 2]) / 60 + float(text[whole + 2:]) / 3600


def _level(text: str) -> int | None:
    return int(text[2:]) if text.startswith("FL") else None


def _frequencies(block: str) -> tuple[float, ...]:
    found = dict.fromkeys(float(x) for x in _MHZ.findall(block))
    return tuple(f for f in found if (118 <= f < 137 or 225 <= f < 400) and f not in EMERGENCY)


def read_sectors(text: str) -> dict[tuple[int, str], Layer]:
    sectors = {}
    for block in _HEAD.split(text.split("ENR 2.1.2")[0])[1:]:
        number, layer = re.match(r"Ankara ACC SECTOR (\d+) (\w+)", block).groups()
        ceiling, floor = _LIMIT.findall(block)[:2]
        points = tuple((_degrees(lat, 2), _degrees(lon, 3)) for lat, lon in _POINT.findall(block))
        sectors[int(number), LAYERS[layer]] = Layer(points, _level(floor), _level(ceiling), "along FIR BDRY" in block,
                                                    _frequencies(block))
    for number in {n for n, _ in sectors}:
        stack = [sectors[number, tag] for tag in LAYERS.values() if (number, tag) in sectors]
        meets = all(a.ceiling is not None and a.ceiling == b.floor for a, b in zip(stack, stack[1:]))
        if stack[0].floor is not None or stack[-1].ceiling is not None or not meets or len({s.points for s in stack}) > 1:
            raise ValueError(f"sector {number}: its layers do not stand on each other: {stack}")
    return sectors


def _closed(points: list, edge) -> Polygon:
    """Along the FIR's border the short way round."""
    if any(edge.distance(p) > NEAR_FIR_M for p in (points[0], points[-1])):
        raise ValueError("an outline that follows the FIR's border does not begin and end on it")
    s, e = edge.project(points[-1]), edge.project(points[0])
    lo, hi = min(s, e), max(s, e)
    inner = list(substring(edge, lo, hi).coords)
    outer = [*substring(edge, hi, edge.length).coords, *substring(edge, 0, lo).coords]
    ways = (inner if s < e else inner[::-1], outer if s > e else outer[::-1])
    return min((Polygon([(p.x, p.y) for p in points] + way).buffer(0) for way in ways), key=lambda g: g.length)


def outlines(sectors: dict, area) -> dict:
    """Each sector's outline by its number, closed along the border of `area`, the ACC's FIRs together."""
    edge = max(geo.parts(area), key=lambda p: p.area).exterior
    out = {}
    for (number, _), layer in sectors.items():
        if number not in out:
            points = [geo.to_plane(shapely.Point(lon, lat)) for lat, lon in layer.points]
            out[number] = _closed(points, edge) if layer.along_fir else Polygon([(p.x, p.y) for p in points]).buffer(0)
    return out


def split(area, shapes: dict) -> dict:
    """`area` shared out among the sectors without a gap or an overlap: what lies between two rounded borders goes to the
    sector it shares most border with."""
    pieces, taken = {}, shapely.Polygon()
    for number, shape in sorted(shapes.items()):
        pieces[number] = geo.polygonal((shape & area) - taken)
        taken = taken | pieces[number]
    rest = geo.parts(area - taken)
    while rest:
        homes = [(part, longest_neighbour(part, pieces, None)) for part in rest]
        if all(home is None for _, home in homes):
            raise ValueError("a part of the FIRs touches no sector")
        for part, home in homes:
            if home is not None:
                pieces[home] = geo.polygonal(pieces[home] | part)
        rest = [part for part, home in homes if home is None]
    return pieces


def bands_of(sectors: dict) -> dict[int, dict]:
    out = {}
    for (number, tag), layer in sectors.items():
        out.setdefault(number, {})[tag] = (layer.floor, layer.ceiling)
    return out


def _overlap(a: tuple, b: tuple) -> bool:
    top = 1000
    return max(a[0] or 0, b[0] or 0) < min(a[1] or top, b[1] or top)


def neighbours(shapes: dict, bands: dict, name=position_of) -> dict[str, list[str]]:
    """Per Position those it may be combined with: MIN_SHARED_NM of border and a common height, or the layer above or below.
    `name(number, tag)` is the Position."""
    touch = {(a, b) for a in shapes for b in shapes if a != b
             and shapes[a].boundary.intersection(shapes[b].boundary.buffer(1.0)).length >= MIN_SHARED_NM * geo.NM}

    def together(a, tag_a, b, tag_b):
        if a != b:
            return (a, b) in touch and _overlap(bands[a][tag_a], bands[b][tag_b])
        return tag_a != tag_b and (bands[a][tag_a][1] == bands[b][tag_b][0] or bands[a][tag_a][0] == bands[b][tag_b][1])

    every = [(n, tag) for n in sorted(bands) for tag in bands[n]]
    return {name(*x): [name(*y) for y in every if together(*x, *y)] for x in every}


def as_firs(sectors: dict, classes: tuple) -> list[Fir]:
    """One entry per layer, as spec.py has one per FIR: the layer's part of each class band."""
    out = []
    for (number, tag), layer in sorted(sectors.items()):
        bands = []
        for band in classes:
            floor = max(band.floor or (0, "FL"), (layer.floor or 0, "FL"))
            ceiling = min(band.ceiling, (layer.ceiling or 999, "FL"))
            if floor < ceiling:
                bands.append(replace(band, floor=floor if floor[0] else None, ceiling=ceiling))
        out.append(Fir(f"{SECTOR_ACC.code}-{number}{tag}", SECTOR_ACC.name, position_of(number, tag), SECTOR_ACC.facility,
                       classes=tuple(bands), outline=f"S{number}", unit=f"{SECTOR_ACC.name} SECTOR {number} {LAYER_NAMES[tag]}",
                       source=SECTOR_ACC.source))
    return out
