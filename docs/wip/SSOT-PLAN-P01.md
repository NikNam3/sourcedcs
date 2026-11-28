# SSOT phases 0 and 1: dead copies out, `refdata/` in

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Delete the dead reference-data copies. Create one schema-checked `refdata/` folder, and switch miztoyaml,
atobrief, crc-sync and crc-desktop to it so their own copies disappear.

**Architecture:**
- `refdata/` at the repo root holds JSON files, one JSON Schema per kind and a Node check (Ajv plus cross-checks)
  run in CI.
- Each consumer reads the folder from its own location:
  - repo-relative in dev and tests;
  - in each Docker image, `/refdata`, copied in through a named build context.
  - The rule is one directory resolution for both, overridable by env.
- crc-desktop gets reference data through crc-sync, never bundled. Phases 2 and later (the SOT service) are not
  part of this plan.

**Tech Stack:** Node 22 (`node --test`, CommonJS in crc-sync and atobrief, ESM in tests and the check), Ajv 8,
Python 3 (miztoyaml, `pytest`), Docker buildx named contexts.

**Spec:** `docs/wip/DES-SSOT.md` (approved 2026-11-28). Background is in `docs/wip/SSOT.md`; the corrected values are
in `docs/wip/SSOT-refdata-resolutions.md`.

## Global Constraints

- Work on a branch in a worktree (`ssot-p01`), never on `main`. One commit per task, ending with the attribution line
  from the session.
- **Run every test with `nice -n 19`.** Run only the files the task names. Run the full suites once, at the end
  (Task 11).
- **The shape of every `refdata/` file:**
  - `"schemaVersion": 1` and a `"_comment"` naming its source;
  - one JSON Schema in `refdata/schema/<kind>.schema.json`;
  - no file is written by code at run time.
- **Directory resolution, the same rule everywhere:**
  - env `REFDATA_DIR`, if set;
  - else `<service root>/../refdata`, which is `<repo>/refdata` in a checkout and `/refdata` in an image whose
    service root is `/app`.
  - crc-sync also reads `CRCSYNC_REFDATA_DIR` first, as its other `CRCSYNC_` names do.
  - **A missing directory or file is a start-up error that names the path. It never falls back to an empty table.**
- **Values come from these files and nowhere else:**
  - ICAO codes, DCS ids and UTC offsets: `docs/wip/SSOT-refdata-resolutions.md`;
  - TM constants: `tools/miztoyaml/projection.py` as it is today;
  - everything else: the file being moved.
  - **No value is typed from memory.**
- **Ids stay verbatim.** No Position, runway, hull or airspace id changes in this plan.
- **Out of this plan:**
  - runway ends, frequencies and standing airspace in refdata. Phase 5 adds them, together with crc-sync switching
    its facility files, so no new duplicate exists in between;
  - `defaultTransitionAltFt`, the unknown-theater fallback and `MISSION_NO_OFFSET`. They move as-is now and are
    removed in phase 3;
  - the hull config `crc-sync/config/efsp-carriers.json`. It stays crc-sync config: only crc-sync uses it, scope (a).
    Refdata gets the DCS **carrier types**, which miztoyaml and crc-sync share, and crc-sync's hull config is checked
    against them.
- **Wire**: no frame changes in this plan. If `npm run wire:record` reports a change, stop. That is a design error.

## Review Focus

1. **A theater refdata does not list** (a new DCS map). miztoyaml must stop with "theater X not in
   refdata/theaters.json", not project through Syria's constants as `projection.py:34` does today. Test in Task 5.
2. **A DCS airfield name with no exact refdata match** (the suspected Persian Gulf case). crc-sync must give
   `icao: null`, never a near match by case or prefix. Test in Task 8.
3. **`refdata/` missing**, through a wrong env or a build without the context. crc-sync, atobrief and miztoyaml must
   each fail loudly with the path. Tests in Tasks 5, 6 and 7.
4. **A leftover `state/theaters.json` on a server.** crc-sync must refuse to start and name the file. Test in
   Task 7.
5. **A half-hour UTC offset** (Afghanistan 4.5). miztoyaml must emit `local_offset_hours: 4.5`, not 4 or an int
   error. Test in Task 5.

---

## Phase 0

### Task 1: Delete the dead copies

**Files:**
- Delete: `crc-desktop/app/data/icao.json`, `crc-desktop/app/data/airports.json`, `docs/atobrief/default_freq`
- Modify: `crc-desktop/app/public/js/app.js:50-56` (the radar-height constants), `:63-64` (`airportsDb`, `weather`),
  `:66-84` (`loadStaticData`), `:315-317` (the `weather` case)
- Modify: `crc-desktop/app/server.js:158` (the comment listing the files)
- Test: `crc-desktop/tests/static-data-json.test.mjs`

- [ ] **Step 1: Change the test so it fails.** In `static-data-json.test.mjs`, the assertion becomes:
  ```js
  assert.deepEqual(files.sort(), ['aircraft-types.json']);
  ```
  It now pins that only the aircraft types are left, until Task 9.
- [ ] **Step 2: Run it.** `cd crc-desktop && nice -n 19 node --test tests/static-data-json.test.mjs`. Expected:
  FAIL, because the list has three files.
- [ ] **Step 3: Delete and edit.**
  - Delete the three files.
  - `loadStaticData` fetches only `/data/aircraft-types.json`. Its log line counts aircraft types only.
  - Remove `airportsDb`, `weather`, `AIRPORT_RADAR_HEIGHT_M` and `SHIP_RADAR_HEIGHT_M`.
  - The `case 'weather':` becomes `case 'weather': break;` with the comment
    `// crc-sync's theater weather; the client draws nothing from it`. Without the case, the frame would fall through
    to `dispatchEfspMessage`.
- [ ] **Step 4: Check nothing else used them.**
  `grep -rn "airportsDb\|airports.json\|RADAR_HEIGHT_M\|default_freq" crc-desktop/app crc-desktop/tests docs/atobrief atobrief`.
  Expected: no output.
- [ ] **Step 5: Run the test.** Same command as Step 2. Expected: PASS.
- [ ] **Step 6: Commit.** Message: `chore(ssot): delete dead airport tables, unused client constants, default_freq`.

---

## Phase 1

### Task 2: `refdata/` skeleton, the check, theaters

**Files:**
- Create: `refdata/package.json` (private, `"type": "module"`, devDependency `ajv@^8`, script
  `"test": "node --test check/*.test.mjs"`)
- Create: `refdata/README.md`: what lives here, the rule "changed only by PR", the directory resolution rule
  (Global Constraints) and how to run the check.
- Create: `refdata/schema/theaters.schema.json`, `refdata/theaters.json`
- Create: `refdata/check/load.mjs`, `refdata/check/schemas.test.mjs`, `refdata/check/theaters.test.mjs`
- Create: `.github/workflows/refdata-check.yml`: on push and PR with `paths: ['refdata/**', '.github/workflows/refdata-check.yml']`,
  run `npm ci && npm test` in `refdata/`.

**Interfaces:**
- **Produces** `refdata/check/load.mjs`:
  - `export function readRefdata(rel: string): any`, which throws `Error("refdata: cannot read <abs path>: <reason>")`;
  - `export function listRefdata(): string[]`: every `*.json` under `refdata/` except `schema/`, `check/` and
    `package*.json`, as paths relative to `refdata/`.
- **Produces** `refdata/theaters.json`:
  - `{ schemaVersion: 1, _comment, defaultTransitionAltFt: 18000, theaters: { <Name>: { utcOffsetHours, transitionAltFt?, tm?: { lon0, fe, fn, k0 }, magneticVariation?, terrainExtent? } } }`.
  - The `tm` object replaces crc-sync's `tmCentralMeridianDeg`.

- [ ] **Step 1: Write the failing tests.**
  - `schemas.test.mjs`: every file from `listRefdata()` has a schema whose `$id` matches its kind, and Ajv validates
    it. The kind is the first path segment without `.json`, so `airfields/Syria.json` is kind `airfields`.
  - `theaters.test.mjs`:
    - the 14 names `Caucasus, Nevada, Normandy, PersianGulf, TheChannel, Syria, MarianaIslands, MarianaIslandsWWII, Falklands, SinaiMap, Kola, Afghanistan, Iraq, GermanyCW` are all present;
    - `theaters.Normandy.utcOffsetHours === 0`, `theaters.Syria.utcOffsetHours === 3`,
      `theaters.Afghanistan.utcOffsetHours === 4.5`;
    - `theaters.Syria.tm` deep-equals `{ lon0: 39, fe: 282801.0, fn: -3879866.0, k0: 0.9996 }`;
    - the 11 theaters of `projection.py`'s `_TM` have `tm`, and Afghanistan, Iraq and MarianaIslandsWWII have none.
- [ ] **Step 2: Run them.** `cd refdata && npm install && nice -n 19 npm test`. Expected: FAIL, no theaters file.
- [ ] **Step 3: Create `theaters.json` and its schema.**
  - Start from `crc-sync/config/theaters.json`: every field, and its `_comment` kept and updated.
  - Each `tmCentralMeridianDeg` is replaced by `tm` with all four constants from `projection.py:14-24`.
  - The schema has `additionalProperties: false` at every level.
- [ ] **Step 4: Run the tests.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `refdata/` (with `package-lock.json`) and the workflow. Message:
  `feat(refdata): skeleton, schema check, theaters`.

### Task 3: Airfields per theater

**Files:**
- Create: `refdata/tools/import-pydcs.mjs`, a one-shot, human-run import, kept for the next DCS map:
  `node tools/import-pydcs.mjs <pydcsTerrainDir> <TheaterName>`.
  - It fetches `https://raw.githubusercontent.com/pydcs/dcs/c6e16c862faf8063daff190a2495f3d3f60ad11e/dcs/terrain/<dir>/airports.py`.
  - It parses each `class X(Airport):` block's `id = N` and `name = "..."`.
  - It prints the airfield list as JSON.
- Create: `refdata/schema/airfields.schema.json`, `refdata/airfields/<Theater>.json` for every theater in
  `theaters.json`
- Create: `refdata/check/airfields.test.mjs`

**Interfaces:**
- **Produces** `airfields/<Theater>.json`:
  - `{ schemaVersion: 1, _comment, theater: "<Theater>", airfields: [ { dcsId: int|null, dcsName: string, aliases: string[], icao: string|null, icaoKind: "ICAO"|"PSEUDO"|"NONE", source: string } ] }`.
  - `aliases` holds the other names `crc-sync/data/icao.json` maps for this field (e.g. `"Incirlik AB"`).
  - There are no runway ends yet (Global Constraints).
- **pydcs directory per theater:** `caucasus, nevada, normandy, persiangulf, thechannel, syria, marianaislands, falklands, sinai, kola, afghanistan, germany`.
  - `MarianaIslandsWWII` and `Iraq` have no pydcs terrain. Their file holds the `icao.json` entries for them with
    `dcsId: null` and `source: "icao.json (no pydcs terrain)"`, or `airfields: []` if there are none.

- [ ] **Step 1: Write the failing test.** `airfields.test.mjs`:
  - one file per theater in `theaters.json`, each with `theater` equal to its file name;
  - `dcsId` unique within a file, and `dcsName` plus `aliases` unique within a file;
  - `icaoKind: "ICAO"` matches `/^[A-Z]{4}$/`, `"PSEUDO"` matches `/^[A-Z0-9]{4}$/`, and `"NONE"` has `icao: null`;
  - spot values from the resolutions doc:
    - Syria: `Incirlik` `dcsId: 16` `icao: "LTAG"`; `Adana Sakirpasa` id 2 `LTAF`; `Bassel Al-Assad` id 21 `OSLK`;
      `Khalkhalah` `OS69` `PSEUDO`; `Hatay` `LTDA`; `Hama` `OS58` `PSEUDO`;
    - no Syria entry is named `Raqqa` or `Qamishli`, and Syria's `Tel Nof` is `LLEK`;
    - Caucasus: `Batumi` `UGSB`;
    - PersianGulf: `Sirri Island` (its pydcs name) `OIBS`, `Abu Musa Island` `OIBA`, `Liwa AFB` `OMLW`;
    - Normandy (or wherever pydcs lists it): `Saint-Omer Wizernes` `LFQN`;
    - MarianaIslands: Tinian `PGWT`.
- [ ] **Step 2: Run it.** `cd refdata && nice -n 19 node --test check/airfields.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Write and run `import-pydcs.mjs`** for each theater.
- [ ] **Step 4: Fill in the ICAO codes.**
  - First by matching each `dcsName`, then each `crc-sync/data/icao.json` key, to its code. Unmatched `icao.json`
    keys become `aliases` of the field they name.
  - Then apply every correction in the resolutions doc's tables 2 and 3.
  - A code the doc marks unconfirmed (Mozdok, Kobuleti, Senaki, Gudauta, Novorossiysk, Krasnodar-Center) keeps its
    `icao.json` value, with `source: "icao.json, unconfirmed (SSOT-refdata-resolutions §3)"`.
- [ ] **Step 5: Check every old mapping survives.** Write a throwaway script (not committed) that confirms every
  `crc-sync/data/icao.json` key is a `dcsName` or alias in some file. Its output goes into the commit message: "N of
  105 keys mapped, M corrected: <list>".
- [ ] **Step 6: Run the tests.** The Step 2 command and `nice -n 19 npm test`. Expected: PASS.
- [ ] **Step 7: Commit.** Message: `feat(refdata): airfields per theater from pydcs c6e16c8, corrected ICAO`.

### Task 4: SAM systems, weapons, carrier types, aircraft types

**Files:**
- Create: `refdata/sam-systems.json` and its schema. A list of `{ shortName, name, detect[], launchers[], radars[], rangeNm, maxAltFt }`
  in **priority order**, the first match winning (from `tools/miztoyaml/sam.py:20-83`). Every value must equal
  `atobrief/data/sam_database.json`'s; stop and report any difference.
- Move: `data/weaponsdata.json` to `refdata/weapons/clsid-names.json`, as `{ schemaVersion: 1, _comment, names: { <CLSID>: <name> } }`.
- Create: `refdata/weapons/short-codes.json`:
  - `{ schemaVersion: 1, _comment, byDcsName: { <weapon name>: { cat, code: string|null } }, codes: { <code>: { name, full, cat } } }`;
  - `byDcsName` comes from `weapons.py`'s `_WEAPON_CAT`, and `codes` from `atobrief/public/js/loadout.js`'s
    `WEAPON_DB`, without `color`.
- Create: `refdata/carrier-types.json`:
  - `{ schemaVersion: 1, _comment, types: { <DCS ship type>: { name } } }`, from `CVN_NAMES` and `CARRIER_TYPES`,
    corrected per resolutions §1;
  - keys `CVN_71, CVN_72, CVN_73, Stennis, CVN_75, LHA_Tarawa, KUZNECOW, CV_1143_5, VINSON, Forrestal, hms_invincible, Essex`.
    Names for the new keys come from the resolutions doc. A key with no name there gets `name` equal to the key, with
    a `_comment` saying so.
- Move: `crc-desktop/app/data/aircraft-types.json` to `refdata/aircraft-types.json`, as
  `{ schemaVersion: 1, _comment, types: { <DCS type>: { label } } }`.
- Test: `refdata/check/cross.test.mjs`

- [ ] **Step 1: Write the failing test.** `cross.test.mjs`:
  - every `byDcsName[*].code` that is not null is a key of `codes`. This is the check that replaces the two "keep in
    sync" comments;
  - `sam-systems` has 9 entries, with `shortName`s unique;
  - `carrier-types` has no `CVN_74`, `CVN_76` or `CVN_77`;
  - `aircraft-types.types` has exactly the 51 keys of `crc-sync/config/sensor-specs.json` `radar` plus
    `carrierRadar`. Read that file in this one-off assertion; Task 9 turns it into a crc-sync test and this assertion
    is removed there.
- [ ] **Step 2: Run it.** `cd refdata && nice -n 19 node --test check/cross.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Create and move the files.** Consumers still read the old paths until Tasks 5, 6 and 9. The moved
  files are copies at this point, and those tasks delete the old ones.
- [ ] **Step 4: Run the tests.** The Step 2 command and `nice -n 19 npm test`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(refdata): SAM systems, weapons, carrier and aircraft types`.

### Task 5: miztoyaml reads `refdata/`

**Files:**
- Create: `tools/miztoyaml/refdata.py`
- Modify:
  - `projection.py:13-34`: `_TM` goes, and `dcs_to_latlon` takes its constants from refdata;
  - `build_doc.py:388-400`: `_THEATRE_OFFSET` goes;
  - `build_missions.py:13-58, 66, 163, 509, 537`: `AIRDROME_IDS` and `CVN_NAMES` go, and the theatre is threaded to
    the three lookups;
  - `build_doc.py:14, 24`;
  - `sam.py:20-83`: the `SamSystem` instances are built from refdata;
  - `weapons.py:12-18, 26-29, 218-252`.
- Delete: `data/weaponsdata.json`. The root `data/` keeps only `rosethorn-f16v2.dtc`.
- Test: `tools/tests/test_refdata.py`. Update the expectations in `test_projection.py`, `test_build_missions.py`,
  `test_build_doc.py`, `test_sam.py` and `test_weapons.py` that pinned the old wrong values.

**Interfaces:**
- **Produces** `tools/miztoyaml/refdata.py`:
  - `class RefdataError(Exception)`;
  - `def refdata_dir() -> Path`: `REFDATA_DIR` env, else `<repo>/refdata`;
  - `def theater(name: str) -> dict`, which raises `RefdataError("theater '<name>' not in refdata/theaters.json")`;
  - `def tm(name: str) -> dict`, which raises if the theater has no `tm`;
  - `def utc_offset_hours(name: str) -> float`;
  - `def airfield(theatre: str, dcs_id: int) -> dict | None`;
  - `def carrier_name(dcs_type: str) -> str | None`;
  - `def carrier_types() -> frozenset[str]`;
  - `def sam_systems() -> list[dict]`;
  - `def weapon_names() -> dict[str, str]`;
  - `def weapon_short_codes() -> dict`.
  - Each reads its file once and caches it. A missing file raises `RefdataError` naming the absolute path.

- [ ] **Step 1: Write the failing tests** in `test_refdata.py`:
  - `utc_offset_hours("Normandy") == 0`, `utc_offset_hours("Afghanistan") == 4.5`;
  - `airfield("Syria", 16)["icao"] == "LTAG"`, `airfield("Syria", 2)["dcsName"] == "Adana Sakirpasa"`,
    `airfield("PersianGulf", 4)["dcsName"] == "Al Dhafra AFB"`;
  - `dcs_to_latlon(0, 0, "Atlantis")` raises `RefdataError` matching `"theater 'Atlantis' not in refdata/theaters.json"`;
  - with `REFDATA_DIR` set to an empty temp dir, `theater("Syria")` raises `RefdataError` with that dir in the message;
  - `build_doc` for a mission on `Afghanistan` emits `local_offset_hours == 4.5`. Use the smallest existing fixture
    helper in `test_build_doc.py`.
- [ ] **Step 2: Run them.** `nice -n 19 python3 -m pytest tools/tests/test_refdata.py -v`. Expected: FAIL, no module.
- [ ] **Step 3: Write the code.**
  - Implement `refdata.py` and switch the consumers.
  - An airdrome id refdata does not know keeps today's `AF<id>` placeholder with a `log.warning`. It is not a guessed
    field, and the package still says which id it was.
- [ ] **Step 4: Run the tests.** `nice -n 19 python3 -m pytest tools/tests/ -v`. Expected: PASS. A changed expected
  value is updated only where the resolutions doc says the old value was wrong; name each one in the commit message.
- [ ] **Step 5: Commit.** Message:
  `refactor(miztoyaml): read theaters, airfields, carriers, SAM and weapons from refdata/`.

### Task 6: atobrief reads `refdata/`

**Files:**
- Modify: `atobrief/server.js:161`. `/data` goes; `app.use('/refdata/v1', express.static(refdataDir()))` comes in,
  after a start-up check.
- Create: `atobrief/refdata-dir.js`: `refdataDir(env = process.env): string`, plus
  `assertRefdata(dir): void`, which throws `refdata: cannot read <dir>/sam-systems.json` and the like for each
  file atobrief serves.
- Modify: `atobrief/public/js/app.js:671-678`.
  - It fetches `refdata/v1/sam-systems.json` and builds `window.SAM_DB` as `{ [shortName]: { range_nm: rangeNm, max_alt_ft: maxAltFt } }`,
    the same shape the readers at `app.js:399` and `views/view-ato.js:817` use today.
  - On failure it shows the existing toast with `"SAM table unavailable: threat rings are not drawn"`, instead of a
    silent `{}`.
- Modify: `atobrief/public/js/loadout.js:46-~105`.
  - `WEAPON_DB` is filled from `refdata/v1/weapons/short-codes.json` `codes` before the first decode.
  - `color` comes from one `CAT_COLOR` map in `loadout.js`, keyed by `cat`, with the colours `WEAPON_DB` uses today.
  - If the fetch fails, decoding shows `Unknown (code X)` as it does today, plus one toast
    `"weapon table unavailable"`.
- Delete: `atobrief/data/sam_database.json` and the `atobrief/data/` directory.
- Modify: `atobrief/Dockerfile`: `COPY --from=refdata . /refdata`.
- Modify: `.github/workflows/atobrief-docker.yml`: add `'refdata/**'` to `paths`, and `build-contexts: refdata=./refdata`
  to the build step.
- Test: `atobrief/test/refdata.test.js`

- [ ] **Step 1: Write the failing test.** `refdata.test.js`:
  - `refdataDir({})` ends with `/refdata` and exists;
  - `refdataDir({ REFDATA_DIR: '/x' }) === '/x'`;
  - `assertRefdata(emptyTmpDir)` throws, and the message includes the temp dir;
  - `assertRefdata(refdataDir({}))` does not throw.
- [ ] **Step 2: Run it.** `cd atobrief && nice -n 19 node --test test/refdata.test.js`. Expected: FAIL.
- [ ] **Step 3: Write the code** as listed above.
- [ ] **Step 4: Run the tests.** `nice -n 19 node --test test/refdata.test.js`. Expected: PASS.
- [ ] **Step 5: Check the browser side by hand.**
  - Run `cd atobrief && PORT=4000 npm start` and `curl -sf localhost:4000/refdata/v1/sam-systems.json | head -c 80`.
    Expected: JSON.
  - Load `Flashbang 1.6.yaml` (root, untracked) in the browser. Threat rings and loadouts draw as before.
- [ ] **Step 6: Check the image build.** `docker build --build-context refdata=../refdata -t atobrief-ssot .`
  succeeds.
- [ ] **Step 7: Commit.** Message: `refactor(atobrief): SAM and weapon tables from refdata/, served at /refdata/v1`.

### Task 7: crc-sync reads theaters from `refdata/`

**Files:**
- Create: `crc-sync/src/refdata.js`
- Modify: `crc-sync/src/theaters.js:45-70`
  - It reads `refdata/theaters.json` only, and maps `tm.lon0` to the `tmCentralMeridianDeg` field its callers
    already use, so no caller changes.
  - If `stateDir/theaters.json` exists, it throws
    `state/theaters.json is not allowed: theaters are refdata (refdata/theaters.json); delete the file`.
- Delete: `crc-sync/config/theaters.json`, `crc-sync/tests/theater-parity.test.mjs` (both sides now read one file)
- Modify:
  - the tests that pass `../config/theaters.json`: `mission-clock.test.mjs:281`, `theater-context.test.mjs:24`,
    `magnetic.test.mjs`, `conformance.test.mjs`, `terrain-build.test.mjs`, `tuning-defaults.test.mjs` and
    `ltag-runway-course.test.mjs`. They pass `../../refdata/theaters.json`;
  - `loadTheaters(override)` keeps reading a single file for tests, now in the refdata shape;
  - `tools/terrain/cli.js:38`, `validate-core.js:79` and `build-core.js:69`: the messages say `refdata/theaters.json`;
  - `tools/soak/host-client.js:47`: it writes a `refdata-empty/theaters.json`
    (`{ schemaVersion: 1, defaultTransitionAltFt: 18000, theaters: {} }`) and sets `CRCSYNC_REFDATA_DIR` to it,
    instead of `config-empty/theaters.json`.
- Modify: `crc-sync/Dockerfile`: `COPY --from=refdata . /refdata`.
- Modify: `.github/workflows/crc-sync-docker.yml`: add `'refdata/**'` to `paths`, and `build-contexts: refdata=./refdata`.
  `deploy.yml` is unchanged.
- Test: `crc-sync/tests/refdata.test.mjs`

**Interfaces:**
- **Produces** `crc-sync/src/refdata.js` (CommonJS):
  - `refdataDir(env): string`: `CRCSYNC_REFDATA_DIR`, then `REFDATA_DIR`, then `path.join(__dirname, '../../refdata')`;
  - `readRefdata(rel, env): any`, which throws `Error("[refdata] cannot read <abs>: <reason>")`.
  - It reads at call time, never at require time (`tests/no-require-time-config.test.mjs`).
- **Consumes:** `refdata/theaters.json` (Task 2).

- [ ] **Step 1: Write the failing tests.** `refdata.test.mjs`:
  - `readRefdata('theaters.json', {}).theaters.Syria.utcOffsetHours === 3`;
  - `readRefdata('theaters.json', { CRCSYNC_REFDATA_DIR: tmp })` throws a message containing `tmp`;
  - `loadTheaters(undefined, { CRCSYNC_STATE_DIR: dirWithTheatersJson })` throws, matching `/state\/theaters.json is not allowed/`;
  - `loadTheaters(undefined, {}).Syria.tmCentralMeridianDeg === 39`.
- [ ] **Step 2: Run them.** `cd crc-sync && nice -n 19 node --test tests/refdata.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Write the code** as listed above.
- [ ] **Step 4: Run the tests.**
  `nice -n 19 node --test tests/refdata.test.mjs tests/mission-clock.test.mjs tests/theater-context.test.mjs tests/magnetic.test.mjs tests/conformance.test.mjs tests/terrain-build.test.mjs tests/tuning-defaults.test.mjs tests/ltag-runway-course.test.mjs tests/no-require-time-config.test.mjs`.
  Expected: PASS.
- [ ] **Step 5: Run the soak selfcheck** (it touches `tools/soak/host-client.js`).
  `nice -n 19 npm run soak:selfcheck`. Expected: every detector fires.
- [ ] **Step 6: Check the image build.** `docker build --build-context refdata=../refdata -t crc-sync-ssot .`
  succeeds. Then
  `docker run --rm -e CRCSYNC_REFDATA_DIR=/nope crc-sync-ssot node -e "require('./src/theaters').loadTheaters()"`
  exits non-zero with `/nope` in the error.
- [ ] **Step 7: Commit.** Message: `refactor(crc-sync): theaters from refdata/, state override refused`.

### Task 8: crc-sync's airfield ICAO lookup from `refdata/`

**Files:**
- Create: `crc-sync/src/airfields.js`
- Modify:
  - `crc-sync/src/grpc-client.js:152`: `this._icao` goes;
  - `:628-645`: `_getAirbases` returns `icao: null`;
  - `fetchMissionData` (around `:600`) fills `icao` after both settle, through `airfields.icaoFor(theatre, displayName, internalName)`.
- Modify: `crc-sync/src/efsp/facility-rules.js:18,36` and `divert-destination.js`.
  - `icaoByName` becomes `icaoByName: () => Record<string,string>`, built for the current theater from `airfields.js`.
  - The caller passes the current theater the way it already passes `airportIcaos`.
- Delete: `crc-sync/data/icao.json`. Update the comments that name it in `state-paths.js`, `terrain-grid.js` and
  `divert-destination.js`.
- Test: `crc-sync/tests/airfields.test.mjs`. Update the existing divert-destination tests to the function form.

**Interfaces:**
- **Produces** `crc-sync/src/airfields.js`:
  - `createAirfieldIndex(env) -> { icaoFor(theater: string|null, ...names: (string|undefined)[]): string|null, namesToIcao(theater: string|null): Record<string,string> }`.
  - It reads `refdata/airfields/<theater>.json` on first use per theater.
  - **A theater with no file gives `null` and `{}` and logs once.** It is not an error: DCS may run a map refdata has
    not imported yet, and an unknown field is "no ICAO", not a guess.
  - The match is exact on `dcsName` or `aliases`. There is no case folding and no prefix match.
- **Consumes:** `readRefdata` (Task 7) and `refdata/airfields/*.json` (Task 3).

- [ ] **Step 1: Write the failing tests.** `airfields.test.mjs`:
  - `icaoFor('Syria', 'Incirlik') === 'LTAG'`, and `icaoFor('Syria', undefined, 'Incirlik AB') === 'LTAG'`, which is
    an alias;
  - `icaoFor('Syria', 'incirlik') === null` (exact only);
  - `icaoFor('Atlantis', 'Incirlik') === null`;
  - `icaoFor(null, 'Incirlik') === null`;
  - `namesToIcao('Syria')['Hatay'] === 'LTDA'`.
- [ ] **Step 2: Run them.** `cd crc-sync && nice -n 19 node --test tests/airfields.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Write the code** as listed above.
- [ ] **Step 4: Run the tests.**
  - `nice -n 19 node --test tests/airfields.test.mjs`, plus every test file that
    `grep -l "divert\|icao" tests/*.test.mjs` lists.
  - Then the crc-desktop side, which reads crc-sync files:
    `cd ../crc-desktop && nice -n 19 node --test tests/e2e-boot.test.mjs`.
  - Expected: PASS.
- [ ] **Step 5: Run the wire check.** `cd ../crc-sync && npm run wire:record -- --check` (or the test
  `tests/wire-protocol.test.mjs`). Expected: no change.
- [ ] **Step 6: Commit.** Message: `refactor(crc-sync): airfield ICAO from refdata/ per theater, exact match`.

### Task 9: Aircraft types reach crc-desktop through crc-sync; crc-sync's config names only refdata types

**Files:**
- Modify: `crc-sync/src/app/http-routes.js`. Add `GET /api/refdata/v1/aircraft-types.json`.
  - It serves exactly that file, read through `readRefdata`, with an ETag.
  - It is a whitelist of one, not a directory mount.
  - It is behind the same auth as `/api/client-config`.
- Modify: `crc-desktop/app/proxy-routes.js:10-31`: add the path.
- Modify: `crc-desktop/app/public/js/app.js` `loadStaticData`.
  - It fetches `/api/refdata/v1/aircraft-types.json` after sign-in, where `maptiler-key.js` fetches the client
    config, and calls `setAircraftTypes(json.types)`.
  - On failure it logs once. `typeText` already falls back to the DCS type string, which is the real value, not a
    guess.
- Delete: `crc-desktop/app/data/` (the last file), the `/data/` route in `crc-desktop/app/server.js:158-168` and
  `DATA_DIR`, and `crc-desktop/tests/static-data-json.test.mjs`.
- Modify: `refdata/check/cross.test.mjs`: remove the sensor-specs assertion (Task 4).
- Create: `crc-sync/tests/config-names-refdata-types.test.mjs`
- Test: crc-desktop's proxy-route test (`tests/*proxy*`) gains the path.

- [ ] **Step 1: Write the failing tests.**
  - `config-names-refdata-types.test.mjs`:
    - every key of `config/sensor-specs.json` `radar` and `carrierRadar` is in `refdata/aircraft-types.json` `types`
      or `refdata/carrier-types.json` `types`;
    - every `config/efsp-carriers.json` hull `match.type` is a key of `refdata/carrier-types.json` `types`.
  - The proxy test asserts `/api/refdata/v1/aircraft-types.json` is forwarded.
- [ ] **Step 2: Run them.**
  `cd crc-sync && nice -n 19 node --test tests/config-names-refdata-types.test.mjs`, and the proxy test in
  crc-desktop. Expected: FAIL. The proxy fails; the config test may pass already, and that is fine.
- [ ] **Step 3: Write the code** as listed above.
- [ ] **Step 4: Run the tests.** Both again, plus `cd refdata && nice -n 19 npm test` and
  `cd crc-desktop && nice -n 19 node --test tests/packaging-config.test.js`. Expected: PASS.
- [ ] **Step 5: Check by hand.** Restart the local crc-sync (standing rule) and check with
  `curl -sf -H "Authorization: Bearer <dev token>" localhost:3000/api/refdata/v1/aircraft-types.json | head -c 80`.
  Tell the human their crc-desktop window needs a reload to see the labels. Do not restart it.
- [ ] **Step 6: Commit.** Message: `refactor: aircraft types served by crc-sync from refdata/, client bundle removed`.

### Task 10: Pin it, document it

**Files:**
- Create: `crc-sync/tests/no-reference-copies.test.mjs`. It lives in crc-sync because crc-sync's suite already
  reads across the repo.
- Modify: `CLAUDE.md`:
  - a `refdata/` entry under Repository Overview and under Commands (`cd refdata && npm test`);
  - crc-sync's `config/`/`data/` paragraph (theaters moved, `state/theaters.json` refused);
  - atobrief's `loadout.js` line, which "decodes short loadout codes from refdata", not CLSIDs;
  - the docker paragraph: the four images take a `refdata` build context.
- Modify: `docs/wip/SSOT.md` §0 and `docs/wip/DES-SSOT.md` §8. Mark phases 0 and 1 done and record the carrier-types
  deviation:
  - the hull config stayed crc-sync config;
  - refdata holds DCS carrier types.

- [ ] **Step 1: Write the test.** `no-reference-copies.test.mjs`:
  - **None of these paths exist:** `crc-sync/data/icao.json`, `crc-sync/config/theaters.json`,
    `crc-desktop/app/data`, `atobrief/data/sam_database.json`, `data/weaponsdata.json`,
    `docs/atobrief/default_freq`.
  - **No tracked `*.py`, `*.js` or `*.mjs` file outside `refdata/` and outside test fixtures contains**
    `AIRDROME_IDS`, `_THEATRE_OFFSET`, `CVN_NAMES`, `WEAPON_DB = {`, `_WEAPON_CAT: dict`, `"OSLK"` or `"LTAG": {`.
  - It uses `git ls-files` through `execFileSync`.
- [ ] **Step 2: Run it.** `cd crc-sync && nice -n 19 node --test tests/no-reference-copies.test.mjs`. Expected:
  PASS. If it fails, a copy survived: remove it in the task that owns it, not here.
- [ ] **Step 3: Update the docs** as listed above.
- [ ] **Step 4: Commit.** Message: `test(ssot): pin that the reference copies are gone; docs`.

### Task 11: Full verification before the merge

- [ ] **Step 1: Run every suite once.**
  ```
  nice -n 19 npm test   # in crc-sync, crc-desktop, atobrief, sourcedcs-web and refdata
  nice -n 19 python3 -m pytest tools/tests/
  ```
  Then run `npm run freeze` in crc-sync. Expected: all PASS, and the freeze goldens are unchanged.
- [ ] **Step 2: Boot against prod's state.** Boot the branch's crc-sync against a copy of prod `state/`, read
  read-only over `ssh sdcs-prod` (standing rule). Expected: it starts, and the log shows the theater table loaded
  with no `state/theaters.json` refusal.
- [ ] **Step 3: Report.** Hand the branch over for the human's review and merge; do not merge it. Include:
  - the commit list;
  - the corrected values per Task 3, Step 5;
  - the release note that the next crc-desktop release must ship with this crc-sync, because the client no longer
    bundles aircraft types. An old client still has its bundle, so the order is safe either way.
