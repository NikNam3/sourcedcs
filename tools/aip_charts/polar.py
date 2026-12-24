"""The plane a radar chart is drawn on: NM round its centre, x east and y true north. Distance and bearing from the centre are true."""

import math

EARTH_NM = 3440.065


def from_radial(nm: float, radial: float, variation: float) -> tuple[float, float]:
    """`radial` is magnetic, by the chart's own variation (east is positive)."""
    true = math.radians(radial + variation)
    return nm * math.sin(true), nm * math.cos(true)


def to_latlon(point, centre) -> tuple[float, float]:
    x, y = point
    lat0, lon0 = map(math.radians, centre)
    far, true = math.hypot(x, y) / EARTH_NM, math.atan2(x, y)
    lat = math.asin(math.sin(lat0) * math.cos(far) + math.cos(lat0) * math.sin(far) * math.cos(true))
    lon = lon0 + math.atan2(math.sin(true) * math.sin(far) * math.cos(lat0), math.cos(far) - math.sin(lat0) * math.sin(lat))
    return math.degrees(lat), math.degrees(lon)


def from_latlon(lat: float, lon: float, centre) -> tuple[float, float]:
    lat0, lon0 = map(math.radians, centre)
    lat, east = math.radians(lat), math.radians(lon) - lon0
    far = math.acos(min(1.0, math.sin(lat0) * math.sin(lat) + math.cos(lat0) * math.cos(lat) * math.cos(east)))
    true = math.atan2(math.sin(east) * math.cos(lat), math.cos(lat0) * math.sin(lat) - math.sin(lat0) * math.cos(lat) * math.cos(east))
    return far * EARTH_NM * math.sin(true), far * EARTH_NM * math.cos(true)


def spans(ring, y: float) -> list[tuple[float, float]]:
    """From where to where, along the line at height `y`, the ring's inside lies. A ring closes itself."""
    at = []
    for (ax, ay), (bx, by) in zip(ring, ring[1:]):
        if (ay > y) != (by > y):
            at.append(ax + (bx - ax) * (y - ay) / (by - ay))
    at.sort()
    return list(zip(at[::2], at[1::2]))


def is_inside(point, ring) -> bool:
    return any(a < point[0] < b for a, b in spans(ring, point[1]))
