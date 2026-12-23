"""Makes a chart of minimum altitudes from the numbers printed on it (docs/adr/0209).

    python3 -I tools/aip_charts/mva.py <chart>.json <out>.json

<chart>.json is typed by hand from the published chart:

    { "theater": "Syria", "name": "LTXX-MVA", "type": "MVA", "source": "AIP-XX", "cycle": "2026-01-22",
      "centre": [36.5, 35.25], "variation": 4.0,
      "sectors": [ { "altitudeFt": 3000, "labelAt": [15, 90], "ring": [[10, 0], [20, 0], ["arc", 20, 180], [10, 180], ["arc", 10, 0]] } ] }

A corner is [NM from the centre, magnetic radial], or ["at", lat, lon]; ["arc", NM, radial] is reached from the corner before it on the arc
round the centre, the short way. The last corner is the first one again. It stops when two sectors overlap, a hole is left between them or a
number stands outside its sector. Then it prints what each altitude leaves over DCS's highest ground, in the sector and with 3 NM round it;
under 1,000 ft is marked and changes nothing. <out>.json is for sot/tools/import-charts.ts. Both files hold published data of unchecked terms,
so they are refused inside the repo.
"""

import argparse
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I leaves the script's directory out

from polar import from_latlon, from_radial, is_inside, spans, to_latlon  # noqa: E402
from terrain import highest_ground, read_grid  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
ROW_NM = 0.25
SLIVER_NM2 = 0.1  # what two ways of cutting one arc leave between them
BESIDE_NM = 3
CLEARANCE_FT = 1000


class Fault(Exception):
    """The typed chart cannot be right."""


def _corner(item, chart):
    """(point, radial or None)"""
    if item[0] == "at":
        return from_latlon(item[1], item[2], chart["centre"]), None
    return from_radial(*item[-2:], chart["variation"]), item[-1]


def _arc(nm, start, end):
    """The radials of an arc's points, cut at whole degrees so that neighbours share them."""
    turn = (end - start + 180) % 360 - 180
    if abs(turn) == 180:
        raise Fault(f"the arc from {start} to {end} at {nm} NM goes either way: give it a corner between")
    low, high = sorted((start, start + turn))
    cuts = [d for d in range(math.floor(low) + 1, math.ceil(high))]
    return [*(cuts if turn > 0 else reversed(cuts)), end]


def _cut(a, b):
    """A line's points after `a`: at each whole NM from the centre when it runs along a radial, so that a neighbour's corner on it is a point too."""
    far = [math.hypot(*a), math.hypot(*b)]
    if min(far) > 0 and abs(a[0] * b[1] - a[1] * b[0]) < 1e-6 * far[0] * far[1]:
        low, high = sorted(far)
        at = [n / far[0] for n in range(math.floor(low) + 1, math.ceil(high))]
        return [*((a[0] * s, a[1] * s) for s in (at if far[1] > far[0] else reversed(at))), b]
    n = max(1, math.ceil(math.dist(a, b)))
    return [*((a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n)), b]


def ring_of(sector, chart):
    """The sector's edge as points in NM round the centre."""
    items = sector["ring"]
    point, radial = _corner(items[0], chart)
    ring, nm = [point], items[0][0]
    for item in items[1:]:
        point, end = _corner(item, chart)
        if item[0] == "arc":
            if radial is None or nm != item[1]:
                raise Fault(f"the arc at {item[1]} NM does not start there")
            ring += [from_radial(item[1], r, chart["variation"]) for r in _arc(item[1], radial, end)]
        else:
            ring += _cut(ring[-1], point)
        radial, nm = end, item[-2]
    if len(ring) < 4 or math.dist(ring[0], ring[-1]) > 1e-6:
        raise Fault("the last corner is not the first one again")
    return ring[:-1] + [ring[0]]


def _names(chart):
    return [f"{i + 1} ({s['altitudeFt']})" for i, s in enumerate(chart["sectors"])]


def check(chart, rings):
    """Stops on an overlap or a hole."""
    names = _names(chart)
    reach = max(abs(v) for ring in rings for p in ring for v in p) + 2 * ROW_NM
    count = 2 * math.ceil(reach / ROW_NM)
    at = [(i + 0.5) * ROW_NM - reach for i in range(count)]
    shared, free = {}, []
    for y in at:
        inside = sorted((a, b, i) for i, ring in enumerate(rings) for a, b in spans(ring, y))
        for k, (a, b, i) in enumerate(inside):
            for a2, b2, j in inside[k + 1:]:
                if a2 >= b:
                    break
                pair = tuple(sorted((i, j)))
                shared[pair] = shared.get(pair, 0) + (min(b, b2) - a2) * ROW_NM
        free.append([not any(a - 0.01 <= x <= b + 0.01 for a, b, _ in inside) for x in at])
    for (i, j), area in shared.items():
        if area > SLIVER_NM2:
            raise Fault(f"sectors {names[i]} and {names[j]} overlap")
    todo = [(0, 0)]
    while todo:  # what is reached from outside is no hole
        r, c = todo.pop()
        if 0 <= r < count and 0 <= c < count and free[r][c]:
            free[r][c] = False
            todo += [(r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)]
    for r, row in enumerate(free):
        if any(row):
            lat, lon = to_latlon((at[row.index(True)], at[r]), chart["centre"])
            raise Fault(f"a hole at {lat:.3f} {lon:.3f}")


def features(chart):
    """The chart's features, its sectors checked."""
    rings = []
    for name, sector in zip(_names(chart), chart["sectors"]):
        try:
            rings.append(ring_of(sector, chart))
        except Fault as why:
            raise Fault(f"sector {name}: {why}") from None
    check(chart, rings)
    out = []
    lonlat = lambda p: [round(v, 5) for v in reversed(to_latlon(p, chart["centre"]))]  # noqa: E731
    for name, sector, ring in zip(_names(chart), chart["sectors"], rings):
        label = _corner(sector["labelAt"], chart)[0]
        if not is_inside(label, ring):
            raise Fault(f"sector {name}: its number stands outside")
        properties = {"type": chart["type"], "name": None, "altitudeFt": sector["altitudeFt"], "labelAt": lonlat(label)}
        out.append({"type": "Feature", "properties": properties, "geometry": {"type": "Polygon", "coordinates": [[lonlat(p) for p in ring]]}})
    return out


def margins(chart, made, grid):
    """One line a sector: what its altitude leaves over DCS's highest ground."""
    rings = [[(lat, lon) for lon, lat in f["geometry"]["coordinates"][0]] for f in made]
    lines = [f"{'sector':>12} {'ground':>7} {'left':>6} {f'+{BESIDE_NM} NM':>6}"]
    for name, sector, (inside, beside, whole) in zip(_names(chart), chart["sectors"], highest_ground(rings, chart["centre"], grid, BESIDE_NM)):
        left, near = sector["altitudeFt"] - inside, sector["altitudeFt"] - beside
        marks = [f"under {CLEARANCE_FT} ft"] if near < CLEARANCE_FT else []
        marks += [] if whole else ["partly off the terrain grid"]
        lines.append(f"{name:>12} {inside:7.0f} {left:6.0f} {near:6.0f}  {', '.join(marks)}".rstrip())
    return lines


def main(args: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("chart", type=Path)
    parser.add_argument("out", type=Path)
    o = parser.parse_args(args)
    for path in (o.chart.resolve(), o.out.resolve()):
        if path.is_relative_to(REPO):
            print(f"{path}: published data must be outside the repo", file=sys.stderr)
            return 2
    chart = json.loads(o.chart.read_text())
    try:
        made = features(chart)
    except Fault as why:
        print(why, file=sys.stderr)
        return 1
    grids = sorted((REPO / "crc-sync/data/terrain").glob(f"{chart['theater']}-*.terrain.gz"))
    print("\n".join(margins(chart, made, read_grid(grids[0]))) if grids else f"no terrain grid for {chart['theater']}: nothing compared")
    record = {"kind": "MINIMUM_ALTITUDES", "source": chart["source"], "cycle": chart["cycle"], "geojson": {"type": "FeatureCollection", "features": made}}
    o.out.write_text(json.dumps({"theater": chart["theater"], "charts": {chart["name"]: record}}))
    print(f"{len(made)} sectors: {o.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
