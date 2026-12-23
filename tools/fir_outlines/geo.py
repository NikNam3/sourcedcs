"""The plane the outlines are cut in.

All cutting happens in metres on an azimuthal equidistant plane centred on the Syria map (35N 36E). The sea rules' buffers
lie near its centre and are true there; toward Athens' far edge, 1,500 km out, areas are about 1 % too large. Lat/lon only at
the ends.
"""

import numpy as np
import shapely
from pyproj import CRS, Transformer
from shapely.geometry import Polygon, box

NM = 1852.0

_LONLAT = "EPSG:4326"
_PLANE = CRS.from_proj4("+proj=aeqd +lat_0=35 +lon_0=36 +ellps=WGS84 +units=m")
_to_plane = Transformer.from_crs(_LONLAT, _PLANE, always_xy=True)
_to_lonlat = Transformer.from_crs(_PLANE, _LONLAT, always_xy=True)

# The Syria theater's SOT record (theaters.all): its Transverse Mercator constants and terrainExtent, DCS x north, z east.
_SYRIA_TM = CRS.from_proj4("+proj=tmerc +lat_0=0 +lon_0=39 +k_0=0.9996 +x_0=282801 +y_0=-3879866 +ellps=WGS84 +units=m")
_SYRIA_EXTENT = {"xMin": -320000, "xMax": 300000, "zMin": -579986, "zMax": 579998}


def _through(transformer):
    def move(xy):
        x, y = transformer.transform(xy[:, 0], xy[:, 1])
        return np.column_stack([x, y])

    return move


def to_plane(geometry):
    return shapely.transform(geometry, _through(_to_plane))


def outline_to_plane(geometry):
    """A FIR's outline: its long straight edges are lines in lat/lon, so they are followed every 0.05° onto the plane."""
    return to_plane(geometry.segmentize(0.05))


def to_lonlat(geometry):
    return shapely.transform(geometry, _through(_to_lonlat))


def km2(geometry_in_plane) -> float:
    return geometry_in_plane.area / 1e6


def syria_map():
    """The DCS map rectangle on the plane, its edges followed every 10 km (they are curves in lat/lon): for the
    review map only, no outline ends there."""
    e = _SYRIA_EXTENT
    tm = Transformer.from_crs(_SYRIA_TM, _LONLAT, always_xy=True)
    rectangle = box(e["zMin"], e["xMin"], e["zMax"], e["xMax"]).segmentize(10_000)
    return to_plane(shapely.transform(rectangle, _through(tm)))


def lonlat_polygon(corners):
    """A polygon by its (lat, lon) corners, its sides followed every 0.02°."""
    return to_plane(Polygon([(lon, lat) for lat, lon in corners]).segmentize(0.02))


def lonlat_box(lon_min=20.0, lat_min=25.0, lon_max=50.0, lat_max=45.0):
    """A lat/lon box on the plane, its parallels and meridians followed every 0.02°: wide enough to hold the region."""
    return to_plane(box(lon_min, lat_min, lon_max, lat_max).segmentize(0.02))


def circle(lat: float, lon: float, radius_nm: float):
    centre = to_plane(shapely.Point(lon, lat))
    return centre.buffer(radius_nm * NM, quad_segs=64)


def parts(geometry) -> list[Polygon]:
    return [g for g in shapely.get_parts(geometry) if isinstance(g, Polygon) and not g.is_empty]


def polygonal(geometry):
    """Only the area of a result: an overlay can leave lines or points where two outlines touch."""
    return shapely.MultiPolygon(parts(geometry))
