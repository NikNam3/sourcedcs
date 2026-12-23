"""Reads the airspace, the airways and the navaids of AIP Türkiye into files for the SOT's import tools (docs/adr/0202).

    pdftotext -layout <chapter>.pdf <dir>/<chapter>.txt      # each chapter below, and AD 2 of each airfield as ad/<ICAO>.txt
    python3 -I tools/aip_charts/read.py <dir> <out dir> --theater Syria --box 29.5,34.3,41.5,40.6

<dir> holds enr2_1, enr3_1, enr3_2, enr4_1, enr5_1, enr5_5 (.txt) and ad/. Into <out dir> go charts.json (import-charts.ts),
navaids.json (import-points.ts) and areas.json (import-outlines.ts). It prints how many of each it read and every entry it left
out with the reason. --box is lonMin,latMin,lonMax,latMax: what has no point in it is another map's. --owned names a TMA or
control zone ("LTXX CTR") that is a Position's airspace in the SOT already. --controller LTXX=AP names the Position that
makes the areas whose code starts with LTXX hot; an area that needs one and has none is left out. The output is published data
of unchecked terms, so it is refused inside the repo.
"""

import argparse
import datetime
import json
import math
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I leaves the script's directory out

from entries import LOWER, UPPER, LeftOut, airways, limit_record, limits, navaids, outline, split_entries  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
SOURCE = "AIP-TR"
NAVAID_SOURCE = "AIP-TR-NAV"  # its own, or a new cycle of the waypoints would remove the navaids
MAX_LEG_NM = 330  # a longer one joins two pages of a table
TERMINAL = re.compile(r"(?m)^ {8,}((?:[^\W\d_]+ )+M?TMA)\s*(?:$| {3,})")
SPECIAL = re.compile(r"(?m)^LT([PRD])(\d+) +(.*?)(?: {3,}.*)?$")
TRAINING = re.compile(r"(?m)^ ?(LT[A-Z]{2}TA)(\d+):")
AREA_TYPES = {"P": "PROHIBITED", "R": "RESTRICTED", "D": "DANGER"}
LEFT_COLUMNS = 75  # ENR 2.1's first column; the others' text has numbers too


class Reader:
    def __init__(self, folder: Path, box, owned=()):
        self.folder, self.box, self.owned, self.left = folder, box, owned, []

    def text(self, name: str) -> str:
        return (self.folder / f"{name}.txt").read_text()

    def in_box(self, points) -> bool:
        west, south, east, north = self.box
        return any(south <= lat <= north and west <= lon <= east for lat, lon in points)

    def shape(self, name: str, text: str):
        """(points, (lower, upper)), or None: another map's, or left out."""
        try:
            points = outline(text)
            return (points, limits(text)) if self.in_box(points) else None
        except LeftOut as why:
            self.left.append(f"{name}: {why}")
            return None

    def terminal(self) -> list[dict]:
        text = self.text("enr2_1")
        out = []
        for head, entry in split_entries(text[text.index("ENR 2.1.2 TMA"):], TERMINAL):
            name = " ".join(head[1].split())
            column = "\n".join(line[:LEFT_COLUMNS].rstrip() for line in entry.split("\n")[1:])
            if name not in self.owned and (shape := self.shape(name, up_to_limits(column))):
                out.append(polygon("TMA", name, *shape))
        return out

    def zones(self) -> list[dict]:
        out = []
        for path in sorted((self.folder / "ad").glob("*.txt")):
            icao = path.stem[-4:]
            if f"{icao} CTR" in self.owned:
                continue
            found = re.search(r"AD 2\.17.*?\n(.*?)Airspace class", path.read_text(), re.DOTALL)
            entry = found[1] if found else ""
            levels = re.search(r"(FL ?\d+|\d{4,5})\s*(?:FT)?\s*(?:AMSL)?\s*/\s*SFC", entry)
            if levels is None:
                self.left.append(f"{icao} CTR: no limits")
                continue
            try:
                points = outline(entry)
            except LeftOut as why:
                self.left.append(f"{icao} CTR: {why}")
                continue
            if self.in_box(points):
                out.append(polygon("CTR", f"{icao} CTR", points, ("SFC", levels[1].replace(" ", ""))))
        return out

    def ways(self) -> list[dict]:
        out = []
        for chapter, low, high in (("enr3_1", "ENR 3.1.1", "ENR 3.1.2"), ("enr3_2", "ENR 3.2.1", "ENR 3.2.2")):
            text = self.text(chapter)
            at = text.index(high, text.index(low))
            for kind, part in (("LOW", text[text.index(low):at]), ("HIGH", text[at:])):
                for name, points in airways(part).items():
                    out += [feature(kind, name, "LineString", lon_lat(run)) for run in self.runs(points)]
        return out

    def runs(self, points):
        """The parts of an airway in the box; a leg that joins two tables ends one."""
        runs, run = [], []
        for a, b in zip(points, points[1:]):
            if self.in_box([a, b]) and distance_nm(a, b) < MAX_LEG_NM:
                run = [*run, b] if run else [a, b]
            else:
                runs, run = [*runs, run], []
        return [r for r in [*runs, run] if r]

    def special(self) -> list[dict]:
        out = []
        for head, entry in split_entries(self.text("enr5_1"), SPECIAL):
            letter, number, name = head.groups()
            code = f"LT{letter}{number}"
            entry = entry.split("AIRAC AMDT")[0]
            if shape := self.shape(code, entry):
                always = letter != "P" and re.search(r"\bH24\b", entry) is not None
                out.append(area(f"LT{letter}-{number}", f"{code} {name.strip()}", AREA_TYPES[letter], always, *shape))
        return out

    def training(self) -> list[dict]:
        out = []
        for head, entry in split_entries(self.text("enr5_5"), TRAINING):
            code = head[1] + head[2]
            lines = "\n".join(entry.split("\n")[:6])
            if shape := self.shape(code, lines):
                out.append(area(f"{head[1]}-{head[2]}", code, "MOA", False, *shape))
        return out

    def points(self) -> dict[str, dict]:
        found, left = navaids(self.text("enr4_1"))
        self.left += [f"navaid {line!r}: no ident or place" for line in left]
        out: dict[str, dict] = {}
        for ident, kind, place in found:
            if not self.in_box([place]):
                continue
            if ident in out and "VOR" in out[ident]["navaid"]:
                self.left.append(f"navaid {ident} {kind}: {ident} is the {out[ident]['navaid']}")
                continue
            out[ident] = {"lat": place[0], "lon": place[1], "boundary": False, "navaid": kind, "entry": None, "exit": None}
        return out


def up_to_limits(column: str) -> str:
    """The entry without the sectors of its approach, which follow its limits."""
    upper = UPPER.search(column)
    lower = upper and LOWER.search(column, upper.end())
    return column[: lower.end()] if lower else column


def distance_nm(a, b) -> float:
    return 60 * math.hypot(a[0] - b[0], (a[1] - b[1]) * math.cos(math.radians(a[0])))


def lon_lat(points):
    return [[lon, lat] for lat, lon in points]


def feature(kind, name, form, coordinates, **more):
    return {"type": "Feature", "properties": {"type": kind, "name": name, **more}, "geometry": {"type": form, "coordinates": coordinates}}


def polygon(kind, name, points, levels):
    return feature(kind, name, "Polygon", [lon_lat([*points, points[0]])], limits=f"{levels[0]}–{levels[1]}")


def area(code, name, kind, permanent, points, levels):
    return {"airspaceId": code, "kind": "AREA", "name": name.strip(), "type": kind, "permanent": permanent,
            "floor": limit_record(levels[0]), "ceiling": limit_record(levels[1]), "geometry": {"source": "POLYGON", "points": points},
            "usingPositionId": None, "boundaryExempt": False, "workingFrequencyMhz": None}


def with_controllers(areas, controllers, left):
    """The areas with the Position that makes each hot; one that needs it and has none goes on the list."""
    out = []
    for a in areas:
        by = next((position for start, position in controllers if a["airspaceId"].startswith(start)), None)
        if by is None and a["type"] != "PROHIBITED" and not a["permanent"]:
            left.append(f"{a['airspaceId']}: needs --controller")
        else:
            out.append({**a, "controllingPositionId": by})
    return out


def chart(cycle, kind, features):
    return {"kind": kind, "source": SOURCE, "cycle": cycle, "geojson": {"type": "FeatureCollection", "features": features}}


def main(args: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("folder", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--theater", required=True)
    parser.add_argument("--box", required=True, type=lambda s: [float(v) for v in s.split(",")])
    parser.add_argument("--cycle", required=True, type=lambda s: datetime.date.fromisoformat(s).isoformat(), help="the AIRAC date, 2026-11-26")
    parser.add_argument("--owned", action="append", default=[])
    parser.add_argument("--controller", action="append", default=[], type=lambda s: tuple(s.split("=", 1)))
    o = parser.parse_args(args)
    out = o.out.resolve()
    if out.is_relative_to(REPO):
        print(f"{out}: the output must be outside the repo", file=sys.stderr)
        return 2
    read = Reader(o.folder, o.box, o.owned)
    terminal, ways, points = read.terminal() + read.zones(), read.ways(), read.points()
    areas = with_controllers(read.special() + read.training(), o.controller, read.left)
    stamp = {"theater": o.theater, "sourceText": f"{SOURCE} {o.cycle}"}
    charts = {"TR-AIRSPACE": chart(o.cycle, "AIRSPACE", terminal), "TR-AIRWAYS": chart(o.cycle, "AIRWAYS", ways)}
    out.mkdir(parents=True, exist_ok=True)
    for name, value in (
        ("charts", {"theater": o.theater, "charts": charts}),
        ("navaids", {"source": NAVAID_SOURCE, "cycle": o.cycle, "points": points}),
        ("areas", {"theater": o.theater, "areas": [{"record": {**a, **stamp}} for a in areas]}),
    ):
        (out / f"{name}.json").write_text(json.dumps(value, ensure_ascii=False))
    print("\n".join(f"left out  {line}" for line in read.left))
    print(f"{len(terminal)} TMAs and control zones, {len(ways)} airway parts, {len(areas)} areas, {len(points)} navaids: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
