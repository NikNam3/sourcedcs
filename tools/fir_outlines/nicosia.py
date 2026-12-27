"""Nicosia's real sectors and FACSFAC (docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md §4; docs/adr/0222). The lines come
from VATGlasses' file of the Nicosia FIR (`lc.json`), read where it lies: it is CC BY-NC-SA 4.0 and this repo is MIT, so neither it
nor a number of it is in the repo.

FACSFAC has the sector East Low, surface to FL305, with Ercan's part of it. Larnaca approach's air inside it is left out below FL205:
nobody's below FL195, as all of Nicosia's, and West Low's above, the first Center sector to work Larnaca. Above FL305 the sector East keeps what
is Nicosia's, and Ercan what is Ercan's (H308)."""

import json
from dataclasses import dataclass

import shapely
from shapely.geometry import Polygon

import geo
from sectors import _degrees, neighbours, split
from spec import FL, MAX_POINTS, Band, Fir

FIR, ERCAN = "LCCC", "ERCAN"
SOURCE = "Sector lines VATGlasses (VATSIM), CC BY-NC-SA 4.0, fitted to the FIR's outline; the Cyprus AIP is not checked"
# The pieces the two FIRs are cut into; every area below is one or two of them. LARNACA: Larnaca approach's air in the sector East.
WEST, SOUTH_1, SOUTH_2, EAST, LARNACA, ERCAN_EAST = "N-W", "N-S1", "N-S2", "N-E", "N-LCA", "ERCAN-E"
_SHAPES = {WEST: "West", SOUTH_1: "South 1", SOUTH_2: "South 2", EAST: "East"}  # the file's names
_LOW_EAST = "East Low"  # its lowest layer leaves Larnaca out


@dataclass(frozen=True)
class Sector:
    position: str
    facility: str
    name: str
    letter: str
    floor: int  # flight level, 0 the surface; with `ceiling` the heights it is combined at
    ceiling: int
    pieces: tuple[str, ...]


FACSFAC = Sector("FACSFAC", "FACSFAC", "FACSFAC", "F", 0, 305, (EAST, ERCAN_EAST, LARNACA))
NICOSIA = (
    Sector("LCCCWL", "NICOSIA", "NICOSIA ACC WEST LOW", "WL", 195, 325, (WEST,)),
    Sector("LCCCW", "NICOSIA", "NICOSIA ACC WEST", "W", 325, 660, (WEST,)),
    Sector("LCCCS1", "NICOSIA", "NICOSIA ACC SOUTH 1", "S1", 195, 660, (SOUTH_1,)),
    Sector("LCCCS2", "NICOSIA", "NICOSIA ACC SOUTH 2", "S2", 195, 660, (SOUTH_2,)),
    Sector("LCCCE", "NICOSIA", "NICOSIA ACC EAST", "E", 305, 660, (EAST, LARNACA)),
)
RADAR_SITES = {
    "NICOSIA": ("LCCC-1", "NICOSIA WEST", 34.95, 32.85, 1600),  # as today
    "FACSFAC": ("FACSFAC-1", "KANTARA", 35.38, 33.882, 653),  # local: the ridge sees all of FACSFAC's airspace from 5,000 ft up
}


def _outline(corners: list) -> Polygon:
    points = [(_degrees(lon, 3), _degrees(lat, 2)) for lat, lon in corners]
    return geo.outline_to_plane(Polygon(points)).buffer(0)


def read_lines(path: str) -> dict:
    """The outline of each of _SHAPES at its highest layer, and `_LOW_EAST` at its lowest."""
    with open(path) as f:
        entries = [e for e in json.load(f)["airspace"] if e["group"] == FIR]

    def layer(name, pick):
        layers = [s for e in entries if e["id"] == name for s in e["sectors"]]
        if not layers:
            raise ValueError(f"{path}: no sector {name}")
        return _outline(pick(layers, key=lambda s: s["min"])["points"])

    return {**{piece: layer(name, max) for piece, name in _SHAPES.items()}, _LOW_EAST: layer(_LOW_EAST, min)}


def cut(pieces: dict, lines: dict) -> list[str]:
    """The Nicosia FIR and Ercan's east give way to the pieces, in place; notes say how well the lines fill them."""
    nicosia, ercan = pieces.pop(FIR), pieces[ERCAN]
    area = geo.polygonal(nicosia | ercan)
    shapes = {piece: lines[piece] for piece in _SHAPES}
    gap = max((geo.km2(p) for p in geo.parts(area - shapely.union_all(list(shapes.values())))), default=0)
    parts = split(area, shapes)
    larnaca = lines[EAST] - lines[_LOW_EAST]
    for piece in (WEST, SOUTH_1, SOUTH_2):
        pieces[piece] = geo.polygonal(parts[piece] & nicosia)
    east = geo.polygonal(parts[EAST] & nicosia)
    pieces[LARNACA] = geo.polygonal(east & larnaca)
    pieces[EAST] = geo.polygonal(east - larnaca)
    pieces[ERCAN_EAST] = geo.polygonal(parts[EAST] & ercan)
    pieces[ERCAN] = geo.polygonal(ercan - parts[EAST])
    return [f"Nicosia's sectors: largest gap {gap:,.0f} km²"]


def _joined(simplified: dict, names: tuple[str, ...], code: str):
    shape = geo.polygonal(shapely.union_all([simplified[n] for n in names]))
    if len(geo.parts(shape)) != 1 or len(geo.parts(shape)[0].exterior.coords) - 1 > MAX_POINTS:
        raise ValueError(f"{code}: not one outline of at most {MAX_POINTS} points")
    return shape


def areas(simplified: dict) -> tuple[list[Fir], dict]:
    """The areas as spec.py's entries, and the outline each names. The code's end is records.py's, the class."""
    c = lambda floor, ceiling: (Band((floor, FL), (ceiling, FL), "C"),)  # noqa: E731  Nicosia CTA is Class C from FL195
    stack = [
        ("FACSFAC-LOW", FACSFAC, (EAST, ERCAN_EAST), c(195, 205)),
        ("FACSFAC", FACSFAC, (EAST, ERCAN_EAST), (Band(None, (195, FL), "E"),)),
        ("FACSFAC", FACSFAC, FACSFAC.pieces, c(205, 305)),
    ]
    low, *rest = NICOSIA
    stack += [("LCCC-WL-LOW", low, (WEST, LARNACA), c(195, 205)), ("LCCC-WL", low, low.pieces, c(205, low.ceiling))]
    stack += [(f"LCCC-{s.letter}", s, s.pieces, c(s.floor, s.ceiling)) for s in rest]
    firs, shapes = [], {}
    for code, sector, names, bands in stack:
        outline = "+".join(names)
        shapes[outline] = _joined(simplified, names, code)
        firs.append(Fir(code, sector.name, sector.position, sector.facility, classes=bands, outline=outline, unit=sector.name, source=SOURCE,
                        note="Class E below FL195 as Ankara's (H308)" if bands[0].airspace_class == "E" else ""))
    shapes[ERCAN_EAST] = _joined(simplified, (ERCAN_EAST,), ERCAN_EAST)
    firs.append(Fir("ERCAN-E", "ERCAN", "ERC", "ERCAN", classes=(Band((305, FL), None, None, "ADVISORY"),), outline=ERCAN_EAST,
                    unit="ERCAN ADVISORY EAST", source="openAIP ERCAN ADVISORY AIRSPACE; below FL305 FACSFAC's"))
    return firs, shapes


def combines(simplified: dict) -> dict[str, list[str]]:
    """Which of Nicosia's sectors may be held together: neighbours()'s rule, or one on the other."""
    outlines = {s.letter: shapely.union_all([simplified[n] for n in s.pieces]) for s in NICOSIA}
    bands = {s.letter: {"": (s.floor, s.ceiling)} for s in NICOSIA}
    out = {p: set(to) for p, to in neighbours(outlines, bands, lambda letter, _: f"{FIR}{letter}").items()}
    for a in NICOSIA:
        for b in NICOSIA:
            if a.ceiling == b.floor and (outlines[a.letter] & outlines[b.letter]).area > 0:
                out[a.position].add(b.position)
                out[b.position].add(a.position)
    return {p: sorted(to) for p, to in out.items()}
