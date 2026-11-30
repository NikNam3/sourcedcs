# DES-SSOT-P05: shared data into the SOT, step 1: theaters, airfields, weapons, units

Status: design, 2026-11-30. Phase 5 of `docs/wip/DES-SSOT.md` (§8), re-scoped in conversation with the maintainer.
Decisions marked **(human)** were made by the maintainer on 2026-11-30. The rest is the designer's call and can be
overruled.

Read first: DES-SSOT §4 (the rules), ADR 0167 (the SOT), ADR 0169 (phase 4: domains with records, refusals, `result`).

## 1. Intent

`refdata/` came out of phase 1. It holds files thought of as "fixed reference data", changed only by pull request,
baked into every image so that crc-sync could work without the SOT. The maintainer has rejected both of those
assumptions **(human)**:

- **The data is not fixed.** Values such as a theater's UTC offset or transition altitude change. They will mostly
  change on a pull request, but they do not have to.
- **crc-sync does not have to work without the SOT.** It only has to start and show the matching error.

So **shared data lives only in the SOT**, like everything else. A change is a change request to the SOT's API:
"send a UTC offset change request when I want to change the UTC offset" **(human)**. `refdata/` goes.

**Reads are ordinary requests, not a subscription** **(human)**. An app reads a value when it needs it, or once at
start. A change made while things run reaches an app at its next ordinary read, or at its restart. "Nobody has to
keep listening for a value change." The change stream stays only for truly live data (sim time, the mission,
flight plans, bookings).

### Phase 5 is three steps, each with its own short plan **(human)**

1. **This design:** theaters, airfields, weapons and units (SAM systems now) into the SOT; `refdata/` goes.
2. **Frequencies**, published and live in one SOT domain. A controller's edit becomes crc-sync's change request,
   keyed by airfield and service. Its own short design comes before its plan.
3. **Airspace definitions** in the SOT. crc-sync and the web send changes. The live state (ACTIVE/COLD, transits,
   entries) stays in crc-sync's Board. The web's registry calls and `AIRSPACE_SERVICE_TOKEN` go. Its own short
   design comes before its plan.

## 2. Goals, non-goals, anti-goals

**Goals (step 1)**
1. **Four SOT domains: `theaters`, `airfields`, `weapons`, `units`.** Each holds records and checks changes with its
   own rules. Each is read whole with `get`.
2. **A one-time import** of today's `refdata/` files into them. **`refdata/` is not deleted in this step** **(human:
   "only once I have seen everything work")**. After this step no app reads it (a guard test pins that in each app),
   and it is deleted later in its own small step (§6, step 5): the folder, its schemas, its CI check, the `refdata`
   build contexts and every service's `REFDATA_DIR` handling.
3. **The readers move to the SOT:**
   - the SOT's sim domain reads its UTC offsets from `theaters`;
   - crc-sync reads `theaters` and `airfields`;
   - atobrief's server reads `units` (SAM) and `weapons`.
4. **An admin key.** `SOT_KEY_ADMIN` makes app id `admin`. With it, the maintainer can send a change by hand, with
   their name in the audit's actor header.

**Non-goals**
- **Aircraft types and naval types** (renamed from carrier types, so non-carrier ships fit) stay crc-sync's own data,
  in its `config/` **(human)**. They are mostly about radars.
- **miztoyaml** is ignored **(human: "not a production ready tool, not running anywhere")**. It reads `refdata/` today,
  so it stops working when the folder goes. The handoff notes that.
- **perf** needs `weapons` and `airfields` "soon" **(human)**. perf is a static page with no server, and the SOT is
  not public, so its read path is designed when perf asks for it. Nothing is built for perf now.
- **Frequencies and airspaces** are steps 2 and 3.
- **No change stream for these domains.** They publish change events like every SOT item, because the pipeline
  always does, but no app subscribes to them.

**Anti-goals**
- **A generic "reference" bucket**, with schema-checked JSON and no rules that know what an airfield is. Each domain
  is named for what it is and owns its rules **(human, by challenge)**.
- **A copy anywhere.** No baked file, no cache on disk, no "last known good" file in an app (DES-SSOT §8a: last
  answers in memory only).
- **An app that guesses.** With no answer, it shows the error and goes on without the datum (rule 3).

## 3. Constraints

- **SOT conventions:** names `/^[a-z0-9]+(-[a-z0-9]+)*$/`, one schema per domain (`sot_<domain>`), refusals as
  `DomainRefusal(404|409)`, a send returns `result` (ADR 0169).
- **The audit header.** The SOT trusts the app, not the user. The admin key is a squadron-maintainer credential,
  kept in `infra/.env` like the other keys. The human sets it.
- **No god files** (~300 lines). Tests run `nice -n 19`, only the relevant files during a lane.
- **The wire.** crc-desktop gets aircraft types and theater facts from crc-sync today. Their shapes on the wire do not
  change, so this is not a wire change. If a builder finds one, the ADR 0103 order applies.

## 4. Approaches

1. **A domain per kind of thing, records put or deleted one at a time (picked).** `theaters`, `airfields`,
   `weapons` and `units` each have their own rules and table. A change replaces or deletes one record. A read
   returns the whole collection, which is small.
2. **One generic `reference` domain, one item per old file.** Rejected: it copies the folder's split and its
   workaround (schema-checked JSON with no domain rules). The cross-checks `refdata/check/` runs today would have
   no home **(human, by challenge)**.
3. **Replace whole documents.** Rejected: two edits overwrite each other, and the audit gets a whole file for one
   field.

## 5. Design

### 5.1 The four domains

Every domain has the same shape:
- one item, `all`;
- senders `{'admin'}`;
- the change ops `{op: 'put', key, record}` and `{op: 'delete', key}`;
- the event `{op, key}`;
- the read `OK` with every record, `asOf` now, and `OK []` when there are none.

A change is checked by the domain's own rules. A refusal is 400 with a detail (a bad record), 404 (deleting a key
that is not there) or 409 (a cross-record rule).

| Domain | Key | Record (from today's file) | Rules beyond shape |
|---|---|---|---|
| `theaters` | the DCS `GetTheatre` name (`Syria`) | `utcOffsetHours`, `transitionAltFt`, `tm {lon0, fe, fn, k0}?`, `magneticVariation {fixedDeg} \| {offsetDeg}?`, `terrainExtent {xMin, xMax, zMin, zMax}?` | `delete` is refused (409) while an airfield names the theater |
| `airfields` | `<theater>/<dcsId>` (`Syria/1`) | `theater`, `dcsId`, `dcsName`, `aliases[]`, `icao`, `icaoKind (ICAO \| PSEUDO \| NONE)`, `source` | the theater exists (409); `icao` is unique within a theater among `ICAO` and `PSEUDO` rows (409); `dcsName` and the aliases are unique within a theater (409); `icao` is null exactly when `icaoKind` is `NONE` |
| `weapons` | three items, see below | see below | see below |
| `units` | `<kind>/<name>`, e.g. `SAM/SA-5` (one key space per kind, so later DCS type names cannot collide; designer's call) | `kind (SAM)` now; for `SAM`: `shortName`, `name`, `detect[]`, `launchers[]`, `radars[]`, `rangeNm`, `maxAltFt`, `priority` (an integer; today's file order, "the first system with a detect match wins", kept as data; designer's call) | `kind` is one of the kinds the domain knows (only `SAM` at first; `AIRPLANE`, `HELICOPTER`, `GROUND` and `SHIP` are added as fields are needed) |

**Weapons' short codes.** Today `short-codes.json` holds two maps:
- `codes`: the squadron's loadout code to `{name, full, cat}`;
- `byDcsName`: a DCS weapon name to `{cat, code}`.

The design keeps three items in the one domain, imported as they are (designer's call; perf is the reason to keep
the two atobrief does not read):
- `weapons.all`: keyed by CLSID, `{name}` (today's `clsid-names.json`, 1265 rows);
- `weapons.codes`: keyed by the squadron's loadout code (`'3'`), `{name, full, cat}` (today's `codes`, which
  atobrief's `loadout.js` reads);
- `weapons.dcs-names`: keyed by DCS weapon name (`AIM-120C`), `{cat, code}` (today's `byDcsName`; only 10 of its 44
  keys equal a CLSID display name, so it is not folded into `weapons.all`).
`weapons.dcs-names.code`, when not null, must name a `weapons.codes` row (409).

The JSON Schemas in `refdata/schema/` and the cross-checks in `refdata/check/` move into each domain's
`validate.ts` and rules, as code. They are not kept as files.

### 5.2 The admin key and sending by hand

- `SOT_KEY_ADMIN` and `SOT_KEY_ATOBRIEF` in `.env.example` (empty), and both passed to `sot` in compose (an app id
  exists only through its key in the SOT's environment); `SOT_KEY_ATOBRIEF` also to atobrief. The human sets the
  values.
- `sot/tools/send.ts <domain> <item> <json-body>` reads `SOT_URL` and `SOT_KEY_ADMIN` from the environment and sends
  one change with a plain `fetch` (the SOT has no sot-client dependency, and the tool needs none), with `X-SOT-Actor` taken from `SOT_ACTOR_NAME` (default: the OS user). It prints
  the result or the refusal.
- The RUNBOOK shows how to reach the SOT on the server: `ssh sdcs-prod` plus `docker compose exec sot node
  tools/send.ts …`. The SOT stays unrouted, so a change is made from inside the server.

### 5.3 The import (one-shot)

`sot/tools/import-reference.ts <refdata-dir>` sends every record with the admin key, in order: theaters, airfields,
code rows, weapons, units. It goes through the same domain rules, so a bad row is refused and named. It refuses to
run when any of the four domains already holds a record. It runs once against prod after the deploy, then
`refdata/` is deleted in the same PR as the readers' switch (§6 order).

### 5.4 The readers

- **The SOT's sim domain.** Today `loadUtcOffsets(env)` reads `theaters.json` at start. It now reads the `theaters`
  domain's table:
  - at start;
  - again whenever a theater change commits (the SOT is the writer, so this is a call, not a subscription);
  - a theater with no record answers `NONE UNKNOWN_THEATER`, as now.
- **crc-sync** reads `theaters` and `airfields` through sot-client `get`:
  - **at start;**
  - **at every mission load.** That is the "next ordinary request", so a change lands at the next mission, or on a
    restart.
  - **The answers are inputs to the mission picture** (designer's call). The picture already re-runs when the theater
    changes (phase 3, `src/sim/mission-picture.js`). The theaters and airfields answers join it the same way: a late
    answer re-runs the picture's ready step, which re-tags the ICAO codes and re-sends the `theater` frame. Nothing
    waits on a timeout. `TheaterContext` takes its theater facts from the latest answer, not from a table fixed in its
    constructor. `icaoFor` stays synchronous over the kept answer.
  - It keeps the last answer in memory (rule 3, marked old when the SOT can't be reached). Nothing is written to disk.
  - **With no answer:**
    - theater facts are unknown: the transition altitude is null as today; magnetic variation uses the World Magnetic
      Model with no override, and the variation override is shown as unknown;
    - grid convergence is unknown;
    - airfield ICAO codes are null (the phase 3 path: no ICAO, so no ICAO-based selectors);
    - (the human-run terrain tools are below).
  - Each gives one log line, and the existing grey "no theater" signs on crc-desktop.
  - crc-sync's `src/refdata.js`, `theaters.js`'s file reading, `airfields.js`'s file reading and the
    `no-reference-copies` test go. A new guard test fails if `src/` reads a `refdata` path.
- **The terrain tools** (`npm run terrain:build` and `terrain:validate`, run by the human on their own machine against
  DCS) take the map extent as an argument, `--extent xMin,xMax,zMin,zMax`, instead of reading `theaters.json`. The
  human works it out locally from pydcs's map bounds, as the tool's notes describe today, and pushes the same values
  to the theater's SOT record with `sot/tools/send.ts` **(human: "calculate locally and push the values via a change
  request")**. The RUNBOOK shows both commands together.
- **crc-sync's own data:** today `aircraft-types.json` and `carrier-types.json` are in `refdata/`, read through
  `readRefdata` (`src/app/http-routes.js`, `tests/config-names-refdata-types.test.mjs`). They **move** into crc-sync's
  `config/` as `config/aircraft-types.json` and `config/naval-types.json` (renamed from carrier types; its users and
  that test rename with it). They are shipped crc-sync config, served to crc-desktop as today.
- **atobrief:** its server reads `units` (kind SAM) and `weapons` through sot-client:
  - **at start,** and again when the browser asks `/refdata/v1/...`, which keeps its path for the browser but is now
    answered from the SOT;
  - it maps the records back to today's file shapes (`sam-systems.json`, `weapons/short-codes.json`), so
    `public/js/*.js` is unchanged;
  - with no answer it is 503, and the editor shows its existing failure toast. atobrief **starts** with the SOT down
    (today's `assertRefdata` start-up check goes; designer's call, as §1's "start and show the error").
  - atobrief gets `sot-client` through the `sotclient` build context, plus `ATOBRIEF_SOT_URL` and
    `SOT_KEY_ATOBRIEF`, with atobrief as a sender of nothing.
- **crc-desktop** reads nothing from `refdata/` directly. Its APRT panel's theater facts come from crc-sync's
  `theater` frame. `aprt-panel.js` makes no direct read: its tooltip (line ~197) and a comment name "crc-sync's
  theaters.json". Only that text changes.

## 6. Order and deploy

1. The SOT with the four domains and the admin key deploys. The domains are empty.
2. The human sets `SOT_KEY_ADMIN` and `SOT_KEY_ATOBRIEF` in `infra/.env`. Then, on the server:
   `docker compose exec sot node tools/import-reference.ts /refdata`. The SOT image already ships `refdata/` at
   `/refdata` (its Dockerfile's `COPY --from=refdata`, which the sim reads today); that copy goes in step 3.
3. The readers switch (crc-sync, atobrief, the sim domain). `refdata/` stays in the repo, read by nothing but the
   one-shot import; the SOT image keeps its `/refdata` copy for that import.
   - Its deploy shows "no theater data" only if step 2 was skipped. The RUNBOOK says to check `get theaters/all` first.
   - crc-sync's and atobrief's images no longer need the `refdata` context once nothing in them reads it; the
     builder may drop it from those two now or leave it for step 5. The SOT's stays.
4. Phases 3 and 4 must be pushed and deployed first (`docs/wip/SSOT-HANDOFF.md`).
5. **Later, when the human has seen everything work:** delete `refdata/`. The `refdata` build contexts, the
   `refdata/**` path triggers and refdata-check steps in `crc-sync-docker.yml`, `atobrief-docker.yml` and
   `sot-docker.yml`, `refdata-check.yml`, the SOT's import tool and its `/refdata` copy all go with it. That is a
   separate small plan.

## 7. Module layout (proposal)

| File | Job |
|---|---|
| `sot/src/domains/theaters/{domain,validate,store}.ts` | theater records |
| `sot/src/domains/airfields/{domain,validate,store,rules}.ts` | airfield records and their cross-record rules |
| `sot/src/domains/weapons/{domain,validate,store}.ts` | weapon names and the code tables |
| `sot/src/domains/units/{domain,validate,store}.ts` | unit types, SAM first |
| `sot/src/domains/record-ops.ts` | the shared `put`/`delete` validation of the op envelope (not the records) |
| `sot/tools/send.ts`, `sot/tools/import-reference.ts` | hand changes, the one-shot import |
| `crc-sync/src/reference-reader.js` | read `theaters` and `airfields` at start and at mission load |
| `atobrief/sot.js`, `atobrief/reference-route.js` | the SOT client and the `/refdata/v1` answers from the SOT |

## 8. Left to the builder

- **The weapons item split** (§5.1): merge where the data allows.
- **Whether sim reads the table directly or through the domain's read.** It is the same process, so either is fine;
  never through HTTP.
- **The exact wording** of the "no theater data" log lines and signs.
- **ADR:** 0170, "Shared data lives in the SOT; refdata goes". It amends DES-SSOT §4 rule 5 and ADR 0168's UTC offset
  source.
