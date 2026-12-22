"""Simplifies the coverage to the SOT's point limit and turns each FIR's pieces into jurisdiction records."""

import shapely

import geo
from spec import EXCLUDES, FIRS, MAX_POINTS

INCIRLIK = (37.0, 35.43)  # where the cut-out areas of EXCLUDES are: only the part holding it excludes them


def _corners(polygon) -> int:
    return len(polygon.exterior.coords) - 1


def simplify(coverage: dict) -> tuple[dict, float, dict]:
    """The coverage simplified together (shared edges stay shared), with the smallest tolerance, doubling from 100 m,
    that brings every part to MAX_POINTS corners or fewer; and each piece's largest shift in metres."""
    codes = list(coverage)
    tolerance = 100.0
    while True:
        done = shapely.coverage_simplify([coverage[c] for c in codes], tolerance)
        result = dict(zip(codes, done))
        if all(_corners(p) <= MAX_POINTS for g in done for p in geo.parts(g)):
            break
        tolerance *= 2
    shift = {c: coverage[c].hausdorff_distance(result[c]) for c in codes}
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


def _faults(polygon_lonlat, band) -> list[str]:
    faults = []
    if band.airspace_class is None and band.vfr_service is None:
        faults.append("no class and no VFR service: the human sets one before the import")
    if not polygon_lonlat.is_valid:
        faults.append(f"outline not valid after rounding: {shapely.is_valid_reason(polygon_lonlat)}")
    if len(polygon_lonlat.interiors) > 0:
        faults.append("outline has a hole: the SOT takes one ring only")
    return faults


def records_of(simplified: dict, openaip: dict, theater: str) -> list[dict]:
    out = []
    for fir in FIRS:
        parts = sorted(geo.parts(simplified.get(fir.code, shapely.Polygon())), key=lambda p: -p.area)
        bands = fir.classes or (None,)
        for i, part in enumerate(parts):
            lonlat = geo.to_lonlat(part)
            rounded = shapely.Polygon([(lon, lat) for lat, lon in _points(part)])
            holds_incirlik = lonlat.contains(shapely.Point(INCIRLIK[1], INCIRLIK[0]))
            for band in bands:
                b = band if band is not None else _Unknown()
                code = f"{fir.code}-{_band_tag(b)}" + (f"-{i + 1}" if len(parts) > 1 else "")
                lowest = b.floor is None
                out.append({
                    "record": {
                        "airspaceId": code,
                        "theater": theater,
                        "kind": "JURISDICTION",
                        "name": f"{fir.name} {'ACC' if fir.openaip is None or 'FIR' in fir.openaip else 'ADVISORY'}, "
                                f"{_label(b)}" + (f", part {i + 1}" if len(parts) > 1 else ""),
                        "controllingPositionId": fir.position,
                        "ownerPositionIds": [fir.position],
                        "airspaceClass": b.airspace_class,
                        "vfrService": b.vfr_service,
                        "floor": _limit(b.floor),
                        "ceiling": _limit(b.ceiling),
                        "geometry": {"source": "POLYGON", "points": _points(part)},
                        "excludes": list(EXCLUDES.get(fir.code, ())) if lowest and holds_incirlik else [],
                        "sourceText": fir.source + (f". {fir.note}" if fir.note else ""),
                    },
                    "fir": fir.code,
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
