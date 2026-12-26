"""A squadron field's control zone and approach airspace out of the AIP's text (`pdftotext -layout`): the zone from its AD 2.17,
the approach's MTMA from ENR 2.1.3. The approach's floor is lowered from the published one to the surface, as Incirlik's is
(H143), and the zone is cut out of it. Not a number of it stands here: the repo is public (docs/adr/0193 §6)."""

import re
from dataclasses import dataclass

import geo
from sectors import _POINT, _degrees

_RADIUS = re.compile(r"[Rr]adius\s+([\d.]+)\s*NM")
_TOP_FT = re.compile(r"(\d{4,5})\s*FT\s*AMSL\s*/\s*SFC")
_TOP_FL = re.compile(r"^\s*FL(\d{3})\b", re.M)


@dataclass(frozen=True)
class OwnField:
    icao: str
    name: str  # its Facility, and the start of its area codes
    mtma: str  # its heading in ENR 2.1.3
    around: str  # the Facility whose lowest areas leave both out
    zone_owners: tuple[str, ...]  # the first controls
    approach_owner: str


@dataclass(frozen=True)
class OwnArea:
    code: str
    facility: str
    around: str
    shape: object  # on geo.py's plane
    record: dict


OWN_FIELDS = (OwnField("LTAN", "KONYA", "Konya MTMA", "ANKARA", ("KY_LC", "KY_GC"), "KY_AP"),)


def _points(text: str) -> list[list[float]]:
    return [[round(_degrees(lat, 2), 6), round(_degrees(lon, 3), 6)] for lat, lon in _POINT.findall(text)]


def _record(code, theater, name, owners, ceiling, geometry, excludes, source, airspace_class, vfr_service) -> dict:
    return {"airspaceId": code, "theater": theater, "kind": "JURISDICTION", "name": name, "controllingPositionId": owners[0],
            "ownerPositionIds": list(owners), "airspaceClass": airspace_class, "vfrService": vfr_service, "floor": None,
            "ceiling": ceiling, "geometry": geometry, "excludes": excludes, "sourceText": source}


def _zone(field: OwnField, aerodrome: str, theater: str) -> OwnArea:
    text = aerodrome[aerodrome.index("AD 2.17"):aerodrome.index("AD 2.18")]
    points, radius, top = _points(text), _RADIUS.search(text), _TOP_FT.search(text)
    if len(points) != 1 or not radius or not top:
        raise ValueError(f"{field.icao} AD 2.17: not one circle from the surface")
    (lat, lon), nm = points[0], float(radius[1])
    code = f"{field.name}-CTR"
    return OwnArea(code, field.name, field.around, geo.circle(lat, lon, nm), _record(
        code, theater, f"{field.icao} CTR (control zone)", field.zone_owners, {"value": int(top[1]), "unit": "MSL"},
        {"source": "CIRCLE", "centre": {"lat": lat, "lon": lon}, "radiusNm": nm, "cut": None}, [],
        f"AIP Türkiye {field.icao} AD 2.17. Class D as Incirlik's (H166)", "D", None))


def _approach(field: OwnField, enr: str, theater: str, zone: str) -> OwnArea:
    text = enr[enr.index(field.mtma) + len(field.mtma):]
    text = text[:text.index(" MTMA")]
    points, top = _points(text), _TOP_FL.search(text)
    if len(points) < 3 or not top or _RADIUS.search(text.split("FL")[0]):
        raise ValueError(f"{field.mtma}: not a polygon with a top")
    code = f"{field.name}-MTMA"
    return OwnArea(code, field.name, field.around, geo.lonlat_polygon(points), _record(
        code, theater, f"{field.mtma} (approach)", (field.approach_owner,), {"value": int(top[1]), "unit": "FL"},
        {"source": "POLYGON", "points": points}, [zone],
        "AIP Türkiye ENR 2.1.3. Floor lowered to the surface and the control zone cut out, as Incirlik's (H143, H144); "
        "VFR service as Incirlik's (H166)", None, "IFR_SEPARATED"))


def read_own_areas(enr: str, aerodromes: dict[str, str], theater: str) -> tuple[OwnArea, ...]:
    """`aerodromes`: the AD 2 text by ICAO, one for every OWN_FIELDS."""
    out = []
    for field in OWN_FIELDS:
        zone = _zone(field, aerodromes[field.icao], theater)
        out += [zone, _approach(field, enr, theater, zone.code)]
    return tuple(out)
