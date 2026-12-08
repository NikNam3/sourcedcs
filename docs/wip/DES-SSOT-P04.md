# DES-SSOT-P04: flight plans and airspace bookings in the SOT

Status: design, 2026-11-30. This is phase 4 of `docs/wip/DES-SSOT.md` (§8), which asks each of phases 4 and 5 for
its own short design first. Decisions marked **(human)** were made by the maintainer in conversation on
2026-11-30. Everything else is the designer's call and can be overruled.

Read first: DES-SSOT §4 (the rules), ADR 0167 (the SOT as built), ADR 0168 (phase 3, the first SOT domain).

## 1. Intent

Today two apps call each other for these two kinds of data:
- **DD1801 flight plans.** Pilots file them on sourcedcs-web, which keeps them in `data/fpl1801.json`. crc-sync
  asks sourcedcs-web for one plan by callsign (`GET /api/fpl1801/by-callsign/:cs`, public), or for all of them
  (`GET /api/fpl1801/service/all`, behind `FLIGHT_PLAN_SERVICE_TOKEN`). It does this to pre-fill CreateStrip and
  the filed-plan list.
- **Airspace bookings.** Pilots book them on sourcedcs-web, which keeps them in `data/bookings.json`. crc-sync
  pulls the upcoming ones every 60 s (`GET /api/bookings/service/upcoming`, behind `AIRSPACE_SERVICE_TOKEN`) for
  the airspace calendar chip.

Phase 4 makes the SOT the only home of both. sourcedcs-web sends changes to the SOT and reads from it. crc-sync
reads from it. The three routes above go, and so does `FLIGHT_PLAN_SERVICE_TOKEN`.

## 2. Goals, non-goals, anti-goals

**Goals**
1. **One home.** DD1801 plans and airspace bookings live only in the SOT. sourcedcs-web keeps no copy on disk.
2. **The SOT owns the rules.** The rules that keep the data consistent run inside the SOT:
   - one active plan per callsign (since 2026-12-08: one *open* plan, ADR 0169 amendment);
   - no two airspace bookings in the same airspace with overlapping times less than 999 ft apart;
   - a plan expires 2 days after its DOF.
3. **No app-to-app calls for these data.** The three routes go, and so do crc-sync's two pull clients
   (`flight-plan-lookup.js`'s web calls, `booking-lookup.js`), `FLIGHT_PLAN_SERVICE_TOKEN` and crc-sync's
   `CRCSYNC_SOURCEDCS_WEB_URL`.
4. **The items owed from phase 2** land with this phase: a nightly database backup, a restore that writes a new
   epoch, and a topic layout for collections (DES-SSOT §8).

**Non-goals**
- **Controller and legacy range bookings** stay in sourcedcs-web's `bookings.json`. Only sourcedcs-web uses
  them (DES-SSOT scope (a)).
- **DD175 plans** (`flight-plans.json`) stay in sourcedcs-web. crc-sync does not read them.
- **The airspace registry** is phase 5. Until then, sourcedcs-web still asks crc-sync whether an airspace exists
  and what its limits are before it sends a booking (`crcsync-client.js`, `AIRSPACE_SERVICE_TOKEN`). That token
  stays until phase 5.
- **Who may delete or move a record.** That is a user rule (owner, controller squadron, admin), so it stays in
  sourcedcs-web. The SOT trusts the app, not the user (ADR 0167 §1).
- **Discord notices** stay in sourcedcs-web, sent after a successful change.
- **Off-site backups.** Their destination waits for the human to name one **(human)**.

**Anti-goals (it fails even if it works)**
- **A second copy that can drift.** No app patches a local copy from events (§4.1).
- **An SOT outage breaks ATC.** crc-sync must keep creating Strips by hand, and the calendar chip must show
  "unavailable" or the last answer marked old (rule 3).
- **A booking accepted twice** because two people sent at the same moment.
- **Users' Casdoor `sub` reaches crc-desktop.** crc-sync's calendar today shows display names only.

## 3. Constraints

- **Prod is small** (DES-SSOT §3). The backup must not keep a second Postgres running.
- **Prod data is close to empty** (read 2026-11-30): 0 DD1801 plans and 14 bookings, all of them past (11 `range`,
  2 `airspace`, 1 `controller`). The booking tool is a proof of concept that has hardly been used, so it may be
  reshaped freely **(human)**.
- **No app may `depends_on: sot` with `condition: service_healthy`** (ADR 0167 §8).
- **Names:** domain and item names follow `/^[a-z0-9]+(-[a-z0-9]+)*$/`; one schema per domain, `sot_<domain>`.
- **No god files** (about 300 lines). `sourcedcs-web/routes/bookings.js` is already 452 lines, so splitting it is
  part of this phase.
- **Tests:** `nice -n 19`, only the relevant files during a lane.

## 4. Approaches

### 4.1 How apps read a collection **(human: approach 1)**

1. **Re-read the whole collection on every change (picked).** Each collection is one SOT item. An event says
   only which record changed and how (`{op, id}`). A reader that sees an event or a `resync` fetches the whole
   item again with `get` and keeps that answer. The answer is shown marked old while the SOT is unreachable.
   - It is simple: no merge code anywhere, and a reader's copy is always one whole SOT answer.
   - The cost is one full read per change. A collection holds tens of records, so this is cheap.
2. **Apply each change to a local copy.** Rejected: every reader needs merge code, and a bug there gives a copy
   that quietly differs from the SOT. That is the drift SSOT removes.
3. **One topic per record.** Rejected: the cursor is O(topics), and the registry's `items` is fixed (DES-SSOT §8).
   That is new machinery for small collections.

This answers DES-SSOT §8's owed item on per-record topics: **one topic per collection, events carrying the record
id**. A future collection too large to re-read whole gets its own design then.

### 4.2 sourcedcs-web

There is one sound way: its routes read with `get` and write with `send`, and its local copy goes. A local file
written alongside the SOT ("write-through") was rejected, because it would be a second home.

### 4.3 The backup (designer's call)

A compose service, `sot-backup`, runs the same `postgres:17-alpine` image with a small shell loop:
- once a day at 03:00 UTC it runs `pg_dump -Fc` against `sot-postgres` into the bind mount
  `/opt/sourcedcs/backups/sot/`;
- it deletes dumps older than 14 days **(human: nightly on the server, 14 days, off-box later)**.

It ships with the repo, so there is no manual cron on the server. A host cron was rejected because it is server
setup outside the repo.

## 5. Design

### 5.1 The SOT: two domains

| Domain, item (topic) | Schema | Senders | Value (`get`) |
|---|---|---|---|
| `flight-plans`, `dd1801` | `sot_flight_plans` | `sourcedcs-web` | `OK [plan, ...]`, every active plan, ordered by id |
| `bookings`, `airspace` | `sot_bookings` | `sourcedcs-web` | `OK [booking, ...]`, every airspace booking (past included), ordered by start |

An empty collection is `OK []`, not `NONE`: the SOT knows the answer is "none filed".

**A plan** is today's DD1801 record shape (`routes/fpl1801.js`), as the SOT stores it:
- `id` is a positive integer the SOT assigns;
- `submittedBy` is `{sub, name}`;
- `submittedAt` is an ISO string;
- the field names are unchanged, so sourcedcs-web's pages and crc-sync's `toFlightDataFiledSeed` keep working.
The field sanitising (lengths, upper-casing) moves into the domain's `validate`. sourcedcs-web keeps only the checks
that need its users.

**A booking:** `{id, airspaceRef: {theater, airspaceId}, altitudeFt, startUtc, endUtc, bookedBy: {sub, name},
createdAt}`. `id` is a positive integer the SOT assigns.

**The web's API keeps today's field names** (designer's call): sourcedcs-web maps the SOT's
`startUtc/endUtc/altitudeFt` back to `startTime/endTime/altitude` and adds `resourceType: 'airspace'`. Then the
browser page changes only where it reads an id.

**Changes** (`POST /v1/<domain>/<item>`, the body is one object):

| Item | `op` | Body | Refused when |
|---|---|---|---|
| `dd1801` | `file` | `{op, plan}` (no `id`) | a plan for that `aircraftId` exists: **409** |
| `dd1801` | `delete` | `{op, id}` | no such id: **404** |
| `airspace` | `book` | `{op, booking}` (no `id`) | the conflict rule (§2 goal 2): **409** |
| `airspace` | `move` | `{op, id, startUtc, endUtc, altitudeFt}` | no such id: 404; conflict with another booking: 409 |
| `airspace` | `cancel` | `{op, id}` | no such id: **404** |

- **The conflict rule compares only bookings that have not ended**, for `book` and `move` alike: history that
  overlapped breaks nothing. This is the designer's call. Today `book` also compares against past bookings, which
  can only refuse for no reason.
- **History is kept.** Bookings are never expired (prod has 14 in four months). A collection is re-read whole, so
  revisit this at about 1000 records. This is the designer's call.
- **Expiry** is an internal change by app `sot` (ADR 0168): `{op: 'expire', ids}` on `dd1801`, run hourly and at
  start-up. It uses today's rule: DOF from field 18, more than 2 days past (wall clock, since a DOF is a real-world
  date).
- **Event payload:** `{op, id}` (`ids` for expire). It never carries the record, and readers re-read (§4.1).

**Pipeline changes** (`sot/src/changes.ts`, ADR 0167 §3):
1. **A domain can refuse inside the transaction.** `apply` may throw a `DomainRefusal(status, error)`, where status
   is 404 or 409. The transaction rolls back and the sender gets that status with `{error}`. This is needed
   because the uniqueness and conflict checks must see the database under the topic's row lock, which
   serialises sends.
2. **A send returns a result.** `apply` returns `{payload, result}`. The event takes `payload`, and the HTTP answer
   is `{seq, result}`, for example `{id: 12}` for a new plan. `sot-client`'s `send` returns
   `{ok: true, seq, result}`. sourcedcs-web needs the new id for its answer and its Discord notice.

**Ids** come from a sequence per collection, starting at 1.

### 5.2 sourcedcs-web

- **The SOT connection.** It gets `sot-client` (`file:../sot-client`, image build context `sotclient`) and
  `SOURCEDCS_SOT_URL` with `SOT_KEY_SOURCEDCS_WEB` (the key prod already has).
- **`routes/fpl1801.js`:**
  - POST validates the user fields it owns, then sends `file`. On success it answers 201 with the plan, built from
    the SOT's `result` and a fresh `get`, then posts to Discord.
  - DELETE reads the plan from `get` to check the owner, controller or admin rule, then sends `delete`.
  - GET filters `get`'s answer per user, as today.
  - The local expiry timer goes, and so do `by-callsign`, `service/all`, `fpl1801Plans` and `FPL1801_FILE`.
- **Bookings:**
  - The page's single list merges the local controller bookings with the SOT's airspace bookings.
  - **An id says which home it has.** Airspace booking ids are written as `A<n>` (`A12`) in sourcedcs-web's API.
    Local ids stay plain numbers. `PUT` and `DELETE /bookings/:id` route on that. This is the designer's call; the
    browser page changes where it parses ids.
  - The airspace definition check (it exists, and the altitude is in its band) stays here until phase 5.
  - `bookings.js` is split while it is touched: airspace routes in one file, controller and range routes in another.
  - `service/upcoming` goes.
- **The SOT down or answering `NONE`:**
  - writes answer 503 "flight plans unavailable" or "bookings unavailable";
  - lists show the last answer with an "as of hh:mmZ, source of truth unreachable" note (rule 3);
  - with no answer at all, the page shows the error.

### 5.3 crc-sync

- **`src/sim/`-style followers.** Two new modules, `flight-plan-follower.js` and `booking-follower.js`, or one
  generic collection follower used twice (the builder decides). Each subscribes to its topic and calls `get` on
  every change, resync and `live`. It keeps the last answer, with `old`, and hands it to its consumer. This follows
  the same pattern as Task 7's `mission-follower.js`.
- **Flight plans.** `lookupFlightPlan(callsign)` and `listFiledFlightPlans()` read the kept answer, never the
  network.
  - No answer: `{found: false, reason: 'flight plans unavailable'}`.
  - An old answer: the result carries `old: true` and `asOf`, and the CreateStrip form shows "filed plan as of
    hh:mmZ".
  - The HTTP proxy routes `/api/flight-plan-lookup/:cs` and `/api/flight-plan-list` keep their paths.
- **Bookings.** `AirspaceCalendar` gets its bookings from the follower instead of the 60 s pull, and the
  `airspace-calendar` ticker goes. `bookedBy.sub` is dropped before any frame (anti-goal), so the message keeps
  today's shape (`by` = the name).
- **Removed:** `booking-lookup.js`, the web calls in `flight-plan-lookup.js`, `efsp/web-call.js` if nothing else
  uses it, `CRCSYNC_SOURCEDCS_WEB_URL` and `FLIGHT_PLAN_SERVICE_TOKEN`. A guard test fails if `src/` names
  `/api/fpl1801` or `/api/bookings`.
- **This is a wire change.** The `efsp-airspace-calendar` frame gains `state` (`OK`, `OLD` or `UNAVAILABLE`)
  and `asOf`, so the chip can show "bookings unavailable" or "as of hh:mmZ" (rule 3). Run `npm run wire:record`,
  and release in the ADR 0103 order. The lookup's HTTP answer gains `old` and `asOf`.

### 5.4 Backup and restore

- **The service:** `sot-backup` in `infra/docker-compose.yml`.
  - `postgres:17-alpine`, never in `deploy.yml`'s pull.
  - It reads `SOT_DB_PASSWORD` and is on the `internal` network.
  - A small `mem_limit`.
  - A plain `depends_on: sot-postgres`.
  - It writes into the bind mount `/opt/sourcedcs/backups/sot` with names `sot-YYYY-MM-DD.dump`, and keeps 14.
  - A failed dump logs one line and tries again the next night. It never exits the loop.
- **The restore:** `infra/scripts/sot-restore.sh <dump>`, which a human runs.
  1. Stop `sot`.
  2. `pg_restore --clean --if-exists` into `sot`.
  3. In the same session, `update sot_core.meta set epoch = <new random id>`. Every client then resyncs every
     topic (ADR 0167 §2, the cursor), because a restored database reuses seqs a client may already have seen.
  4. Start `sot`.
- **The RUNBOOK** gets "sot: backup and restore": where the dumps are, how to check the last one, how to restore,
  and that off-box copies are still to come.

### 5.5 No data is moved **(human: the booking tool is a proof of concept, 2026-11-30)**

Both collections start empty in the SOT. Prod holds nothing live: 0 DD1801 plans, and 2 airspace bookings, both
ended. sourcedcs-web's new code ignores `fpl1801.json` and the `airspace` entries of `bookings.json`. A RUNBOOK
line says they can be deleted. No import tool and no `import` op are built.

**The legacy range migration is retired** **(human)**. `POST /booking-resources/ranges/:id/migrate`, its
`legacy` list route and `ab.planMigration` go, along with their tests. The 7 ranges and their 11 bookings (all
ended in August 2026) stay in sourcedcs-web as read-only history. The booking-resources page drops the migrate
button.

## 6. Deploy and order

- **Compose:**
  - `main-website` gains `SOURCEDCS_SOT_URL=http://sot:3100` and `SOT_KEY_SOURCEDCS_WEB`, on a network it shares
    with `sot`, with a plain `depends_on: sot`;
  - `crc-sync` loses `CRCSYNC_SOURCEDCS_WEB_URL` and `FLIGHT_PLAN_SERVICE_TOKEN`;
  - `sot-backup` is added.
- **Images:** sourcedcs-web's image gets `sot-client` through the `sotclient` context, and its workflow triggers on
  `sot-client/**`.
- **Order:**
  1. The SOT image with the two domains deploys first. Its new domains are empty, and nobody uses them yet.
  2. Then sourcedcs-web and crc-sync together.
  Phases 0-3 must be on `origin/main` and deployed first (`docs/wip/SSOT-HANDOFF.md`).

## 7. Module layout (proposal)

| File | Job |
|---|---|
| `sot/src/domains/flight-plans/{domain,validate,store,expiry}.ts` | the `dd1801` item, its field rules, its table, the hourly expiry |
| `sot/src/domains/bookings/{domain,validate,store,conflict}.ts` | the `airspace` item, its rules, its table, the conflict rule |
| `sot/src/domain-refusal.ts` | `DomainRefusal` |
| `sot/migrations/flight-plans/0001_*.sql`, `sot/migrations/bookings/0001_*.sql` | the two schemas |
| `sourcedcs-web/sot.js` | the SOT client from the env |
| `sourcedcs-web/routes/{fpl1801,bookings-airspace,bookings-local}.js` | the routes, split |
| `crc-sync/src/sot-collection-follower.js` (or two followers) | follow one collection item |
| `infra/sot-backup/backup.sh`, `infra/scripts/sot-restore.sh` | backup loop, restore |

## 8. Left to the builder

- **The follower shape:** one generic collection follower or two (§5.3).
- **The page's "as of" note:** its exact wording and where it sits.
- **ADR:** 0169, "Flight plans and airspace bookings in the SOT". It amends ADR 0167 §3 (refusals and results).
