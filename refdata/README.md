# refdata

Reference data shared by the services of this repo: fixed facts about DCS and the squadron that code reads and
never writes (`docs/wip/DES-SSOT.md`).

- `theaters.json`: per DCS theater, the UTC offset, transition altitude, Transverse Mercator constants (`tm`),
  an optional magnetic variation override and the terrain extent.
- `airfields/<Theater>.json`: one file per theater in `theaters.json`, every DCS airdrome with its DCS id, exact
  DCS name, the other names it went by, and its ICAO (or pseudo) code with the code's source. The ids and names
  come from pydcs through `tools/import-pydcs.mjs` (human-run, for a new DCS map:
  `node tools/import-pydcs.mjs <pydcsTerrainDir> <TheaterName>` prints the skeleton; the codes are filled in by hand
  from a cited source).
- `sam-systems.json`: the SAM systems miztoyaml classifies ground groups by, in priority order (first match wins),
  with their detect, launcher and radar unit types and range and ceiling.
- `weapons/clsid-names.json`: DCS weapon CLSID to DCS display name.
- `weapons/short-codes.json`: the ATO loadout short codes, the encoder half (`byDcsName`, canonical weapon name to
  category and code) and the decoder half (`codes`); every encoded code must be decodable (`check/cross.test.mjs`).
- `carrier-types.json`: the DCS ship types that are fixed-wing carriers, with a display name.
- `aircraft-types.json`: DCS unit type to display label for the radar-carrying aircraft and carrier hulls.
- `schema/<kind>.schema.json`: one JSON Schema per kind of file. A file under `airfields/` is kind `airfields`;
  any other file's kind is its path without `.json`, `/` replaced by `-` (`weapons/short-codes.json` is
  `weapons-short-codes`). The schema's `$id` is its kind.
- `check/`: the check that every file has its schema and passes it, plus tests on the values.

## Rules

- **Changed only by PR.** No service writes here at run time.
- Every file has `"schemaVersion": 1` and a `"_comment"` that names where its values come from.
- A value comes from a cited source; none is typed from memory.

## Where a service finds refdata

The environment variable `REFDATA_DIR` if set, else `<service root>/../refdata`. crc-sync reads
`CRCSYNC_REFDATA_DIR` first. A missing directory or file is a start-up error naming the path, never a fallback to
an empty table.

## Running the check

```bash
cd refdata && npm ci
npm test
```

CI runs the same on every push and pull request that touches `refdata/` (`.github/workflows/refdata-check.yml`),
and the test job of `atobrief-docker.yml` and `crc-sync-docker.yml` runs it before an image is built.
