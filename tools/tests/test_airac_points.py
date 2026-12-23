"""Tests for airac_points: the AIP's waypoint table to points. Every name, place and airport here is invented."""

import pytest

from tools.airac_points import read
from tools.airac_points.rows import ReadError, newest_date, points_of

GOOD = ["QQAAA", "373000N-0351500E", "FIR BDRY, UX1", ""]


def one(remarks, routes="FIR BDRY, UX1"):
    return points_of([["QQAAA", "373000N-0351500E", routes, remarks]])["QQAAA"]


def test_a_row():
    assert one("") == {"lat": 37.5, "lon": 35.25, "boundary": True, "entry": None, "exit": None}


def test_a_wrapped_cell_reads_as_one_line():
    assert one("FRA (EX): EVEN FL for\nentering aircraft, ODD FL\nfor exiting aircraft", "FIR\nBDRY") == {
        "lat": 37.5, "lon": 35.25, "boundary": True, "entry": "EVEN", "exit": "ODD"}


def test_boundary():
    assert one("", "FIR BDRY, UX1")["boundary"] is True
    assert one("", "FIR BDR, UX1")["boundary"] is True
    assert one("", "UX1")["boundary"] is False


@pytest.mark.parametrize("remarks,entry,exit_", [
    ("FRA (I)", None, None),
    ("FRA (I) FRA (AD): LTXX, LTXY FRA (D): LTXZ", None, None),
    ("FRA (I) FRA (A): LTXX,LTXY", None, None),
    ("FRA (E): ODD FL", "ODD", None),
    ("FRA (E): ODD FL for entering aircraft", "ODD", None),
    ("FRA (X): EVEN FL", None, "EVEN"),
    ("FRA(X): EVEN FL", None, "EVEN"),
    ("FRA (EX): EVEN FL for entering aircraft, ODD FL for exiting aircraft", "EVEN", "ODD"),
    ("FRA (EX): ODD FL for entering aircraft EVEN FL for exiting aircraft", "ODD", "EVEN"),
    ("FRA (EX)", "ANY", "ANY"),
])
def test_entry_and_exit(remarks, entry, exit_):
    point = one(remarks)
    assert (point["entry"], point["exit"]) == (entry, exit_)


@pytest.mark.parametrize("row,says", [
    (["QQAAA", "373000N-0351500E", "UX1", "FRA (Q)"], "FRA (Q)"),
    (["QQAAA", "373000N-0351500E", "UX1", "FRA (E): FL 300"], "FL 300"),
    (["QQAAA", "373000N-0351500E", "UX1", "FRA (E): ODD FL for exiting aircraft"], "exiting"),
    (["QQAAA", "373000N-0351500E", "UX1", "FRA (E): ODD FL FRA (E): EVEN FL"], "twice"),
    (["QQAAA", "373000N-0351500E", "UX1", "see FRA (I)"], "see"),
    (["QQAAA", "37N", "UX1", ""], "37N"),
    (["QQAAA", "120000N-0351500E", "UX1", ""], "outside"),
    (["QQAAA", "373000N-0600000E", "UX1", ""], "outside"),
    (["QQAAA", "376100N-0351500E", "UX1", ""], "376100N"),
    (["qqaaa", "373000N-0351500E", "UX1", ""], "name"),
    (["QQAAA", "373000N-0351500E", "UX1"], "cells"),
])
def test_a_row_it_cannot_read_is_named(row, says):
    with pytest.raises(ReadError) as caught:
        points_of([row])
    assert row[0] in str(caught.value)
    assert says in str(caught.value)


def test_the_same_name_twice():
    with pytest.raises(ReadError, match="QQAAA.*twice"):
        points_of([GOOD, GOOD])


def test_newest_date():
    assert newest_date(["11 JUN 26", "26 NOV 26", "25 DEC 25"]) == "2026-11-26"
    with pytest.raises(ReadError, match="date"):
        newest_date([])


def test_the_output_stays_outside_the_repo(capsys):
    assert read.main(["none.pdf", str(read.REPO / "tools" / "points.json")]) == 2
    assert "outside the repo" in capsys.readouterr().err
