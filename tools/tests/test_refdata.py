"""Tests for miztoyaml.refdata — the shared refdata/ files miztoyaml reads."""

import pytest

from tools.miztoyaml import refdata
from tools.miztoyaml.build_doc import build_doc
from tools.miztoyaml.projection import dcs_to_latlon
from tools.miztoyaml.refdata import RefdataError


class TestTheaters:
    def test_utc_offsets(self):
        assert refdata.utc_offset_hours("Normandy") == 0
        assert refdata.utc_offset_hours("Afghanistan") == 4.5

    def test_unknown_theater_raises(self):
        with pytest.raises(RefdataError, match="theater 'Atlantis' not in refdata/theaters.json"):
            refdata.theater("Atlantis")

    def test_theater_without_tm_raises(self):
        with pytest.raises(RefdataError, match="Afghanistan"):
            refdata.tm("Afghanistan")

    def test_projection_unknown_theater_raises(self):
        with pytest.raises(RefdataError, match="theater 'Atlantis' not in refdata/theaters.json"):
            dcs_to_latlon(0, 0, "Atlantis")


class TestAirfields:
    def test_ids_are_per_theater(self):
        assert refdata.airfield("Syria", 16)["icao"] == "LTAG"
        assert refdata.airfield("Syria", 2)["dcsName"] == "Adana Sakirpasa"
        assert refdata.airfield("PersianGulf", 4)["dcsName"] == "Al Dhafra AFB"

    def test_unknown_id_is_none(self):
        assert refdata.airfield("Syria", 999) is None

    def test_unknown_theater_raises(self):
        with pytest.raises(RefdataError, match="Atlantis"):
            refdata.airfield("Atlantis", 1)


class TestCarriersSamWeapons:
    def test_carrier_names(self):
        assert refdata.carrier_name("Stennis") == "USS JOHN C. STENNIS"
        assert refdata.carrier_name("CVN_74") is None
        assert "KUZNECOW" in refdata.carrier_types()

    def test_sam_systems_in_priority_order(self):
        assert refdata.sam_systems()[0]["shortName"] == "SA-5"

    def test_weapon_tables(self):
        assert len(refdata.weapon_names()) > 1000
        assert refdata.weapon_short_codes()["byDcsName"]["GBU-38"] == {"cat": "agm", "code": "38"}


class TestRefdataDir:
    def test_missing_file_names_the_dir(self, tmp_path, monkeypatch):
        monkeypatch.setenv("REFDATA_DIR", str(tmp_path))
        with pytest.raises(RefdataError, match=str(tmp_path)):
            refdata.theater("Syria")


class TestBuildDocOffset:
    def test_afghanistan_offset(self):
        doc = build_doc(
            mission_name="Test",
            mission_date="2024-06-15",
            theatre="Afghanistan",
            year=2024, month=6,
            targets={}, ref_pts={}, acms=[],
            metar="METAR", wx_notes="",
            flights=[], carriers=[],
            ingame_start_local="0900",
        )
        assert doc["ato"]["local_offset_hours"] == 4.5
        assert doc["ato"]["ingame_start_time"] == "0430"
