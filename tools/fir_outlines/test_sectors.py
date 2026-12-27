"""Ankara's sectors: reading the AIP's text, closing outlines along the FIR, who touches whom, the frequencies, and what the
generated Facility file says. Run: see build.py's head, `-m unittest discover -s tools/fir_outlines`."""

import json
import os
import unittest

import shapely
from shapely.geometry import box

import geo
from facility_file import facility_of
from frequencies import allot
from own_areas import read_own_areas
from records import records_of
from sectors import Layer, neighbours, outlines, read_sectors, split
from spec import Band, Fir

TEXT = """
  Ankara ACC SECTOR 1 LOWER (7)  119.3  (5) Based on the determination of FPL's
400000N-0300000E, 400000N-0320000E  Ankara Control  132.4
ile FIR hattını takip eder. / and along FIR BDRY.  (TU-EN)  peak hours.
  FL355  H24  264.7
  SFC  121.5 (8)  243.0 (8)
  Ankara ACC SECTOR 1 MIDDLE (7)  119.3  FL325, FL345, FL355,
400000N-0300000E, 400000N-0320000E  132.4
ile FIR hattını takip eder. / and along FIR BDRY.
  FL375  264.7
  FL355
  Ankara ACC SECTOR 1 UPPER (7)  119.3
400000N-0300000E, 400000N-0320000E
ile FIR hattını takip eder. / and along FIR BDRY.
  UNL  H24  FL365
  FL375
ENR 2.1.2 something else 111.1
"""
CONFIG = os.path.join(os.path.dirname(__file__), "../../crc-sync/config/efsp-facility-ankara.json")


class Reading(unittest.TestCase):
    def test_layers_points_and_frequencies(self):
        s = read_sectors(TEXT)
        self.assertEqual(list(s), [(1, "L"), (1, "M"), (1, "U")])
        low = s[1, "L"]
        self.assertEqual((low.floor, low.ceiling), (None, 355))
        self.assertEqual((s[1, "M"].floor, s[1, "M"].ceiling), (355, 375))
        self.assertEqual((s[1, "U"].floor, s[1, "U"].ceiling), (375, None))
        self.assertEqual(low.points, ((40.0, 30.0), (40.0, 32.0)))
        self.assertTrue(low.along_fir)
        self.assertEqual(low.mhz, (119.3, 132.4, 264.7))

    def test_layers_that_do_not_meet_are_refused(self):
        with self.assertRaisesRegex(ValueError, "sector 1"):
            read_sectors(TEXT.replace("  UNL  H24  FL365\n  FL375", "  UNL  H24\n  FL365"))


class Shapes(unittest.TestCase):
    def test_an_open_outline_is_closed_along_the_fir(self):
        area = geo.lonlat_polygon([(38, 30), (42, 30), (42, 32), (38, 32)])
        north = outlines({(1, "L"): Layer(((40.0, 30.0), (40.0, 32.0)), None, 355, True, ()),
                          (2, "L"): Layer(((38.0, 30.0), (40.0, 30.0), (40.0, 32.0), (38.0, 32.0)), None, 355, False, ())}, area)
        self.assertAlmostEqual(north[1].area / area.area, 0.5, delta=0.03)
        parts = split(area, north)
        self.assertEqual(set(parts), {1, 2})
        self.assertAlmostEqual(sum(p.area for p in parts.values()), area.area, delta=1)
        self.assertLess((parts[1] & parts[2]).area, 1)

    def test_neighbours(self):
        km = 1000
        shapes = {1: box(0, 0, 50 * km, 50 * km), 2: box(50 * km, 0, 100 * km, 50 * km),
                  3: box(50 * km, 50 * km, 100 * km, 100 * km),          # meets 1 in a corner
                  4: box(100 * km, 45 * km, 150 * km, 95 * km)}          # 5 km (2.7 NM) with 2
        two, three = {"L": (None, 325), "U": (325, None)}, {"L": (None, 355), "M": (355, 375), "U": (375, None)}
        n = neighbours(shapes, {1: two, 2: three, 3: two, 4: two})
        self.assertEqual(n["LTAA1L"], ["LTAA1U", "LTAA2L"])
        self.assertEqual(n["LTAA1U"], ["LTAA1L", "LTAA2L", "LTAA2M", "LTAA2U"])
        self.assertEqual(n["LTAA2M"], ["LTAA1U", "LTAA2L", "LTAA2U", "LTAA3U"])
        self.assertNotIn("LTAA1L", n["LTAA3L"])
        self.assertEqual(n["LTAA4L"], ["LTAA3L", "LTAA4U"])


class Excludes(unittest.TestCase):
    def test_every_lowest_area_that_a_cut_out_area_reaches_leaves_it_out(self):
        bands = {"L": (Band(None, (305, "FL"), "E"), Band((305, "FL"), (325, "FL"), "C"))}
        firs = [Fir(f"T-{n}", "T", f"S{n}", "ANKARA", classes=bands["L"], outline=f"S{n}", unit=f"T {n}") for n in (1, 2, 3)]
        west, cut = geo.lonlat_polygon([(36, 33), (38, 33), (38, 34.6), (36, 34.6)]), geo.lonlat_polygon([(36, 34.6), (38, 34.6), (38, 37), (36, 37)])
        far = geo.lonlat_polygon([(36, 29), (38, 29), (38, 33), (36, 33)])
        got = {r["record"]["airspaceId"]: r["record"]["excludes"] for r in records_of(firs, {"S1": west, "S2": cut, "S3": far}, {}, "Syria")}
        self.assertEqual(got, {"T-1-E": ["ADANA-MTMA"], "T-1-C": [], "T-2-E": ["ADANA-MTMA", "INCIRLIK-CTR"], "T-2-C": [], "T-3-E": [], "T-3-C": []})


class OwnAreas(unittest.TestCase):
    ENR = "  Konya MTMA\n380000N-0320000E, 383000N-0330000E,\n  APP 122.1\n373000N-0330000E, 373000N-0320000E\n  FL280\n  6500FT AMSL\n  Malatya MTMA\n"
    AD = "LTAN AD 2.17  ATS AIRSPACE\n CTR: Centered on 380000N-0323000E Radius 5 NM\n 6500 FT AMSL/SFC\nLTAN AD 2.18"

    def test_the_zone_and_the_approach_from_the_surface(self):
        zone, approach = read_own_areas(self.ENR, {"LTAN": self.AD}, "Syria")
        self.assertEqual((zone.code, zone.record["geometry"]["radiusNm"], zone.record["ceiling"]), ("KONYA-CTR", 5.0, {"value": 6500, "unit": "MSL"}))
        self.assertEqual((approach.code, len(approach.record["geometry"]["points"]), approach.record["floor"]), ("KONYA-MTMA", 4, None))
        self.assertEqual((approach.record["ceiling"], approach.record["excludes"]), ({"value": 280, "unit": "FL"}, ["KONYA-CTR"]))

    def test_the_center_leaves_them_out(self):
        own = read_own_areas(self.ENR, {"LTAN": self.AD}, "Syria")
        firs = [Fir("T-1", "T", "S1", "ANKARA", classes=(Band(None, (305, "FL"), "E"),), outline="S1", unit="T 1")]
        shape = geo.lonlat_polygon([(37, 31), (39, 31), (39, 33.2), (37, 33.2)])
        self.assertEqual(records_of(firs, {"S1": shape}, {}, "Syria", own)[0]["record"]["excludes"], ["KONYA-CTR", "KONYA-MTMA"])


class Frequencies(unittest.TestCase):
    def test_own_list_first_then_local(self):
        layers = {(n, tag): Layer((), None, None, False, (119.3, 125.0, 264.7)) for tag in "LU" for n in (1, 2)}
        got = allot(layers, keep={"LTAA1L": (380.25, 119.425)}, taken={119.3, 133.0})
        self.assertEqual(got["LTAA1L"], {"vhf": 119.425, "uhf": 380.25, "local": False})
        self.assertEqual(got["LTAA2L"], {"vhf": 125.0, "uhf": 264.7, "local": False})
        self.assertEqual(got["LTAA1U"], {"vhf": 133.025, "uhf": None, "local": True})
        self.assertEqual(got["LTAA2U"]["vhf"], 133.05)


class Facility(unittest.TestCase):
    """The shipped file, as the tool wrote it from AIP Türkiye ENR 2.1 of 6 AUG 2026."""

    @classmethod
    def setUpClass(cls):
        with open(CONFIG) as f:
            cls.file = json.load(f)

    def test_the_48_sectors(self):
        p = self.file["positions"]
        self.assertEqual(len(p), 48)
        self.assertEqual({x[4:-1] for x in p if x.endswith("M")}, {"10", "11", "12", "13", "18", "19"})
        self.assertEqual(self.file["positionLetters"]["LTAA15L"], "15L")
        self.assertEqual(self.file["planPickup"], "LTAA15L")

    def test_who_touches_whom(self):
        c = self.file["combinesWith"]
        for to in ("LTAA15U", "LTAA14L", "LTAA9L"):
            self.assertIn(to, c["LTAA15L"])
        self.assertNotIn("LTAA14U", c["LTAA15L"])
        self.assertIn("LTAA18L", c["LTAA14U"])
        for a, b in ((4, 21), (2, 20), (16, 19), (17, 18)):
            for x in "LMU":
                self.assertFalse([y for y in c.get(f"S{a}{x}", []) if y[1:-1] == str(b)], (a, b))
        for a, list_ in c.items():
            for b in list_:
                self.assertIn(a, c[b])
        seen, todo = set(), ["LTAA15L"]
        while todo:
            x = todo.pop()
            if x not in seen:
                seen.add(x)
                todo += c[x]
        self.assertEqual(seen, set(self.file["positions"]))

    def test_the_same_content_for_every_position(self):
        f = facility_of(["LTAA1L"], {"LTAA1L": []}, {"LTAA1L": {"vhf": 133.0, "uhf": None, "local": True}}, "LTAA15L", [])
        self.assertEqual(set(f), set(self.file))
        self.assertEqual(f["positionServices"], {"LTAA1L": ["LTAA/1L"]})
        self.assertEqual(self.file["positionServices"]["LTAA15L"], ["LTAA/CTR", "LTAA/CTR-VHF"])


if __name__ == "__main__":
    unittest.main()
