# SSOT phase 4: flight plans and airspace bookings in the SOT

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** DD1801 flight plans and airspace bookings live only in the SOT. sourcedcs-web writes and reads them
there, and crc-sync follows them on the stream. The app-to-app routes, `FLIGHT_PLAN_SERVICE_TOKEN` and the
booking pull go. The SOT gets a nightly backup and a restore that writes a new epoch.

**Architecture:**
- **Two new SOT domains.** `flight-plans.dd1801` and `bookings.airspace`. Each item is a whole collection, read
  with `get`.
  - A change is an op (`file`, `delete`, `book`, `move`, `cancel`). Its event carries only `{op, id}`.
  - Readers fetch the whole item again on every event (approach 1 of the design).
- **Two additions to the pipeline.** A domain may refuse inside the transaction (404/409), and a send returns a
  result (the new id).
- **sourcedcs-web** uses `sot-client` for both collections. Controller and range bookings stay in its
  `bookings.json`, so its booking list merges both homes, and an `A` id prefix routes airspace bookings.
- **crc-sync** keeps the last answer of each collection through one generic follower. The CreateStrip lookup, the
  filed-plan list and the airspace calendar read that answer, never the network.

**Tech Stack:** as phase 3. sot: TypeScript and Postgres/PGlite. sourcedcs-web: CommonJS and Express. crc-sync:
CommonJS. crc-desktop: renderer ES modules. `postgres:17-alpine` for the backup service.

**Spec:** `docs/wip/DES-SSOT-P04.md` (approved 2026-11-30). Also read `docs/wip/DES-SSOT.md` §4, ADR 0167 (the
pipeline) and ADR 0168 (the sim domain, a working example of a domain, an internal change and a follower). Read the
P04 design fully before any task.

## Global Constraints

- **Branch and commits.**
  - Work on branch `ssot-p04` in a worktree, based on local `main`. Phases 0 to 3 are unpushed.
  - One commit per task, ending with the session's attribution line.
- **Tests.**
  - Run with `nice -n 19`, and only the files the task names.
  - The full suites, `soak:selfcheck` and Playwright (sharded, at most 2 lanes) run once, in Task 11.
- **Shared rules.** These must not drift between sourcedcs-web and the SOT. The SOT's copy is the only one that
  decides:
  - one active plan per `aircraftId`;
  - airspace conflict: the same `{theater, airspaceId}`, overlapping times, altitudes less than **999 ft** apart.
    The other booking counts only if it has not ended (`endUtc > now`);
  - a plan expires when its field-18 `DOF/YYMMDD` is **more than 2 days** in the past (wall clock). A plan with
    no DOF never expires;
  - altitude: a whole number of feet, **0 to 100000**.
- **Answers.**
  - An empty collection is `OK []`. A read's `asOf` is the time of the read.
  - The event payload is `{op, id}`, or `{op: 'expire', ids}`. It never carries the record.
- **Refusals.** 404 `{error}` for no such id, and 409 `{error}` for a conflict or a duplicate callsign. They come
  from a `DomainRefusal` thrown inside `apply`, which rolls the transaction back.
- **Privacy.** `bookedBy.sub` and `submittedBy.sub` never reach crc-desktop.
- **No app** may `depends_on: sot` with `condition: service_healthy`. `postgres` never joins `deploy.yml`'s pull.
- **Secrets.** Never edit `infra/.env`. New variables go into `.env.example`, empty.
- **No god files** (about 300 lines). `sourcedcs-web/routes/bookings.js` (452 lines) is split in Task 7.
- **Wire.** Task 9 changes the `efsp-airspace-calendar` frame: run `cd crc-sync && npm run wire:record` there.
  Both unit suites run whenever crc-sync or crc-desktop changes.

## Review Focus

1. **Two `book` sends for the same block at the same moment.** Expected: one 200 and one 409, never two
   bookings. Test in Task 3.
2. **A callsign filed again after its plan was deleted or expired.** Expected: accepted. A callsign is unique only
   among active plans. Test in Task 2.
3. **The SOT unreachable.** Expected:
   - sourcedcs-web's writes answer 503, and its lists show the last answer with `state: 'OLD'` and its `asOf`;
   - crc-sync's lookup answers the last plans with `old: true`, and CreateStrip still works by hand;
   - the calendar chip shows "as of" or "unavailable".
   Tests in Tasks 6, 8 and 9.
4. **Booking id routing.** Expected: `DELETE /api/bookings/A12` goes to the SOT and `DELETE /api/bookings/12` to
   the local file. A bare number that names no local booking answers 404. Test in Task 7.
5. **The expiry boundary.** Expected: a DOF exactly 2 days old is kept; one older than that is removed by the
   hourly internal change; a plan with no DOF stays. Test in Task 2.

---

### Task 1: The SOT pipeline: refusals inside the transaction, and send results

**Files:**
- Create: `sot/src/domain-refusal.ts`
- Modify:
  - `sot/src/domains/registry.ts`: `apply` returns `ApplyOutcome`;
  - `sot/src/changes.ts`;
  - `sot/src/routes/domains.ts`;
  - `sot/src/sim/wire-sim.ts` (or wherever the sim's `recordChange` apply lives);
  - `sot/tests/helpers/fake-domain.ts`;
  - `sot-client/index.js` and `sot-client/index.d.ts`.
- Test:
  - `sot/tests/changes.test.ts`;
  - `sot/tests/domain-routes.test.ts`;
  - `sot-client/test/get-send.test.js`.

**Interfaces:**
- Produces:
  - `class DomainRefusal extends Error { constructor(status: 404 | 409, error: string) }`;
  - `type ApplyOutcome = { payload: unknown; result?: unknown }`, with `ItemDef.apply(tx, value): Promise<ApplyOutcome>`;
  - `recordChange`'s `apply` also returns `ApplyOutcome`, and `recordChange` returns `{ seq, result }`;
  - `ChangeResult` gains `{ status: 404 | 409; error: string }`, and its 200 arm is `{ status: 200; seq; result? }`;
  - HTTP 200 is `{ seq, result }` (`result` omitted when undefined); a refusal is `status` with `{ error }`;
  - sot-client: `send` resolves `{ ok: true, seq, result }`. A 404 or 409 is `{ ok: false, status, error }` (no
    change there).

- [ ] **Step 1: Write the failing tests.**
  - `changes.test.ts`:
    - "a DomainRefusal in apply rolls back and returns its status": no event, no audit row, no domain row;
      `status` 409 and `error` as thrown.
    - "a result reaches the sender": `{status: 200, seq: 1, result: {id: 7}}`.
  - `domain-routes.test.ts`: a POST that refuses answers 409 `{error}`; a POST with a result answers
    `{seq, result}`.
  - `get-send.test.js`: `send` returns `result`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Keep the publish-after-commit rule of ADR 0167 §3. A thrown `DomainRefusal` is not
  logged as an error.
- [ ] **Step 4: Run them, plus `sim-domain.test.ts`, `stream.test.ts`, `client-e2e.test.ts`, and sot's
  `typecheck`, `lint` and `format:check`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sot, sot-client): a domain may refuse inside the transaction; a send returns its result`

### Task 2: The `flight-plans` domain

**Files:**
- Create:
  - `sot/src/domains/flight-plans/domain.ts`, `validate.ts`, `store.ts`, `expiry.ts`;
  - `sot/migrations/flight-plans/0001_flight_plans.sql`.
- Test: `sot/tests/flight-plans.test.ts`

**Interfaces:**
- Consumes: `DomainRefusal`, `ApplyOutcome`, `recordChange` (Task 1), `SOT_APP_ID`.
- Produces:
  - `createFlightPlansDomain({ now }: { now: () => Date }): Domain`. Domain `flight-plans`, item `dd1801`,
    senders `{'sourcedcs-web'}`.
  - `expireFlightPlans(db, hub, now): Promise<number>`. It returns how many plans went. With none to remove it
    commits nothing. With some, it runs one `recordChange`: app `sot`, body `{op: 'expire', ids}`.
  - `parseDof(otherInfo: string): Date | null`, ported from `sourcedcs-web/routes/fpl1801.js`.
- **The table:** `sot_flight_plans.plans (id bigint generated always as identity primary key, aircraft_id text not null unique, record jsonb not null)`.
  Deleting a row frees its callsign.
- **`validate`:**
  - `{op: 'file', plan}`: `plan` gets the field rules of `routes/fpl1801.js`'s POST, applied verbatim: the same
    lengths, upper-casing, defaults (`flightRules` I, `typeOfFlight` M, `wtc` M, `numAircraft` 1..99) and required
    fields (`aircraftId`, `depAerodrome`, `destAerodrome`, with the same error texts).
    `plan.submittedBy` must be `{sub: string, name: string}`. The SOT sets `submittedAt`, `status: 'submitted'`
    and `id`.
  - `{op: 'delete', id}`: `id` is a positive integer.
- **`apply`:**
  - `file`: a duplicate `aircraftId` throws `DomainRefusal(409, 'An active flight plan already exists for callsign <cs> (FPL-<id>). Delete it before filing a new one.')`. (Since 2026-12-08 the text is "An open flight plan (<status>) already exists ...", one *open* plan per callsign: ADR 0169, amendment 2026-12-08.)
    Otherwise it returns `{payload: {op, id}, result: {id}}`.
  - `delete`: an unknown id throws 404 `'Flight plan not found'`.
- **`read`:** `OK` with every record ordered by id, `asOf` now.

- [ ] **Step 1: Write `flight-plans.test.ts`** (PGlite, with the migrations). Cases:
  - "file then read";
  - "a duplicate callsign is 409";
  - "a callsign can be filed again after delete" (Review Focus 2);
  - "delete of an unknown id is 404";
  - "validate keeps today's field rules": one case each for length, upper-casing, defaults and the three required
    fields;
  - "expiry removes a DOF older than 2 days, keeps exactly 2 days and keeps no DOF" (Review Focus 5);
  - "expiry with nothing to do commits nothing".
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it, plus `migrate.test.ts`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sot): the flight-plans domain (dd1801): one plan per callsign, hourly expiry`

### Task 3: The `bookings` domain

**Files:**
- Create:
  - `sot/src/domains/bookings/domain.ts`, `validate.ts`, `store.ts`, `conflict.ts`;
  - `sot/migrations/bookings/0001_bookings.sql`.
- Test: `sot/tests/bookings.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `createBookingsDomain({ now }): Domain`. Domain `bookings`, item `airspace`, senders
  `{'sourcedcs-web'}`.
- **A record:** `{id, airspaceRef: {theater, airspaceId}, altitudeFt, startUtc, endUtc, bookedBy: {sub, name},
  createdAt}`. The times are ISO strings; the SOT sets `id` and `createdAt`.
- **The table:** `sot_bookings.airspace (id bigint generated always as identity primary key, theater text, airspace_id text, altitude_ft int, start_utc timestamptz, end_utc timestamptz, record jsonb)`.
- **`validate`:**
  - `book`: `{op, booking}` with `airspaceRef` (theater and airspaceId, non-empty strings of at most 64),
    `altitudeFt` (0..100000, an integer), valid times with end after start, and `bookedBy`;
  - `move`: `{op, id, startUtc, endUtc, altitudeFt}`;
  - `cancel`: `{op, id}`.
- **`apply`:**
  - `findConflict(tx, ref, start, end, altitudeFt, excludeId, now)` (`conflict.ts`, SQL) applies the Global
    Constraints rule.
  - A conflict is `DomainRefusal(409, 'Airspace already booked at <alt>ft in an overlapping time window — choose an altitude at least 999ft away')`.
  - An unknown id is 404 `'Booking not found'`.
  - `book` returns `result: {id}`.
- **`read`:** `OK`, every record ordered by `startUtc`.

- [ ] **Step 1: Write `bookings.test.ts`.** Cases:
  - book then read;
  - a conflict is 409;
  - a block 999 ft away is fine;
  - an ended booking does not conflict;
  - a move that conflicts is 409, and one that does not is fine;
  - a cancel of an unknown id is 404;
  - "two book sends at once: one 200, one 409" (`Promise.all` over `submitChange`, Review Focus 1).
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sot): the bookings domain (airspace): the 999 ft conflict rule inside the transaction`

### Task 4: Register the domains, and the hourly expiry

**Files:**
- Modify: `sot/src/start.ts`, `sot/tools/harness-server.ts` (if it builds the registry itself), `sot/README.md`.
- Test: `sot/tests/client-e2e.test.ts`, or a new `sot/tests/p04-e2e.test.ts`.

**Interfaces:**
- `startSot` registers `[sim.domain, createFlightPlansDomain({now}), createBookingsDomain({now})]`.
- It runs `expireFlightPlans` once after the migrations, then every hour (an unref'd timer, cleared on shutdown).

- [ ] **Step 1: Write the end-to-end test** (sot-client against `createApp` on PGlite). Cases:
  - filing a plan is seen on `/v1/stream?topics=flight-plans.dd1801` as `{op: 'file', id}`;
  - `get` returns it;
  - a duplicate gives `send` → `{ok: false, status: 409}`.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement the wiring.**
- [ ] **Step 4: Run it, plus `shutdown.test.ts`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sot): flight-plans and bookings are served; plans expire hourly`

### Task 5: Backup and restore

**Files:**
- Create:
  - `infra/sot-backup/backup.sh`;
  - `infra/scripts/sot-restore.sh`;
  - `sot/tools/new-epoch.sql`, or inline SQL in the restore script.
- Modify:
  - `infra/docker-compose.yml`: service `sot-backup`;
  - `infra/RUNBOOK.md`: "sot: backup and restore";
  - `.env.example` (comment only).
- Test:
  - `infra/tests/sot-compose.test.js`;
  - `infra/tests/sot-backup.test.js` (new): runs `backup.sh` pruning logic against a temp dir.

**Interfaces:**
- **`sot-backup`:**
  - image `postgres:17-alpine`, command `sh /backup/backup.sh`;
  - volumes `./sot-backup:/backup:ro` and `/opt/sourcedcs/backups/sot:/dumps`;
  - env `PGHOST=sot-postgres`, `PGUSER=sot`, `PGPASSWORD=${SOT_DB_PASSWORD}`, `PGDATABASE=sot`;
  - `internal` network only, plain `depends_on: [sot-postgres]`, `mem_limit: 64m`, `restart: unless-stopped`.
- **`backup.sh`:**
  - an endless loop: sleep until the next 03:00 UTC, then `pg_dump -Fc -f /dumps/sot-YYYY-MM-DD.dump`;
  - then delete `sot-*.dump` older than 14 days;
  - a failed dump logs one line and the loop goes on;
  - `BACKUP_DIR`, `KEEP_DAYS` and `NOW` are overridable for the test.
- **`sot-restore.sh <dump>`:**
  1. `docker compose stop sot`;
  2. `pg_restore --clean --if-exists` through `sot-postgres`;
  3. `update sot_core.meta set epoch = gen_random_uuid()::text` (match the column's type and the way the epoch is
     made in `sot/migrations/core/0001_core.sql`);
  4. `docker compose start sot`.
  It refuses to run with no argument or a missing file.

- [ ] **Step 1: Write the infra tests.**
  - The compose test asserts: `sot-backup` exists, uses the postgres image, is on `internal` only, has no
    `service_healthy` wait, and is not in `deploy.yml`'s pull.
  - The backup test checks that pruning keeps the 14 newest days and removes older ones.
  - A text test checks that `sot-restore.sh` contains the epoch update.
- [ ] **Step 2: Run `node --test infra/tests/*.test.js`.** Expected: FAIL, then implement, then PASS.
- [ ] **Step 3: Check by hand against a local PGlite-free Postgres, if docker is available.**
  `docker run postgres:17-alpine`, a dump, a restore, and a different epoch afterwards. Note the result in the
  report, or "docker unavailable".
- [ ] **Step 4: Commit.** `feat(infra): nightly sot backup (14 days) and a restore that writes a new epoch`

### Task 6: sourcedcs-web: DD1801 plans through the SOT

**Files:**
- Create:
  - `sourcedcs-web/sot.js`;
  - `sourcedcs-web/test/helpers/fake-sot.js`.
- Modify:
  - `sourcedcs-web/routes/fpl1801.js`;
  - `sourcedcs-web/store.js`: `fpl1801Plans`, `nextFpl1801Id` and `FPL1801_FILE` go;
  - `sourcedcs-web/package.json`: `"sot-client": "file:../sot-client"`;
  - `sourcedcs-web/Dockerfile`: `COPY --from=sotclient . /sot-client` before `npm ci`;
  - `.github/workflows/sourcedcs-web-docker.yml` (or the web's workflow): context `sotclient=./sot-client`, and
    `paths` gains `sot-client/**`;
  - `sourcedcs-web/public/js/form1801.js` and `flightplan.js`, where they read `/api/fpl1801`.
- Test: `sourcedcs-web/test/fpl1801-sot.test.js` (new).

**Interfaces:**
- Produces:
  - `getSot(): SotClient | null`, built once from `SOURCEDCS_SOT_URL` and `SOT_KEY_SOURCEDCS_WEB`, `null` if
    either is unset;
  - `setSotForTest(client)`;
  - `fake-sot.js`: `createFakeSot()` with `get`, `send` and `setDown(bool)`. `setDown(true)` makes `get` answer the
    last `OK` with `old: true` (or `NONE UNREACHABLE`) and `send` answer `{ok: false, status: 0}`. Its handlers
    are scripted per test (no domain logic).
- **Routes:**
  - **POST `/api/fpl1801`.**
    1. Checks `requireAuth` and the body.
    2. Sends `{op: 'file', plan: {...body, submittedBy: {sub, name}}}`, passing the actor header `{sub, name}`.
    3. 409 and 400 pass through. Unreachable or no SOT is 503 `{error: 'flight plans unavailable'}`.
    4. On OK: `get`, find `result.id`, answer 201 with the plan, then post to Discord as today.
  - **GET `/api/fpl1801`** answers `{plans, state: 'OK' | 'OLD', asOf}`, filtered per user as today.
    `NONE` or no SOT is 503 `{error: 'flight plans unavailable'}`. The page shows "as of hh:mmZ, source of truth
    unreachable" for `OLD`.
  - **DELETE `/api/fpl1801/:id`:**
    1. Reads the plan from `get` for the owner, controller and admin check (403 as today).
    2. Sends `delete`.
    3. 404 passes through.
- **Removed:** `GET /fpl1801/by-callsign/:cs`, `GET /fpl1801/service/all`, the expiry timer,
  `auth.requireFlightPlanService` and its env.

- [ ] **Step 1: Write `fpl1801-sot.test.js`** (the route helpers from `test/helpers-routes.js`, plus the fake SOT).
  Cases:
  - file → 201 with the id;
  - a duplicate → 409;
  - SOT down → 503 on POST, and GET → `state: 'OLD'` (Review Focus 3);
  - a non-owner DELETE → 403;
  - `by-callsign` and `service/all` → 404.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement**, and update the two page scripts to the new GET shape.
- [ ] **Step 4: Run it, plus the existing web tests that touch the store or auth (`store.test.js`,
  `auth.test.js`, `service-token.test.js`).** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sourcedcs-web): DD1801 plans live in the SOT; the service routes go`

### Task 7: sourcedcs-web: airspace bookings through the SOT; split bookings.js; retire range migration

**Files:**
- Create:
  - `sourcedcs-web/routes/bookings-airspace.js`;
  - `sourcedcs-web/routes/bookings-local.js` (controller and range);
  - `sourcedcs-web/booking-ids.js`.
- Modify / delete:
  - `sourcedcs-web/routes/bookings.js`: becomes a small router that mounts the two, or goes;
  - `sourcedcs-web/airspace-bookings.js`: `planMigration` and `findAirspaceConflict` go; the band and altitude
    helpers stay;
  - `sourcedcs-web/server.js`;
  - `sourcedcs-web/public/js/bookings.js` (and `airspace-admin.js` if the migrate button is there);
  - `sourcedcs-web/test/ranges-migration.test.js`: delete;
  - `sourcedcs-web/test/bookings-airspace*.test.js`: rewrite onto the fake SOT.
- Test: `sourcedcs-web/test/bookings-airspace.test.js`, `bookings-airspace-altitude.test.js`.

**Interfaces:**
- Consumes: `getSot` and `fake-sot.js` (Task 6).
- **Produces, `booking-ids.js`:**
  - `toWebId(sotId) → 'A' + sotId`;
  - `parseWebId(s) → {home: 'sot', id: number} | {home: 'local', id: number} | null`.
- **`toWebBooking(sotRecord)`** gives
  `{id: 'A<n>', resourceType: 'airspace', airspaceRef, altitude, startTime, endTime, bookedBy, createdAt}`.
  That is today's field names (design §5.1).
- **GET `/api/bookings`** answers
  `{bookings: [...local, ...airspace].sort(by startTime), airspace: {state: 'OK' | 'OLD' | 'UNAVAILABLE', asOf}}`.
  The page shows a note for `OLD` and `UNAVAILABLE`.
- **POST `/api/bookings`** with `resourceType: 'airspace'`:
  1. checks the registry and the band, as today (`crcsync-client.js`);
  2. sends `book`;
  3. 409 passes through with the SOT's text; unreachable is 503 `{error: 'bookings unavailable'}`;
  4. on OK: 201 with `toWebBooking` and the Discord notice.
- **PUT and DELETE `/api/bookings/:id`:** `parseWebId`. A `sot` id checks owner or admin against `get`, then sends
  `move` or `cancel`. A `local` id is today's local path. `null` is 404 (Review Focus 4).
- **Removed:**
  - `GET /bookings/service/upcoming`;
  - `POST /booking-resources/ranges/:id/migrate`;
  - `GET /booking-resources/ranges/legacy`;
  - the airspace entries' writes to `bookings.json` (the file keeps controller and range).
  - A RUNBOOK line (Task 11) says the old `airspace` entries in `bookings.json` and the old `fpl1801.json` can be
    deleted.

- [ ] **Step 1: Rewrite the two booking tests onto the fake SOT.** Cases:
  - book → 201 `id: 'A1'`;
  - SOT 409 passes through;
  - SOT down → POST 503, and GET `airspace.state: 'OLD'`;
  - `DELETE /api/bookings/A1` → the SOT `cancel`;
  - `DELETE /api/bookings/99` with no local 99 → 404;
  - a controller booking still works locally;
  - the migrate and legacy routes → 404;
  - `service/upcoming` → 404.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** No route file over about 300 lines.
- [ ] **Step 4: Run the booking tests and `airspaces-route.test.js`, `crcsync-client.test.js`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sourcedcs-web): airspace bookings live in the SOT; range migration retired; bookings routes split`

### Task 8: crc-sync: the collection follower and flight plans from the SOT

**Files:**
- Create:
  - `crc-sync/src/sim/collection-follower.js`;
  - `crc-sync/tests/collection-follower.test.mjs`.
- Modify:
  - `crc-sync/src/efsp/flight-plan-lookup.js`: the web calls go, and the reads take a follower;
  - `crc-sync/src/app/http-routes.js`;
  - `crc-sync/src/app/sim-wiring.js` (or a new `crc-sync/src/app/sot-collections.js`, if sim-wiring would pass
    about 150 lines);
  - `crc-sync/src/app.js`: no growth past 301 lines;
  - `crc-desktop/app/public/js/` CreateStrip lookup code: show "filed plan as of hh:mmZ" when `old`.
- Test:
  - `crc-sync/tests/flight-plan-lookup*.test.mjs` (rewrite);
  - `crc-sync/tests/collection-follower.test.mjs`.

**Interfaces:**
- Consumes: `createSot(env)` (phase 3, `src/sot.js`).
- Produces:
  - `followCollection({ sot, domain, item, onAnswer = () => {} })`, returning
    `{ last(): Known | null; stop(): void }`.
    - It subscribes to `[`${domain}.${item}`]`.
    - On every `onChange`, `onResync` and `onState('live')` it calls `sot.get(domain, item)`, one call at a time;
      one further event that arrives during a get queues a single re-get.
    - It keeps the answer and calls `onAnswer`. With `sot === null` it does nothing and `last()` is `null`.
  - `createFlightPlanSource(follower)`, returning `{ lookup(callsign), list() }`:
    - `lookup` gives `{found: true, plan, old?, asOf?}` or `{found: false, reason}`. The reason is
      `'flight plans unavailable'` with no `OK` answer, and `'no active flight plan for this callsign'` when there
      is one but the callsign is not in it.
    - `list` gives `{ok: true, plans, old?, asOf?}` or `{ok: false, reason}`.
    - Records lose `submittedBy.sub`.
  - HTTP: `/api/flight-plan-lookup/:cs` answers `{found, seed, old?, asOf?}` (404 when not found, as today), and
    `/api/flight-plan-list` answers `{ok, plans, old?, asOf?}`.

- [ ] **Step 1: Write `collection-follower.test.mjs`** (fake sot with `subscribe` and `get`). Cases:
  - a change → one get;
  - three changes during a get → one more get, not three;
  - a resync → a get;
  - `sot === null` → nothing.
- [ ] **Step 2: Rewrite the flight-plan-lookup tests onto a fake follower.** Cases:
  - found;
  - not filed;
  - no answer → 'flight plans unavailable';
  - an old answer → `old: true` with `asOf` (Review Focus 3);
  - `sub` stripped.
- [ ] **Step 3: Run them.** Expected: FAIL.
- [ ] **Step 4: Implement**, and the CreateStrip "as of" note in crc-desktop.
- [ ] **Step 5: Run them, plus `app-boot.test.mjs`, `no-require-time-config.test.mjs` and crc-desktop's
  CreateStrip tests (find them with `grep -l flight-plan-lookup crc-desktop/tests`).** Expected: PASS.
- [ ] **Step 6: Commit.** `feat(crc-sync): DD1801 plans come from the SOT through a collection follower`

### Task 9: crc-sync + crc-desktop: the calendar from the SOT (a wire change); the pulls and their config go

**Files:**
- Modify:
  - `crc-sync/src/efsp/airspace-calendar.js`;
  - `crc-sync/src/app.js` (or the sot-collections wiring);
  - `crc-sync/src/app/tickers.js`: the `airspace-calendar` tick only re-notifies, so ended bookings drop;
  - `crc-desktop/app/public/js/panels/efsp/airspace-calendar.js` and `airspace-panel.js` (the chip);
  - `infra/docker-compose.yml` and `.env.example`: `CRCSYNC_SOURCEDCS_WEB_URL` and `FLIGHT_PLAN_SERVICE_TOKEN` go
    for crc-sync; `main-website` gets `SOURCEDCS_SOT_URL=http://sot:3100`, `SOT_KEY_SOURCEDCS_WEB`, a network
    shared with sot, and a plain `depends_on: sot`;
  - `crc-desktop/e2e/helpers/harness-env.js`: drops the removed env.
- Delete:
  - `crc-sync/src/efsp/booking-lookup.js`;
  - `crc-sync/src/efsp/web-call.js`, if nothing else uses it;
  - their tests.
- Test:
  - `crc-sync/tests/airspace-calendar*.test.mjs`;
  - `crc-sync/tests/no-web-pull.test.mjs` (new guard);
  - crc-desktop's calendar chip test;
  - `wire-protocol.test.mjs`;
  - `infra/tests/sot-compose.test.js`.

**Interfaces:**
- Consumes: `followCollection` (Task 8).
- Produces:
  - `new AirspaceCalendar({ bookings: () => Known | null, currentTheater, bookingUrl, onChange, wallClock })`.
  - Its message adds `state: 'OK' | 'OLD' | 'UNAVAILABLE'` and `asOf: string | null`. Its entries stay
    `{startUtc, endUtc, by: bookedBy.name, altitudeFt}`, with no `sub`.
  - `notify()` runs on the follower's `onAnswer` and on the 60 s tick.
- **The chip** shows today's text for `OK`, adds "as of hh:mmZ" for `OLD`, and shows "BOOKINGS UNAVAILABLE" for
  `UNAVAILABLE`. It stays grey (dark cockpit).
- **The guard test** fails if a file in `crc-sync/src/` contains `/api/fpl1801`, `/api/bookings` or
  `CRCSYNC_SOURCEDCS_WEB_URL`.

- [ ] **Step 1: Write the failing tests.**
  - The calendar: OK, OLD and UNAVAILABLE states, and no `sub` in the message.
  - The guard.
  - The chip, all three states.
  - The compose test: crc-sync has no `CRCSYNC_SOURCEDCS_WEB_URL` or `FLIGHT_PLAN_SERVICE_TOKEN`, and
    `main-website` has `SOURCEDCS_SOT_URL` and shares a network with sot.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `cd crc-sync && npm run wire:record`, then `wire-protocol.test.mjs`.** Expected: PASS, with
  `WIRE_PROTOCOL` bumped in both copies (it is 9 now).
- [ ] **Step 5: Run the named tests plus crc-desktop `module-graph` and `no-window-globals`, and `soak:selfcheck`
  (the hub frame changed).** Expected: PASS.
- [ ] **Step 6: Commit.** `feat(crc-sync, crc-desktop): the airspace calendar follows the SOT; the booking and plan pulls go`

### Task 10: The Playwright harness and the web's image

**Files:**
- Modify: whatever the harness needs so the calendar and CreateStrip specs pass with the harness SOT. The
  harness SOT now serves the two domains, and a spec seeds a plan or a booking by `send` with a harness
  `SOT_KEY_SOURCEDCS_WEB`.
- Find the specs: `grep -ln "flight-plan\|calendar\|booking" crc-desktop/e2e/*.spec.js`.
- Test: those specs, one at a time.

- [ ] **Step 1: List the affected specs and run each alone.**
  `cd crc-desktop && E2E_LANE=1 nice -n 19 npx playwright test e2e/<spec>`. Note which fail.
- [ ] **Step 2: Seed through the SOT instead of a fake sourcedcs-web**, keeping each spec's point. Add a harness
  helper `seedSot(domain, item, body)` in `e2e/helpers/`.
- [ ] **Step 3: Run each spec again.** Expected: PASS.
- [ ] **Step 4: Build the web image.**
  `cd sourcedcs-web && docker build --build-context sotclient=../sot-client -t web:p04 .`, then
  `docker run --rm --entrypoint node web:p04 -e "require('sot-client')"`. Expected: no error.
- [ ] **Step 5: Commit.** `test(e2e): calendar and CreateStrip specs seed the harness SOT`

### Task 11: ADR 0169, docs, full runs and a rehearsal

**Files:**
- Create: `docs/adr/0169-flight-plans-and-airspace-bookings-in-the-sot.md`. It covers the design's decisions as
  built, the two pipeline additions (amending ADR 0167 §3), the backup, and what was retired.
- Modify:
  - `docs/wip/DES-SSOT.md`: the §8 status line;
  - `docs/wip/SSOT-HANDOFF.md`;
  - `CLAUDE.md`:
    - the sot bullet;
    - the sourcedcs-web section: no flight-plan or booking service routes; the SOT client;
    - the env table: remove `FLIGHT_PLAN_SERVICE_TOKEN` and `CRCSYNC_SOURCEDCS_WEB_URL`, add `SOURCEDCS_SOT_URL`;
      `AIRSPACE_SERVICE_TOKEN` is now only the web → crc-sync registry call;
  - `infra/RUNBOOK.md`:
    - the release order: wire change, then a crc-desktop release;
    - the old files that can be deleted;
    - the backup section from Task 5.

- [ ] **Step 1: Write the docs.**
- [ ] **Step 2: Run the full suites, `nice -n 19`.** Run sot (`test`, `typecheck`, `lint`, `format:check`),
  sot-client, sourcedcs-web, crc-sync, crc-desktop, refdata, infra (`node --test infra/tests/*.test.js`), atobrief
  and `soak:selfcheck`. Expected: all PASS.
- [ ] **Step 3: Run Playwright in full** (`npm run e2e:sharded -- --lanes 1,2 --rerun-failed`). Expected: PASS,
  apart from load-sensitive tests that pass alone.
- [ ] **Step 4: Rehearse.** Start the new sourcedcs-web on a copy of prod's `data/` (read-only, from `sdcs-prod`,
  `/opt/sourcedcs`) with a harness SOT. Expected:
  - it starts;
  - the booking page lists the 12 local bookings (11 range, 1 controller);
  - DD1801 shows none;
  - a new airspace booking lands in the SOT.
  Then delete the copy.
- [ ] **Step 5: Commit.** `docs(ssot): ADR 0169 flight plans and bookings in the SOT; phase 4 status`
- [ ] **Step 6: Hand off to the human.** Merge locally only. The push order follows the handoff: phases 0-3 deploy
  first, then this phase, then a `crc-desktop-v*` release.
