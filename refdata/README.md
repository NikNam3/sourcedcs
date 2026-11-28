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

CI runs the same on every push and pull request that touches `refdata/` (`.github/workflows/refdata-check.yml`).
