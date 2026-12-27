"""Nicosia's sectors and FACSFAC, on invented lines: the pieces fill the two FIRs, the areas stand on each other, and the fixtures of
crc-sync's tests are what the tool writes. Run: see test_sectors.py's head."""

import json
import os
import tempfile
import unittest

import shapely

import geo
import nicosia
from cut import as_coverage, give_away_slivers
from facility_file import as_text, facsfac_of, nicosia_of
from records import records_of, simplify
from spec import Fir

FIXTURES = os.path.join(os.path.dirname(__file__), "../../crc-sync/tests/fixtures/facility-facsfac")


def dms(deg: float, whole: int) -> str:
    minutes = round(deg * 60)
    return f"{minutes // 60:0{whole}d}{minutes % 60:02d}00"


def corners(south, west, north, east):
    return [[dms(lat, 2), dms(lon, 3)] for lat, lon in ((south, west), (north, west), (north, east), (south, east))]


def sector(name, *layers):
    return {"id": name, "group": "LCCC", "owner": [], "sectors": [{"min": lo, "max": hi, "points": p} for lo, hi, p in layers]}


EAST = corners(33, 33, 36, 35)
# Larnaca's air is the notch 34..34.5 N, 33..33.5 E of the lowest layer
NOTCHED = [[dms(lat, 2), dms(lon, 3)] for lat, lon in ((33, 33), (34, 33), (34, 33.5), (34.5, 33.5), (34.5, 33), (36, 33), (36, 35), (33, 35))]
LINES = {"airspace": [
    sector("West", (325, 659, corners(34, 30, 36, 33))), sector("South 1", (0, 659, corners(33, 31.5, 34, 33))),
    sector("South 2", (0, 659, corners(33, 30, 34, 31.5))), sector("East", (305, 659, EAST)),
    sector("East Low", (205, 304, EAST), (0, 204, NOTCHED)),
    {"id": "Larnaka", "group": "APP", "owner": [], "sectors": []}]}


def built():
    with tempfile.NamedTemporaryFile("w", suffix=".json") as f:
        json.dump(LINES, f)
        f.flush()
        lines = nicosia.read_lines(f.name)
    pieces = {"LCCC": geo.lonlat_box(30, 33, 35, 35), "ERCAN": geo.lonlat_box(30, 35, 35, 36), "OLBB": geo.lonlat_box(35, 33, 36, 36)}
    nicosia.cut(pieces, lines)
    return pieces


class Cut(unittest.TestCase):
    def test_the_pieces_fill_both_firs_once(self):
        pieces = built()
        self.assertNotIn("LCCC", pieces)
        mine = {c: g for c, g in pieces.items() if c != "OLBB"}
        whole = geo.lonlat_box(30, 33, 35, 36)
        self.assertAlmostEqual(sum(geo.km2(g) for g in mine.values()), geo.km2(whole), delta=5)
        self.assertLess(geo.km2(whole - shapely.union_all(list(mine.values()))), 5)
        self.assertEqual(geo.km2(pieces["OLBB"]), geo.km2(geo.lonlat_box(35, 33, 36, 36)))

    def test_a_file_without_a_sector_is_refused(self):
        with tempfile.NamedTemporaryFile("w", suffix=".json") as f:
            json.dump({"airspace": LINES["airspace"][:3]}, f)
            f.flush()
            with self.assertRaisesRegex(ValueError, "no sector East"):
                nicosia.read_lines(f.name)


class Areas(unittest.TestCase):
    def setUp(self):
        pieces = built()
        give_away_slivers(pieces)
        self.pieces = simplify(as_coverage(pieces))[0]
        more, joined = nicosia.areas(self.pieces)
        firs = [Fir("ERCAN", "ERCAN", "ERC", "ERCAN", openaip="ERCAN", classes=more[-1].classes), *more]
        self.records = {r["record"]["airspaceId"]: r["record"] for r in records_of(firs, {**self.pieces, **joined}, {"ERCAN": {"id": "x"}}, "Syria")}
        self.shapes = {code: geo.to_plane(shapely.Polygon([(lon, lat) for lat, lon in r["geometry"]["points"]])) for code, r in self.records.items()}

    def at(self, lat, lon, level):
        point = geo.to_plane(shapely.Point(lon, lat))
        fl = lambda limit, none: none if limit is None else limit["value"]  # noqa: E731
        return [code for code, r in self.records.items()
                if self.shapes[code].contains(point) and fl(r["floor"], 0) <= level < fl(r["ceiling"], 999)]

    def test_who_has_what_at_which_height(self):
        for where, wanted in {(33.5, 34): {100: "FACSFAC-E", 200: "FACSFAC-LOW-C", 250: "FACSFAC-C", 400: "LCCC-E-C"},
                              (34.25, 33.25): {100: None, 200: "LCCC-WL-LOW-C", 250: "FACSFAC-C", 400: "LCCC-E-C"},      # Larnaca
                              (35.5, 34): {100: "FACSFAC-E", 200: "FACSFAC-LOW-C", 250: "FACSFAC-C", 400: "ERCAN-E-ADV"},
                              (34.5, 31): {100: None, 200: "LCCC-WL-LOW-C", 300: "LCCC-WL-C", 400: "LCCC-W-C"},
                              (33.5, 32): {100: None, 200: "LCCC-S1-C"}, (33.5, 31): {100: None, 400: "LCCC-S2-C"}}.items():
            for level, code in wanted.items():
                self.assertEqual(self.at(*where, level), [code] if code else [], (where, level))

    def test_the_sot_s_form(self):
        for code, r in self.records.items():
            self.assertRegex(code, r"^[A-Z]+(-[A-Z0-9]+)*$")
            self.assertLessEqual(len(code), 16)
            self.assertLessEqual(len(r["name"]), 40)
            self.assertNotEqual(r["airspaceClass"], "G")


class Files(unittest.TestCase):
    def test_the_fixtures_are_what_the_tool_writes(self):
        def fixture(name):
            with open(os.path.join(FIXTURES, f"efsp-facility-{name}.json")) as f:
                return f.read()

        site = {k: dict(zip(("id", "name", "lat", "lon", "elevM"), v)) for k, v in nicosia.RADAR_SITES.items()}
        self.assertEqual(as_text(facsfac_of(nicosia.FACSFAC, site["FACSFAC"])), fixture("facsfac"))
        combines = nicosia.combines(built())
        self.assertEqual(as_text(nicosia_of(nicosia.NICOSIA, combines, site["NICOSIA"])), fixture("nicosia"))
        self.assertIn("LCCCW", combines["LCCCWL"], "one on the other")
        self.assertNotIn("LCCCE", combines["LCCCS2"], "they do not touch")


if __name__ == "__main__":
    unittest.main()
