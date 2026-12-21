# 0169: Flight plans and airspace bookings in the SOT

> Amended by [0182](0182-airspace-lives-in-the-sot.md) (2026-12-16): an airspace booking is a block with callsigns, the
> 999 ft rule and the website's check with crc-sync are gone.

**Status.** Accepted (2026-11-30). [SOURCE-DEFINED]: `docs/wip/DES-SSOT-P04.md`, approved by the human on
2026-11-30 (its **(human)** marks: re-read a collection on every change, a nightly backup kept 14 days, no data moved,
the range migration retired); the builder's calls are in `docs/wip/SSOT-PLAN-P04.md` and were refined during the
build (branch `ssot-p04`). Amends [0167](0167-the-source-of-truth-service.md) §3 (refusals and results, section 2
below) and [0098](0098-airspace-registry.md) §9 (the calendar pull and the legacy range migration, section 7).

## Context

Two kinds of data travelled app to app:
- **DD1801 flight plans.** sourcedcs-web kept them in `data/fpl1801.json`. crc-sync asked it for one plan by
  callsign (`GET /api/fpl1801/by-callsign/:cs`) or for all of them (`GET /api/fpl1801/service/all`, behind
  `FLIGHT_PLAN_SERVICE_TOKEN`), to pre-fill CreateStrip and the filed-plan list.
- **Airspace bookings.** sourcedcs-web kept them in `data/bookings.json`. crc-sync pulled the upcoming ones every
  60 s (`GET /api/bookings/service/upcoming`, behind `AIRSPACE_SERVICE_TOKEN`) for the airspace calendar chip.

DES-SSOT §8 phase 4 makes the SOT their only home. It is the first phase that stores data, so it also brings the
items owed since phase 2: a backup, a restore that writes a new epoch, and a topic layout for collections.

## Decision

### 1. Two domains

| Topic | Schema | Senders | `get` |
|---|---|---|---|
| `flight-plans.dd1801` | `sot_flight_plans` | `sourcedcs-web` | `OK [plan, ...]`, every active plan, by id |
| `bookings.airspace` | `sot_bookings` | `sourcedcs-web` | `OK [booking, ...]`, every airspace booking (past included), by start |

- An empty collection is `OK []`, never `NONE`: the SOT knows there is none.
- Ids are the table's identity column, from 1. They are not stored inside the record; the read adds them.
- **`flight-plans.dd1801`** (`sot/src/domains/flight-plans/`):
  - `file {plan}`: the field rules of the old web route run in the domain's `validate` (lengths, upper-casing,
    defaults, the three required fields). The SOT sets `submittedAt` and `status`. A second plan for the same
    `aircraftId` is 409: **one active plan per callsign**. The unique index is the backstop.
  - `delete {id}`: an unknown id is 404.
  - **Expiry**: an internal change by app `sot` (ADR 0168), `{op: 'expire', ids}`. It runs once at start-up and then
    hourly (`expiry-schedule.ts`). A plan goes when its DOF (field 18) is more than 2 days past, by the wall clock,
    since a DOF is a real-world date. A failed start-up run is a start-up error; a failed hourly run is logged.
- **`bookings.airspace`** (`sot/src/domains/bookings/`):
  - `book {booking}`, `move {id, startUtc, endUtc, altitudeFt}`, `cancel {id}`. A booking is
    `{id, airspaceRef: {theater, airspaceId}, altitudeFt, startUtc, endUtc, bookedBy: {sub, name}, createdAt}`.
  - **The 999 ft rule**: a `book` or `move` is 409 when another booking in the same airspace overlaps in time and is
    less than 999 ft away. **Only bookings not yet ended count**: a past booking cannot conflict. One SQL query
    (`conflict.ts`) runs under the topic's row lock.
  - An unknown id is 404. History is kept, never expired; revisit at about 1000 records (it is re-read whole).
- Who may delete or move a record (owner, controller, admin) is a user rule and stays in sourcedcs-web. The SOT
  trusts the app (ADR 0167 §1).

### 2. Two pipeline additions (amends ADR 0167 §3)

1. **A domain can refuse inside the transaction.** `apply` throws `DomainRefusal(status, error)`
   (`sot/src/domain-refusal.ts`), status 404 or 409. The transaction rolls back, nothing is logged, and the sender
   gets that status with `{error}`. The uniqueness and conflict checks must see the database under the row lock, so
   they cannot run in `validate`.
2. **A send returns a result.** `apply` returns `{payload, result?}`. The event takes `payload`; the HTTP answer is
   `{seq, result}` (for example `{seq, result: {id: 12}}` for a new plan), with no `result` key when apply gave none.
   - sot-client's `send` resolves `{ok: true, seq, result}`.
   - A failed send is `{ok: false, status, error}`, and carries `detail` when the SOT's 400 had one. sourcedcs-web
     passes `detail ?? error` to the user, so the domain's field messages reach the form.

A real-Postgres race test in `sot/tests/pg-integration.test.ts` (run with `SOT_TEST_PG_URL`) sends two `book`s for
one block, and two `file`s of one callsign, at once. Each gives exactly one 200 and one 409. With the row lock
removed, the booking case fails. PGlite runs one transaction at a time, so only Postgres can show this.

### 3. One topic per collection

This answers DES-SSOT §8's owed item on per-record topics.
- **One topic per collection**, `<domain>.<item>`. The cursor and the registry's fixed `items` stay as they are.
- **Events carry `{op, id}`** (`{op: 'expire', ids}` for an expiry), never the record.
- **Readers re-read the whole item** with `get` on every event. No app applies a change to a local copy, so no copy
  can drift. A collection holds tens of records, so this is cheap. A collection too large to re-read gets its own
  design then.

### 4. sourcedcs-web

- **It reads and writes through the SOT** (`sot.js`, sot-client as a `file:../sot-client` dependency, the image
  through the build context `sotclient`). It reads `SOURCEDCS_SOT_URL` (compose: `http://sot:3100`) and
  `SOT_KEY_SOURCEDCS_WEB`. With either unset there is no client, and the routes that need it answer 503.
- **DD1801** (`routes/fpl1801.js`):
  - GET answers `{plans, state: 'OK' | 'OLD', asOf}`, filtered per user as before. With no answer it is 503
    "flight plans unavailable". The page shows "as of hh:mmZ, source of truth unreachable" for `OLD`.
  - POST sends `file`, then re-reads for the new plan and answers 201. The Discord notice follows.
  - DELETE reads the plan, checks owner, controller or admin, then sends `delete`. An `OLD` read is 503.
  - `by-callsign`, `service/all`, the local expiry timer and `requireFlightPlanService` are gone.
- **Bookings.** `routes/bookings.js` (452 lines) is split:
  - `bookings.js`, the router: the merged list and the dispatch;
  - `bookings-airspace.js`: airspace bookings through the SOT;
  - `bookings-local.js`: controller and range bookings, still in `bookings.json`, and `/booking-resources`;
  - `booking-notices.js` (the Discord notices) and `booking-ids.js`.
- **An id says its home.** Airspace booking ids are `A<n>` (`A12`) in the web's API; local ids stay plain numbers.
  PUT and DELETE route on that.
- **GET `/bookings`** answers `{bookings, airspace: {state, asOf}}`, with state `OK`, `OLD` or `UNAVAILABLE`.
  With the SOT away it still lists the local bookings. The page shows a note for `OLD` and `UNAVAILABLE`.
- The web keeps today's field names in its API (`startTime`, `endTime`, `altitude`, `resourceType: 'airspace'`).
- The airspace definition check (it exists, the altitude is in its band) stays in the web, through crc-sync's
  registry, until phase 5. DELETE needs no registry.
- `service/upcoming` and `requireAirspaceService` are gone.

### 5. crc-sync and crc-desktop

- **A generic collection follower** (`crc-sync/src/sim/collection-follower.js`, `followCollection`), used twice from
  `src/app/sot-collections.js`. It subscribes to the topic and runs `get` on every change, every resync and every
  stream state. So an outage reaches it as a state change, and its kept answer turns `old`. One `get` runs at a time.
  A failed `get` keeps the last answer.
- **Flight plans** (`src/efsp/flight-plan-lookup.js`, `createFlightPlanSource`): the lookup and the filed-plan list
  read the kept answer, never the network.
  - No answer: "flight plans unavailable". An old answer adds `old` and `asOf`.
  - CreateStrip shows "filed plan as of hh:mmZ" for a plan from an old answer.
  - `submittedBy.sub` never leaves crc-sync.
- **Bookings** (`src/efsp/airspace-calendar.js`): the calendar takes its bookings from the follower and sends on
  change only. The 60 s `airspace-calendar` ticker stays, only to drop ended bookings.
  - The `efsp-airspace-calendar` frame gains `state` (`OK`, `OLD`, `UNAVAILABLE`) and `asOf` (set for `OLD` only).
  - The chip shows the booking as before, adds "as of hh:mmZ" for `OLD`, and shows "BOOKINGS UNAVAILABLE" for
    `UNAVAILABLE` (`airspace-card.js`, `bookingChipParts`).
  - `bookedBy.sub` is dropped before any frame.
- **Gone:** `booking-lookup.js`, `efsp/web-call.js`, the web calls in `flight-plan-lookup.js`,
  `CRCSYNC_SOURCEDCS_WEB_URL` and `FLIGHT_PLAN_SERVICE_TOKEN`. `tests/no-web-pull.test.mjs` fails if `src/` names
  `/api/fpl1801`, `/api/bookings` or `CRCSYNC_SOURCEDCS_WEB_URL`.
- **`AIRSPACE_SERVICE_TOKEN` stays** only for the web → crc-sync registry call (`/api/airspace-registry`), until
  phase 5.

### 6. Backup and restore

- **`sot-backup`** (compose; `infra/sot-backup/backup.sh`): `postgres:17-alpine`, `internal` network only,
  `mem_limit: 64m`, a plain `depends_on: sot-postgres`. Never in the deploy's pull.
  - It runs `pg_dump -Fc` every day at 03:00 UTC into `../backups/sot` (on the server
    `/opt/sourcedcs/backups/sot/sot-YYYY-MM-DD.dump`) and keeps 14 days.
  - Dumps are written `0600` (`umask 077`), into a temporary file that is renamed on success.
  - A failed dump logs one line and tries again the next night. Nothing is pruned until a dump succeeds.
  - It stops at once on TERM.
- **The restore** (`infra/scripts/sot-restore.sh <dump>`, run by a human with `sudo`, since the dumps are root's):
  - it turns the dump into SQL first, then stops `sot`;
  - in one transaction it drops every `sot_*` schema, restores, and writes a new epoch into `sot_core.meta`;
  - a dump with no epoch row fails, and a failure changes nothing;
  - it starts `sot` again, success or failure.

  The new epoch makes every client resync every topic (ADR 0167 §2), because a restored database reuses seqs a
  client may already have seen.
- `/backups/` is in `.gitignore`. **Off-box copies are still to come** (human).

### 7. Retired and not moved

- **No data was moved.** The booking tool is a proof of concept (human, 2026-11-30). Prod held 0 DD1801 plans and 2
  airspace bookings, both ended. Both collections start empty. The web ignores `fpl1801.json` and the `airspace`
  entries of `bookings.json`; they can be deleted (`infra/RUNBOOK.md`).
- **The legacy range migration is retired** (amends ADR 0098 §9). `POST /booking-resources/ranges/:id/migrate`, its
  `legacy` route, `planMigration` and the admin page's migration panel are gone. The 7 ranges and their 11 bookings
  (all ended in August 2026) stay in sourcedcs-web as read-only history. A new range booking is refused.
- **The calendar pull is replaced** (amends ADR 0098 §9): crc-sync follows `bookings.airspace`.

### 8. The wire

The calendar frame's new keys change the wire. `npm run wire:record` leaves `WIRE_PROTOCOL` at 9: phase 3 already
moved it past the released 8 (`crc-desktop-v2.3.2`), and a number ahead of the release is shared until the next one
(ADR 0103). **One crc-desktop release covers phases 3 and 4.**

### 9. Module layout

| File | Job |
|---|---|
| `sot/src/domain-refusal.ts` | `DomainRefusal` |
| `sot/src/domains/served.ts` | the domains `start.ts` serves |
| `sot/src/domains/flight-plans/{domain,validate,store,expiry,expiry-schedule}.ts` | `dd1801`, its field rules, its table, the expiry and its hourly schedule |
| `sot/src/domains/bookings/{domain,validate,store,conflict}.ts` | `airspace`, its rules, its table, the 999 ft rule |
| `sot/migrations/{flight-plans,bookings}/0001_*.sql` | the two schemas |
| `sourcedcs-web/sot.js` | the SOT client from the env |
| `sourcedcs-web/routes/{fpl1801,bookings,bookings-airspace,bookings-local}.js` | the routes |
| `sourcedcs-web/{booking-ids,booking-notices}.js` | `A<n>` ids; the Discord notices |
| `crc-sync/src/sim/collection-follower.js` | follow one collection item |
| `crc-sync/src/app/sot-collections.js` | the two followers |
| `crc-sync/src/efsp/{flight-plan-lookup,airspace-calendar}.js` | the readers |
| `infra/sot-backup/backup.sh`, `infra/scripts/sot-restore.sh` | the backup loop, the restore |

## Consequences

- **An SOT outage does not stop ATC.** Strips are still created by hand. CreateStrip and the filed-plan list use the
  last answer, marked old, or say "flight plans unavailable". The chip says "as of" or "BOOKINGS UNAVAILABLE".
- **An SOT outage stops filing and booking.** The web answers 503 on every write and shows the last list marked old.
  Controller bookings keep working.
- **No app calls another for these data.** Only the web → crc-sync registry call is left, for phase 5.
- **The SOT now holds data**, and `sot-pgdata` has a nightly dump on the same server. Losing the server loses both
  until off-box copies exist.
- **The deploy needs a client release** (protocol 9, the same one phase 3 needs). Until it ships, the deploy gate
  holds the old crc-sync, whose plan and booking pulls then find nothing (the routes are gone). It fails closed.
- The next ADR in the SSOT series (phase 5) is 0170.

## Amendment (2026-12-03): amend a plan in one change

`docs/wip/DES-V26.md` §3. A pilot who changed a filed plan had to delete it and file again, and a reader following
the topic saw the delete as a cancellation. `flight-plans.dd1801` takes a third change:

- `amend {id, plan}`: the plan gets the `file` field rules and replaces the stored fields in one transaction. The
  record keeps its `id`, `submittedBy`, `submittedAt` and `status`, and gets `amendedAt` (wall time). An unknown id
  is 404; an `aircraftId` another plan holds is 409 (its own callsign is no conflict, and the old one is free again).
  The event is `{op: 'amend', id}` with the same id; the result is `{id}`.
- sourcedcs-web: `PUT /api/fpl1801/:id` reads the plan, checks owner, controller or admin (DELETE's rule), then
  sends `amend` with the plan's own filer, and answers the re-read plan. An `OLD` read is 503. The page's AMEND
  button on each of the pilot's own plans loads it into the form, whose SUBMIT then amends.

Refiling no longer needs delete + file; §1's `delete` stays for a cancelled flight.

## Amendment (2026-12-08): senders per operation, crc-sync's `status`

State model stage 2 (ADR 0177; H211, H233, H251; `docs/wip/STATE-MODEL-PLAN-S2.md` Task 4). crc-sync now holds the
flight records, and the plan's status goes back to the SOT, so `flight-plans.dd1801` has two senders, each for its own
operations:

- **Per-operation senders in the SOT core.** An `ItemDef` may carry `ops` (every op its `validate` accepts) and
  `opSenders` (`op → apps`), always together. `submitChange` checks them after `validate`: an op from an app outside its
  set is 403 "app <app> may not send <op> to <topic>" and nothing is written. At start-up `checkOpSenders`
  (`sot/src/domains/op-senders.ts`) refuses an item whose `opSenders` keys differ from `ops`, whose op set is empty, or
  whose op set names an app outside `senders`. The internal `expire` op (app `sot`) is not in `ops`.
- **`flight-plans.dd1801`:** senders `sourcedcs-web` and `crc-sync`; `file`, `amend`, `delete` are sourcedcs-web's,
  **`status` is crc-sync's only**. `{op: 'status', id, status}` with `status` one of `active`, `closed`, `cancelled`,
  `purged` sets the record's `status` and `statusAt` (wall time); the event is `{op: 'status', id}`, with no result.
  404 for an unknown id; 409 "status <s> cannot follow <t>" outside `submitted → active | purged` and
  `active → closed | cancelled` (a repeated status included). Cites (`sot/src/domains/flight-plans/status.ts`): ACTIVE at
  the first IFR clearance, CLOSED on landing at a towered field or when the record ends (H254), CANCELLED on the
  pilot's cancel (AIM 5-1-15), PURGED when never activated (AIM 5-1-13).
- **The SOT guards a plan ATC holds:** `amend` is 409 "plan is <status>" unless the plan is `submitted`; `delete` is 409
  while it is `active` (an active IFR plan is closed or cancelled through ATC, AIM 5-1-15) and allowed otherwise.
- **One open plan per callsign** (replaces §1's "one active plan per callsign"): the unique index is partial,
  `plans_open_callsign (aircraft_id) where status in ('submitted', 'active')` (migration
  `0002_open_plan_callsign.sql`), so a closed, cancelled or purged plan stays readable and frees its callsign. The
  conflict says "An open flight plan (<status>) already exists for callsign X (FPL-n)", with "delete it first" only when
  the open plan is `submitted`.
- **crc-sync** sends the status from its outbox (`src/flight-runtime/plans/status-outbox.js`): one at a time, in order,
  persisted in `state/flight-world.json`; 0, 403 and 5xx are retried every 30 s, 400, 404 and 409 dropped with one log
  line. An entry never waits for the SOT. It follows the item as before, and posts only a plan whose status is
  `submitted`.
- **sourcedcs-web** passes the SOT's 409 through on DELETE as on PUT, shows the four new statuses, and offers AMEND
  only on a `submitted` plan and DELETE never on an `active` one.

§5's follower and `flight-plan-lookup.js` (`GET /api/flight-plan-lookup`) stay; the follower's answer now also feeds the
plan link (`src/flight-runtime/plans/`), which posts plans onto flight records (ADR 0175 on records).

**Amended by [0187](0187-stereo-routes-in-the-sot-ops-files-them.md)** (2026-12-21): `file` has a second sender,
crc-sync, for OPS's stereo filing (`opSenders.file`: `sourcedcs-web`, `crc-sync`). Amend and delete stay the website's.
