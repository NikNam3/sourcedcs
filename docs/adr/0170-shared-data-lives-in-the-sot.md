# 0170: Shared data lives in the SOT; refdata goes

**Status.** Accepted (2026-11-30). [SOURCE-DEFINED]: `docs/wip/DES-SSOT-P05.md`, approved by the human on
2026-11-30 (its **(human)** marks: the data is not fixed, crc-sync need not work without the SOT, reads are ordinary
requests, aircraft and naval types stay crc-sync's, miztoyaml is ignored, `refdata/` stays until the human has seen
everything work). The builder's calls are in `docs/wip/SSOT-PLAN-P05.md` and were refined during the build (branch
`ssot-p05`). Amends DES-SSOT §4 rule 5 and [0168](0168-sim-time-and-mission-identity-come-from-the-sot.md) §1 and §8
(the source of the UTC offsets), section 8 below.

## Context

Phase 1 made `refdata/`: files thought of as "fixed reference data", changed only by pull request and baked into
every image, so that crc-sync could start while the SOT was down (DES-SSOT §4 rule 5). The human rejected both
assumptions (DES-SSOT-P05 §1):

- **The data is not fixed.** A theater's UTC offset or transition altitude can change. It will mostly change on a
  pull request, but it does not have to.
- **crc-sync does not have to work without the SOT.** It only has to start and show the matching error.

So shared data lives only in the SOT, like everything else. A change is a change request to the SOT's API: "send a
UTC offset change request when I want to change the UTC offset". Reads are ordinary requests, not a subscription:
"nobody has to keep listening for a value change".

Phase 5 is three steps, each with its own short design:
1. theaters, airfields, weapons and units (this ADR);
2. frequencies;
3. airspace definitions.

## Decision

### 1. Four domains

Each domain is named for what it is and owns its rules. A generic "reference" bucket was rejected (human).

Every item has the same shape:
- senders `{'admin'}`;
- the change ops `{op: 'put', key, record}` (replace one record) and `{op: 'delete', key}`;
- the event payload `{op, key}`;
- the read `OK [{key, record}, ...]`, sorted by key (`collate "C"`), `asOf` now. An empty item is `OK []`.

A bad record is 400 with a detail naming the field. Deleting a key that is not there is 404. A cross-record rule is
409. The shared envelope and table code is `sot/src/domains/record-ops.ts`. The JSON Schemas of `refdata/schema/` and
the checks of `refdata/check/` now live in each domain's `validate.ts` and rules, as code.

| Topic | Key | Record | Rules beyond the shape |
|---|---|---|---|
| `theaters.all` | the `GetTheatre` name (`Syria`) | `utcOffsetHours`, `transitionAltFt` (an integer, at least 1), `tm?`, `magneticVariation?`, `terrainExtent?` | a delete is 409 while an airfield names the theater (`Theater <t> still has <n> airfields`) |
| `airfields.all` | `<theater>/<dcsId>` (`Syria/1`) | `theater`, `dcsId`, `dcsName`, `aliases[]`, `icao`, `icaoKind` (`ICAO`, `PSEUDO`, `NONE`), `source` | the theater exists; the ICAO is unique in the theater among `ICAO` and `PSEUDO` rows; `dcsName` and the aliases are unique in the theater (all 409); `icao` is null exactly when `icaoKind` is `NONE` (400) |
| `weapons.all` | the CLSID | `{name}` | none |
| `weapons.codes` | the squadron's loadout code (`3`) | `{name, full, cat}`, `cat` one of `agm, gbu, cbu, mk, rkt` | a delete is 409 while a `dcs-names` row names the code |
| `weapons.dcs-names` | the DCS weapon name (`AIM-120C`) | `{cat, code}`, `cat` one of `fox1, fox2, fox3, agm`, `code` a string or null | a non-null `code` must name a `codes` row (409) |
| `units.all` | `<kind>/<name>` (`SAM/SA-5`) | `kind`, then the kind's fields | per kind (below) |

- **Units are a table of kinds**, `{check, rules?}` per kind (`sot/src/domains/units/kinds.ts`). Only `SAM` exists
  (`sam.ts`). A later kind (`AIRPLANE`, `HELICOPTER`, `GROUND`, `SHIP`) adds one entry when a field needs it.
- **A SAM record** carries `shortName`, `name`, `detect[]`, `launchers[]`, `radars[]`, `rangeNm`, `maxAltFt` and
  `priority`. The priority is today's file order ("the first system with a detect match wins"), kept as data. It is
  unique among SAM units (409, with a unique index as a backstop).
- **`units.all` is read sorted by key, not by priority.** A consumer sorts by priority (atobrief does).

### 2. Locks

The rules run in `apply`, under the topic's row lock, and refuse with `DomainRefusal` (ADR 0169 §2). Two topics do
not share that lock, so a rule that reads another topic takes a row lock:
- **the put side takes `FOR KEY SHARE`**: an airfield put on its theater row, a `dcs-names` put on its code row;
- **the delete side takes `FOR UPDATE`**: a theater delete on the theater row, a code delete on the code row.

So a delete and a put racing cannot both pass, and a put does not wait for an unrelated put of the same parent.
`sot/tests/pg-integration.test.ts` covers both orders of theater delete and airfield put (one 200, one 409, no orphan)
and both "does not wait" cases, against real Postgres (`SOT_TEST_PG_URL`). PGlite runs one transaction at a time.

### 3. The admin key and the tools

- **`SOT_KEY_ADMIN`** makes app id `admin`, the human. **`SOT_KEY_ATOBRIEF`** makes app id `atobrief`, which reads and
  is a sender of nothing. Both are in `.env.example` (empty) and passed to `sot` by compose;
  `SOT_KEY_ATOBRIEF` goes to atobrief too.
- **`sot/tools/send.ts <domain> <item> '<json>'`** sends one change as `admin`, with a plain `fetch`. It reads
  `SOT_URL` (default `http://127.0.0.1:3100`), `SOT_KEY_ADMIN` and `SOT_ACTOR_NAME` (the audit row's name, default
  the OS user). It prints `seq <n>` (exit 0) or the refusal `<status> <error>[: <detail>]` (exit 1). A wrong
  invocation exits 2. On the server:
  ```bash
  docker compose exec -e SOT_ACTOR_NAME=<name> sot node tools/send.ts theaters all '{"op":"put","key":"Syria","record":{...}}'
  ```
- **`sot/tools/import-reference.ts [--resume] <refdata-dir>`** is the one-shot import. It reads every file first,
  then refuses (exit 2, nothing sent) when any of the six items holds a record. It sends theaters, airfields, weapons
  codes, dcs-names and names, then the SAM units (`priority` = file index × 10, which leaves room to reorder), one
  record at a time through the HTTP API, so every record meets its domain's rules. It stops at the first refusal,
  naming the item and key (exit 1), and prints each item's count. `--resume` finishes a stopped import: it keeps a
  stored record that deep-equals the file's for its key, puts the rest, and refuses (exit 2, nothing sent) when any
  stored record differs. On the server, once:
  ```bash
  docker compose exec -e SOT_ACTOR_NAME=<name> sot node tools/import-reference.ts /refdata
  ```
- `sot/.dockerignore` now keeps `tools/` in the image (only `tools/harness-server.ts`, which needs PGlite, is left
  out). The sot image keeps its `/refdata` copy, for the import only.
- The SOT stays unrouted, so a change is made from inside the server (`ssh sdcs-prod`).

### 4. The readers: ordinary requests

- **The SOT's sim** reads its UTC offsets from `theaters.all` at start (a failure is a start-up error) and reloads
  them in-process whenever a theater change commits (`sot/src/domains/theaters/offsets.ts`). A theater with no
  record is `NONE UNKNOWN_THEATER`, as before.
- **crc-sync** reads `theaters.all` and `airfields.all` with sot-client `get` (`src/reference-reader.js`, owned by
  `src/app/sot-collections.js`):
  - at start, and at every mission load crc-sync sees, which is the "next ordinary request";
  - the answers are inputs to the mission picture: an answer that says something new re-runs the picture's ready step
    (`mission-picture.js` `noteReference`), which re-tags the ICAO codes and re-sends the `theater` frame. Nothing
    waits on a timer;
  - `TheaterContext` reads its theater facts from the latest answer; `icaoFor` stays synchronous over it;
  - the last answer is kept in memory and marked `old` while the SOT is unreachable. Nothing is written to disk;
  - with no answer: the transition altitude, grid convergence and the variation override are unknown (the World
    Magnetic Model applies), and every ICAO is null. Each kind logs one line until an OK answer comes.
  - `src/refdata.js` and the file reads of `theaters.js` and `airfields.js` are gone, and so is the refusal of a
    `state/theaters.json`. `tests/no-refdata-read.test.mjs` fails if `src/` reads a `refdata` path.
- **atobrief** reads `units.all` and the two weapons code items through sot-client (`sot.js`, `ATOBRIEF_SOT_URL`,
  `SOT_KEY_ATOBRIEF`):
  - when its browser asks. `reference-route.js` keeps the paths `/refdata/v1/sam-systems.json` and
    `/refdata/v1/weapons/short-codes.json` and answers them from the SOT in today's file shapes, so `public/js/` is
    unchanged. SAM systems are sorted by priority;
  - with no answer (no client, `NONE`, or a failed `get`) a path is 503 `reference data unavailable`, and the editor
    shows its failure toast. So is an OK answer with no SAM unit or no loadout code (empty domains, before the
    import): an empty table is never right. An old answer is served with `X-SOT-As-Of`;
  - a fresh OK table is kept in memory for 30 s, so a request (the paths are public) does not always reach the SOT;
    an old answer is not kept;
  - **it starts with the SOT down** (`assertRefdata` is gone). One read at start only logs whether each table is
    available;
  - its image gets `sot-client` through the `sotclient` build context and no longer copies `refdata/`.
    `test/no-refdata-read.test.js` pins that.
- **No app subscribes** to these four domains. Their events exist because the pipeline always writes them.

### 5. What moved, and what is ignored

- **Aircraft types and naval types are crc-sync's own config** (human): `crc-sync/config/aircraft-types.json`
  (served at the same `GET /api/refdata/v1/aircraft-types.json`) and `config/naval-types.json`, renamed from carrier
  types so non-carrier ships fit. They are mostly about radars.
- **The terrain tools** (`npm run terrain:build` and `terrain:validate`, human-run) take
  `--extent xMin,xMax,zMin,zMax` instead of reading `theaters.json`, and exit 2 without it. The human works the extent
  out locally from pydcs's map bounds and pushes the same values to the theater's `terrainExtent` with `send.ts`
  (human: "calculate locally and push the values via a change request"). `infra/RUNBOOK.md` shows both together.
- **The Playwright harness SOT** imports `refdata/` at start (`crc-desktop/e2e/helpers/sync-supervisor.js`, with its
  own admin key), before crc-sync starts. A failed import stops the harness.
- **miztoyaml is ignored** (human: "not a production ready tool, not running anywhere"). It still reads `refdata/`
  and breaks when the folder goes.
- **perf's read path waits** until perf needs `weapons` and `airfields`. perf is a static page and the SOT is not
  public, so it gets its own design then.

### 6. `refdata/` stays until the human has seen everything work

`refdata/` is kept, still checked by `refdata-check.yml`, and read at run time by nothing but the import. Tests read
it too (crc-sync's `tests/helpers/reference-answers.mjs`, atobrief's `reference-route.test.js`, the sot domain and
import tests) and so does the harness import. **Deleting it is step 5 of DES-SSOT-P05 §6**, a separate small plan.
These go with it:
- the folder, its schemas, its checks and `refdata/tools/import-pydcs.mjs`;
- `.github/workflows/refdata-check.yml`;
- the `refdata` build contexts, the `refdata/**` path triggers and the refdata check steps in `crc-sync-docker.yml`,
  `atobrief-docker.yml` (path trigger only) and `sot-docker.yml`;
- the `COPY --from=refdata` in `crc-sync/Dockerfile` (read by nothing already) and `sot/Dockerfile`;
- `sot/tools/import-reference.ts` and `sot/tools/reference-records.ts`, with their test;
- the harness import in `sync-supervisor.js` and `REFDATA_DIR` in `harness-env.js`: the harness then needs its own
  seed;
- the tests that read `refdata/` get fixtures: crc-sync `tests/helpers/reference-answers.mjs`, atobrief
  `test/reference-route.test.js`, sot `tests/{airfields,weapons,units,import-reference}.test.ts`;
- miztoyaml's `refdata.py` and `tools/tests/test_refdata.py` (or miztoyaml reads from somewhere else);
- the refdata lines in `CLAUDE.md` and `refdata/README.md`.

### 7. The wire

None. crc-desktop gets the aircraft types and the theater facts from crc-sync as before, in the same shapes.
`WIRE_PROTOCOL` stays 9.

### 8. What it amends

| Source | What changes |
|---|---|
| **DES-SSOT §4 rule 5** | Gone. Reference data baked into an image is no longer a source at all: shared data lives only in the SOT, and an app with no answer shows the error (rules 2-4). |
| **0168 §1, §8 (0079 row)** | The UTC offsets of `sim.time` come from the SOT's `theaters` domain, reloaded when a theater changes, not from `refdata/theaters.json`. |

### 9. Module layout

| File | Job |
|---|---|
| `sot/src/domains/record-ops.ts` | the put/delete envelope, the record table, the record item |
| `sot/src/domains/theaters/{domain,validate,table,offsets}.ts` | theater records; the sim's offsets from them |
| `sot/src/domains/airfields/{domain,validate,table,rules}.ts` | airfield records and their cross-record rules |
| `sot/src/domains/weapons/{domain,validate}.ts` | weapon names, the code tables and their rules |
| `sot/src/domains/units/{domain,validate,kinds,sam}.ts` | unit types: the kind table, SAM first |
| `sot/migrations/{theaters,airfields,weapons,units}/0001_*.sql` | the four schemas |
| `sot/tools/{send,import-reference,reference-records,sot-http}.ts` | a hand change, the one-shot import, the import's record list, their shared fetch |
| `crc-sync/src/reference-reader.js` | read `theaters` and `airfields` at start and at mission load |
| `crc-sync/src/app/sot-collections.js` | owns the reader next to the collection followers |
| `atobrief/sot.js`, `atobrief/reference-route.js` | the SOT client; the `/refdata/v1` answers from the SOT |

## Consequences

- **An SOT with empty domains means no theater data.** crc-sync then has no transition altitude, no convergence and no
  ICAO codes (so no ICAO-based radar selectors), the sim answers `UNKNOWN_THEATER` (crc-sync's clock is `WALL`), and
  atobrief answers 503. The import must run before the readers deploy (`infra/RUNBOOK.md`).
- **An SOT outage** keeps crc-sync's last answers, marked old. A crc-sync restart during the outage starts with none.
- **A change lands at the next mission or restart** in crc-sync, within 30 s in atobrief, and at once in the sim.
- **Every shared value has an audit row** naming the actor, since a change is a request, not a commit.
- **miztoyaml breaks** when `refdata/` goes. Nobody runs it.
- The next ADR in the SSOT series (phase 5 step 2, frequencies) is 0171.
