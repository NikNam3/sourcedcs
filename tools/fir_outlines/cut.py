"""Cuts the region of the FIRs (spec.py) into them, each in full: every point belongs to one FIR or to nobody, and neighbours share
exactly the same edge, so the SOT's no-overlap rule holds and nothing falls between two FIRs.
"""

import shapely
from shapely.ops import unary_union

import geo
from spec import (BEIRUT_ARC_CENTRE, BEIRUT_ARC_NM, DAMASCUS_SEA_NM, DAMASCUS_SEA_SOUTH_LAT, FIRS, GAP_NM,
                  GAZA_EGYPT_COAST, LEBANON_ISRAEL_COAST_LAT, LEVANT_SEA_LON, LEVANT_SEA_NORTH_LAT, NICOSIA_SOUTH_EAST,
                  SLIVER_KM2, DETACHED_KM2)

NOBODY = "-"
SEA_ORDER = ("damascus-12nm", "beirut-arc", "south-of-lebanon", "rest-east")


def _sea_shape(kind: str, countries: dict):
    if kind == "damascus-12nm":
        return countries["Syria"].buffer(DAMASCUS_SEA_NM * geo.NM) & geo.lonlat_box(lat_min=DAMASCUS_SEA_SOUTH_LAT)
    if kind == "beirut-arc":
        lat, lon = BEIRUT_ARC_CENTRE
        band = geo.lonlat_box(lat_min=LEBANON_ISRAEL_COAST_LAT, lat_max=DAMASCUS_SEA_SOUTH_LAT)
        return geo.circle(lat, lon, BEIRUT_ARC_NM) & band
    if kind == "south-of-lebanon":
        north, east = LEBANON_ISRAEL_COAST_LAT, LEVANT_SEA_LON[1]
        return geo.lonlat_polygon([GAZA_EGYPT_COAST, NICOSIA_SOUTH_EAST, (north, NICOSIA_SOUTH_EAST[1]), (north, east),
                                   (GAZA_EGYPT_COAST[0], east)])
    if kind == "rest-east":
        return geo.lonlat_box(LEVANT_SEA_LON[0], LEBANON_ISRAEL_COAST_LAT, LEVANT_SEA_LON[1], LEVANT_SEA_NORTH_LAT)
    raise ValueError(f"no sea rule {kind}")


def _base(fir, openaip: dict, countries: dict):
    """A FIR's outline before the sea rules: openAIP's, or its countries' land."""
    if fir.openaip is not None:
        return openaip[fir.openaip]["shape"]
    return unary_union([countries[c] for c in fir.countries]) if fir.countries else shapely.Polygon()


def region_of(openaip: dict, countries: dict):
    """All the FIRs' air together, in full, with the narrow gaps between two of them filled (a notch in
    one FIR's outer border is its foreign neighbour's). Nothing is cut at the
    DCS map's edge: simulated flights cross these FIRs far outside it."""
    land = unary_union(list(countries.values()))
    seas = [_sea_shape(kind, countries) - land for kind in SEA_ORDER]
    bases = [b for b in (_base(fir, openaip, countries) for fir in FIRS) if not b.is_empty]
    everything = unary_union(bases + seas)
    closed = everything.buffer(GAP_NM * geo.NM).buffer(-GAP_NM * geo.NM)
    gaps = [g for g in geo.parts(closed - everything) if sum(b.distance(g) < 1 for b in bases) >= 2]
    return geo.polygonal(unary_union([everything, *gaps]))


def first_cut(region, openaip: dict, countries: dict) -> tuple[dict, list[str]]:
    """Each FIR's piece, in priority order: openAIP and land outlines first, then the sea rules. Notes say what moved."""
    notes = []
    land = unary_union(list(countries.values())) & region
    taken = shapely.Polygon()
    pieces = {}
    for fir in FIRS:
        base = _base(fir, openaip, countries)
        piece = geo.polygonal((base & region) - taken)
        lost = geo.km2((base & region) & taken)
        if lost >= 1:
            notes.append(f"{fir.code}: {lost:,.0f} km² of its outline already belong to a FIR before it in the order")
        pieces[fir.code] = piece
        taken = taken | piece
    sea_free = region - land
    for kind in SEA_ORDER:
        fir = next(f for f in FIRS if f.sea == kind)
        add = geo.polygonal((_sea_shape(kind, countries) & sea_free) - taken)
        notes.append(f"{fir.code}: {geo.km2(add):,.0f} km² of sea by its rule {kind}")
        pieces[fir.code] = geo.polygonal(pieces[fir.code] | add)
        taken = taken | add
    pieces[NOBODY] = geo.polygonal(region - taken)
    return pieces, notes


def _longest_neighbour(part, pieces: dict, other_than: str):
    best, length = None, 0.0
    for code, piece in pieces.items():
        if code in (other_than, NOBODY) or piece.is_empty:
            continue
        shared = part.boundary.intersection(piece.boundary.buffer(1.0)).length
        if shared > length:
            best, length = code, shared
    return best


def give_away_slivers(pieces: dict) -> list[str]:
    """Nobody's bits under SLIVER_KM2, and a FIR's cut-off parts under DETACHED_KM2, go to the neighbour they share
    most edge with."""
    notes, crumbs = [], 0.0
    moved = True
    while moved:
        moved = False
        for code in list(pieces):
            parts = geo.parts(pieces[code])
            if code != NOBODY and len(parts) <= 1:
                continue
            biggest = max(parts, key=lambda p: p.area, default=None)
            for part in parts:
                limit = SLIVER_KM2 if code == NOBODY else DETACHED_KM2
                if geo.km2(part) >= limit or (code != NOBODY and part is biggest):
                    continue
                to = _longest_neighbour(part, pieces, code)
                if to is None:
                    continue
                pieces[code] = geo.polygonal(pieces[code] - part)
                pieces[to] = geo.polygonal(pieces[to] | part)
                if geo.km2(part) < 1:
                    crumbs += geo.km2(part)
                else:
                    notes.append(f"{geo.km2(part):,.0f} km² from {'nobody' if code == NOBODY else code} to {to}")
                moved = True
    notes.append(f"{crumbs:,.1f} km² in bits under 1 km² each, given to a neighbour the same way")
    return notes


def as_coverage(pieces: dict) -> dict:
    """The same pieces with every shared edge carrying the same corners (a GEOS coverage): needed to simplify the
    edges of two neighbours the same way. Faces of the overlay of all boundaries, each given to the piece it lies in."""
    codes = [c for c in pieces if not pieces[c].is_empty]
    lines = shapely.union_all([pieces[c].boundary for c in codes])
    faces = list(shapely.get_parts(shapely.polygonize(shapely.get_parts(lines))))
    owned = {c: [] for c in codes}
    for face in faces:
        point = face.representative_point()
        owner = next((c for c in codes if pieces[c].contains(point)), None)
        if owner is None:
            owner = min(codes, key=lambda c: pieces[c].distance(point))
        owned[owner].append(face)
    return {c: shapely.coverage_union_all(owned[c]) for c in codes if owned[c]}
