# SSOT handoff (2026-11-30, after phase 4)

Start here when you pick up the single-source-of-truth work. Read:
- `docs/wip/DES-SSOT.md`, the approved design (§4 the rules, §8 the phases and their status);
- `docs/adr/0167-the-source-of-truth-service.md` (phase 2 as built);
- `docs/adr/0168-sim-time-and-mission-identity-come-from-the-sot.md` (phase 3 as built);
- `docs/adr/0169-flight-plans-and-airspace-bookings-in-the-sot.md` (phase 4 as built).

## State

- **Nothing of phases 0-4 is pushed.**
  - Phases 0-3 are on local `main` (tip `8fae6c57`), 73 commits ahead of `origin/main`.
    - Phases 0+1 end at `69e151de`: `refdata/` replaces the hand-typed copies (plan `docs/wip/SSOT-PLAN-P01.md`).
    - Phase 2 ends at `4fb9c26b`: `sot/`, `sot-client/` and the `sot` + `sot-postgres` services (ADR 0167).
    - Phase 3 is merged: sim time and mission identity from the SOT, wire protocol 9 (ADR 0168).
  - **Phase 4 is on branch `ssot-p04`** (worktree `../sourcedcs-ssot-p04`, base `390dd5e4` on `main`), **not merged
    into `main` and not pushed.** Design `docs/wip/DES-SSOT-P04.md`, plan `docs/wip/SSOT-PLAN-P04.md`, ADR 0169.
    The lane branches `ssot-p04-web` and `ssot-p04-crc` are merged into it and can be deleted with their worktrees.
- **Phase 4 in short:**
  - the SOT serves `flight-plans.dd1801` (one active plan per callsign, an hourly expiry by app `sot`) and
    `bookings.airspace` (the 999 ft rule against bookings not yet ended);
  - a domain refuses inside the transaction with `DomainRefusal` (404/409), and a send returns `result`;
    sot-client's failed send carries `detail` from a 400;
  - one topic per collection, events carry `{op, id}`, readers re-read the whole item;
  - sourcedcs-web reads and writes through the SOT (`SOURCEDCS_SOT_URL`, `SOT_KEY_SOURCEDCS_WEB`); airspace booking
    ids are `A<n>` in its API; its GETs carry `OK`/`OLD`/`UNAVAILABLE`; `routes/bookings.js` is split;
  - crc-sync follows both collections with one generic follower (it re-reads on every change and every stream
    state, so an outage marks the answer old); CreateStrip shows "filed plan as of"; the calendar chip shows the
    booking, "as of" or "BOOKINGS UNAVAILABLE";
  - gone: the three web routes, crc-sync's pulls, `web-call.js`, `CRCSYNC_SOURCEDCS_WEB_URL`,
    `FLIGHT_PLAN_SERVICE_TOKEN`, and the legacy range migration (the 7 ranges are read-only history);
  - `sot-backup` dumps nightly at 03:00 UTC to `/opt/sourcedcs/backups/sot` (14 days, `0600`); the restore
    (`sudo infra/scripts/sot-restore.sh`) writes a new epoch in the same transaction;
  - no data was moved: prod had 0 plans and 2 ended airspace bookings. The old `fpl1801.json` and the `airspace`
    entries of `bookings.json` can be deleted (`infra/RUNBOOK.md`);
  - `WIRE_PROTOCOL` stays 9, so one crc-desktop release covers phases 3 and 4.
- **Tests on `ssot-p04`:** the controller's full run (Task 11, steps 2-4: suites, Playwright, the rehearsal on a copy
  of prod's `data/`) is recorded in `.superpowers/sdd/SSOT-PLAN-P04/` (not committed). An earlier full run on the
  merged lanes: sourcedcs-web 161, crc-sync 3089, crc-desktop 1929, refdata 21, atobrief 87, infra 54, all passing;
  `soak:selfcheck` PASS. The real-Postgres race test (`sot/tests/pg-integration.test.ts`) needs `SOT_TEST_PG_URL`;
  it passed 3 of 3 runs against `postgres:17-alpine`.
- **Prod `infra/.env`:** it already holds `SOT_DB_PASSWORD`, `SOT_KEY_CRC_SYNC` and `SOT_KEY_SOURCEDCS_WEB` (checked
  2026-11-28 without printing them). Phase 4 needs no new key. `FLIGHT_PLAN_SERVICE_TOKEN` is now unused; the human
  may delete it.

## Push order (or every Deploy goes red)

1. **Push phases 0+1 alone and let them deploy:** `git push origin 69e151de:main`.
2. **Push phase 2** (`4fb9c26b`). The first `sot-docker.yml` run pushes `ghcr.io/niknam3/sourcedcs/sot`. The Deploy
   after it will likely fail, because a new GHCR package is private and the server pulls anonymously. **Set the
   `sot` package public**, then re-run Deploy (`infra/RUNBOOK.md`, "sot: first deploy").
3. **After crc-sync deploys,** the human's crc-desktop window needs a reload: aircraft labels now come from crc-sync.
4. **Push phase 3** (local `main`, `8fae6c57`). The gate holds crc-sync (protocol 9 against the release's 8). The
   rest deploys, the new sot included. **Do not tag a release yet.**
5. **Merge `ssot-p04` into `main` and push it.** The sot (two empty domains), sourcedcs-web and `sot-backup` deploy;
   crc-sync is still held. The old crc-sync then finds no plans and no bookings (fails closed).
6. **Tag one `crc-desktop-v*` release from `main`.** It dispatches the crc-sync image, and the gate lets it through.
   See `infra/RUNBOOK.md`, "Sim time from the SOT" and "Flight plans and bookings in the SOT".
7. **The next morning,** check that `sot-backup` wrote its first dump (`infra/RUNBOOK.md`, "sot: backup and
   restore").

## Open items for the human

- **Off-box backup copies.** The dumps live only on the server, next to the database. Name a destination.
- **The old files** (`fpl1801.json`, the `airspace` entries of `bookings.json`) can be deleted; the RUNBOOK has the
  command. Leaving them is harmless.
- **The calendar is not re-sent when the theater changes** (found in Task 10, not fixed): after a mission load with a
  new theater, the chip stays empty or shows the old theater's bookings for up to 60 s (the next ticker run). The fix
  is one `airspaceCalendar.notify()` on a theater change.
- **Stale text outside the phase's docs:**
  - `docs/efsp-usage-guide.md` (§ the flight-plan lookup and `ops-filed`) still describes crc-sync asking
    sourcedcs-web and `FLIGHT_PLAN_SERVICE_TOKEN`;
  - the `sot-pgdata` comment in `infra/docker-compose.yml` still says "no backup yet".
- **From phase 3, still open:** APRT and airfields with no ICAO; the unconfirmed Caucasus ICAO codes (Mozdok,
  Gudauta, Senaki-Kolkhi, Novorossiysk); the airfields with no code (TheChannel's Saint Omer Longuenesse, SinaiMap's
  Damascus, Rafic Hariri, Khalkhalah, Ben-Gurion); the `carrierRadar` type names in `crc-sync/config/sensor-specs.json`
  (`Kuznetsov`, `CV_59` against DCS's `KUZNECOW`/`CV_1143_5` and `Forrestal`); the Persian Gulf names against a live
  `GetAirbases`; atobrief with `Flashbang 1.6.yaml` not checked in a browser; the flaky
  `tests/grpc-client-connect.test.mjs` under load.

## Next: phase 5

Frequencies, then the airspace registry (DES-SSOT §8). It cuts into EFSP (the frequency table, ADR 0131/0138; the
airspace store, ADR 0098), so **it needs its own short design first**, like `docs/wip/DES-SSOT-P04.md`.
- The airspace registry ends the last app-to-app call (web → crc-sync, `AIRSPACE_SERVICE_TOKEN`,
  `SOURCEDCS_CRCSYNC_URL`), and with it the web's definition check before a booking.
- Phase 6 (D14, identity inside sourcedcs-web) is independent and can run any time.
- **ADR numbering continues at 0170.**

## Constraints for phase 5+

- **No `service_healthy` wait on sot.** No app may `depends_on: sot` with `condition: service_healthy`. Use plain
  start order; the client handles an unreachable SOT.
- **Request bodies** to `POST /v1/<domain>/<item>` must be a JSON object or array (strict `express.json`).
- **Names.** Domain, item and app names match `/^[a-z0-9]+(-[a-z0-9]+)*$/`. A topic is `<domain>.<item>`. App id
  `sot` is reserved for the SOT's own changes (`recordChange`).
- **Collections** are one item each: events carry `{op, id}`, readers re-read the item (crc-sync:
  `src/sim/collection-follower.js`). A rule that must see the database runs in `apply` and refuses with
  `DomainRefusal`.
- **Images.** Apps get `sot-client` as a `file:../sot-client` dependency, and their images get it through a named
  build context `sotclient` (crc-sync and sourcedcs-web do).
- **Every change to the wire** needs `npm run wire:record` and a crc-desktop release before crc-sync deploys.
- **Postgres-only behaviour** (locks, concurrency) needs a case in `sot/tests/pg-integration.test.ts`: PGlite runs
  one transaction at a time.

## Deferred minor findings (none block anything)

**Phase 4:**
- **sot:**
  - a `result: null` from `apply` passes through to the sender;
  - a `validate` that throws `DomainRefusal` gives a 500 (only `apply` may refuse; a comment should say so);
  - an ISO time with no offset is read as local time (the container is UTC);
  - no test that a failing hourly expiry is logged and not thrown;
  - in a partial race, the expiry's audit body can name more ids than its event payload.
- **sourcedcs-web:**
  - the bookings page builds `onclick` with `esc()` in a JS-in-attribute context (safe while ids are `A?\d+`;
    drop non-integer ids or bind with `data-id`);
  - an airspace POST whose re-read misses the new booking still sends the Discord notice, while fpl1801 skips it.
- **crc-sync / crc-desktop:**
  - `create-strip.js` is 599 lines (older than phase 4);
  - the client drops the "flight plans unavailable" reason text;
  - with no SOT (dev), every airspace card shows "BOOKINGS UNAVAILABLE".
- **infra:** the backup's TERM test only greps the script.

**Phases 1-3:** the lists in the phase 3 handoff (`git show 8fae6c57:docs/wip/SSOT-HANDOFF.md`, "Deferred minor
findings") still stand.
