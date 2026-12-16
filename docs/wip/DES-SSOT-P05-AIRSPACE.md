# DES-SSOT-P05-AIRSPACE: shared data into the SOT, step 3: airspace

Status: design, **approved by the maintainer 2026-12-16**; nothing is built yet. Step 3 of phase 5
(`DES-SSOT-P05.md` §1), branch `ssot-p05-airspace` from local `main`.

Marks: **(human)** is the maintainer's ruling; an H number is its row in `docs/parallel/decisions.md` on `sm-s3`, as the
CRC session recorded it. **(agreed)** is agreed with the CRC session, not ruled. Everything else is the designer's call;
§9 lists the ones worth checking.

The CRC half is `docs/wip/DES-AIRSPACE.md` on `sm-s3`. Its §6 is the contract this document fulfils.

## 1. Intent

An area's definition lives in crc-sync and is edited there and, through crc-sync, on the website. Its bookings live in
the SOT. Whether it is hot is a third thing, kept by crc-sync and unrelated to the bookings. So the website can book a
block that is already hot, and the website cannot read an area while crc-sync is down.

After this step the SOT answers two questions, and nobody else does **(human, H297)**:

| Question | Answer |
|---|---|
| What is this area? | its record in `airspaces.all` |
| Is it hot? | a booking of it in `bookings.airspace` is running now |

## 2. Goals, non-goals, anti-goals

**Goals**
1. One list holds every airspace: special use areas, training routes, and class and Center areas.
2. A booking has a floor, a ceiling and an optional callsign list, and only that block is hot **(human, H291, H292)**.
3. Areas are edited on the website only, with typed coordinates **(human, H300)**.
4. The website no longer asks crc-sync anything. `/api/airspace-registry` and `AIRSPACE_SERVICE_TOKEN` go.
5. Records are ready for the openAIP import, which is the next step **(human, H299)**: limits keep their unit, and a
   record says where it came from and which values were set by hand.
6. Production's areas move over once, with codes the maintainer has checked.

**Non-goals**
- The openAIP import itself, and the facility files for more Centers.
- Who may enter (`ENT`), who may make an area hot, alerts: crc-sync's.
- TFRs and altitude reservations.
- A map to draw on **(human, H300)**.
- Controller bookings, which stay local to the website until phase 6.

**Anti-goals** (a failure even if it works)
- A hot/cold field anywhere, or a copy of an area outside the SOT.
- A limit converted when it is stored.
- A rule that only a letter of agreement fixes **(human, H294)**. `jointUse` is therefore not carried over.

## 3. Constraints

- The SOT trusts the app. crc-sync checks who may change a booking; the website checks its own users.
- Bookings run on real UTC. crc-sync converts to mission time for display (told to the maintainer, no objection).
- The bookings' shape changes, so the old website and the old crc-sync cannot read the new one. **SOT, website,
  crc-sync and crc-desktop therefore ship together, in v2.6.0.** The branch does not reach `main` before that.
- No file grows past about 300 lines. Tests run with `nice -n 19`, only the relevant files.

## 4. Approaches

**How the definitions are stored**
- **A. One item, `airspaces.all`, whose records have a kind (picked).** A code is unique across all kinds of a theater
  because it is the key, and a reader gets one list. `units` already works this way.
- B. One item per kind. The code's uniqueness would need a rule across three topics, and every reader three reads.
- C. Geometry in database columns with a spatial extension. The SOT asks one spatial question, and the test database
  has no such extension.

**Where "hot" lives**
- **A. The running booking is the hot state (picked; human, H297).** The schedule and the state cannot disagree. Cost:
  with the SOT down nobody can change hot or cold by hand. Known booked times still run.
- B. A state in crc-sync, started by the booking. It works without the SOT, but leaves two answers to one question.

**Where areas are edited**
- A. On the website, with a map to draw on. Needs a map editor there.
- **B. On the website, with typed coordinates (picked; human, H300).** The page already does it and draws a plain
  outline beside the table. Cost: drawing on the radar map and picking a mission drawing go, and a controller without
  the website's booking-admin role can no longer edit an area.
- C. On the website and in CRC. Two editors to maintain.

## 5. The SOT

### 5.1 `airspaces.all`

Records are put and deleted one at a time by key `<theater>/<airspaceId>` (`Syria/MOAE`). Senders: `sourcedcs-web` and
`admin`; crc-sync only reads **(human, H300)**. A read answers the whole list as `{key, record, version}`, and an event
carries `{op, key}`.

**`airspaceId` is the code** controllers type **(agreed)**. It is 2 to 16 characters, matches
`^[A-Z]+(-[A-Z0-9]+)*$` and never changes: a new code is a new record. So `MOAE`, `W-12` and `LTAG-CZ` pass. `R101`
is refused because it is a heading command, and `B` because `ENT B` means Class B.

**Every record**

| Field | |
|---|---|
| `airspaceId`, `theater`, `kind` | `kind` is AREA, ROUTE or JURISDICTION |
| `name` | 1 to 40 characters, unique in the theater whatever the case |
| `controllingPositionId` | a Position id or null |
| `sourceText` | free text or null, up to 600 characters |
| `origin`, `handSet` | written by the SOT, refused from a sender. In this step always `{from: 'HAND', id: null}` and `[]` |

**By kind**

| Kind | Fields | Meaning |
|---|---|---|
| AREA | `type`, `usingPositionId`, `floor`, `ceiling`, `geometry`, `boundaryExempt`, `workingFrequencyMhz` | special use airspace: MOA, RESTRICTED, WARNING, PROHIBITED, ALERT, CFA, NSA, and ATCAA |
| ROUTE | `type`, `usingPositionId`, `legs`, `defaultWidthNm`, `workingFrequencyMhz` | training routes: IR, VR, SR, LLTR |
| JURISDICTION | `ownerPositionIds`, `airspaceClass`, `vfrService`, `floor`, `ceiling`, `geometry`, `excludes` | whose airspace it is: control zone, approach, Center |

- The class, VFR service and owner rules stay as `airspace-schema.js` has them today.
- A bookable area (MOA, RESTRICTED, WARNING, ATCAA) needs a controlling Position. Otherwise nobody could make it hot.
- The SOT checks a Position id's form only. crc-sync knows which Positions exist; it leaves out an unknown one and
  logs it.
- Facility ids and `controlFrequencyMhz` go, and no field names a range Position **(human, H293)**.

**A limit** is `{value, unit}` or null. Null is the surface for a floor and unlimited for a ceiling.

| Unit | Value | Example |
|---|---|---|
| `MSL` | whole feet, 0 to 100,000 | `{value: 5000, unit: 'MSL'}` |
| `AGL` | whole feet, 0 to 100,000 | `{value: 500, unit: 'AGL'}` |
| `FL` | hundreds of feet, 0 to 1,000 | `{value: 280, unit: 'FL'}` |

It is stored as typed. **Only for comparing two limits**, a flight level counts as hundreds of feet, an AGL floor as the
surface and an AGL ceiling as unlimited, because the SOT has no terrain **(agreed)**.

**Geometry** is an outline in WGS84 decimal degrees. The limits make it a volume; a stepped shape is several records.
- `{source: 'POLYGON', points: [[lat, lon], …]}`: 3 to 200 points, not closed, not crossing itself.
- `{source: 'CIRCLE', centre: {lat, lon}, radiusNm, cut}`: up to 250 NM. `cut` (or null) is a line
  `{from: [lat, lon], to: [lat, lon]}`; the part to its left is removed. Now allowed for an AREA too.
- An AREA's geometry may be null (no outline known). A JURISDICTION needs one.
- A route's `legs` are its fixes in order: `{fix: {name, lat, lon}, floor, ceiling, widthNm}`. The last is the exit fix
  only, so its other three values are null.

**Rules checked in the change's transaction** (each refuses with 409)
1. The theater exists. Deleting a theater that still has airspaces is refused.
2. A change with `expect: {version}` is refused when another change came first. The website always sends it, so two
   editors never overwrite each other. This replaces today's field-by-field merging: the second editor reloads.
3. `excludes` names existing JURISDICTION areas of the theater, and an excluded area cannot be deleted.
4. No two JURISDICTION areas share volume (H144). This is today's check, moved from crc-sync
   (`airspace/jurisdiction.js`, `findStaticOverlap`). An area with an AGL ceiling must be in the `excludes` of the one
   above it.
5. **While a booking of the area runs**, its type, limits and geometry are fixed and it cannot be deleted.
6. **While a booking is still to come**, a change is refused when the booked block would no longer fit or the area could
   no longer be booked. Deleting the area is refused too.

Rules 5 and 6 answer with the booking in the way (§5.3). So crc-sync never needs an old copy of a hot area.

### 5.2 `bookings.airspace`

Record: `{id, airspaceRef: {theater, airspaceId}, startUtc, endUtc, floor, ceiling, callsigns, bookedBy: {sub, name},
createdAt}`. `floor` and `ceiling` replace `altitudeFt`, and the 999 ft rule goes.

- **Floor and ceiling** are `MSL` or `FL`. Null means the area's own limit, so both null books the whole area
  **(agreed)**. Null is stored and read as null.
- **`callsigns`** is a list of at most 32, possibly empty, each 2 to 16 characters of `A-Z`, `0-9` and spaces, stored
  upper case without doubles. For a formation the lead's is enough **(human)**. crc-sync matches them to flights.

| Op | Body | Senders |
|---|---|---|
| `book` | `{booking}` | `sourcedcs-web`, `crc-sync` |
| `change` (replaces `move`) | `{id, …}` with any of `startUtc`, `endUtc`, `floor`, `ceiling`, `callsigns` | the same |
| `cancel` | `{id}` | the same |

crc-sync may change any booking, a running one too, whoever made it **(agreed)**. `bookedBy` never changes.

**Rules**, checked on the whole booking as it would be after the change:
1. The area exists (404) and is bookable (409).
2. The end is after the start. A new booking may not already be over.
3. The floor is below the ceiling, and the block lies inside the area's limits (400).
4. **No overlap:** two bookings of one area clash when both their times and their blocks overlap. A shared altitude
   counts as an overlap; a shared time does not (409).
5. A booking that is over can no longer be changed or cancelled (409). It is history. "Over" is judged by the SOT's
   clock. A change may end a running booking in the past, but not move one there whole: nobody could correct it.

Cold now is `change {endUtc: now}`, allowed in the booking's first minute too. Past bookings stay in the answer. One
missing from an OK answer was cancelled.

### 5.3 A refusal that names the booking

A 409 caused by a booking carries `conflict: {id, startUtc, endUtc, floor, ceiling, callsigns}` beside its `error`. This is
new in the SOT's core: `DomainRefusal` takes an optional `conflict`, the route sends it, and sot-client hands it on as
`{ok: false, status, error, conflict}`. It holds no name or account id.

### 5.4 Two changes at once

A booking reads its area with `FOR KEY SHARE`, and a change of the area takes `FOR UPDATE` before it looks at the
bookings. So an area cannot shrink while a booking of it is being written. This needs a test on real Postgres.

### 5.5 Versions come from phase 6

`expect: {version}` is already built in `record-ops.ts` on the phase 6 branch (`ssot-p06-s1`). This branch takes over that
part of the code unchanged, so whichever merges second keeps one copy.

## 6. The website

**Airspace page** (`airspace-admin.html`; booking admins, as today)
- Reads and writes `airspaces.all`. Theaters come from the SOT's `theaters.all`, no longer typed.
- Gains JURISDICTION, which could only be edited in CRC, circles, the new area types, and limits typed as `5000`,
  `500 AGL` or `FL280`. Empty is surface or unlimited.
- Loses the Facility fields, the control frequency, the states and the revision text.
- While a booking runs, the fixed fields are disabled and the booking is shown.
- A refusal shows the SOT's text and, when there is one, the booking in the way.
- Points stay a typed table, with today's plain outline beside it.
- The kind of an existing airspace cannot change: another area's `excludes` could end up naming a route.

**Booking page** (`bookings.html`)
- FLOOR and CEILING replace the altitude, empty meaning the area's own limit. CALLSIGNS is optional.
- Only bookable areas are offered. The owner or a booking admin changes or cancels. Changing is new on the page (EDIT),
  because the callsigns may be filled in later **(human)**.
- A booking made by a controller in CRC appears like any other.

**Discord:** the notice shows the block and the callsigns. Only bookings made on the website are posted, so a controller
making an area hot does not write to the channel.

**With no SOT answer** both pages say so and change nothing. An old answer is marked old, as the booking list does now.

**Goes:** `crcsync-client.js`, `routes/airspaces.js`'s forwarding, the 30 s cache, the altitude helpers in
`airspace-bookings.js`, `SOURCEDCS_CRCSYNC_URL` and `AIRSPACE_SERVICE_TOKEN`. crc-sync's side of the token goes on `sm-s3`.

## 7. Moving production's data

**Areas**, once, with `sot/tools/import-airspaces.ts --board <file> --codes <file>`:
1. The maintainer copies production's `state/efsp-board.json` out with a read-only command, as for the frequencies.
2. The tool's `--list` prints every area with a suggested code, and what will be dropped. The maintainer checks it.
3. The checked list is the codes file: old id to new code, or `null` for "leave out". An area it does not name stops
   the import before anything is sent.
4. The import sends each record as app `admin`, through the ordinary rules. It refuses when the item already holds
   records; `--resume` finishes a stopped run.

What changes on the way:

| Today | After |
|---|---|
| limits in feet | below the theater's transition altitude `MSL` as they are; from there up a flight level, as they always meant (ADR 0098 §6): RAPCON's 28000 is `{280, FL}`. `--list` shows each one, and one that is no whole hundred stops the import |
| using Facility Incirlik | using Position `OPS` |
| a using Position that is a range | dropped and listed **(human, H293)** |
| a mission drawing | a polygon with the same points |
| `CVN-72-CCA` | left out: no moving areas in the SOT |
| `SYRIA-CENTER` | taken from `sot/tools/airspaces-shipped.json`, a copy of the shipped areas: the CRC rework deletes crc-sync's file |

**Bookings** do not move. The migration renames the old table to `airspace_before_blocks` and starts an empty one, so
nothing is lost and nothing reads it. On the day, the RUNBOOK lists the bookings still to come, and they are made again by hand.

**Rehearsal:** the import into a test SOT from the copied file, then the new crc-sync started against it.

## 8. Build

### 8.1 Files

| File | Job |
|---|---|
| `sot/src/domains/limits.ts` | a limit's form, and comparing two |
| `sot/src/domains/airspaces/domain.ts`, `table.ts` | the item and its table |
| `…/airspaces/validate.ts`, `area.ts`, `route.ts`, `jurisdiction.ts` | the common fields, then each kind's |
| `…/airspaces/geometry.ts` | the form of an outline |
| `…/airspaces/shared-volume.ts` | rule 4: do two areas share volume |
| `…/airspaces/booked-area.ts` | rules 5 and 6 |
| `sot/src/domains/bookings/{domain,validate,store,conflict}.ts` | reworked to §5.2 |
| `…/bookings/area.ts` | the booked area: lock it, is it bookable, does the block fit |
| `sot/migrations/airspaces/0001_airspaces.sql`, `bookings/0002_blocks.sql` | the tables |
| `sot/tools/import-airspaces.ts`, `sot/tools/airspaces/{read-board,codes,convert}.ts` | the import; its areas, codes and records |
| `sourcedcs-web/records/airspaces.js` | reading and sending definitions |
| `sourcedcs-web/routes/{airspaces,bookings-airspace}.js` | the routes |
| `sourcedcs-web/public/js/airspace-admin/` | the page's script, split by job (it is 389 lines today) |

### 8.2 Order
1. The SOT: limits, airspaces, bookings, the `conflict` answer, sot-client.
2. The website.
3. The import and its rehearsal.
4. The CRC session merges the branch into `sm-s3` and builds its half. It can start earlier against a fake.

### 8.3 Tests
- Tables for limits, codes, the overlap rule and what a booking fixes. Every rule of §5 has a test that it refuses.
- The shared-volume check passes crc-sync's own cases (`airspace-jurisdiction.test.mjs`), carried over.
- §5.4 runs on real Postgres.
- The website's route tests run against the fake SOT, and a guard test fails if the website calls crc-sync again.

### 8.4 Documents
ADR 0182 (it replaces the registry parts of ADR 0098 and amends 0169), RUNBOOK "Moving the airspaces", `CLAUDE.md`,
`SSOT-HANDOFF.md`.

## 9. Calls to check when approving

1. The code is the area's id and never changes (§5.1).
2. A booking that is over can be neither changed nor cancelled (§5.2).
3. Old bookings are set aside, not converted (§7).
4. Discord hears only of bookings made on the website (§6).
5. `jointUse` is not carried over (§2). It was part of H208.
6. The working frequency stays on an area, because the booking page shows it.
7. All of it ships with v2.6.0, not before (§3).

## 10. Left to the builder

The wording of refusals, the split inside `airspace-admin/`, test layout, the order of fields on the pages.

**For the openAIP step, not decided here:** its own op, which fills `origin` and `handSet`; whether 200 points are enough
for its outlines; which height references it really delivers (not checked at the source).
