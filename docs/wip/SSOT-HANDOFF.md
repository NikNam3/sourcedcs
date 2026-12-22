# SSOT handoff (2026-12-02, phases 0-5 step 2 deployed)

Start here when you pick up the single-source-of-truth work. Read:
- `docs/wip/DES-SSOT.md`, the approved design (§4 the rules, §8 the phases and their status);
- `docs/adr/0167-the-source-of-truth-service.md` (phase 2 as built);
- `docs/adr/0168-sim-time-and-mission-identity-come-from-the-sot.md` (phase 3 as built);
- `docs/adr/0169-flight-plans-and-airspace-bookings-in-the-sot.md` (phase 4 as built);
- `docs/adr/0170-shared-data-lives-in-the-sot.md` (phase 5 step 1 as built; design `docs/wip/DES-SSOT-P05.md`);
- `docs/adr/0171-station-frequencies-live-in-the-sot.md` (phase 5 step 2 as built; design
  `docs/wip/DES-SSOT-P05-FREQ.md`, plan `docs/wip/SSOT-PLAN-P05-FREQ.md`).

## State

- **Phase 5 step 3 (airspace) is BUILT on branch `ssot-p05-airspace`** (2026-12-16; ADR 0182, design
  `docs/wip/DES-SSOT-P05-AIRSPACE.md`, plan `docs/wip/SSOT-PLAN-P05-AIRSPACE.md`), not merged and not pushed. It is the SOT,
  the website and the import. The CRC half is built on `sm-s3`, which merges this branch; until then crc-sync here shows the
  new bookings without their block and keeps its own areas. No Playwright spec was run on this branch. Both ship in v2.6.0, never one alone.
  - The import was rehearsed on 2026-12-16 with a copy of production's Board: `airspaces.all 3` (`INCIRLIK-CTR`,
    `ADANA-MTMA` with its ceiling as FL280, and the shipped Center area as `ANKARA-FIR`); `CVN-72-CCA` is left out, and `--resume` changed nothing.
    Production has no bookable area (MOA, RESTRICTED, WARNING, ATCAA): the booking page offers none until one is made.
  - The codes are the published names (human, 2026-12-16), suggested by `--list` itself. The Center area is still the
    hand-drawn one over the whole Syria map, not the real Ankara FIR; the openAIP round replaces it.
  - Phase 6's branches also change `record-ops.ts`, `changes.ts` and `sot-client`; this branch took over their version
    of `expect: {version}`, so whichever merges second keeps one copy.

- **Deployed 2026-12-02: phases 0-5 step 2 are on `origin/main` and in prod, released as `crc-desktop-v2.4.0`**
  (release notes `aa8a0abc`). The push order below was followed step by step. The `sot` package was already
  public. Import: `theaters.all 14`, `airfields.all 794`, `weapons.codes 47`, `weapons.dcs-names 44`, `weapons.all
  1265`, `units.all 9`; the frequency move put the 19 rows (values as under "Tests on `ssot-p05-freq`"), and
  `state/efsp-frequencies.json` is deleted. The old files are kept in
  `/opt/sourcedcs/backups/freq-move-20261202T132150Z` (never delete). The new crc-sync (protocol 9) runs on Syria from
  the SOT; the human checked CRC 2.4.0. Still open: the first `sot-backup` dump (check 2026-12-03). The history below
  is how it got there.
  - Phases 0-4 and phase 5 step 1 are on local `main` (step 1 merged from `ssot-p05`, ADR 0170).
    - Phases 0+1 end at `69e151de`: `refdata/` replaces the hand-typed copies (plan `docs/wip/SSOT-PLAN-P01.md`).
    - Phase 2 ends at `4fb9c26b`: `sot/`, `sot-client/` and the `sot` + `sot-postgres` services (ADR 0167).
    - Phase 3: sim time and mission identity from the SOT, wire protocol 9 (ADR 0168).
    - Phase 4: flight plans and bookings in the SOT, `sot-backup` (ADR 0169).
    - Phase 5 step 1: theaters, airfields, weapons and units (ADR 0170). Its lane branches and worktrees
      (`ssot-p05`, `ssot-p05-crc`, `ssot-p05-ato`) can be deleted.
- **Phase 5 step 2 is merged into local `main`** (2026-12-01, up to `e4a8707a`; branch and worktree deleted). Do not
  push it before the push order below.
- **Phase 5 is three steps** (human), each with its own short design and plan:
  1. theaters, airfields, weapons and units (built);
  2. frequencies (built);
  3. airspace definitions (built, see above).
- **Phase 5 step 2 in short** (ADR 0171):
  - one SOT domain, `frequencies.all`: the published station frequencies (airfields, ships, the Center, the SFA pool,
    `<ICAO>/ATIS` and `<ICAO>/ATIS-VHF`), keyed `<owner>/<service>`, one value each, no default and no RESET
    (human). Senders `crc-sync` and `admin`; a sender sends `{ mhz }`, the SOT checks the channel rule and stamps
    `setAt` (always wall time, human, Q wave) and `setBy`; there is no `setAtClock`;
  - `record-ops.ts` gained `senders`, a put's `expect: 'absent'|'present'` (409/404, under the topic lock) and a
    `stamp`; the four step 1 domains behave as before;
  - crc-sync follows the domain and keeps no frequency (one frequency table, human): the facility files name
    `frequencyOwners`, `positionServices` and the SFA pool's `servicePrefix`/`uses`, and hold no `mhz`. The ops are
    SOT changes acked after the SOT answers (a new async apply in the wire skeleton, the replay cache waiting on a
    pending entry); no answer is the new refusal `SOT_UNAVAILABLE`. The SFA rules stay crc-sync's; an admin hand
    change skips them and is logged. RemoveFrequency refuses a Position's own service (a key any `positionServices`
    names; human, Q wave): only an admin `send.ts` delete removes one. The three ops refuse an ATIS key;
  - `frequency-table.js` and `state/efsp-frequencies.json` are gone, and **the file stops start-up while it exists**;
  - an SFA Rack with no frequency (no record, or no answer) takes no Strip (`VALIDATION_ERROR`, Placement's `sfaRackRefusal`,
    also on CreateStrip and Undo), and with no answer the SFA Bay shows one grey FREQUENCIES UNAVAILABLE;
  - ATIS: APRT is the only editor (human, Q wave): its inputs send `aptAtisFrequencySet`, answered
    `apt-atis-frequency-ack`, with the VHF band check; the FREQUENCIES panel shows ATIS rows read-only; `/api/atis-transmit` takes
    `icao`; `apt-config.json`'s `freq`/`vhfFreq` are ignored with a warning;
  - the snapshot carries `frequencies`, `frequencyState` and `frequencyOwnersByFacility`; the SFA Bay carries
    `poolRackIds`. The FREQUENCIES panel groups by Facility then owner, OTHER last; no SET mark, no RESET, no WALL
    mark; REMOVE only on a service no Position works (an SFA row only a SPARE);
  - `sot/tools/import-frequencies.ts` moves prod's rows once (`infra/RUNBOOK.md`, "Moving the frequencies"); the
    Playwright harness imports `sot/tests/fixtures/frequencies/` after refdata;
  - tactical frequencies are deferred to their own design (human); the coalition does not apply to station
    frequencies;
  - `WIRE_PROTOCOL` stays 9: one crc-desktop release covers phases 3 to 5.
- **Phase 5 step 1 in short:**
  - shared data lives only in the SOT (human): the data is not fixed, and crc-sync only has to start and show the
    error without the SOT. DES-SSOT §4 rule 5 is withdrawn;
  - four domains: `theaters.all` (TA at least 1), `airfields.all` (key `<theater>/<dcsId>`, cross-record rules, a
    theater delete is refused while airfields name it), `weapons.{all,codes,dcs-names}` (closed category lists) and
    `units.all` (key `<kind>/<name>`, a kind table `{check, rules?}`, SAM first with a priority). Put/delete per
    record by app `admin`, read whole, sorted by key: consumers sort SAM units by priority;
  - locks: put-side rule reads take `FOR KEY SHARE`, the delete side `FOR UPDATE`, with real-Postgres race tests;
  - reads are ordinary requests, never subscriptions: the sim reloads its offsets in-process when a theater changes;
    crc-sync reads theaters and airfields at start, at every mission load and, while either is not a fresh OK, on an
    OK `sim.time` answer, and a late answer re-runs the mission picture; atobrief answers `/refdata/v1/...` from the
    SOT when the browser asks (503 with no answer or an empty table, `X-SOT-As-Of` on an old one, a fresh table kept
    30 s) and starts with the SOT down;
  - `SOT_KEY_ADMIN`, `SOT_KEY_ATOBRIEF`, `ATOBRIEF_SOT_URL`; `sot/tools/send.ts` (one hand change) and
    `sot/tools/import-reference.ts` (one-shot, refuses on a non-empty SOT; `--resume` finishes a stopped one);
    `sot/.dockerignore` keeps `tools/`;
  - aircraft types and naval types (renamed from carrier types) are crc-sync's `config/`;
  - the terrain tools take `--extent`; the human pushes the same values with `send.ts` (`infra/RUNBOOK.md`);
  - the Playwright harness SOT imports `refdata/` at start;
  - `WIRE_PROTOCOL` stays 9: one crc-desktop release covers phases 3 to 5.
- **`refdata/` is kept**, still checked by its CI, and read at run time by nothing but the import (tests and the
  harness read it too). **It is deleted only when the human says so** (DES-SSOT-P05 §6 step 5; ADR 0170 §6 lists what
  goes with it).
- **Ignored or waiting:** miztoyaml is ignored (human) and breaks when `refdata/` goes; perf's read path of
  `weapons` and `airfields` is designed when perf needs it.
- **Tests on `ssot-p05`** (the controller's run):
  - unit suites: sot 227 (plus 8 Postgres-only), sot-client 34, refdata 21, sourcedcs-web 163, crc-sync 3103,
    crc-desktop 1939, atobrief 96, infra 55, all passing; sot typecheck, lint and format clean; `soak:selfcheck`
    PASS; the real-Postgres race tests passed against `postgres:17-alpine`;
  - Playwright (full, 2 lanes, each lane's harness SOT importing `refdata/` at start): 310/311, the one failure
    (`obligation-retract`) load-sensitive and passing alone;
  - rehearsal: the import into a harness SOT took 7.5 s, a second run refused, `--resume` on a full SOT changed
    nothing; atobrief served the 9 SAM systems in the old order and the 47 codes and 44 DCS names; with the SOT
    stopped it kept serving, from its 30 s copy and then the last answer with `X-SOT-As-Of`.
- **Tests on `ssot-p05-freq`** (Task 10, 2026-12-01):
  - unit suites: sot 259 (with the 8 Postgres-only against `postgres:17-alpine`), sot-client 34, sourcedcs-web 163,
    crc-desktop 1953, atobrief 96, infra 55, all passing; sot typecheck, lint and format clean; `soak:selfcheck` PASS;
  - crc-sync 3145/3146 at Task 10: `tests/board-seam.test.mjs` failed (the SFA check sat in a `board/` sibling);
    fixed in the final fix wave (`83645645`, the check moved to Placement);
  - freeze: 38 of 59 differed, every path a frequency one (rows, `frequencyState`, `frequencyOwnersByFacility`, a
    Position's frequencies and monitoring, the SFA Bay's `sfaPool`/`poolRackIds`, facility-default hashes);
    re-recorded alone (`f5c944a0`), 59/59 after;
  - Playwright (full, 2 lanes): 295/311. 13 failures passed alone (load-sensitive; the run was slowed by the machine).
    3 failed alone too (`gclc-combine.spec.js` x2, `consol-hat.spec.js`): they expected the old facility values;
    fixed in `e3661253` (they read the fixture), 6/6 alone after;
  - rehearsal against copies of prod's files (`efsp-frequencies.json`, `apt-config.json`, the old container's
    `efsp-facility-incirlik.json`): `import-frequencies.ts` into a harness SOT printed `frequencies.all 19`; a second
    run refused (exit 2), `--resume` kept all 19. `frequencies/all` held: `CVN-72/APP1` 339.5, `CVN-72/APP2` 339.6,
    `CVN-72/DEP` 315.5, `CVN-72/MRSHL` 377.2, `CVN-72/PFLY` 307.5, `LTAA/CTR` 380.25, `LTAG/ATIS` 377.475,
    `LTAG/ATIS-VHF` 129.75, `LTAG/CD` 372.45, `LTAG/GND` 371.35, `LTAG/OPS` 323.3, `LTAG/PAR` 282.5, `LTAG/RAPCON`
    362.3, `LTAG/SFA-1` to `-5` 232.1 to 236.1, `LTAG/TWR` 233.95, the files' values. The branch's crc-sync on a copy
    of prod's `state/` without the file started, loaded prod's Board and served the 19 rows (state OK) on `/feed`,
    with one warning that `apt-config.json`'s ATIS frequencies are ignored; with the file present it stopped at start
    naming it.
- **Local dev:** the maintainer's main checkout has `crc-sync/state/efsp-frequencies.json`. It now stops a local
  crc-sync at start until deleted. Import it into the local SOT first if you want its values
  (`sot/tools/import-frequencies.ts`, with `crc-sync/state/apt-config.json` and a facility file that still has the
  SFA `mhz` values, such as `sot/tests/fixtures/frequencies/efsp-facility-incirlik.json`).
- **Prod `infra/.env`:** it holds `SOT_DB_PASSWORD`, `SOT_KEY_CRC_SYNC` and `SOT_KEY_SOURCEDCS_WEB`. **Phase 5
  step 1 needs two new keys, `SOT_KEY_ADMIN` and `SOT_KEY_ATOBRIEF`**, set by the human before its deploy.

## Push order (or every Deploy goes red)

1. **Push phases 0+1 alone and let them deploy:** `git push origin 69e151de:main`.
2. **Push phase 2** (`4fb9c26b`). The first `sot-docker.yml` run pushes `ghcr.io/niknam3/sourcedcs/sot`. The Deploy
   after it will likely fail, because a new GHCR package is private and the server pulls anonymously. **Set the
   `sot` package public**, then re-run Deploy (`infra/RUNBOOK.md`, "sot: first deploy").
3. **After crc-sync deploys,** the human's crc-desktop window needs a reload: aircraft labels now come from crc-sync.
4. **Push phases 3 and 4** (local `main`). The gate holds crc-sync (protocol 9 against the release's 8). The rest
   deploys: sot, sourcedcs-web, `sot-backup`. **Do not tag a release yet.**
5. **Set `SOT_KEY_ADMIN` and `SOT_KEY_ATOBRIEF` in `infra/.env`** (the human).
6. **Push phase 5 step 1** (local `main` up to `06ff8ccf`). sot (four empty domains) and atobrief deploy; crc-sync
   is still held. Until the import, atobrief's SAM table and loadout codes answer 503 (the SOT answers OK with no records,
   and atobrief treats an empty SAM or loadout-code table as unavailable).
7. **Run the import, then check `theaters/all`** (`infra/RUNBOOK.md`, "Shared data in the SOT").
8. **Push phase 5 step 2** (local `main` up to `e4a8707a`). sot (the `frequencies` domain, empty) deploys; crc-sync is
   still held, so the running crc-sync is the old one.
9. **Move the frequencies** from the running (old) crc-sync (`infra/RUNBOOK.md`, "Moving the frequencies"), with the
   controllers asked not to change a frequency until the release:
   1. copy its `state/efsp-frequencies.json`, `state/apt-config.json` and `/app/config/efsp-facility-incirlik.json`
      out (the old container's facility file: the new one has no SFA values);
   2. run `tools/import-frequencies.ts` in the sot container: it prints `frequencies.all 19`;
   3. check `frequencies/all` (the 19 keys and values are listed under "Tests on `ssot-p05-freq`" above);
   4. compare the live files with the copies (both `SAME`), then delete `state/efsp-frequencies.json`. Keep the copies
      until the release has been checked.
10. **Tag one `crc-desktop-v*` release from `main`.** It dispatches the crc-sync image, and the gate lets it through.
   The new crc-sync stops at start while `state/efsp-frequencies.json` exists: step 9 must be done first.
11. **The next morning,** check that `sot-backup` wrote its first dump (`infra/RUNBOOK.md`, "sot: backup and
   restore").

## Open items for the human

- **Deleting `refdata/`** (step 5), once you have seen everything work.
- **Off-box backup copies.** The dumps live only on the server, next to the database. Name a destination.
- **The old files** (`fpl1801.json`, the `airspace` entries of `bookings.json`) can be deleted; the RUNBOOK has the
  command. Leaving them is harmless. `FLIGHT_PLAN_SERVICE_TOKEN` is unused and may be deleted from `infra/.env`.
- **From phase 3, still open:** APRT and airfields with no ICAO; the unconfirmed Caucasus ICAO codes (Mozdok,
  Gudauta, Senaki-Kolkhi, Novorossiysk); the airfields with no code (TheChannel's Saint Omer Longuenesse, SinaiMap's
  Damascus, Rafic Hariri, Khalkhalah, Ben-Gurion); the `carrierRadar` type names in `crc-sync/config/sensor-specs.json`
  (`Kuznetsov`, `CV_59` against DCS's `KUZNECOW`/`CV_1143_5` and `Forrestal`); the Persian Gulf names against a live
  `GetAirbases`; atobrief with `Flashbang 1.6.yaml` not checked in a browser; the flaky
  `tests/grpc-client-connect.test.mjs` under load. These are now SOT records: a fix is a `send.ts` change.

## Next: phase 5 step 3, airspace definitions

- **Step 3, airspace definitions**, with its own short design. crc-sync and the web send changes; the live state
  (ACTIVE/COLD, transits, entries) stays in crc-sync's Board. The web's registry call (`AIRSPACE_SERVICE_TOKEN`,
  `SOURCEDCS_CRCSYNC_URL`) goes, the last app-to-app call.
- **Phase 6, the website's data** (`docs/wip/DES-SSOT-P06.md`) runs beside it. Step 0 (the data modules in
  `sourcedcs-web/records/`) is built on branch `ssot-p06`; before its deploy, compare it with the running version on a
  copy of prod's `data/*.json` (`sourcedcs-web/scripts/compare-versions.js`). Next is step 1, identity.
- **Tactical frequencies** (a mission's comm plan) get their own design when the human asks (deferred in step 2).
- **ADR numbering continues at 0172.**

## Constraints for phase 5+

- **No `service_healthy` wait on sot.** No app may `depends_on: sot` with `condition: service_healthy`. Use plain
  start order; the client handles an unreachable SOT.
- **Request bodies** to `POST /v1/<domain>/<item>` must be a JSON object or array (strict `express.json`).
- **Names.** Domain, item and app names match `/^[a-z0-9]+(-[a-z0-9]+)*$/`. A topic is `<domain>.<item>`. App id
  `sot` is reserved for the SOT's own changes (`recordChange`).
- **Collections** are one item each: events carry `{op, id}` (records keyed by a name: `{op, key}`), readers re-read
  the item (crc-sync: `src/sim/collection-follower.js`). A rule that must see the database runs in `apply` and refuses
  with `DomainRefusal`.
- **Records keyed by name** use `sot/src/domains/record-ops.ts` (`put`/`delete`, read whole). A rule that reads
  another topic takes `FOR KEY SHARE` on the put side and `FOR UPDATE` on the delete side.
- **Reads are ordinary requests** unless the data is truly live (sim time, the mission, flight plans, bookings). No
  copy anywhere: the last answer in memory only.
- **Images.** Apps get `sot-client` as a `file:../sot-client` dependency, and their images get it through a named
  build context `sotclient` (crc-sync, sourcedcs-web and atobrief do).
- **Every change to the wire** needs `npm run wire:record` and a crc-desktop release before crc-sync deploys.
- **Postgres-only behaviour** (locks, concurrency) needs a case in `sot/tests/pg-integration.test.ts`: PGlite runs
  one transaction at a time.

## Deferred minor findings (none block anything)

**Phase 5 step 1:**
- **sot:**
  - the real-data weapons test compares counts, not records;
  - the units migration comment names `domains/units/validate.ts`; the SAM fields are now in `sam.ts`;
- **crc-sync:**
  - no app-boot test that a late theaters answer re-sends the `theater` frame;
  - the `no-refdata-read` guard misses a quoted `'refdata'` path segment and does not scan `server.js`;
  - the repo-wide hand-copy scan (`TABLE_MARKERS`, the atobrief, miztoyaml and crc-desktop copies) went with
    `no-reference-copies.test.mjs` and has no replacement;
  - `tests/helpers/reference-answers.mjs` reads the checkout's `refdata/`: it needs a fixture in step 5.

**Phase 4:**
- **sot:**
  - a `result: null` from `apply` passes through to the sender;
  - a `validate` that throws `DomainRefusal` gives a 500 (only `apply` may refuse; a comment should say so);
  - an ISO time with no offset is read as local time (the container is UTC);
  - no test that a failing hourly expiry is logged and not thrown;
  - in a partial race, the expiry's audit body can name more ids than its event payload.
- **sourcedcs-web:**
  - the bookings page builds `onclick` with `esc()` in a JS-in-attribute context (safe while ids are `A?\d+`;
    drop non-integer ids or bind with `data-id`).
- **crc-sync / crc-desktop:**
  - `create-strip.js` is 602 lines (older than phase 4);
  - with no SOT (dev), every airspace card shows "BOOKINGS UNAVAILABLE".
- **infra:** the backup's TERM test only greps the script.

**Phases 1-3:** the lists in the phase 3 handoff (`git show 8fae6c57:docs/wip/SSOT-HANDOFF.md`, "Deferred minor
findings") still stand, except `loadUtcOffsets` (gone: the offsets come from the `theaters` domain).
