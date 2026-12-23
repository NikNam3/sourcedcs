"""DCS's highest ground in a chart's sectors, from crc-sync's terrain grid (docs/adr/0133, crc-sync/src/terrain-grid.js): the published
altitudes were made for the real country, so the maker of a chart sees what they leave over DCS's."""

import gzip
import json
import math
from array import array

from polar import spans

MAGIC = b"CRCTERR1"
FT = 3.28084


def read_grid(path):
    """(header, heights): whole metres, row by row from the south-west."""
    data = gzip.decompress(path.read_bytes())
    if data[:8] != MAGIC:
        raise ValueError(f"{path} is no terrain grid")
    size = int.from_bytes(data[8:12], "little")
    head = json.loads(data[12:12 + size])
    heights = array("h", data[12 + size:12 + size + 2 * head["rows"] * head["cols"]])
    if len(heights) != head["rows"] * head["cols"]:
        raise ValueError(f"{path} is cut short")
    return head, heights


def _widest(row, reach: int):
    """The highest within `reach` places of each place."""
    out, have = [*[-9999] * reach, *row, *[-9999] * reach], 1
    want = 2 * reach + 1
    while have < want:
        step = min(have, want - have)
        out = list(map(max, out, out[step:]))
        have += step
    return out


def highest_ground(rings, centre, grid, beside_nm: float):
    """For each ring of [lat, lon] points: (highest inside, highest with `beside_nm` round it) in feet, and whether it is all on the grid."""
    head, heights = grid
    rows, cols = head["rows"], head["cols"]
    row_of = lambda lat: (lat - head["latMin"]) / head["latStep"]  # noqa: E731
    col_of = lambda lon: (lon - head["lonMin"]) / head["lonStep"]  # noqa: E731
    lats, lons = [p[0] for r in rings for p in r], [p[1] for r in rings for p in r]
    up = math.ceil(beside_nm / 60 / head["latStep"])
    first, last = max(0, int(row_of(min(lats))) - up), min(rows - 1, int(row_of(max(lats))) + up + 1)
    beside_col = head["lonStep"] * 60 * math.cos(math.radians(centre[0]))
    across = math.ceil(beside_nm / beside_col)
    west, east = max(0, int(col_of(min(lons))) - across), min(cols, int(col_of(max(lons))) + across + 2)
    ground = {r: heights[r * cols + west:r * cols + east].tolist() for r in range(first, last + 1)}
    near = {r: [-9999] * (east - west) for r in ground}
    for dy in range(-up, up + 1):
        left = beside_nm ** 2 - (dy * head["latStep"] * 60) ** 2
        if left < 0:
            continue
        reach = int(math.sqrt(left) / beside_col)
        for r in ground:
            if r + dy in ground:
                near[r] = list(map(max, near[r], _widest(ground[r + dy], reach)))
    out = []
    for ring in rings:
        turned, inside, beside = [(col_of(lon) - west, row_of(lat)) for lat, lon in ring], -9999, -9999
        for r in ground:
            for a, b in spans(turned, r):
                cut = slice(max(0, math.ceil(a)), max(0, math.floor(b) + 1))
                inside = max([inside, *ground[r][cut]])
                beside = max([beside, *near[r][cut]])
        whole = all(0 <= row <= rows - 1 and 0 <= col + west <= cols - 1 for col, row in turned)
        out.append((inside * FT, beside * FT, whole))
    return out
