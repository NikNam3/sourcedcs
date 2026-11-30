# SSOT phase 5, step 1: theaters, airfields, weapons and units in the SOT

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the shared data in `refdata/` moves into four SOT domains: theaters, airfields, weapons and units (SAM
first). crc-sync, atobrief and the SOT's own sim domain read from there. `refdata/` stays in the repo, unread,
until the human has seen everything work.

**Architecture:**
- **The four domains.**
  - Each holds records keyed by a string.
  - A change is `{op: 'put', key, record}` or `{op: 'delete', key}`, checked by the domain's own rules.
  - A read returns the whole collection.
  - One small shared helper builds the op envelope and the record store. The rules stay per domain.
- **Changes come from app `admin`.**
  - The human sends them with `SOT_KEY_ADMIN` and `sot/tools/send.ts`.
  - A one-shot `import-reference.ts` fills the domains from today's files.
- **Readers read on demand, never by subscription.**
  - crc-sync reads at start and at every mission load. The answers feed the mission picture.
  - atobrief's server reads when its browser asks.
  - The sim domain reads its own table at start, and in-process whenever a theater change commits.

**Tech Stack:** as phases 3 and 4.

**Spec:** `docs/wip/DES-SSOT-P05.md` (approved 2026-11-30). Also read DES-SSOT §4 and ADR 0169, which shows how a
domain with records, refusals and `result` is built. The phase 4 domains are the working pattern:
`sot/src/domains/flight-plans/` and `bookings/`.

## Global Constraints

- **Branch and commits.**
  - Work on branch `ssot-p05` in a worktree, based on local `main`. Phases 0-4 are unpushed.
  - One commit per task, ending with the session's attribution line.
- **Tests.**
  - Run them with `nice -n 19`, and only the files the task names.
  - The full suites, `soak:selfcheck` and Playwright (sharded, at most 2 lanes) run once, in Task 9.
- **`refdata/` is not deleted, and nothing but the import reads it after this step** **(human)**. Each app gets a
  guard test that fails if its runtime code reads a `refdata` path.
- **Ops and reads, the same for every item.**
  - Body: `{op: 'put', key: string, record: object}` or `{op: 'delete', key: string}`.
  - Event payload: `{op, key}`.
  - Read: `OK [{key, record}, ...]` sorted by key, `asOf` now. An empty collection is `OK []`.
- **Refusals.**
  - 400 `invalid body` with a detail naming the field: a bad record.
  - 404 `'<Thing> not found'`: deleting a key that is not there.
  - 409: a cross-record rule, with the texts named in each task.
- **Senders.** Every item has senders `{'admin'}`. App ids come only from `SOT_KEY_<APP>`. `SOT_KEY_ADMIN` and
  `SOT_KEY_ATOBRIEF` go to the `sot` service. `SOT_KEY_ATOBRIEF` also goes to atobrief, together with
  `ATOBRIEF_SOT_URL=http://sot:3100`.
- **No copy anywhere.** No baked file and no disk cache of an SOT answer. The last answer is kept in memory only, and
  marked old while the SOT is unreachable.
- **The SOT down.** Apps start and show the error. Nothing guesses a value.
- **No wire change.** The frames keep their shapes. If one changes, run `wire:record` and follow ADR 0103.
- **No god files** (about 300 lines). Secrets: never edit `infra/.env`; new variables go into `.env.example`, empty.

## Review Focus

1. **A theaters or airfields answer that arrives after the mission load.** Expected: the mission picture re-runs.
   The ICAO codes appear, and the `theater` frame (transition altitude, variation, convergence) is sent again.
   Nothing waits on a timeout. Test in Task 6.
2. **crc-sync and atobrief start with the SOT down.** Expected:
   - crc-sync: transition altitude null, ICAO codes null, one log line each;
   - atobrief: `/refdata/v1/...` answers 503;
   - neither exits, and neither reads `refdata/`.
   Tests in Tasks 6 and 7.
3. **A theater UTC offset change made through the API.** Expected: the SOT's `sim.time` uses the new offset from
   its next answer on, with no restart. Test in Task 1.
4. **The import run twice, or into a domain that already has records.** Expected: it refuses before sending anything.
   Test in Task 5.
5. **Deleting a theater that airfields still name.** Expected: 409. Test in Task 2.

---

### Task 1: The record-ops helper and the `theaters` domain; sim reads its offsets from it

**Files:**
- Create:
  - `sot/src/domains/record-ops.ts`;
  - `sot/src/domains/theaters/{domain,validate}.ts`;
  - `sot/migrations/theaters/0001_theaters.sql`.
- Modify:
  - `sot/src/start.ts`, `sot/src/sim/wire-sim.ts`, `sot/src/sim/clock.ts`: offsets come from a provider;
  - `sot/src/domains/served.ts`.
- Delete: `sot/src/refdata/theaters.ts` (and its test). The SOT keeps no file reader.
- Test: `sot/tests/record-ops.test.ts`, `sot/tests/theaters.test.ts`, `sot/tests/sim-clock.test.ts`.

**Interfaces:**
- **Produces, in `record-ops.ts`:**
  - `parseRecordOp(body: unknown): {ok: true; value: {op: 'put'; key: string; record: Record<string, unknown>} | {op: 'delete'; key: string}} | {ok: false; detail: string}`.
    `key` is a non-empty string of at most 128 characters.
  - `createRecordTable(schema: string, table: string)`, returning
    `{ all(db): Promise<{key: string; record: unknown}[]>; has(tx, key): Promise<boolean>; put(tx, key, record): Promise<void>; delete(tx, key): Promise<boolean> }`.
    Its rows are `(key text primary key, record jsonb not null)`.
  - `createRecordItem({ table, notFound: string, validateRecord(key, record): {ok: true; value} | {ok: false; detail}, rules?(tx, op): Promise<void> }): ItemDef`.
    - senders `{'admin'}`;
    - `rules` throws `DomainRefusal(409, …)`;
    - `delete` of an unknown key is `DomainRefusal(404, notFound)`;
    - payload `{op, key}`;
    - read as in the Global Constraints.
- **Produces, the theaters domain:** `createTheatersDomain(): Domain`, domain `theaters`, item `all`.
  - **The key** is the DCS theater name.
  - **`validateRecord`** follows `refdata/schema/theaters.schema.json`'s theater entry:
    - `utcOffsetHours`: a number from -12 to 14;
    - `transitionAltFt`: an integer of at least 0;
    - `tm`: `{lon0, fe, fn, k0}`, optional;
    - `magneticVariation`: `{fixedDeg}` or `{offsetDeg}`, optional;
    - `terrainExtent`: `{xMin, xMax, zMin, zMax}`, optional, with min < max;
    - no other keys.
  - **The cross-record rule** (`rules`) is set in Task 2: delete is refused while an airfield names the theater.
    Leave a hook for it.
- **Produces, sim:**
  - `readUtcOffsets(db): Promise<ReadonlyMap<string, number>>` (in `domains/theaters/`);
  - `createSimClock` takes `offsets: () => ReadonlyMap<string, number>`;
  - `startSot` loads the map after the migrations, then reloads it on `hub.subscribe(['theaters.all'], …)`. That is
    in-process, not an app stream.

- [ ] **Step 1: Write the failing tests.**
  - `record-ops.test.ts`: the envelope's good and bad cases; a put then all; a delete of an unknown key is 404.
  - `theaters.test.ts`:
    - a put of a valid record;
    - a bad `utcOffsetHours` and an unknown key are 400;
    - read sorted.
  - `sim-clock.test.ts`: "an offset change takes effect at the next answer" (Review Focus 3): the provider's map
    changes, and `answer().value.localMs` follows.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, plus `sim-domain.test.ts`, `wire-sim.test.ts`, `p04-e2e.test.ts` and `migrate.test.ts`,
  then `typecheck`, `lint` and `format:check`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sot): the theaters domain; sim reads its UTC offsets from it`

### Task 2: The `airfields` domain

**Files:**
- Create:
  - `sot/src/domains/airfields/{domain,validate,rules}.ts`;
  - `sot/migrations/airfields/0001_airfields.sql`.
- Modify: `sot/src/domains/theaters/domain.ts` (its delete rule).
- Test: `sot/tests/airfields.test.ts`.

**Interfaces:**
- **Produces:** `createAirfieldsDomain(): Domain`, domain `airfields`, item `all`.
- **The key** is `<theater>/<dcsId>`, and it must match the record's `theater` and `dcsId`.
- **`validateRecord`** follows `refdata/schema/airfields.schema.json`'s airfield entry plus `theater`:
  - `theater`, `dcsId` (a positive integer), `dcsName`, `aliases` (strings), `icao`, `icaoKind`
    (`ICAO` | `PSEUDO` | `NONE`), `source`;
  - `icao` is null exactly when `icaoKind` is `NONE`.
- **`rules`** (409), port `refdata/check/`'s airfield cross-checks:
  - the theater exists in `theaters`: `'Theater <t> not found'`;
  - `icao` is unique within a theater among `ICAO` and `PSEUDO` rows: `'ICAO <x> is already airfield <key>'`;
  - `dcsName` and the aliases are unique within a theater: `'Name <n> is already airfield <key>'`.
- **The theaters delete rule:** `'Theater <t> still has <n> airfields'` (409, Review Focus 5).

- [ ] **Step 1: Write `airfields.test.ts`.** One case per rule. Also: a key that does not match the record is 400, and
  the theater delete rule.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it, plus `theaters.test.ts`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sot): the airfields domain with its cross-record rules`

### Task 3: The `weapons` domain (three items)

**Files:**
- Create:
  - `sot/src/domains/weapons/{domain,validate}.ts`;
  - `sot/migrations/weapons/0001_weapons.sql` (three tables).
- Test: `sot/tests/weapons.test.ts`.

**Interfaces:**
- **Produces:** `createWeaponsDomain(): Domain`, domain `weapons`, with three items:
  - `all`: the key is a DCS CLSID, the record `{name: string}`;
  - `codes`: the key is the squadron's loadout code (today's `short-codes.json` `codes` keys), the record
    `{name: string, full: string, cat: string}`;
  - `dcs-names`: the key is a DCS weapon name (today's `byDcsName` keys), the record `{cat: string, code: string | null}`.
- **Rules:**
  - a `dcs-names` record whose `code` is not null must name an existing `codes` key: 409
    `'Code <c> not found'`;
  - deleting a `codes` row that a `dcs-names` row names is 409 `'Code <c> is used by <name>'`.
- Match each `cat` value against the values the current file uses. List them in the validator, and tell the
  reviewer the list.

- [ ] **Step 1: Write `weapons.test.ts`.** A put and read for each item, plus both rules.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sot): the weapons domain: names, loadout codes, DCS-name lookup`

### Task 4: The `units` domain (SAM first)

**Files:**
- Create:
  - `sot/src/domains/units/{domain,validate}.ts`;
  - `sot/migrations/units/0001_units.sql`.
- Test: `sot/tests/units.test.ts`.

**Interfaces:**
- **Produces:** `createUnitsDomain(): Domain`, domain `units`, item `all`.
- **The key** is `<kind>/<name>`, and it must match the record.
- **`kind`**: only `SAM` is known. Any other kind is 400 `'unknown unit kind <k>'`.
- **The `SAM` record:** `{kind: 'SAM', shortName, name, detect: string[], launchers: string[], radars: string[], rangeNm: number > 0, maxAltFt: integer > 0, priority: integer >= 0}`.
- **Rule:** `priority` is unique among `SAM` records: 409 `'Priority <p> is already <key>'`.

- [ ] **Step 1: Write `units.test.ts`.** A put and read; an unknown kind; a key mismatch; a duplicate priority.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sot): the units domain, SAM systems first`

### Task 5: Register the four domains, the keys, the send and import tools

**Files:**
- Create:
  - `sot/tools/send.ts`;
  - `sot/tools/import-reference.ts`.
- Modify:
  - `sot/src/domains/served.ts`;
  - `infra/docker-compose.yml`: `SOT_KEY_ADMIN` and `SOT_KEY_ATOBRIEF` to `sot`;
  - `.env.example`;
  - `infra/tests/sot-compose.test.js`;
  - `sot/README.md`.
- Test:
  - `sot/tests/p05-e2e.test.ts`;
  - `sot/tests/import-reference.test.ts`, which imports the real `refdata/` into PGlite through the app.

**Interfaces:**
- **`served.ts`** registers `[sim, flight-plans, bookings, theaters, airfields, weapons, units]`.
- **`send.ts <domain> <item> '<json>'`**:
  - env `SOT_URL` (default `http://127.0.0.1:3100`), `SOT_KEY_ADMIN` and `SOT_ACTOR_NAME`;
  - a plain `fetch` with `X-SOT-Actor {sub: null, name}`;
  - prints `seq` or the refusal, and exits non-zero on a refusal.
- **`import-reference.ts <refdata-dir>`**:
  - the same env as `send.ts`;
  - first it `get`s all six items, and refuses (exit 2, sending nothing) if any has a record (Review Focus 4);
  - then it sends puts in this order: theaters; airfields (each theater's file, with `theater` added); weapons
    `codes`, `dcs-names`, `all`; units (each SAM system in file order, `priority` = its index, key `SAM/<shortName>`);
  - it stops at the first refusal, printing the key and the error;
  - at the end it prints the counts per item.

- [ ] **Step 1: Write the tests.**
  - `p05-e2e.test.ts`: a theater put is seen in `sim.time` (offset); app `crc-sync` sending to theaters is 403.
  - `import-reference.test.ts`: importing `../refdata` gives 14 theaters, every airfield, 1265 weapons, the code
    rows and 9 SAM units; a second run refuses.
  - The compose test: both keys are on `sot`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, plus `node --test infra/tests/*.test.js`, and sot's `typecheck`, `lint` and
  `format:check`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sot): theaters, airfields, weapons and units are served; admin key, send and import tools`

### Task 6: crc-sync reads theaters and airfields from the SOT

**Files:**
- Create:
  - `crc-sync/src/reference-reader.js`;
  - `crc-sync/tests/reference-reader.test.mjs`;
  - `crc-sync/tests/no-refdata-read.test.mjs` (guard).
- Modify:
  - `crc-sync/src/theaters.js`: from the answer, not a file;
  - `crc-sync/src/airfields.js`: the same;
  - `crc-sync/src/theater-context.js`;
  - `crc-sync/src/magnetic.js` and `crc-sync/src/terrain-grid.js`, wherever they read the table;
  - `crc-sync/src/efsp/divert-destination.js`;
  - `crc-sync/src/sim/mission-picture.js`;
  - `crc-sync/src/app/sim-wiring.js` (or `sot-collections.js`);
  - `crc-sync/src/app/http-routes.js`: aircraft types from `config/`;
  - `crc-sync/src/app.js`: no growth past 301 lines.
- Move:
  - `refdata/aircraft-types.json` → `crc-sync/config/aircraft-types.json` (a copy into crc-sync's own config; the
    refdata original stays, unread);
  - `refdata/carrier-types.json` → `crc-sync/config/naval-types.json`, renaming every user and
    `tests/config-names-refdata-types.test.mjs`.
- Modify, `crc-sync/tools/terrain/cli.js`: `--extent xMin,xMax,zMin,zMax` replaces `loadTheaters`. Without it, the
  tool exits 2 with `"pass --extent (and push the same values to the SOT: infra/RUNBOOK.md)"`.
- Delete: `crc-sync/src/refdata.js` and `tests/no-reference-copies.test.mjs` (the new guard replaces it).
- Test:
  - `reference-reader.test.mjs`;
  - `mission-picture.test.mjs`, `theater-context.test.mjs`, `airfields.test.mjs`;
  - the terrain cli tests;
  - `app-boot.test.mjs`.

**Interfaces:**
- Consumes: `createSot(env)` and the sot-client `get`.
- **Produces:** `createReferenceReader({ sot, onAnswer })`, returning
  `{ refresh(): Promise<void>; theaters(): Known | null; airfields(): Known | null }`.
  - `refresh` gets `theaters/all` and `airfields/all`, one at a time, and keeps the answers.
  - It calls `onAnswer` after each.
  - It runs at start and on every own mission-load.
  - `sot === null` keeps both `null`.
- **The theater table** for `TheaterContext`, `magnetic` and `terrain-grid` is built from `theaters()`, an object by
  name, or `{}` with no answer. `icaoFor(theater, ...names)` reads `airfields()` synchronously.
- **The mission picture** gains `noteReference()`. A new reference answer re-runs `onReady` when a picture exists
  (Review Focus 1).
- **With no answer:**
  - the transition altitude is null, as in phase 3;
  - convergence is unknown;
  - the variation override is absent;
  - ICAO is null;
  - one log line per kind.
- **The guard** fails if any file under `crc-sync/src/` contains `refdata/` or `readRefdata`.

- [ ] **Step 1: Write the failing tests.**
  - `reference-reader.test.mjs`:
    - refresh order;
    - an old answer is kept;
    - `null` sot.
  - `mission-picture.test.mjs`: a late airfields answer re-tags the ICAO codes (Review Focus 1).
  - `app-boot.test.mjs`: boots with no SOT and does not throw (Review Focus 2).
  - The guard.
  - The terrain cli: `--extent` is parsed, and the tool refuses without it.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the named tests, plus `no-require-time-config.test.mjs`, `wire-protocol.test.mjs` and
  `soak:selfcheck`, since the soak host builds a theater table.** Fix the soak host so it feeds its Soak theater
  through the same reader shape. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(crc-sync): theaters and airfields come from the SOT; aircraft and naval types are crc-sync config`

### Task 7: atobrief reads SAM units and weapon codes from the SOT

**Files:**
- Create:
  - `atobrief/sot.js`;
  - `atobrief/reference-route.js`;
  - `atobrief/test/reference-route.test.js`;
  - `atobrief/test/no-refdata-read.test.js` (guard).
- Modify:
  - `atobrief/server.js`;
  - `atobrief/package.json`: `"sot-client": "file:../sot-client"`;
  - `atobrief/Dockerfile`: the `sotclient` context;
  - `.github/workflows/atobrief-docker.yml`: the `sotclient` context, and `sot-client/**` in `paths`;
  - `infra/docker-compose.yml`, atobrief service: `ATOBRIEF_SOT_URL` and `SOT_KEY_ATOBRIEF`;
  - the `public/js/*` comments that name `refdata/`.
- Delete: `atobrief/refdata-dir.js` and its tests.

**Interfaces:**
- **Produces:** `getSot()` and `setSotForTest()`, as `sourcedcs-web/sot.js`.
- **`/refdata/v1/sam-systems.json`** answers today's file shape from `get('units', 'all')`:
  - `{schemaVersion: 1, systems: [...]}`, kind `SAM` only, sorted by `priority`, the record fields without `kind` and
    `priority`.
- **`/refdata/v1/weapons/short-codes.json`** answers `{schemaVersion: 1, codes, byDcsName}` from `get('weapons', 'codes')`
  and `get('weapons', 'dcs-names')`.
- Any other path under `/refdata/v1` is 404.
- **No answer, or no SOT:** 503 `{error: 'reference data unavailable'}`. An old answer is served with the header
  `X-SOT-As-Of: <asOf>`.
- atobrief starts with the SOT down (Review Focus 2).
- **The guard** fails if atobrief's server code reads a `refdata` path.

- [ ] **Step 1: Write the failing tests.** A fake SOT answers the two shapes, byte-compatible with what
  `public/js/app.js` and `loadout.js` parse. No SOT → 503. The guard.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, plus atobrief's full `npm test`** (87 tests, fast). Expected: PASS.
- [ ] **Step 5: Commit.** `feat(atobrief): SAM systems and loadout codes come from the SOT`

### Task 8: The harness SOT gets the reference data

**Files:**
- Modify:
  - `crc-desktop/e2e/helpers/sync-supervisor.js` (or the harness start): after the harness SOT is up, run
    `sot/tools/import-reference.ts ../refdata` with a harness `SOT_KEY_ADMIN`;
  - `crc-desktop/e2e/helpers/harness-env.js`.
- Test: the specs that use a theater or ICAO, one at a time, in particular `airspace-server`, `u6-block-altitude`,
  `airspace-panel` and `carrier-map`.

- [ ] **Step 1: Wire the import into harness start.** A failure stops the harness with the tool's message.
- [ ] **Step 2: Run each named spec alone:** `cd crc-desktop && E2E_LANE=1 nice -n 19 npx playwright test e2e/<spec>`.
  Expected: PASS.
- [ ] **Step 3: Commit.** `test(e2e): the harness SOT imports the reference data at start`

### Task 9: ADR 0170, docs, full runs, rehearsal

**Files:**
- Create: `docs/adr/0170-shared-data-lives-in-the-sot.md`. It amends DES-SSOT §4 rule 5 and ADR 0168's UTC
  offset source.
- Modify:
  - `docs/wip/DES-SSOT.md` (§8 status);
  - `docs/wip/SSOT-HANDOFF.md`;
  - `CLAUDE.md`: the refdata bullet becomes "kept until step 5, read by nothing"; the sot, crc-sync and atobrief
    bullets; the env table (`SOT_KEY_ADMIN`, `SOT_KEY_ATOBRIEF`, `ATOBRIEF_SOT_URL`);
  - `infra/RUNBOOK.md`:
    - the import command;
    - sending a change by hand;
    - the terrain tools with `--extent` plus the matching `send`;
    - checking `theaters/all` before the readers deploy.

- [ ] **Step 1: Write the docs.**
- [ ] **Step 2: Run the full suites, `nice -n 19`.** sot (`test`, `typecheck`, `lint`, `format:check`),
  sot-client, refdata (still checked, still present), sourcedcs-web, crc-sync, crc-desktop, atobrief, infra and
  `soak:selfcheck`. Expected: all PASS.
- [ ] **Step 3: Run Playwright in full,** sharded, 2 lanes. Expected: PASS, apart from load-sensitive tests that
  pass alone.
- [ ] **Step 4: Rehearse.** A harness SOT, then the import from `refdata/`, then crc-sync with the fake DCS
  (Syria). Expected:
  - the `theater` frame carries Syria's transition altitude of 10000;
  - Incirlik's ICAO is LTAG;
  - atobrief's `/refdata/v1/sam-systems.json` answers 9 systems in order.
  Then stop the SOT. Expected: crc-sync keeps the old answer marked old, and atobrief answers from memory with
  `X-SOT-As-Of`.
- [ ] **Step 5: Commit.** `docs(ssot): ADR 0170 shared data lives in the SOT; phase 5 step 1 status`
- [ ] **Step 6: Hand off to the human.** Merge locally only. `refdata/` is deleted later, when the human says so.
