"""Tests for aip_charts: the AIP's text to shapes. Every name, place and level here is invented."""

import json

import pytest

from tools.aip_charts import read
from tools.aip_charts.entries import LeftOut, airways, limit_record, limits, navaids, outline

SQUARE = "360000N-0350000E, 360000N-0360000E,\n370000N-0360000E, 370000N-0350000E"


def test_a_list_of_points():
    ring = [(36.0, 35.0), (36.0, 36.0), (37.0, 36.0), (37.0, 35.0)]
    assert outline(SQUARE) == ring
    assert outline(SQUARE + ", 360000N-0350000E.") == ring, "a printed closing point is no point more"
    assert outline(f"{SQUARE}\nwithin\n{SQUARE}\nAir to ground firing") == ring, "the Turkish text and the English one"


def test_circles():
    whole = outline("centered on 360000N-0350000E Radius 30 NM")
    assert len(whole) == 72 and max(lat for lat, _ in whole) == 36.5
    small = outline("centered on 360000N-0350000E with radius 1852 M")
    assert max(lat for lat, _ in small) == pytest.approx(36 + 1 / 60, abs=1e-4)
    cut = outline("centered on 360000N-0350000E Radius 30 NM 355000N-0340000E 355000N-0360000E")
    assert min(lat for lat, _ in cut) == pytest.approx(35 + 50 / 60, abs=1e-3), "the side of the line the centre is not on is gone"


@pytest.mark.parametrize("text", [
    SQUARE + " along XX FIR BDRY",
    "centered on 360000N-0350000E Radius 20 NM joined at west 355000N-0340000E, 360000N-0340000E, 361000N-0340000E",
    "360000N-0350000E",
])
def test_what_is_not_all_printed_is_left_out(text):
    with pytest.raises(LeftOut):
        outline(text)


def test_limits():
    assert limits("LTX1 NAME\n360000N-0350000E,     FL240     H24\n      4000 FT AMSL    remark 9000 FT AMSL below") == ("4000FT", "FL240")
    with pytest.raises(LeftOut):
        limits("   * 5000 FT AMSL\n   SFC\n   ** 9000 FT AMSL\n   SFC")
    assert [limit_record(t) for t in ("SFC", "UNL", "FL95", "4000FT", "500FTAGL")] == [
        None, None, {"value": 95, "unit": "FL"}, {"value": 4000, "unit": "MSL"}, {"value": 500, "unit": "AGL"}]


def test_airways():
    assert airways("  QA1\n  QQAAA  360000N 0350000E\n  QQAAA  360000N 0350000E\n  QQBBB  370000N 0350000E\n QM2 (RNAV 5)\n 380000N 0350000E\n") == {
        "QA1": [(36.0, 35.0), (37.0, 35.0)], "QM2": [(38.0, 35.0)]}


def test_navaids():
    text = "QQ TOWN\n                QQA    115.9 MHZ   H24   360000.0N\nDVOR/DME                                0350000.0E\n\n\n\n\nNDB  nothing\n"
    assert navaids(text) == ([("QQA", "VOR/DME", (36.0, 35.0))], ["NDB nothing"])


def test_an_area_needs_somebody_to_make_it_hot():
    left = []
    areas = [{"airspaceId": c, "type": t, "permanent": p} for c, t, p in (("LTAATA-1", "MOA", False), ("LTBBTA-1", "MOA", False), ("LTR-1", "RESTRICTED", True))]
    kept = read.with_controllers(areas, [("LTAA", "AP")], left)
    assert [(a["airspaceId"], a["controllingPositionId"]) for a in kept] == [("LTAATA-1", "AP"), ("LTR-1", None)]
    assert left == ["LTBBTA-1: needs --controller"]


def test_nothing_is_written_inside_the_repo(tmp_path, capsys):
    assert read.main([str(tmp_path), str(read.REPO / "out"), "--theater", "Syria", "--box", "29,34,42,41", "--cycle", "2026-01-01"]) == 2
    assert "outside the repo" in capsys.readouterr().err


def test_a_whole_run(tmp_path):
    folder = tmp_path / "text"
    (folder / "ad").mkdir(parents=True)
    chapters = {
        "enr2_1": f"ENR 2.1.2 TMA\n          Qqtown TMA\n{SQUARE}\n     FL240       APP\n     4000 FT AMSL\n",
        "enr3_1": "ENR 3.1.1\n QA1\n 360000N 0350000E\n 370000N 0350000E\nENR 3.1.2\n", "enr3_2": "ENR 3.2.1\nENR 3.2.2\n QM1\n 360000N 0350000E\n 360000N 0360000E\n",
        "enr4_1": "", "enr5_1": f"LTR1 QQ HILL      H24\n{SQUARE}     FL100\n        SFC\n", "enr5_5": "",
    }
    for name, text in chapters.items():
        (folder / f"{name}.txt").write_text(text)
    assert read.main([str(folder), str(tmp_path / "out"), "--theater", "Syria", "--box", "29,34,42,41", "--cycle", "2026-01-01"]) == 0
    charts = json.loads((tmp_path / "out" / "charts.json").read_text())["charts"]
    assert [f["properties"] for f in charts["TR-AIRSPACE"]["geojson"]["features"]] == [{"type": "TMA", "name": "Qqtown TMA", "limits": "4000FT–FL240"}]
    assert [f["properties"]["type"] for f in charts["TR-AIRWAYS"]["geojson"]["features"]] == ["LOW", "HIGH"]
    [area] = json.loads((tmp_path / "out" / "areas.json").read_text())["areas"]
    assert (area["record"]["airspaceId"], area["record"]["permanent"], area["record"]["floor"]) == ("LTR-1", True, None)
