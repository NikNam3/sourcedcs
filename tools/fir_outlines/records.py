"""Simplifies the coverage to the SOT's point limit and turns each FIR's pieces into jurisdiction records."""

import shapely

import geo
from spec import EXCLUDES, MAX_POINTS

START_M = 500.0


def _corners(polygon) -> int:
    return len(polygon.exterior.coords) - 1


def _arcs(coverage: dict) -> list:
    """The coverage's borders as lines, each between two places where three pieces (or two and the outside) meet, with
    the pieces on its sides."""
    lines = shapely.union_all([g.boundary for g in coverage.values()])
    merged = shapely.get_parts(shapely.line_merge(lines))
    out = []
    for line in merged:
        middle = line.interpolate(0.5, normalized=True)
        out.append((line, [c for c, g in coverage.items() if g.distance(middle) < 1]))
    return out


def simplify(coverage: dict) -> tuple[dict, dict, dict]:
    """The coverage with every border simplified once, so neighbours keep sharing it. A border takes the larger tolerance of
    its two pieces; a piece starts at START_M and goes up by a fifth until it has MAX_POINTS corners or fewer: a FIR with a
    detailed border far away does not coarsen the others. Also each piece's tolerance and its largest shift, in metres."""
    arcs = _arcs(coverage)
    tolerance = {c: START_M for c in coverage}
    while True:
        lines = [line.simplify(max(tolerance[c] for c in sides)) for line, sides in arcs]
        faces = list(shapely.get_parts(shapely.polygonize(lines)))
        owned = {c: [] for c in coverage}
        for face in faces:
            owned[max(coverage, key=lambda c: coverage[c].intersection(face).area)].append(face)
        result = {c: geo.polygonal(shapely.union_all(owned[c])) for c in coverage}
        crowded = [c for c, g in result.items() if any(_corners(p) > MAX_POINTS for p in geo.parts(g))]
        if not crowded:
            break
        for c in crowded:
            tolerance[c] *= 1.2
    wrong = [c for c, g in result.items() if len(geo.parts(g)) != len(geo.parts(coverage[c]))]
    if wrong or not shapely.union_all(lines).equals(shapely.union_all([g.boundary for g in result.values()])):
        raise ValueError(f"simplified borders cross each other: {wrong}")
    shift = {c: coverage[c].hausdorff_distance(result[c]) for c in coverage}
    return result, tolerance, shift


def _limit(limit):
    return None if limit is None else {"value": limit[0], "unit": limit[1]}


def _points(polygon_in_plane) -> list:
    ring = list(geo.to_lonlat(polygon_in_plane).exterior.coords)[:-1]
    return [[round(lat, 6), round(lon, 6)] for lon, lat in ring]


def _band_tag(band) -> str:
    return band.airspace_class or (band.vfr_service[:3] if band.vfr_service else "X")


def _label(band) -> str:
    return f"Class {band.airspace_class}" if band.airspace_class else (band.vfr_service or "class not known")


def _unit(fir) -> str:
    return f"{fir.name} {'ACC' if fir.openaip is None or 'FIR' in fir.openaip else 'ADVISORY'}"


def _faults(polygon_lonlat, band) -> list[str]:
    faults = []
    if band.airspace_class is None and band.vfr_service is None:
        faults.append("no class and no VFR service: the human sets one before the import")
    if not polygon_lonlat.is_valid:
        faults.append(f"outline not valid after rounding: {shapely.is_valid_reason(polygon_lonlat)}")
    if len(polygon_lonlat.interiors) > 0:
        faults.append("outline has a hole: the SOT takes one ring only")
    return faults


def records_of(firs, simplified: dict, openaip: dict, theater: str, own: tuple = ()) -> list[dict]:
    """`own`: own_areas.py's areas inside a Center's lowest band, cut out of it beside spec.py's EXCLUDES."""
    out = []
    for fir in firs:
        parts = sorted(geo.parts(simplified.get(fir.shape, shapely.Polygon())), key=lambda p: -p.area)
        bands = fir.classes or (None,)
        for i, part in enumerate(parts):
            rounded = shapely.Polygon([(lon, lat) for lat, lon in _points(part)])
            excludes = [code for code, *circle in EXCLUDES.get(fir.facility, ()) if part.intersects(geo.circle(*circle))]
            excludes += [a.code for a in own if a.around == fir.facility and part.intersects(a.shape)]
            for band in bands:
                b = band if band is not None else _Unknown()
                code = f"{fir.code}-{_band_tag(b)}" + (f"-{i + 1}" if len(parts) > 1 else "")
                lowest = b.floor is None
                out.append({
                    "record": {
                        "airspaceId": code,
                        "theater": theater,
                        "kind": "JURISDICTION",
                        "name": f"{fir.unit or _unit(fir)}, "
                                f"{_label(b)}" + (f", part {i + 1}" if len(parts) > 1 else ""),
                        "controllingPositionId": fir.position,
                        "ownerPositionIds": [fir.position],
                        "airspaceClass": b.airspace_class,
                        "vfrService": b.vfr_service,
                        "floor": _limit(b.floor),
                        "ceiling": _limit(b.ceiling),
                        "geometry": {"source": "POLYGON", "points": _points(part)},
                        "excludes": excludes if lowest else [],
                        "sourceText": fir.source + (f". {fir.note}" if fir.note else ""),
                    },
                    "fir": fir.shape,
                    "facility": fir.facility,
                    "openaipId": openaip[fir.openaip]["id"] if fir.openaip else None,
                    "km2": round(geo.km2(part)),
                    "faults": _faults(rounded, b),
                })
    return out


class _Unknown:
    floor = None
    ceiling = None
    airspace_class = None
    vfr_service = None
