"""Tests for aip_charts/mva.py: a chart of minimum altitudes from its printed numbers. The charts are invented."""

import copy
import gzip
import json
import math

import pytest

from tools.aip_charts import mva
from tools.aip_charts.mva import REPO, Fault

polar, terrain = __import__("polar"), __import__("terrain")
CHART = {
    "theater": "Syria", "name": "QQQQ-MVA", "type": "MVA", "source": "MADE-UP", "cycle": "2026-01-01", "centre": [36.0, 36.0], "variation": 4.0,
    "sectors": [
        {"altitudeFt": 2000, "labelAt": [5, 90], "ring": [[10, 0], ["arc", 10, 120], ["arc", 10, 240], ["arc", 10, 0]]},
        {"altitudeFt": 5000, "labelAt": [15, 90], "ring": [[10, 0], [20, 0], ["arc", 20, 120], ["arc", 20, 180], [10, 180], ["arc", 10, 120], ["arc", 10, 0]]},
        {"altitudeFt": 7000, "labelAt": [15, 270], "ring": [[10, 180], [20, 180], ["arc", 20, 240], ["arc", 20, 0], [10, 0], ["arc", 10, 240], ["arc", 10, 180]]},
    ],
}


def changed(**sector):
    chart = copy.deepcopy(CHART)
    chart["sectors"][1].update(sector)
    return chart


def test_rings_are_closed_and_neighbours_share_their_points():
    made = mva.features(CHART)
    inner, east, west = [f["geometry"]["coordinates"][0] for f in made]
    assert all(r[0] == r[-1] for r in (inner, east, west))
    points = [{tuple(p) for p in r} for r in (inner, east, west)]
    assert points[0] <= points[1] | points[2] and len(points[1] & points[2]) == 22, "two radials of 11 whole NM"
    assert made[1]["properties"] == {"type": "MVA", "name": None, "altitudeFt": 5000, "labelAt": made[1]["properties"]["labelAt"]}


def test_radials_are_magnetic_by_the_chart_and_distances_true():
    x, y = polar.from_radial(60, 86, 4.0)
    assert (x, y) == pytest.approx((60, 0), abs=1e-9)
    lat, lon = polar.to_latlon((0, 60), (36.0, 36.0))
    assert (lat, lon) == pytest.approx((37.0, 36.0), abs=1e-3)
    there = polar.to_latlon((30, -40), (36.0, 36.0))
    assert polar.from_latlon(*there, (36.0, 36.0)) == pytest.approx((30, -40), abs=1e-6)


def test_a_corner_may_be_a_printed_position():
    chart = copy.deepcopy(CHART)
    corners = [["at", 35.0, 35.0], ["at", 35.0, 37.0], ["at", 37.0, 37.0], ["at", 37.0, 35.0], ["at", 35.0, 35.0]]
    chart["sectors"] = [{"altitudeFt": 2000, "labelAt": ["at", 36.1, 36.0], "ring": corners}]
    [made] = mva.features(chart)
    ring = made["geometry"]["coordinates"][0]
    assert [37.0, 35.0] in ring and [35.0, 37.0] in ring
    assert made["properties"]["labelAt"] == [36.0, 36.1]


@pytest.mark.parametrize("chart, why", [
    (changed(ring=CHART["sectors"][1]["ring"][:-1]), r"sector 2 \(5000\): the last corner"),
    (changed(ring=[[9, 0], *CHART["sectors"][1]["ring"][1:-1], ["arc", 10, 0], [9, 0]]), None),
    (changed(ring=[[8, 0], [20, 0], ["arc", 20, 120], ["arc", 20, 180], [8, 180], ["arc", 8, 120], ["arc", 8, 0]]), r"1 \(2000\) and 2 \(5000\) overlap"),
    (changed(ring=[[12, 0], [20, 0], ["arc", 20, 120], ["arc", 20, 180], [12, 180], ["arc", 12, 120], ["arc", 12, 0]]), "a hole"),
    (changed(ring=[[10, 0], [20, 0], ["arc", 19, 120], [10, 0]]), "the arc at 19 NM does not start there"),
    (changed(ring=[[10, 0], [20, 0], ["arc", 20, 180], [10, 0]]), "goes either way"),
    (changed(labelAt=[5, 90]), "its number stands outside"),
])
def test_a_chart_that_cannot_be_right_stops(chart, why):
    if why is None:  # a corner a mile off the arc: a sliver along one line, no fault
        mva.features(chart)
        return
    with pytest.raises(Fault, match=why):
        mva.features(chart)


def test_a_hole_between_sectors_stops():
    chart = copy.deepcopy(CHART)
    del chart["sectors"][0]
    with pytest.raises(Fault, match=r"a hole at 3[56]\.\d+ 3[56]\.\d+"):
        mva.features(chart)


def test_margins_over_a_peak_inside_and_one_beside(tmp_path):
    rows, cols, step = 121, 121, 1 / 120  # 1° each way round 36N 36E, every half NM
    heights = [100] * (rows * cols)
    put = lambda lat, lon, m: heights.__setitem__(round((lat - 35.5) / step) * cols + round((lon - 35.5) / step), m)  # noqa: E731
    put(36.0, 36.0, 500)  # in the middle
    peak = polar.to_latlon(polar.from_radial(11.5, 90, 4.0), (36.0, 36.0))
    put(*peak, 1000)  # 1.5 NM outside the inner sector
    head = json.dumps({"format": 1, "theater": "Syria", "latMin": 35.5, "lonMin": 35.5, "latStep": step, "lonStep": step, "rows": rows, "cols": cols}).encode()
    body = b"".join(h.to_bytes(2, "little", signed=True) for h in heights)
    path = tmp_path / "x.terrain.gz"
    path.write_bytes(gzip.compress(b"CRCTERR1" + len(head).to_bytes(4, "little") + head + body))
    made = mva.features(CHART)
    rings = [[(lat, lon) for lon, lat in f["geometry"]["coordinates"][0]] for f in made]
    found = terrain.highest_ground(rings, CHART["centre"], terrain.read_grid(path), 3)
    assert [(round(a / terrain.FT), round(b / terrain.FT), whole) for a, b, whole in found] == [(500, 1000, True), (1000, 1000, True), (100, 100, True)]
    lines = mva.margins(CHART, made, terrain.read_grid(path))
    assert lines[1].endswith("under 1000 ft") and "under" not in lines[3]


def test_the_shipped_grid_is_read():
    head, heights = terrain.read_grid(next((REPO / "crc-sync/data/terrain").glob("Syria-*.terrain.gz")))
    assert head["theater"] == "Syria" and len(heights) == head["rows"] * head["cols"] and max(heights) > 3000


def test_published_data_is_refused_inside_the_repo(tmp_path, capsys):
    typed = tmp_path / "chart.json"
    typed.write_text(json.dumps(CHART))
    assert mva.main([str(typed), str(REPO / "tools" / "charts.json")]) == 2
    assert "outside the repo" in capsys.readouterr().err
    assert mva.main([str(typed), str(tmp_path / "out.json")]) == 0
    made = json.loads((tmp_path / "out.json").read_text())
    assert made["charts"]["QQQQ-MVA"]["kind"] == "MINIMUM_ALTITUDES"
    assert math.isclose(made["charts"]["QQQQ-MVA"]["geojson"]["features"][0]["properties"]["altitudeFt"], 2000)
