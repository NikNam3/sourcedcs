"""Builds the Center areas of the Syria theater from openAIP's cached answers and Natural Earth's borders (DES-OPENAIP,
decisions H308), for the human's review: a records file and a map. Sends nothing, reads no key, fetches nothing.

    nix shell --impure --expr 'with import (builtins.getFlake "nixpkgs") {}; python3.withPackages (p: [ p.shapely p.pyproj ])' \\
      -c python3 tools/fir_outlines/build.py --openaip <cache>.json [<cache>.json ...] \\
         --borders ne_10m_admin_0_countries.geojson --sectors <ENR 2.1 as text> \\
         --aerodromes <folder with LTAN.txt> [--nicosia <VATGlasses' lc.json>] --out <dir>

Writes <dir>/fir-outlines-Syria.json and .html, and of Ankara's sectors (AIP Türkiye ENR 2.1, `pdftotext -layout`; sectors.py)
<dir>/efsp-facility-ankara.json (crc-sync/config/) and <dir>/frequencies-ankara.json (sot/tools/); overwrites nothing.
With --nicosia the Nicosia FIR is its five sectors and FACSFAC (nicosia.py), and their two facility files are written too.
"""

import argparse
import json
import os
import sys

import shapely
from shapely.geometry import shape

import geo
import nicosia
from cut import NOBODY, as_coverage, first_cut, give_away_slivers, region_of
from facility_file import as_text, facility_of, facsfac_of, frequency_records, nicosia_of
from frequencies import allot
from own_areas import OWN_FIELDS, read_own_areas
from records import records_of, simplify
from report import write_map
from sectors import as_firs, bands_of, neighbours, outlines, position_of, read_sectors, split
from spec import FIRS, SECTOR_ACC, SECTOR_PICKUP, SECTOR_PICKUP_MHZ, SECTOR_RADAR_SITES, SECTOR_TAKEN_MHZ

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


def cut_sectors(pieces: dict, sectors: dict) -> list[str]:
    """The FIRs of the ACC give way to its sectors, `S<number>`; notes say how well the AIP's outlines fill them."""
    area = geo.polygonal(shapely.union_all([pieces.pop(f.code) for f in FIRS if f.sectors]))
    shapes = outlines(sectors, area)
    union = shapely.union_all(list(shapes.values()))
    gap = max((geo.km2(p) for p in geo.parts(area - union)), default=0)
    overlap = max(geo.km2(shapes[a] & shapes[b]) for a in shapes for b in shapes if a < b)
    pieces.update({f"S{n}": g for n, g in split(area, shapes).items()})
    return [f"{len(shapes)} sectors: largest gap {gap:,.0f} km², largest overlap {overlap:,.0f} km²"]


def write_sector_files(facility_path: str, frequencies_path: str, sectors: dict, simplified: dict) -> None:
    combines = neighbours({n: simplified[f"S{n}"] for n, _ in sectors}, bands_of(sectors))
    mhz = allot(sectors, {SECTOR_PICKUP: SECTOR_PICKUP_MHZ}, SECTOR_TAKEN_MHZ)
    sites = [_site(values) for values in SECTOR_RADAR_SITES]
    positions = [position_of(*key) for key in sorted(sectors)]
    with open(facility_path, "x") as f:
        f.write(as_text(facility_of(positions, combines, mhz, SECTOR_PICKUP, sites)))
    with open(frequencies_path, "x") as f:
        local = [p for p in positions if mhz[p]["local"]]
        f.write(as_text({"source": "AIP Türkiye ENR 2.1 (6 AUG 2026)", "local": local, "records": frequency_records(mhz, SECTOR_PICKUP)}))


def _site(values: tuple) -> dict:
    return dict(zip(("id", "name", "lat", "lon", "elevM"), values))


def write_nicosia_files(nicosia_path: str, facsfac_path: str, simplified: dict) -> None:
    sites = {facility: _site(values) for facility, values in nicosia.RADAR_SITES.items()}
    with open(nicosia_path, "x") as f:
        f.write(as_text(nicosia_of(nicosia.NICOSIA, nicosia.combines(simplified), sites["NICOSIA"])))
    with open(facsfac_path, "x") as f:
        f.write(as_text(facsfac_of(nicosia.FACSFAC, sites["FACSFAC"])))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--openaip", nargs="+", required=True)
    ap.add_argument("--borders", required=True)
    ap.add_argument("--sectors", required=True)
    ap.add_argument("--aerodromes", required=True, help="the AD 2 texts, <ICAO>.txt, of own_areas.py's fields")
    ap.add_argument("--nicosia", help="VATGlasses' lc.json: cut Nicosia into its sectors and FACSFAC")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    files = [os.path.join(args.out, name) for name in (f"fir-outlines-{THEATER}.json", f"fir-outlines-{THEATER}.html",
                                                       "efsp-facility-ankara.json", "frequencies-ankara.json",
                                                       *(("efsp-facility-nicosia.json", "efsp-facility-facsfac.json") if args.nicosia else ()))]
    if any(os.path.exists(f) for f in files):
        sys.exit(f"exists already, not overwritten: {[f for f in files if os.path.exists(f)]}")

    openaip = load_openaip(args.openaip)
    every = load_countries(args.borders)
    region = region_of(openaip, every)
    countries = {name: g & region for name, g in every.items() if g.intersects(region)}
    pieces, notes = first_cut(region, openaip, countries)
    with open(args.sectors) as f:
        enr = f.read()
    sectors = read_sectors(enr)
    aerodromes = {}
    for field in OWN_FIELDS:
        with open(os.path.join(args.aerodromes, f"{field.icao}.txt")) as f:
            aerodromes[field.icao] = f.read()
    own = read_own_areas(enr, aerodromes, THEATER)
    notes += cut_sectors(pieces, sectors)
    if args.nicosia:
        notes += nicosia.cut(pieces, nicosia.read_lines(args.nicosia))
    notes += give_away_slivers(pieces)
    coverage = as_coverage(pieces)
    simplified, tolerance, shift = simplify(coverage)
    firs = [*as_firs(sectors, SECTOR_ACC.classes), *(f for f in FIRS if not f.sectors)]
    shapes = {c: g for c, g in simplified.items() if c != NOBODY}
    if args.nicosia:
        more, joined = nicosia.areas(simplified)
        firs, shapes = [*firs, *more], {**shapes, **joined}
    records = records_of(firs, shapes, openaip, THEATER, own)
    records += [{"record": a.record, "fir": a.code, "facility": a.facility, "openaipId": None, "km2": round(geo.km2(a.shape)), "faults": []}
                for a in own]
    nobody = [{"km2": round(geo.km2(p)), "centre": list(geo.to_lonlat(p.representative_point()).coords)[0]}
              for p in geo.parts(simplified.get(NOBODY, shapely.Polygon()))]
    result = {
        "theater": THEATER,
        "sources": {"openaip": args.openaip, "borders": args.borders, "sectors": args.sectors,
                    **({"nicosia": args.nicosia} if args.nicosia else {})},
        "attribution": "Airspace data © openAIP (https://www.openaip.net), CC BY-NC 4.0; borders Natural Earth "
                       "(public domain)" + ("; Nicosia's sector lines VATGlasses, CC BY-NC-SA 4.0, changed" if args.nicosia else ""),
        "simplifyToleranceM": {c: round(t) for c, t in tolerance.items()},
        "largestShiftM": {c: round(s) for c, s in shift.items()},
        "notes": notes,
        "classG": nobody,
        "areas": records,
    }
    with open(files[0], "x") as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
    write_map(files[1], result, simplified, countries)
    write_sector_files(files[2], files[3], sectors, simplified)
    if args.nicosia:
        write_nicosia_files(files[4], files[5], simplified)
    for line in notes:
        print(line)
    print(f"tolerance per FIR (m): {result['simplifyToleranceM']}")
    print(f"largest shift per FIR (m): {result['largestShiftM']}")
    for r in records:
        rec = r["record"]
        print(f"{rec['airspaceId']:<14} {rec['ownerPositionIds'][0]:<5} {rec['airspaceClass'] or rec['vfrService'] or '?':<9}"
              f" {r['km2']:>8,} km²  {len(rec['geometry'].get('points', ())):>3} pts  {'; '.join(r['faults'])}")
    print(f"Class G (nobody's): {[n['km2'] for n in nobody]} km²")
    print("written:", *files)
    return 0


if __name__ == "__main__":
    sys.exit(main())
