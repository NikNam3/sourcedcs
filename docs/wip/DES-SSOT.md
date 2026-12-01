# DES-SSOT: one source of truth for the monorepo

Status: design, 2026-11-28. Based on the analysis in `docs/wip/SSOT.md`, which holds the inventory and the
duplicate list D1-D16, and on `docs/wip/SSOT-refdata-resolutions.md`, which holds the corrected values. Decisions
marked **(human)** were made by the maintainer in conversation. Everything else is the designer's call and can be
overruled.

## 1. Intent

The apps in this monorepo hold their own copies of overlapping data, and the copies have drifted apart. Examples:
- miztoyaml's airfield table has the wrong DCS ids in all three theaters it covers.
- The LTAG tower frequency has three different values in three files.
- crc-sync's clock invents a time (`WALL`) when DCS gives none.

The goal is **simplicity**. There is one source of truth (SOT). Every app sends the information it has to the SOT,
asks the SOT for what it needs, and **behaves according to the answer it gets** **(human)**. The apps adapt to the
truth; the truth never adapts to an app's quirks **(human)**.

## 2. Goals, non-goals, anti-goals

**Goals**
1. **Shared data lives only in the SOT.** Every datum that more than one app needs has exactly one home there
   **(human, scope (a))**.
2. **Every inconsistency D1-D16 is resolved**, using the values in `SSOT-refdata-resolutions.md` (section 7).
3. **Apps stop talking to each other for data.** sourcedcs-web and crc-sync stop calling each other
   (`/api/fpl1801/*`, `/api/bookings/service/upcoming`, `/api/airspace-registry*`). Both talk only to the SOT.
4. **No app keeps a hand-typed copy of reference data**, and no app hardcodes a fallback value for one.

**Non-goals**
- Data that only one app uses. It stays in that app **(human, (a))**:
  - crc-sync: EFSP Strips, the Board and its sync log, ATIS settings (`apt-config`), DCS tracks and weather, the
    collab overlay, terrain.
  - sourcedcs-web: members, grades, grading requests, activity, events, DD175 plans, gallery, releases.
  - atobrief: rooms and the ATO.
- The brief's DCS mission script, weather generator, "ATC tools" and "tracking tools". They are a draft
  **(human, B)**, and planned weather ("intent") waits for them.
- Code copied between client and server under parity tests (radio bands, SRS protocol, altimetry, ...). That is
  shared code, not data, and it is a separate clean-up.
- Auth hardening, such as JWT signature checks (standing rule).
- A second git repo. The SOT and the reference data live in this monorepo.

**Anti-goals (it fails even if it works)**
- **An SOT outage stops ATC.** Every app must keep working as far as it can without the SOT (section 4).
- **An app guesses a value, or fetches it some other way, when the SOT cannot answer** **(human)**.
- **The SOT is a shared database that apps write into directly.** Then nobody can tell which app wrote a bad
  value. Apps send change requests; the SOT is the only writer.
- **A god service.** The SOT holds shared data and its validation, nothing app-specific (section 5.1 layout).

## 3. Constraints

- **Prod is small**: 1 vCPU, 2 GB RAM, about 1 GB available, swap already in use (read 2026-11-28). The SOT plus
  Postgres must stay within roughly 150 MB together.
- **Database: a standalone Postgres** **(human, C, after comparing it with MariaDB)**:
  - Its own container, volume and credentials, separate from the MariaDB that Casdoor and the wiki use.
  - One schema per kind of data.
  - Unit tests use PGlite, an in-process Postgres, so no test needs a server.
  - Why Postgres and not MariaDB: `SSOT.md` §4.1.
- **Deploy pattern**: a `sot-docker.yml` workflow builds `ghcr.io/niknam3/sourcedcs/sot`. `deploy.yml`'s scoped
  `docker compose pull` gains `sot`, but **not** `postgres`, since third-party images stay out of that list (CLAUDE.md).
- **crc-sync must start without a network fetch.** It cannot depend on the SOT being up at boot.
- **Test scope and CPU**: suites run `nice -n 19`, and only the relevant files run during a lane.
- **Expandability**: everything is keyed by theater, then airfield, then runway end, for N airfields and N carriers.
  There is never a default facility or airfield.
- **No god files**: one job per file, split before about 300 lines.

## 4. The rules (human)

1. **The SOT is the only writer of what it holds.**
   - Apps send change requests over HTTP with their own app key.
   - For each item, the SOT knows which apps may send changes.
   - It records the app and the acting user for every change.
2. **Every answer carries a state**: either `OK` with the value and the time it was true, or `NONE` with a reason.
   The SOT never fills a gap with a guess.
3. **When the SOT cannot answer** (unreachable, or `NONE`), an app does one of these:
   - **Shows the error**, e.g. "flight plans unavailable" or "no mission time".
   - **Keeps working without that datum**, as usefully as it can.
   - **Keeps showing the last answer the SOT gave it, marked old**, e.g. "flight plan as of 14:02Z, SOT unreachable"
     **(human, (a))**. That copy is never edited and never served onward as current.
4. **Never guess a value and never get it another way.** There is no direct app-to-app fallback and no hardcoded
   default.
5. **Reference data baked into an image is not a second source.** It is the SOT's own files at the same version,
   read locally. That is what lets crc-sync start while the SOT is down.
   **Withdrawn by ADR 0170 (human, 2026-11-30):** shared data lives only in the SOT, and crc-sync only has to start
   and show the error without it.

## 5. Approach and architecture

### 5.0 Approaches considered

1. **One SOT service with Postgres behind it, plus the reference files.** **(human: picked)** One place to talk
   to, every rule in one codebase, and a change stream that fits rule 3.
2. **Postgres with a generated API (PostgREST or similar).** Rejected: the validation would have to be written in
   SQL, and the DCS reader still needs a service, so it means two things to run and rules split across two
   languages.
3. **One small service per kind of data.** Rejected: 3-5 more containers on a 2 GB box, and apps would talk to
   several endpoints, which contradicts "everything talks to the SOT".

### 5.1 Pieces

```
refdata/                       reference data: files, never written at run time (changed by PR)
  schema/*.schema.json         one JSON Schema per file kind
  theaters.json                UTC offset, transition altitude, full TM constants (lon0, fe, fn, k0), magvar override, terrain extent
  airfields/<Theater>.json     per DCS airdrome: dcsId, dcsName (exact DCS display name), icao + icaoKind (ICAO | PSEUDO | NONE),
                               runway ends {designator, thresholdLat/Lon, courseTrueDeg, lengthFt, thresholdElevFt, surface}
  carriers.json                hullId, dcsType, unitNameMatch, angledDeckDeg
  frequencies/<Theater>.json   published defaults per airfield/facility position, ATIS included
  airspace/<Theater>.json      standing (AIP-derived) airspace
  sam-systems.json, weapons/clsid-names.json, weapons/short-codes.json, aircraft-types.json
  check/                       CI: Ajv plus cross-checks (both runway ends agree, frequencies in band, ids unique per theater)

sot/                           the service (TypeScript, Node, like perf)
  src/server.ts                listen only
  src/app.ts                   createApp({ env }): the composition root, config from the injected env (as crc-sync)
  src/answer.ts                Answer<T> = { state: 'OK', value, asOf } | { state: 'NONE', reason }
  src/auth/app-keys.ts         app key → app id
  src/auth/senders.ts          item → which app ids may send changes
  src/audit/                   one record per accepted change: app, actor {sub,name}, before/after
  src/stream/                  numbered change stream per topic, catch-up after a gap (as EFSP's seq/epoch)
  src/db/                      pool, migrations/ per schema
  src/refdata/                 loads refdata/ at start, serves it read-only
  src/sim/                     DCS-gRPC reader: scenario time, theatre, mission start; the hold-while-paused logic
                               moved here from crc-sync's mission-clock.js
  src/domains/flight-plans/    routes, store, validate (one folder per domain)
  src/domains/bookings/
  src/domains/frequencies/
  src/domains/airspace/
```

- **Who calls the SOT.** Only app **servers** call it: crc-sync and sourcedcs-web's server.
  - The SOT sits on the compose `internal` network and nginx does not route it publicly (like `/api/airspace-registry`
    today).
  - crc-desktop and browser pages get shared data through their own server, as today. This keeps one auth path per
    client.
  - The read-only `refdata/` files are also served publicly as static files through nginx (`/refdata/v1/...`), like
    perf. atobrief's browser editor and miztoyaml can read them there.
  - This routing is the designer's call.
- **Changes reach the apps over a stream.** An app subscribes per topic.
  - On a gap, it catches up.
  - While the stream is down, its last answers are marked old (rule 3).
  - This replaces crc-sync's 60 s booking poll.
- **How apps share client code with the SOT.** It must not be a hand copy under a parity test. Use one package, or
  generate it from the SOT's API description. The builder picks (section 9).

### 5.2 What the SOT holds

| Data | Senders | Readers |
|---|---|---|
| Reference data | none at run time; changed by PR | all apps, miztoyaml, perf |
| Sim state: in-game Z and L, theater, running/paused, mission identity | the SOT itself, from DCS | crc-sync now; sourcedcs-web and the Discord bot when a page shows it |
| DD1801 flight plans (`fpl1801.json` today) | sourcedcs-web | crc-sync |
| Airspace bookings (`bookings.json` today) | sourcedcs-web | crc-sync |
| Live frequencies: run-time changes and added rows (`state/efsp-frequencies.json` before phase 5 step 2; now `frequencies.all`, ADR 0171) | crc-sync, admin | crc-sync |
| Live airspace registry (Board `airspaces` today) | crc-sync (controllers) and sourcedcs-web (the admin page) | both |

## 6. Sim time (human)

- **Only in-game Z and in-game L exist as data.** The difference between in-game and real time is never stored or
  served **(human, A)**.
- **The SOT reads DCS itself**: `GetScenarioCurrentTime`, `GetTheatre` and mission start. Its answer is one of:
  - `OK {zuluMs, localMs, theater, state: RUNNING | PAUSED, asOf}`, where local = Z + `utcOffsetHours` from refdata.
  - `NONE {reason: NO_DCS | NO_SAMPLE | UNKNOWN_THEATER}`.
- **Today's `MISSION_NO_OFFSET` disappears.** A theater missing from refdata answers `NONE UNKNOWN_THEATER`, never Zulu
  read with offset 0.
- **crc-sync's clock becomes a thin reader.**
  - Between samples it advances the last `OK` answer by its own elapsed monotonic time. That is computing from a value
    the SOT gave, not guessing.
  - On `NONE`, or with the SOT unreachable, it applies **its own** fallback: the real time from the server's
    NTP-synced clock, labelled `WALL` with the reason **(human: "crc applies its fallback")**. Every EFSP record
    stamped in that state carries the label, as today.
  - The real time comes from the local clock, not from the SOT. A fallback for "SOT unreachable" cannot depend on the
    SOT. This is the designer's call.
- **SOT down, DCS up: strict** **(human)**. crc-sync never reads the scenario time or the mission identity from its
  own DCS connection, even while that connection works.
  - With the SOT down, the clock falls back to labelled real time.
  - A mission change is noticed only once the SOT is back. Then the Board reset, the archive and the runway
    re-derivation run (ADR 0108).
  - `mission-clock.js` and `mission-session.js` shrink to readers of the SOT's answer. Their DCS-reading parts move
    to `sot/src/sim/`.
- **Timestamps stay as they are.** Records that stamp both times (the mutation log `at` + `wallAt`, the mission
  session) remain audit stamps. No code may derive an offset from them.
- **Mission identity follows the SOT.** crc-sync's mission session and Board reset (ADR 0086, 0108) follow the SOT's
  mission identity, so crc-sync and the SOT never disagree about which mission is running.
  - crc-sync keeps its own DCS-gRPC connection for what only it uses: units, weather, `Eval`, SRS.
  - Risk: the SOT's mission start and crc-sync's unit stream can arrive in either order. The builder must order them
    (section 9).

## 7. Resolving D1-D16

The full table is in the chat record, condensed here. The correct values are in `SSOT-refdata-resolutions.md` and
are **reviewed by the human before they merge** **(human, D)**.

- **D1 airfield ids and ICAO codes** become `refdata/airfields/<Theater>.json`:
  - keyed by (theater, DCS id), with the exact DCS name;
  - corrected codes, and `icaoKind: PSEUDO` for the `OSnn` fields;
  - delete `crc-desktop/app/data/{icao,airports}.json`, `crc-sync/data/icao.json` and miztoyaml `AIRDROME_IDS`.
  - **Before this merges**, check the suspected Persian Gulf name-match bug with a `GetAirbases` dump of a live PG
    mission.
- **D2 frequencies.**
  - The refdata defaults take prod's live values (TWR 233.95, GND 371.35, RAPCON 362.3, PAR 282.5, ...; `SSOT.md` D2).
  - Run-time changes move to the SOT, and the ATIS frequency joins the table.
  - Delete `docs/atobrief/default_freq`. `booking-resources.json`'s frequencies refer to SOT frequency ids.
- **D3/D4 LTAG facts and runway course**: one airfield record with one value per runway end. crc-sync's facility,
  PAR, airspace and stereo-route files refer to it by ICAO and runway designator instead of repeating it.
- **D5/D6 UTC offset and projection**: `refdata/theaters.json`, with Normandy 0 and the full TM constants. Delete
  miztoyaml `_TM` and `_THEATRE_OFFSET`.
- **D7 carriers**: `refdata/carriers.json`. Fix miztoyaml `CVN_NAMES` (Stennis's DCS type is `Stennis`; drop `CVN_76`
  and `CVN_77`).
- **D8/D9/D12 SAM, weapons, aircraft types**: refdata. Delete `atobrief/data/sam_database.json`, `sam.py`'s table,
  both short-code tables and `crc-desktop/app/data/aircraft-types.json`.
- **D10/D11 client literals** (18000 ft, PAR 3.06 and 15): delete them. The value comes from crc-sync, and while it is
  missing the client shows the error.
- **D13 server data cached in localStorage**: remove it.
- **D14 identity** (in sourcedcs-web, not the SOT): key by Casdoor `sub` with the Discord id attached. Remove the
  name guessing.
- **D15 weather**: no change now. Planned weather waits for the generator.
- **D16 standing vs live airspace**: refdata holds the standing list and the SOT the live registry. The re-seed rule is
  decided in phase 5's design.
- **atobrief packages keep their inline `registry:`.** A package records what was briefed. It is filled from refdata
  when made, not linked. This is the designer's call.

## 8. Order

Each phase is planned on its own. **Phases 4 and 5 get their own short design first**, because they cut into EFSP
(the frequency table, ADR 0131/0138; the airspace store, ADR 0098).

**Status (2026-11-28): phases 0 and 1 are done** (branch `ssot-p01`). Deviation from §7 D7 and from phase 1's
last item: the hull config `crc-sync/config/efsp-carriers.json` stayed crc-sync config (Positions and hull ids, not
reference data); refdata holds the DCS carrier types instead (`refdata/carrier-types.json`). crc-sync's
`data/icao.json` and `config/theaters.json` are deleted, not copied: crc-sync reads `refdata/` at start-up, which the
image gets at `/refdata` from a `refdata` build context. perf did not change in these phases.

**Status (2026-11-29): phase 2 is done** (branch `ssot-p02`, `docs/adr/0167`): the `sot/` service with
`sot-postgres`, app keys, `Answer`, the change pipeline with its audit row, the SSE change stream, the
`sot-client/` package, compose, `sot-docker.yml` and the deploy. It holds no domain yet. Deviation from phase 2's
list: **no backup**, which the human parked; it is owed before phase 4 merges, the first phase that stores data.

**Status (2026-11-29): phase 3 is done** (branch `ssot-p03`, `docs/adr/0168`): the SOT's `sim` domain (`sim.time`,
`sim.mission`, read from DCS by the SOT), crc-sync's clock and mission session as readers of it with the labelled
`WALL` fallback, the mission picture that orders crc-sync's own mission load against the SOT's theater (§9), and
wire protocol 9. Deviations from §6: crc-sync's own mission data reaches the clients before the theater is known,
with `theatre` and ICAO `null` (rule 3); the APRT panel keys on the ICAO only, so an airfield with no ICAO is
read-only there.

**Status (2026-11-30): phase 4 is done** (branch `ssot-p04`, design `docs/wip/DES-SSOT-P04.md`, `docs/adr/0169`): the
SOT's `flight-plans.dd1801` and `bookings.airspace`, with their rules inside the transaction (one plan per callsign,
the 999 ft rule, the hourly expiry); sourcedcs-web reads and writes them through the SOT; crc-sync follows them;
the three routes, crc-sync's pulls and `FLIGHT_PLAN_SERVICE_TOKEN` are gone. The two owed items are settled: one
topic per collection (events carry `{op, id}`, readers re-read the item), and a restore that writes a new epoch,
with a nightly backup (`sot-backup`, 14 days, on the server only). Deviations: no data was moved (the booking tool is
a proof of concept, human), and the legacy range migration is retired (its ranges stay read-only history).
`AIRSPACE_SERVICE_TOKEN` stays for the web → crc-sync registry call until phase 5.

**Status (2026-11-30): phase 5 step 1 is built** (branch `ssot-p05`, design `docs/wip/DES-SSOT-P05.md`,
`docs/adr/0170`). Phase 5 is re-scoped into three steps (human): 1. theaters, airfields, weapons and units; 2.
frequencies; 3. airspace definitions, each with its own short design. Step 1:
- the SOT serves `theaters.all`, `airfields.all`, `weapons.{all,codes,dcs-names}` and `units.all`, put/delete per
  record by app `admin`, read whole, each with its own rules;
- the sim's UTC offsets come from `theaters`; crc-sync reads theaters and airfields at start and at every mission
  load; atobrief reads units and weapons when its browser asks. No app subscribes;
- `SOT_KEY_ADMIN`, `SOT_KEY_ATOBRIEF`, `sot/tools/send.ts` and the one-shot `sot/tools/import-reference.ts`;
- aircraft and naval types are crc-sync config; the terrain tools take `--extent`.

Deviations: rule 5 is withdrawn (ADR 0170); `refdata/` stays, read by nothing but the import, until the human has
seen everything work, and its deletion is its own small step; miztoyaml is ignored and perf's read path waits.

**Status (2026-12-01): phase 5 step 2 is built** (branch `ssot-p05-freq`, design `docs/wip/DES-SSOT-P05-FREQ.md`,
`docs/adr/0171`): the station frequencies.
- the SOT serves `frequencies.all`, records keyed `<owner>/<service>` (`LTAG/TWR`, `LTAG/SFA-1`, `LTAG/ATIS`), one
  value each with no default; senders `crc-sync` and `admin`; the SOT stamps who and when. `record-ops.ts` gained
  `senders`, a put's `expect: 'absent'|'present'` and a `stamp`;
- crc-sync follows it and keeps no frequency: the facility files name `frequencyOwners`, `positionServices` and the
  SFA pool's `servicePrefix`/`uses`; the ops are SOT changes, acked after the SOT answers (`SOT_UNAVAILABLE` with no
  answer); the SFA rules stay crc-sync's; `frequency-table.js` and `state/efsp-frequencies.json` are gone, and the
  file stops start-up while it exists;
- the ATIS frequencies are records too (`aptAtisFrequencySet`, `apt-atis-frequency-ack`; `/api/atis-transmit` takes
  `icao`); the FREQUENCIES panel has no SET mark and no RESET;
- `sot/tools/import-frequencies.ts` moves prod's rows once; the Playwright harness imports its fixtures.

Deviations: tactical frequencies are deferred to their own design (human); an SFA Rack with no record takes a Strip
and assigns no frequency rather than refusing it (§5.2 of the step's design said refuse).

0. **Dead copies out**: the unused client tables and literals (`SSOT.md` §5 step 0). This needs no SOT.
1. **refdata/**:
   - the schema, the corrected files and the CI check;
   - then miztoyaml, atobrief, perf (step 3 builds on it) and crc-desktop read it, and their copies go;
   - crc-sync's `data/icao.json`, `theaters.json` and `efsp-carriers.json` come from it, copied in at image build.
2. **The SOT and Postgres**: the skeleton, app keys, `Answer`, stream, audit, compose, workflows, deploy and backup.
   The backup must exist before the database holds anything.
3. **Sim time**:
   - the SOT's DCS reader;
   - crc-sync's thin clock and its labelled fallback;
   - mission identity from the SOT;
   - a wire change, so `wire:record` and the client release order (ADR 0103).
4. **Flight plans and bookings**: sourcedcs-web sends them and crc-sync reads the stream. Both sides' direct calls
   and their two tokens go.
   Two design items are owed before phase 4 (found in phase 2's final review):
   - **A backup restore must write a new epoch.** A restored database reuses seqs a client may already have seen
     under the same epoch, so the client would skip or mix changes. The restore procedure (with the backup itself)
     sets `sot_core.meta`'s epoch to a fresh id.
   - **Per-record topics need a different design.** The cursor is O(topics): every SSE event id and every
     `Last-Event-ID` header carries every subscribed topic's seq. One topic per flight plan or booking would grow it
     without bound, and the registry's fixed `items` cannot express a record-keyed topic anyway. Phase 4 needs
     either one topic per collection (events carrying the record id) or a new cursor and registry shape.
5. **Frequencies, then the airspace registry**, last.
6. **D14 identity inside sourcedcs-web** (section 8a). It is independent of the SOT and can run any time after phase 0.

**Done means**:
- every D-row is gone;
- none of the app-to-app data calls in goal 3 remain;
- one test per app pins it. For example, crc-sync and crc-desktop fail if a reference table appears outside
  `refdata/`, as `no-window-globals` pins today.

## 8a. Settled after the builder check (designer's calls)

- **`state/` may not override refdata files.**
  - Once `theaters.json`, the airfields and the carriers come from `refdata/`, crc-sync refuses to start on a
    `state/` copy of one, naming the file (like the strict `state/` rule).
  - Prod's `state/` holds no such override today (read 2026-11-28), so nothing has to be cleaned first.
  - A local correction is a refdata PR.
- **Facilities and Positions stay crc-sync config.** They are ATC structure only crc-sync uses.
  - refdata frequencies are keyed by airfield and **published service** (`LTAG/TWR`, `LTAG/GND`, `LTAG/ATIS`,
    carrier `CVN-72/MARSHAL`, ...), as an AIP or comm card would list them.
  - A crc-sync Position names the service id it works.
  - `booking-resources.json` controller frequencies refer to the same service ids.
  - The dependency runs one way: crc-sync config to refdata.
  - Prod's live rows are imported in phase 5 by Position, mapped to their service id, with no rename.
- **The last SOT answers are kept in memory only.** A restart during an SOT outage shows "unavailable" until the SOT
  is back. A disk copy would be a second store with its own start-up checks, for a rare double failure.
- **D14 is phase 6, inside sourcedcs-web.**
  - `members.json` stays keyed by Discord id, because every roster member has one and not every member has a
    Casdoor account.
  - The Casdoor `sub` is attached when known: set at login from Casdoor's Discord provider id if prod logs in through
    Discord (check first, `SSOT.md` §6), otherwise by an admin as today.
  - The name guessing is removed. A record with no link shows "not linked" instead of a guessed match.
  - Records keyed by `sub` (grades, plans, bookings) stay keyed by `sub`.
  - Nothing goes onto the Casdoor user.

## 9. Left to the builder

- ~~**The shared SOT client**: one package or generated from the API. The constraint is no hand copy.~~ One
  package, `sot-client/` (ADR 0167 §2).
- ~~**The stream transport** (SSE or WebSocket) and the topic layout.~~ SSE, one topic per `<domain>.<item>`
  (ADR 0167 §2, §4).
- ~~**Ordering the SOT's mission start against crc-sync's DCS unit stream** (section 6).~~ They are independent:
  crc-sync's mission picture joins its own mission load with the SOT's theater (ADR 0168 §5).
- **ADRs**: ~~one for the SOT and its rules (section 4)~~ (ADR 0167), ~~one for sim time (section 6)~~ (ADR 0168),
  more per phase. Numbering continues from 0169.
- **The refdata URL and version scheme**: `schemaVersion` in the files, with a version in the path.
- **Moving existing prod data** (`fpl1801.json`, `bookings.json`, `state/efsp-frequencies.json`, the Board's
  airspaces) into the SOT. Each phase needs a one-shot import and a rehearsal against a copy of prod (standing rule).
