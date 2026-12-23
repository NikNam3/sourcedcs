"""Builds the Center areas of the Syria theater from openAIP's cached answers and Natural Earth's borders (DES-OPENAIP,
decisions H308), for the human's review: a records file and a map. Sends nothing, reads no key, fetches nothing.

    nix shell --impure --expr 'with import (builtins.getFlake "nixpkgs") {}; python3.withPackages (p: [ p.shapely p.pyproj ])' \\
      -c python3 tools/fir_outlines/build.py --openaip <cache>.json [<cache>.json ...] \\
         --borders ne_10m_admin_0_countries.geojson --out <dir>

Writes <dir>/fir-outlines-Syria.json and <dir>/fir-outlines-Syria.html; refuses to overwrite either.
"""

import argparse
import json
import os
import sys

import shapely
from shapely.geometry import shape

import geo
from cut import NOBODY, as_coverage, first_cut, give_away_slivers, region_of
from records import records_of, simplify
from report import write_map
from spec import FIRS

THEATER = "Syria"
NEAR = (10, 15, 60, 50)  # lon/lat round every FIR: the plane has no room for the far side of the earth


def load_openaip(paths: list[str]) -> dict:
    names = {f.openaip for f in FIRS if f.openaip}
    found = {}
    for path in paths:
        with open(path) as f:
            cache = json.load(f)
        if not cache.get("complete"):
            sys.exit(f"{path}: not a complete fetch ({cache.get('stoppedBecause')})")
        for page in cache["pages"]:
            for item in page["items"]:
                if item["name"] in names:
                    found[item["name"]] = {"id": item["_id"], "shape": geo.outline_to_plane(shape(item["geometry"]))}
    missing = names - set(found)
    if missing:
        sys.exit(f"openAIP areas not in the cache: {sorted(missing)}")
    return found


def load_countries(path: str) -> dict:
    wanted = {c for f in FIRS for c in f.countries}
    with open(path) as f:
        features = json.load(f)["features"]
    near = shapely.box(*NEAR)
    shapes = {x["properties"]["ADMIN"]: shape(x["geometry"]) for x in features}
    every = {name: geo.polygonal(shapely.make_valid(geo.to_plane(g & near)))
             for name, g in shapes.items() if g.intersects(near)}
    missing = wanted - set(every)
    if missing:
        sys.exit(f"countries not in the borders file: {sorted(missing)}")
    return every


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--openaip", nargs="+", required=True)
    ap.add_argument("--borders", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    files = [os.path.join(args.out, f"fir-outlines-{THEATER}.{x}") for x in ("json", "html")]
    if any(os.path.exists(f) for f in files):
        sys.exit(f"exists already, not overwritten: {[f for f in files if os.path.exists(f)]}")

    openaip = load_openaip(args.openaip)
    every = load_countries(args.borders)
    region = region_of(openaip, every)
    countries = {name: g & region for name, g in every.items() if g.intersects(region)}
    pieces, notes = first_cut(region, openaip, countries)
    notes += give_away_slivers(pieces)
    coverage = as_coverage(pieces)
    simplified, tolerance, shift = simplify(coverage)
    records = records_of({c: g for c, g in simplified.items() if c != NOBODY}, openaip, THEATER)
    nobody = [{"km2": round(geo.km2(p)), "centre": list(geo.to_lonlat(p.representative_point()).coords)[0]}
              for p in geo.parts(simplified.get(NOBODY, shapely.Polygon()))]
    result = {
        "theater": THEATER,
        "sources": {"openaip": args.openaip, "borders": args.borders},
        "attribution": "Airspace data © openAIP (https://www.openaip.net), CC BY-NC 4.0; borders Natural Earth "
                       "(public domain)",
        "simplifyToleranceM": {c: round(t) for c, t in tolerance.items()},
        "largestShiftM": {c: round(s) for c, s in shift.items()},
        "notes": notes,
        "classG": nobody,
        "areas": records,
    }
    with open(files[0], "x") as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
    write_map(files[1], result, simplified, countries)
    for line in notes:
        print(line)
    print(f"tolerance per FIR (m): {result['simplifyToleranceM']}")
    print(f"largest shift per FIR (m): {result['largestShiftM']}")
    for r in records:
        rec = r["record"]
        print(f"{rec['airspaceId']:<14} {rec['ownerPositionIds'][0]:<4} {rec['airspaceClass'] or rec['vfrService'] or '?':<9}"
              f" {r['km2']:>8,} km²  {len(rec['geometry']['points']):>3} pts  {'; '.join(r['faults'])}")
    print(f"Class G (nobody's): {[n['km2'] for n in nobody]} km²")
    print("written:", *files)
    return 0


if __name__ == "__main__":
    sys.exit(main())
