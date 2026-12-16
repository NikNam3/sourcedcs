# SSOT phase 5, step 3: airspace in the SOT

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task, in
> one session and without subagents (human, 2026-12-15). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the SOT holds every area's definition and its booked blocks, the website edits and books them there without
asking crc-sync, and production's areas move over once.

**Architecture:** a new SOT domain `airspaces` with one item, `all`, and the domain `bookings` reworked to altitude
blocks. The two meet in the database: a booking locks its area's row, and a change of an area looks at its bookings. The
website reads and sends through one data module.

**Tech Stack:** as it is (TypeScript on Node ≥ 22.18, Postgres 17, PGlite in tests; Express and plain browser
JavaScript in the website). No new dependency.

**Spec:** `docs/wip/DES-SSOT-P05-AIRSPACE.md` (approved 2026-12-16). The CRC side of the contract:
`docs/wip/DES-AIRSPACE.md` §6 on `sm-s3`.

## The structure, and why

| Problem | What solves it |
|---|---|
| "Is it hot" has no field, so every rule about it is a rule about bookings | `bookings/` owns blocks and times; `airspaces/booked-area.ts` is the only place where an area looks at its bookings |
| The two domains need each other | Each reads only the other's table file (`airspaces/table.ts`, `bookings/store.ts`), never its domain, so there is no import cycle |
| Feet, height above ground and flight levels must be compared in three places | `limits.ts` is the only file that compares two limits |
| The overlap check of control areas is hard geometry | Moved as it is, with its tests, into one file that knows no database |
| An area can shrink while somebody books it | Both sides lock the area's row (Task 6, tested on real Postgres) |

## What differs from the design (updated there in Task 11)

1. **Which heights become flight levels in the import.** The design says "as they are" and names RAPCON. The old
   store's rule (ADR 0098 §6) is that a limit at or above the theater's transition altitude meant a flight level. So the
   tool turns those into `FL` (Syria: from 10,000 ft) and lists every one for the maintainer. One that is no whole
   hundred stops the import.
2. **An airspace's kind cannot change.** Otherwise another area's `excludes` could end up naming a training route.
3. **The booking page gets an EDIT button.** The callsigns may be filled in later (human), and today the page can only
   book and cancel. The route behind it exists.
4. **The website's module is `records/airspaces.js`**, beside its other data modules.
5. **The shipped areas are copied into the tool** (`sot/tools/airspaces-shipped.json`), because the CRC rework deletes
   crc-sync's file.

## Global Constraints

- **Where:** branch `ssot-p05-airspace`, worktree `../sourcedcs-ssot-p05-airspace`, from local `main`. One commit per
  task. Nothing is pushed or merged without the human. It ships with v2.6.0 and does not reach `main` before.
- **Not touched:** `crc-sync/`, `crc-desktop/` (but for one test, Task 7), `atobrief/`, the SOT's `flight-plans` domain.
  crc-sync on this branch cannot read the new bookings, so the Playwright airspace specs fail here. Both are repaired on
  `sm-s3`, not here.
- **Codes:** 2 to 16 characters, `^[A-Z]+(-[A-Z0-9]+)*$`.
- **Limits:** `{value, unit}` or null. `MSL` and `AGL` are whole feet from 0 to 100000, `FL` a whole number from 0 to
  1000. Stored as typed, never converted.
- **A record is normalised:** an unknown field is 400, and a field that may be null is stored as null when missing.
- **`conflict`** is exactly `{id, startUtc, endUtc, floor, ceiling, callsigns}`: no name, no account id.
- **"Now" is the domain's injected `now()`.** A booking is over when `endUtc <= now`, running when
  `startUtc <= now < endUtc`, and still to come when `startUtc > now`.
- **Tests:** always `nice -n 19`, and only the touched package. SOT: `npm test`, `typecheck`, `lint`, `format:check`.
  `sot-client` and web: `npm test`. Postgres tests (`SOT_TEST_PG_URL`) against a throwaway `postgres:17-alpine` at Task 6.
- No god files: one job per file, under about 300 lines.
- **No explanation text on the pages.** A hint is a tooltip.

## Review Focus

1. **A booking with no floor and no ceiling, beside one with a block.** Expected: they clash, because the first is the
   whole area. Task 5.
2. **The same area saved again unchanged while a booking runs.** Expected: it passes. The database returns a record's
   fields in another order, so a comparison as text would refuse it. Task 6.
3. **An admin renames an area while it is hot.** Expected: the name, Positions and frequency may change. Task 6.
4. **The SOT goes away between opening a form and saving it.** Expected: the page says so and keeps what was typed.
   Tasks 8 and 9.
5. **Production holds an area the codes file does not name, or one deleted on purpose.** Expected: the first stops the
   import before anything is sent; the second does not come back. Task 10.

## Files

Paths under `sot/src/domains/` unless given.

| File | Job |
|---|---|
| `limits.ts` | a limit's form, and comparing two |
| `airspaces/domain.ts`, `airspaces/table.ts` | the item; its table, with "lock this area" |
| `airspaces/validate.ts` | the common fields, then hands over by kind |
| `airspaces/{area,route,jurisdiction}.ts` | the fields of one kind |
| `airspaces/geometry.ts` | the form of an outline |
| `airspaces/plane.ts`, `airspaces/shared-volume.ts` | flat geometry; do two areas share volume |
| `airspaces/rules.ts` | theater, name, kind, `excludes`, shared volume |
| `airspaces/booked-area.ts` | what a booking fixes |
| `airspaces/theater-rule.ts` | a theater with airspaces stays |
| `bookings/{domain,validate,store,conflict}.ts` | reworked to blocks |
| `bookings/area.ts` | the booked area: locked, bookable, the block inside it |
| `sot/migrations/airspaces/0001_airspaces.sql`, `sot/migrations/bookings/0002_blocks.sql` | the tables |
| `sot/tools/import-airspaces.ts`, `sot/tools/airspaces/{read-board,codes,convert}.ts` | the import |
| `sourcedcs-web/records/airspaces.js` | reads and sends definitions |
| `sourcedcs-web/public/js/airspace-limits.js` | a limit as text and back, for the pages and the Discord notice |
| `sourcedcs-web/public/js/airspace-admin/{page,form-model,form-view,geometry-view}.js` | the airspace page |
| `sourcedcs-web/public/js/bookings-airspace.js` | the airspace half of the booking page |

## Tasks

### Task 1: The SOT's core: versions, a 400 from a rule, and the booking in the way

**Files:** Modify `sot/src/{changes,domain-refusal}.ts`, `sot/src/domains/record-ops.ts`, `sot/tools/sot-http.ts`,
`sot-client/{index.js,index.d.ts,README.md}`. Test: `sot/tests/{record-ops,changes}.test.ts`, `sot-client/test/get-send.test.js`.

**Interfaces, produces:**
```ts
createRecordTable(schema, table, { versioned?: boolean }): RecordTable;     // put answers the version
type Expect = 'absent' | 'present' | { version: number };                  // delete takes { version } too
class DomainRefusal { constructor(status: 400 | 404 | 409, error: string, conflict?: Readonly<Record<string, unknown>>) }
// POST answer: { error, conflict? }.  sot-client: { ok: false, status, error, detail?, conflict? }
```

- [ ] **Step 1: Take the versions from phase 6.** Apply the `record-ops.ts` part of commit `f7e7bc0c` without its
  `readers` and `refusals` lines, and its version tests (from `const versionedTable` on in `record-ops.test.ts`).
  Check: `git diff f7e7bc0c -- sot/src/domains/record-ops.ts` shows only those lines.
- [ ] **Step 2: Write the failing tests** in `changes.test.ts`: an apply throwing
  `new DomainRefusal(409, 'Already booked', { id: 7 })` answers `{ status: 409, error: 'Already booked', conflict: { id: 7 } }`
  and leaves no event; one without a conflict has no `conflict` key; 400 passes. In `get-send.test.js`: `conflict` is
  handed on when it is an object and left out when it is text.
- [ ] **Step 3: Run them.** `cd sot && nice -n 19 node --test tests/changes.test.ts`. Expected: FAIL, no `conflict`.
- [ ] **Step 4: Implement.** `describeRefusal` in `sot-http.ts` also prints the conflict as JSON.
- [ ] **Step 5: Run both packages' suites, typecheck, lint, format.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(sot): records have versions, and a refusal can name the booking in the way`.

### Task 2: What an airspace record may be

**Files:** Create `limits.ts`, `airspaces/{validate,area,route,jurisdiction,geometry}.ts`. Test: `sot/tests/limits.test.ts`,
`sot/tests/airspace-records.test.ts`.

**Interfaces, produces:**
```ts
type Unit = 'MSL' | 'AGL' | 'FL';  type Limit = { value: number; unit: Unit };
checkLimit(value: unknown, what: string, units: readonly Unit[]): Checked<Limit | null>;
floorFt(limit: Limit | null): number;     // null or AGL: -Infinity; FL: value * 100
ceilingFt(limit: Limit | null): number;   // null or AGL: Infinity
isBand(floor: Limit | null, ceiling: Limit | null): boolean;   // floor below ceiling; two AGL limits by value
type Point = [number, number];            // [lat, lon]
type Geometry = { source: 'POLYGON'; points: Point[] }
  | { source: 'CIRCLE'; centre: { lat: number; lon: number }; radiusNm: number; cut: { from: Point; to: Point } | null };
type Origin = { from: 'HAND' | 'OPENAIP'; id: string | null };
type Common = { theater: string; airspaceId: string; name: string; controllingPositionId: string | null; sourceText: string | null };
type Area = Common & { kind: 'AREA'; type: AreaType; usingPositionId: string | null; floor; ceiling;
  geometry: Geometry | null; boundaryExempt: boolean; workingFrequencyMhz: number | null };
type Leg = { fix: { name: string; lat: number; lon: number }; floor; ceiling; widthNm: number | null };
type Route = Common & { kind: 'ROUTE'; type: 'IR' | 'VR' | 'SR' | 'LLTR'; usingPositionId: string | null;
  legs: Leg[]; defaultWidthNm: number; workingFrequencyMhz: number | null };
type Jurisdiction = Common & { kind: 'JURISDICTION'; ownerPositionIds: string[]; airspaceClass: string | null;
  vfrService: string | null; floor; ceiling; geometry: Geometry; excludes: string[] };
type Airspace = Area | Route | Jurisdiction;                 // what a sender gives
type StoredAirspace = Airspace & { origin: Origin; handSet: string[] };
BOOKABLE_TYPES = ['MOA', 'RESTRICTED', 'WARNING', 'ATCAA'];  isBookable(a: Airspace): boolean;
validateAirspace(key: string, record: Record<string, unknown>): Checked<Airspace>;
```
(`floor` and `ceiling` are `Limit | null` everywhere.)

- [ ] **Step 1: Write the failing tests**, as tables:
  - limits: `{280, FL}` is 28000 ft; `{500, AGL}` as a floor is `-Infinity`, as a ceiling `Infinity`; refused are 1.5, -1,
    `{1001, FL}`, unit `FT`, and `AGL` where only `MSL` and `FL` are allowed. `isBand`: `{500,AGL}`/`{300,AGL}` is false,
    `{100,FL}`/`{10000,MSL}` is false, null/null is true;
  - codes: pass `MOAE`, `W-12`, `R-101`, `LTAG-CZ`, `CVN-72-CCA`; refused `B`, `R101`, `12-W`, `moae`, `MOA-`, 17 characters;
  - the key must be `<theater>/<airspaceId>` of the record;
  - AREA: each of the eight types; a bookable type without a controlling Position is refused, `PROHIBITED` without one
    passes; a circle passes; null geometry passes; `jointUse`, `controllingFacilityId` and `handSet` are unknown fields;
  - ROUTE: one leg is refused; a limit on the last leg is refused; an AGL leg passes;
  - JURISDICTION: the class, owner and VFR cases of crc-sync's `airspace-jurisdiction.test.mjs:191-220`, without the hull
    ones; a `{hullId}` centre is refused; no geometry is refused; excluding itself is refused;
  - outlines: 2 points, 201 points, a closing point and a crossing line are refused;
  - a record without its optional fields comes back with nulls.
- [ ] **Step 2: Run.** `nice -n 19 node --test tests/limits.test.ts tests/airspace-records.test.ts`. Expected: FAIL, no module.
- [ ] **Step 3: Implement**, with the bounds of `crc-sync/src/efsp/airspace-schema.js` (name 40, source text 600, 16
  owners, 16 excludes, 100 legs, width 100 NM, radius 250 NM, 30 to 400 MHz) and the crossing test of
  `airspace/containment.js`.
- [ ] **Step 4: Run, typecheck, lint, format.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(sot): what an airspace record may be`.

### Task 3: Do two control areas share volume

**Files:** Create `airspaces/plane.ts`, `airspaces/shared-volume.ts`. Test: `sot/tests/shared-volume.test.ts`.

**Interfaces, consumes:** Task 2. **Produces:** `findSharedVolume(areas: readonly Jurisdiction[]): [string, string] | null`.

- [ ] **Step 1: Write the failing tests.** Carry over the overlap cases of `airspace-jurisdiction.test.mjs:243-257` with the
  shipped LTAG-CZ and LTAG-RAPCON (28000 becomes `{280, FL}`), except the carrier ones: the box at the rim gives
  `['BOX', 'LTAG-RAPCON']`, sharing FL280 is null, one foot below it is an overlap, the thin sliver is an overlap, the
  box clear of the circle is null. New: an area with ceiling `{2000, AGL}` overlaps one above it at 5000 MSL, and does
  not once it is in the other's `excludes`; SYRIA-CENTER with its excludes shares nothing with the other two.
- [ ] **Step 2: Run.** Expected: FAIL, no module.
- [ ] **Step 3: Port** `findStaticOverlap`, `staticOverlap`, `regionsOverlap` and `ringOf` from
  `crc-sync/src/efsp/airspace/jurisdiction.js`, without the hull parts, reading heights through `floorFt` and
  `ceilingFt`. The flat geometry goes to `plane.ts`, the altitude slices to `shared-volume.ts`.
- [ ] **Step 4: Run, typecheck, lint, format.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(sot): no two control areas share volume`.

### Task 4: `airspaces.all`

**Files:** Create `sot/migrations/airspaces/0001_airspaces.sql`, `airspaces/{table,domain,rules,theater-rule}.ts`. Modify
`domains/served.ts`, `theaters/domain.ts`. Test: `sot/tests/airspaces.test.ts`; modify `sot/tests/{migrate,theaters}.test.ts`.

**Interfaces, consumes:** Tasks 1 to 3. **Produces:**
```ts
airspaceKey(theater: string, airspaceId: string): string;
lockAirspace(tx: Db, key: string, mode: 'key share' | 'update'): Promise<StoredAirspace | null>;
airspacesOf(tx: Db, theater: string): Promise<{ key: string; record: StoredAirspace }[]>;
createAirspacesDomain({ now }: { now: () => Date }): Domain;   // senders sourcedcs-web and admin; versioned
```
Table `sot_airspaces.airspaces (key text primary key, record jsonb not null, version int not null default 1)`.

- [ ] **Step 1: Write the failing tests:**
  - put, read, put with the right version, put with an old one (409 `Changed meanwhile`), delete;
  - a stored record has `origin: {from: 'HAND', id: null}` and `handSet: []`;
  - app `crc-sync` is 403;
  - 409, each with its own text: an unknown theater; a name used in the theater in another case; the same name in another
    theater passes; `excludes` naming nothing, or an AREA; deleting an excluded area; another kind under the same key; two
    areas sharing volume, also when the second is changed into the first;
  - deleting a theater with an airspace is 409, after deleting the airspace 200.
- [ ] **Step 2: Run.** Expected: FAIL, no module.
- [ ] **Step 3: Implement.** `rules.ts` takes the theater's row `key share` as the airfields do, then the area's row
  `update`. Shared volume is checked over all the theater's JURISDICTION records with the new one in place. The stamp
  writes `origin` and `handSet`.
- [ ] **Step 4: Run the SOT's suite, typecheck, lint, format.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(sot): airspace definitions in one list`.

### Task 5: Booked blocks

**Files:** Create `sot/migrations/bookings/0002_blocks.sql`, `bookings/area.ts`. Modify
`bookings/{domain,validate,store,conflict}.ts`. Test: rewrite `sot/tests/bookings.test.ts`; modify `sot/tests/{migrate,p04-e2e}.test.ts`.

**Interfaces, consumes:** `lockAirspace`, `isBookable`, `limits.ts`. **Produces:**
```ts
type Block = { floor: Limit | null; ceiling: Limit | null };
type Booking = Block & { id: number; airspaceRef: { theater: string; airspaceId: string }; startUtc: string; endUtc: string;
  callsigns: string[]; bookedBy: { sub: string; name: string }; createdAt: string };
openBookingsOf(tx: Db, key: string, now: Date): Promise<Booking[]>;     // not over, by start then id
resolveBlock(block: Block, area: Area): { floorFt: number; ceilingFt: number };
fits(block: Block, area: Area): boolean;                                // a real band, inside the area
conflictOf(b: Booking): { id; startUtc; endUtc; floor; ceiling; callsigns };
```
Ops `book {booking}`, `change {id, startUtc?, endUtc?, floor?, ceiling?, callsigns?}`, `cancel {id}`; senders
`sourcedcs-web` and `crc-sync`.

| Refusal | Status |
|---|---|
| `Airspace not found`, `Booking not found` | 404 |
| `This airspace takes no bookings` | 409 |
| `Booking is over` (change, cancel, or a new one that has already ended) | 409 |
| `The block is outside the airspace limits` (an empty block too) | 400 |
| `Already booked`, with `conflict` | 409 |

- [ ] **Step 1: Write the failing tests:**
  - blocks: 5000 to FL150 beside FL160 to FL250 at the same time passes; sharing FL150 is 409 with the first as
    `conflict`; one ending as the next starts passes; both null clashes with any block, also with another both null;
  - the nearest clash by start is the one named; a booking that is over never clashes;
  - an ALERT area, a ROUTE and a JURISDICTION take none; an unknown area is 404;
  - an AGL limit in a booking is 400; a block above the area's ceiling is 400; null reads back as null;
  - callsigns: ` viper 1 ` and `VIPER 1` become one `VIPER 1`; 33 of them, `V` and `VIPER-1` are 400;
  - change: each field alone; the merged booking is checked (an end before the start is 400); `endUtc` = now in the
    second after the start passes and then the booking is over; nothing to change is 400; `bookedBy` is an unknown
    field; app `crc-sync` changes a booking the website made;
  - the migration: a row of the old shape is in `airspace_before_blocks` afterwards, the new table is empty, and the
    next id is higher than the old one's.
- [ ] **Step 2: Run.** `nice -n 19 node --test tests/bookings.test.ts`. Expected: FAIL, `floor` unknown.
- [ ] **Step 3: Implement.** The migration renames the table, its index and its key, creates the new table
  `(id, theater, airspace_id, start_utc, end_utc, record)` and starts its ids after the old highest one, so a web id
  `A<n>` is never given twice. The clash is found in code over `openBookingsOf`, because a null limit is the area's.
- [ ] **Step 4: Run the SOT's suite, typecheck, lint, format.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(sot): a booking has a floor and a ceiling`.

### Task 6: What a booking fixes, and both at once

**Files:** Create `airspaces/booked-area.ts`. Modify `airspaces/rules.ts`. Test: `sot/tests/booked-area.test.ts`;
modify `sot/tests/pg-integration.test.ts`.

**Interfaces, consumes:** `openBookingsOf`, `fits`, `conflictOf`, `isBookable`. **Produces:**
`bookedAreaRule(tx: Db, before: StoredAirspace, after: Airspace | null, now: Date): Promise<void>` (`null` for a delete).

- [ ] **Step 1: Write the failing tests:**
  - running: a new type, floor, ceiling or outline is 409 `A booking is running` with its `conflict`, and so is a delete;
    a new name, Position or frequency passes; the same record again passes;
  - to come: a ceiling below its block, a type that takes no bookings, and a delete are 409 `Booked` with its `conflict`; a
    ceiling above its block and a new outline pass; a whole-area booking lets the limits move;
  - over, or cancelled: everything passes.
- [ ] **Step 2: Write the failing race tests** in `pg-integration.test.ts`, with its `holding` and `late` helpers: a
  booking and a lower ceiling at once, in either order, give one 200 and one refusal; the same for a booking and a
  delete.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement.** Compare with `isDeepStrictEqual` from `node:util`, not as text.
- [ ] **Step 5: Run the SOT's suite, then the Postgres tests** against a throwaway container. Expected: PASS.
- [ ] **Step 6: Commit** `feat(sot): a booked area keeps its shape`.
- [ ] **Step 7: First review** of Tasks 1 to 6 against §5 of the design, with fixes in their own commit. Then tell the CRC
  session that the SOT half is ready to build against, with the commit.

### Task 7: The website's server

**Files:** Create `sourcedcs-web/records/airspaces.js`, `sourcedcs-web/public/js/airspace-limits.js`. Modify
`sourcedcs-web/{http-answers,booking-notices,sot}.js`, `sourcedcs-web/routes/{airspaces,bookings-airspace}.js`,
`sourcedcs-web/scripts/{isolate-test-env.mjs,compare-versions.js}`, `sourcedcs-web/test/helpers-routes.js`,
`sourcedcs-web/test/helpers/airspace-sot.js`, `infra/docker-compose.yml` (the website's two lines only),
`crc-desktop/tests/web-airspace-parity.test.mjs` (its coordinate cases stay, its booking-rule cases go with the file they
load). Delete `crcsync-client.js`, `airspace-bookings.js` and their tests. Test: rewrite `airspaces-route.test.js` and
`bookings-airspace.test.js`; create `airspace-limits.test.js`, `no-crc-sync.test.js`.

**Interfaces, consumes:** Tasks 4 to 6. **Produces:**
```js
// records/airspaces.js, answers as records/answers.js
list()                                    // value: { theaters: [name], airspaces: [{ key, record, version }] }
create(record, actor); replace(key, record, version, actor); remove(key, version, actor)
// airspace-limits.js (window.AirspaceLimits, and module.exports for node)
parseLimit(text)     // '' -> null, '5000' -> MSL, '500 AGL' -> AGL, 'FL280' -> FL; undefined when unreadable
formatLimit(limit, whenNull); formatBlock(floor, ceiling)     // '5000–FL150', 'SFC–UNL'
```
| Route | Who | Body |
|---|---|---|
| `GET /api/airspaces` | signed in | none; the value, an old one with `X-SOT-As-Of`, or 503 |
| `POST /api/airspaces` | booking admin | `{record}`; 201 `{key, version}` |
| `PUT` / `DELETE /api/airspaces/:theater/:airspaceId` | booking admin | `{record, version}` / `{version}` |
| `POST /api/bookings`, `PUT /api/bookings/A<n>` | as today | `floor`, `ceiling`, `callsigns` in place of `altitude` |

- [ ] **Step 1: Write the failing tests:** limit texts both ways; each route's happy path, role check and 503 without an
  SOT; a missing version is 400; a 409 reaches the browser as `{error, conflict}`; a booking's owner may change it and
  somebody else may not; a PUT sends only the fields it was given; the Discord text holds `5000–FL150` and `VIPER 1`, and
  for a whole-area booking the area's own limits. `no-crc-sync.test.js`: no file of the website outside `test/` holds
  `crcsync-client`, `SOURCEDCS_CRCSYNC_URL` or `AIRSPACE_SERVICE_TOKEN`.
- [ ] **Step 2: Run.** `cd sourcedcs-web && nice -n 19 npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** `http-answers.js`'s `refuse` passes `conflict` on. The server checks no limits itself: the SOT
  does.
- [ ] **Step 4: Run the suite, and the parity test in `crc-desktop`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): airspaces come from the SOT, not through crc-sync`.

### Task 8: The airspace page

**Files:** Create `sourcedcs-web/public/js/airspace-admin/{page,form-model,form-view,geometry-view}.js`. Delete
`public/js/airspace-admin.js`. Modify `public/airspace-admin.html`, `public/css/airspace-admin.css`. Test:
`sourcedcs-web/test/airspace-form-model.test.js`.

**Interfaces, consumes:** Task 7, `airspace-coords.js`. **Produces:** `AirspaceForm.toForm(record)`,
`AirspaceForm.toRecord(form) -> {record} | {errors: [text]}`, `AirspaceForm.locked(record, bookings, now) -> {fields, booking} | null`.

- [ ] **Step 1: Write the failing tests:** `toRecord(toForm(r))` equals `r` without `origin` and `handSet`, for one record of each
  kind, a circle with a cut and an AGL route leg; an unreadable limit and an unreadable point are named; `locked` gives type, limits and geometry
  while a booking runs, and null before and after.
- [ ] **Step 2: Run.** Expected: FAIL, no module.
- [ ] **Step 3: Implement.** The running booking comes from `GET /api/bookings`. The kind decides the fields. JURISDICTION: owners, class, VFR service, excludes. The outline is a
  polygon table or centre, radius and cut, with today's drawing beside it. Gone: Facilities, control frequency, states,
  revisions, the typed theater, the hint lines. A refusal shows its text and, with a `conflict`, its block, times and
  callsigns. `Changed meanwhile` offers RELOAD. On a 503 the form stays as typed.
- [ ] **Step 4: Run the suite, then look at the page** in a browser against the website with a harness SOT: make, change
  and delete one area of each kind; a save with the SOT stopped. Expected: as in Step 3.
- [ ] **Step 5: Commit** `feat(web): the airspace page edits every kind of airspace`.

### Task 9: The booking page

**Files:** Create `sourcedcs-web/public/js/bookings-airspace.js`. Modify `public/bookings.html`, `public/js/bookings.js`
(its airspace parts move out), `public/css/bookings.css`. Test: `sourcedcs-web/test/bookings-airspace-page.test.js`.

**Interfaces, consumes:** Task 7. **Produces:** `BookingAirspace.bookable(airspaces)`, `BookingAirspace.fromForm(form) -> {body} | {error}`.

- [ ] **Step 1: Write the failing tests:** only the four bookable types are offered; empty floor and ceiling send null;
  `viper 1, colt 2` sends two callsigns; an unreadable limit is an error naming its field.
- [ ] **Step 2: Run.** Expected: FAIL, no module.
- [ ] **Step 3: Implement.** FLOOR, CEILING and CALLSIGNS replace the altitude, with the area's own limits as
  placeholders. A row shows block and callsigns. EDIT, for the owner and admins until the booking is over, fills the form and
  sends a PUT. A clash shows the booking in the way.
- [ ] **Step 4: Run the suite, then look at the page:** book, clash, edit the callsigns of a running booking, cancel, and an
  attempt with the SOT stopped. Expected: what was typed stays after a refusal.
- [ ] **Step 5: Commit** `feat(web): book a block, with callsigns`.

### Task 10: Production's areas

**Files:** Create `sot/tools/import-airspaces.ts`, `sot/tools/airspaces/{read-board,codes,convert}.ts`,
`sot/tools/airspaces-shipped.json` (LTAG-CZ, LTAG-RAPCON and SYRIA-CENTER from
`git show sm-s3:crc-sync/config/efsp-airspaces.json`). Test: `sot/tests/import-airspaces.test.ts` with a fixture board file.

**Interfaces, consumes:** Task 4, `sot-http.ts`. **Produces:** the two commands:
```
node tools/import-airspaces.ts --list --board <efsp-board.json> > codes.json     # codes to stdout, notes to stderr
node tools/import-airspaces.ts --board <efsp-board.json> --codes codes.json [--resume]
```
`codes.json` is `{"<theater>/<old id>": "<code>" | null}`. The board's areas are at `airspaces.byTheater[<theater>][].definition`,
and the ids it was once given at `airspaces.seeded[<theater>]`.

- [ ] **Step 1: Write the failing tests:**
  - codes: a valid id stays; `R21` becomes `R-21`; an id starting with a digit gets its type's letter (`21` RESTRICTED is
    `R-21`); one nothing fits is `"?"`, which the import refuses;
  - conversion: Syria 28000 is `{280, FL}`, 10000 is `{100, FL}` and 3000 is `{3000, MSL}`; 12345 stops it; using Facility
    INCIRLIK becomes `OPS`; a using Position no shipped facility file names is dropped and listed; a mission drawing is a
    polygon; `excludes` follow the new codes;
  - `CVN-72-CCA` is suggested as null; a shipped area is added when the board never had it, and left out and listed when
    the board has it in `seeded` but no longer holds it;
  - an area missing from the codes file, a `"?"` or two equal codes stop it with exit 2 and nothing sent;
  - an area is sent after the ones it excludes; a filled item refuses; `--resume` finishes a stopped run.
- [ ] **Step 2: Run.** `nice -n 19 node --test tests/import-airspaces.test.ts`. Expected: FAIL, no tool.
- [ ] **Step 3: Implement**, with exit codes and messages as `import-frequencies.ts`. Transition altitudes come from the
  SOT's `theaters.all`.
- [ ] **Step 4: Run the SOT's suite, typecheck, lint, format.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(sot): the one-shot import of the airspaces`.

### Task 11: Documents, and the last review

**Files:** Create `docs/adr/0182-airspace-lives-in-the-sot.md`. Modify ADR 0098 and 0169 (one pointer line each),
`docs/wip/DES-SSOT-P05-AIRSPACE.md`, `docs/wip/SSOT-HANDOFF.md`, `infra/RUNBOOK.md`, `CLAUDE.md`.

- [ ] **Step 1: RUNBOOK "Moving the airspaces"**: list the bookings still to come; copy the board file out; `--list`; the
  maintainer checks the codes; the import; check `airspaces/all`; make the bookings again. State that the SOT, website,
  crc-sync and crc-desktop go out together, and where the old bookings are kept.
- [ ] **Step 2: ADR 0182, the pointers, the design's five differences (above), the handoff and `CLAUDE.md`.**
  `AIRSPACE_SERVICE_TOKEN` stays in `.env.example` and for crc-sync until `sm-s3` removes it.
- [ ] **Step 3: Second review** of the whole branch against the design and the Review Focus, then every suite of `sot`,
  `sot-client` and `sourcedcs-web`, and the Postgres tests. Expected: PASS.
- [ ] **Step 4: Commit** `docs: ADR 0182, airspace lives in the SOT`.

**Waits for the human:** the rehearsal (§7 of the design) needs a copy of production's `state/efsp-board.json`. The CRC
session merges this branch into `sm-s3`; the push and the move come with v2.6.0.
