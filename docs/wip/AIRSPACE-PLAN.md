# Airspace in CRC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task
> (the human ruled: no subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** one airspace system in CRC: areas go hot and cold with their bookings in the SOT, controllers change them by
word or in the panel, and `ENT` records which flight may enter.

**Architecture:** A new folder `crc-sync/src/airspace/` follows two SOT items and is the only reader of either; everything
else asks its one reader `areas`. "Hot" is worked out from the bookings and stored nowhere. "May enter" is one relation on
the flight's record. The client shows ready-made rows and sends what was typed. Each old part goes in the task that brings
its replacement.

**Tech Stack:** crc-sync: Node CommonJS, `node --test`. crc-desktop: native ES modules, plain DOM, MapLibre, Playwright.

**Spec:** `docs/wip/DES-AIRSPACE.md` (approved 2026-12-16), rulings H291–H300 in `docs/parallel/decisions.md`. Record
shapes: `DES-SSOT-P05-AIRSPACE.md` §5 on branch `ssot-p05-airspace` (approved the same day). Look and feel:
`docs/wip/AIRSPACE-mockup.html` (throwaway: read it for behaviour, never copy its code).

## Global Constraints

- Branch `sm-s3`, worktree `/home/nklx/dev/personal/sourcedcs-sm3`. No subagents. No push or merge without being asked.
- One owner per question (spec §1). Nothing stores hot or cold. Only `src/airspace/` reads the two SOT items.
- The client holds no rule and is never optimistic: a change shows when the server's answer does.
- Nothing that only a letter of agreement fixes appears: no control, no refusal, no asking.
- FAA text decides; every refusal and writer rule cites its paragraph in the code.
- UI: no explanation text (tooltips are fine), grey only, nothing about airspace on the strip's face.
- Bookings are real UTC; everything shown or typed is mission time, converted only by `efsp/plan-post/plan-time.js`.
- One job per file, split before ~300 lines. No quoted Position id, role or Facility id in `src/` or `public/js/`.
- DOM by `createElement`/`textContent`; no import cycle; nothing on `window`.
- Wire protocol stays 11 (unshipped): `cd crc-sync && npm run wire:record` after a wire change.
- Tests: `nice -n 19`, only the named files per task; full suites once, in Task 12.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. `MOAE HOT` while the next booking is days away: a new one-hour block, never that booking stretched from now (Task 5).
2. `@2015` typed at 2016: refused as past, never read as tomorrow (Task 5).
3. Two controllers add a callsign to the same booking at the same moment: both callsigns stay (Task 5).
4. A row changes while a controller types in one of its fields: text and caret stay (Task 9).
5. Booked as `VIPER 11`, filed as `VIPER11`: it is the same flight (Task 4).

## Shapes

```js
// SOT records as they arrive (spec §6): Limit = { value, unit: 'MSL' | 'FL' | 'AGL' } | null
Area     // the SOT's record, with a Position no facility file has set to null (or left out of ownerPositionIds)
Booking  = { id, airspaceId, startMs, endMs, floor: Limit, ceiling: Limit, callsigns: string[] }   // real ms, limits resolved
Point    = { lat, lon, altFt }                                                                      // altFt indicated, MSL
// crc-sync -> client
AreaView = { id, name, kind, type, airspaceClass, limits, alwaysHot, bookable, mayChange, geometry | legs + defaultWidthNm }
RowView  = { key, airspaceId, bookingId: string | null, hot: boolean | null, block, start, end,      // texts; null without a booking
             callsigns: { callsign, flightId: string | null, inside, waiting }[], mayChange }
'airspace-snapshot' = { state: 'OK' | 'OLD' | 'NONE', areas: AreaView[], rows: RowView[], words: { [airspaceId]: string[] } }
'airspace-delta'    = { state, rows, words }        // whole lists, sent to a session only when they differ from its last
// client -> crc-sync, answered by 'airspace-ack' = { clientMutationId, ok, refusal? }
'airspace-change'   = { clientMutationId, change }
change = { kind: 'line', text } | { kind: 'hot' | 'cold', bookingId } | { kind: 'block' | 'start' | 'end', bookingId, text }
       | { kind: 'callsign', bookingId, from: string | null, to: string | null } | { kind: 'book', airspaceId, block, end }
```

A block reads `5000–15000`, `GND–FL120`, `FL300–FL450`, `500 AGL–5000`, `GND–UNL`; a time is `1845`.

## File structure

**crc-sync, new, under `src/airspace/`:**

| file | job |
|---|---|
| `limits.js` | pure: a limit in feet, a band test, a limit as text, typed text to a limit |
| `kinds.js` | pure: what an area's type and class mean (bookable, always hot, what `ENT` does) |
| `hot.js` | pure: running, next, clash |
| `definitions.js`, `bookings.js` | one SOT item each, followed |
| `areas.js` | the one reader (the design's `airspaces.js`) |
| `authority.js` | who may change an area |
| `words.js` | a typed area line to a wish |
| `resolve.js` | a wish or a field edit to one SOT op or one `ENT` |
| `changes.js` | sends it, one at a time per area, and answers the ack |
| `grants.js` | pure: permissions due and over |
| `view.js` | `AreaView`, `RowView`, words, per session |
| `wire.js` | the four messages |
| `index.js` | puts them together for `app.js` |
| `geometry/{containment,jurisdiction,route-geometry}.js` | moved from `src/efsp/airspace/`, horizontal shape only |

**crc-sync, new, in `src/flight/`:** `relations/airspace-entry.js`, `grammar/airspace-entry.js`, `effects/rows-airspace.js`.

**crc-desktop, new:** `app/public/js/panels/airspace/{airspace-store,airspace-messages,airspace-ws,row-view,field-edit,book-area,airspace-panel}.js`,
`app/public/js/airspace-shapes.js` (corridor and circle outlines, out of `airspace-layer.js`).

**Tests, shared:** `crc-sync/tests/helpers/airspaces.mjs`: the mockup's airspaces as SOT records (MOAE, MOAN, W-12, R-101, BULL,
P-7, A-211, LTAN-B class B, LTAG-CZ class D, SYRIA-CENTER, IR-107; using OPS, controlling CTR or AP) and `fakeAirspaceSot()`, which
keeps both items, answers `book`, `change` and `cancel` with the contract's refusals (409 with `conflict`, 409 over, 400),
and can go away and come back.

---

# Part A: the server

### Task 1: Limits, kinds and hot

**Files:** Create `src/airspace/{limits,kinds,hot}.js`, `tests/helpers/airspaces.mjs`, `tests/airspace-limits.test.mjs`,
`tests/airspace-hot.test.mjs`.

**Interfaces, produces:**
- `limits.js`: `limitFt(limit, { openFt, groundFt = 0 }) → number`; `inBand(altFt, { floor, ceiling }, groundFt) → boolean` (edges inside);
  `bandFt({ floor, ceiling }) → { lo, hi }` for comparing (FL hundreds of feet, AGL floor 0, AGL ceiling and null `Infinity`);
  `bandsMeet(a, b) → boolean` (a shared edge meets); `bandText({ floor, ceiling }) → string`;
  `readBlock(text, transitionAltFt | null) → { floor, ceiling } | { refusal: 'BAD_BLOCK', detail }`
- `kinds.js`: `isBookable(area)`, `isAlwaysHot(area)`, `entryRule(area) → 'BLOCK' | 'PROHIBITED' | 'IR' | 'CLASS_B' | { none: string }`
- `hot.js`: `runningAt(bookings, nowMs) → Booking[]`; `comingAt(bookings, nowMs) → Booking[]` by start;
  `clashOf(bookings, { startMs, endMs, floor, ceiling }, exceptId?) → Booking | null`

- [ ] **Step 1: Failing tests**

```js
const msl = (value) => ({ value, unit: 'MSL' }), fl = (value) => ({ value, unit: 'FL' }), agl = (value) => ({ value, unit: 'AGL' });
assert.equal(inBand(1500, { floor: agl(500), ceiling: msl(5000) }, 900), true);
assert.equal(inBand(1300, { floor: agl(500), ceiling: msl(5000) }, 900), false);
assert.equal(inBand(5000, { floor: null, ceiling: msl(5000) }, 0), true);
assert.equal(bandsMeet({ floor: msl(5000), ceiling: msl(15000) }, { floor: fl(150), ceiling: fl(250) }), true);
assert.equal(bandsMeet({ floor: msl(5000), ceiling: msl(15000) }, { floor: msl(16000), ceiling: null }), false);
// transition altitude 10000
for (const [text, want] of [['090B180', [msl(9000), fl(180)]], ['050 150', [msl(5000), fl(150)]], ['5000-FL150', [msl(5000), fl(150)]],
  ['GND-050', [null, msl(5000)]], ['300–UNL', [fl(300), null]]]) assert.deepEqual(Object.values(readBlock(text, 10000)), want);
assert.deepEqual(readBlock('150B050', 10000).refusal, 'BAD_BLOCK');
assert.deepEqual(readBlock('090B180', null), { floor: msl(9000), ceiling: msl(18000) });   // no theater fact: feet
```
  `hot.js` as a table over two MOAE bookings 1800–1930 (5000–15000) and 1830–1900 (16000–25000): running at 1759 none, 1800 one,
  1845 two, 1900 one, 1930 none; `clashOf` finds none for a block that starts at 1930 and finds the first for 15000–16000 at 1845.
  `kinds.js`: one row per airspace of the fixture, with the spec §3.3 table's answer.
- [ ] **Step 2:** `cd crc-sync && nice -n 19 node --test tests/airspace-limits.test.mjs tests/airspace-hot.test.mjs`: FAIL, module not found.
- [ ] **Step 3:** Implement the three files. `entryRule` answers `{ none }` with the reason shown to the controller: `alert area`, `firing area`,
  `national security area`, `VR route`, `SR route`, `class C: the call is enough`, `class D: the call is enough`, `class A`, `class E`,
  `class G`, `no class`.
- [ ] **Step 4:** Same command: PASS. **Step 5:** Commit `feat(crc-sync): airspace limits, kinds and what is hot`.

### Task 2: The one reader, and jurisdiction from the SOT

**Files:** Create `src/airspace/{definitions,bookings,areas,index}.js`, `tests/airspace-areas.test.mjs`, `tests/airspace-geometry.test.mjs`
(from `airspace-containment` and `airspace-jurisdiction`); move `src/efsp/airspace/*` to `src/airspace/geometry/`; modify `src/app.js`,
`src/app/sot-collections.js`, `src/app/sim-wiring.js`, `src/app/monitors.js`, `src/sim/collection-follower.js`, `src/flight-runtime/{index,lookups,track-geometry,track-view}.js`;
delete from `src/efsp/airspace-store.js` every jurisdiction function.

**Interfaces:**
- Consumes: Task 1; `followCollection` gains `refresh(): Promise<void>`, which settles after a read that began after the call.
- Produces: `createAreas({ definitions, bookings, theater: () => string|null, now: () => number /* real ms */, groundFt: (lat, lon) => number|null })` →
  `{ state(), version(), all(): Area[], get(id), running(id): Booking[], coming(id): Booking[], booking(bookingId), isInside(id, point, band?): boolean|null,
  jurisdictionAt(point): { airspaceId, name, positionIds, airspaceClass, vfrService }|null, inSurfaceArea(point): boolean|null, routeFixes(), onChange(fn) }`.
  `state()` is the worse of the two items' states. Task 3 to 7 use only this.

- [ ] **Step 1: Failing tests** with `fakeAirspaceSot()`:
  - an area that names an unknown Position is kept with `controllingPositionId: null` and logged once per answer; a code equal to a
    grammar word or a runway (`HOT`, `05`) is left out and logged;
  - `get('W-12')` before any answer is `null` and `state()` is `NONE`; after the SOT goes away `state()` is `OLD` and a booking still starts and
    ends at its time (move `now`, no new answer); another theater's records never show;
  - a booking with `floor: null` reads with its area's floor;
  - jurisdiction: a point in LTAG-CZ answers its owners and `D`; outside everything `null`; an area with a ceiling of 1000 AGL over ground at
    900 ft holds 1800 and not 2000, and the area that `excludes` it answers 2000; unknown ground counts as 0;
  - an area whose owners sit in two Facilities gives `receivers.js` one entry per Facility; before the SOT's first answer a flight has no
    receiver in another Facility and the file's own transfers still work.
- [ ] **Step 2:** Run the two files plus `flight-runtime-app`, `flight-lateral`, `app-boot`, `conflict*`: the new ones FAIL.
- [ ] **Step 3:** Implement. The geometry files take the SOT's shapes (`POLYGON`, `CIRCLE` with `cut`, `legs`) and answer the horizontal question only;
  `limits.inBand` answers the vertical one. The hull-anchored circle, `DCS_DRAWING` and `filedThrough` with its helpers go: nothing
  uses them. `findStaticOverlap` and `checkTheater` go too: the SOT checks H144.
- [ ] **Step 4:** Run again: PASS. **Step 5:** Commit `feat(crc-sync): airspace definitions and bookings read from the SOT by one reader`.

### Task 3: `ENT`, and the four old ways to say it go

**Files:** Create `src/flight/relations/airspace-entry.js`, `src/flight/grammar/airspace-entry.js`, `src/flight/effects/rows-airspace.js`,
`tests/flight-airspace-entry.test.mjs`; modify `relation-kit.js`, `fact-kit.js`, `writer-rules.js`, `refusal.js`, `registry` and grammar indexes,
`facts/{lateral,vfr-service}.js`, `grammar/{lateral,relations,vfr-service}.js`, `effects/rows-{relations,service}.js`, `engine/ungranted.js`, `options-shape.js`,
`suggest/candidates.js`, `record-shape.js`, `flight-runtime/lookups.js`, `docs/strip-commands.md`, and crc-desktop's `strip-marks.js`, `word-notes.js`,
`fact-text.js`, `refusal-words.js`; delete `relations/airspace-participation.js`, `facts/place/sua-status.js`.

**Interfaces:**
- Consumes: `areas` (Task 2). Lookups gain `airspace(id) → { id, rule, usingPositionId, controllingPositionId, hot: { bookingId, lo, hi, text }[] } | null`,
  `classB() → string[]`, `classAt(flightId) → string | null`.
- Produces: relation `airspaceEntry`, states `GRANTED`, `ENDED`, parties `{ role: 'flight', flightId }` and `{ role: 'airspace', airspaceId }`
  (`airspaceId` joins `PARTY_IDS`: a `placeId` party must be a place of the world, which an airspace is not). Values
  `{ bookingId: string|null, earlier: string[], by: 'CONTROLLER'|'BOOKING', entered: boolean, reason? }`. Kinds: `grant { airspace, bookingId, level?, by? }` (creates),
  `regrant { bookingId, level? }`, `enter {}` (world), `end { reason: 'TAKEN_BACK'|'OVER'|'LEFT'|'FLIGHT_ENDED' }`.
  `level` is `{ lo, hi }` in hundreds of feet. Writer rule `areaAgency`. Refusal codes `UNKNOWN_AIRSPACE`, `AIRSPACE_COLD`, `NO_PERMISSION_NEEDED`.

- [ ] **Step 1: Failing tests**, a table over the engine world with the fixture's airspaces, VIPER11 (IFR, held by AP, assigned 100) and N72RT (VFR, held by AP);
  MOAE hot 5000–15000 (`b1`) and 16000–25000 (`b2`):

| hat | typed | answer |
|---|---|---|
| AP | `ENT MOAE` | `GRANTED`, `bookingId: 'b1'`, `by: 'CONTROLLER'` |
| AP | `ENT MOAE 210` | `b2`, and `vertical` maintains 210 in the same history item |
| AP | `ENT MOAE 160B250` | `b2`, and `vertical` is the block |
| AP | `ENT MOAE 260` | `BAD_ARGS`, detail `MOAE is hot 5000–15000 and 16000–25000` |
| AP, assigned 300 | `ENT MOAE` | `CHOOSE`, candidates `ENT MOAE 050B150`, `ENT MOAE 160B250` |
| OPS | `ENT MOAE` | `GRANTED`; the altitude is untouched |
| OPS, assigned 300 | `ENT MOAE 160B250` | `GRANTED` in `b2` (an exact block only names it); the altitude is untouched |
| OPS | `ENT MOAE 210` | `NOT_WRITER` by AP |
| CTR | `ENT MOAE` / `ENT P-7` | `GRANTED` / `NOT_WRITER` by OPS or AP |
| GC | `ENT MOAE` | `NOT_WRITER` naming AP, OPS and CTR |
| AP | `ENT P-7`, `ENT IR-107` | `GRANTED`, `bookingId: null` |
| OPS | `ENT IR-107` | `NOT_WRITER` by AP |
| AP | `ENT R-101` (cold) | `AIRSPACE_COLD` |
| AP | `ENT A-211`, `ENT LTAG-CZ` | `NO_PERMISSION_NEEDED` with the reason of `kinds.js` |
| AP on N72RT | `ENT B`, `ENT LTAN-B` | both `GRANTED` in `LTAN-B`; with a second Class B `ENT B` is `CHOOSE` |
| AP on VIPER11 | `ENT B` | `NO_PERMISSION_NEEDED`, detail `IFR, cleared already` |
| AP | `ENT NOPE` | `UNKNOWN_AIRSPACE` |
| AP | `X ENT MOAE`; `X ENT` with one, with two | `ENDED` `TAKEN_BACK`; the same; `CHOOSE` |

  More: `ENT MOAE 210` while granted in `b1` is one relation, now `b2`, `earlier: ['b1']`; undo of `ENT MOAE 210` takes back both halves;
  `210 ENT MOAE` picks `b2`; `ROS` then `ENT B` by the holder lifts it, `ENT MOAE` by OPS does not; `X ROS` by the holder lifts it;
  a stored world with a granted permission restarts whole; cancelling IFR with the track in a class C area keeps radar service,
  outside it ends, without a track it ends. A guard inside the file: none of `IN`, `PART`, `CLB`, `CLC` is a token.
- [ ] **Step 2:** Run it: FAIL. **Step 3:** Implement. The grammar picks the booking (the typed level, else the assigned altitude or block, else the track's
  altitude); an effect row turns the control holder's `level` into the `vertical` input; another lifts `remainOutside` through a new kind
  `mayEnter` (also the word `X ROS`: with `CLC` gone nothing else takes it back in Class C or D). Delete what spec §5.3 names for
  `src/flight/`, and the old cases in the flight tests and helpers.
- [ ] **Step 4:** Update the table in `docs/strip-commands.md` and run `tests/flight-*.test.mjs tests/strip-commands-doc.test.mjs`, and in crc-desktop
  `tests/flight-*.test.mjs`: PASS. **Step 5:** Commit `feat(crc-sync): ENT is the one permission to enter an airspace`.

### Task 4: Permissions that come and go by themselves

**Files:** Create `src/airspace/grants.js`, `tests/airspace-grants.test.mjs`; modify `flight-runtime/world-feed/{ticker,world-send}.js`.

**Interfaces, produces:** `dueGrants(world, areas) → Input[]`, `overEntries(world, areas, pointOf: (flightId) => Point|null) → Input[]` (world inputs on `airspaceEntry`).
`world-send.js` keys a relation input by flight, relation, airspace and kind.

- [ ] **Step 1: Failing tests**, as one scenario through store and tick, then single cases:
  - booked 1900–2000 with `['VIPER 11']`: at 1859 nothing; at 1900 VIPER11 is `GRANTED` `by: 'BOOKING'`; `X ENT MOAE`; ten ticks: still `ENDED`; restart
    from the file: still `ENDED`; a record made at 1930 for a second booked callsign gets its permission on the next tick; at 2000 `ENDED` `OVER`;
  - granted in `b1` while `b2` also lists it: nothing until `b1` is over, then `b2`;
  - booking cancelled (missing from an OK answer): `OVER`. The SOT away before the first answer: nothing ends. The SOT away after it: the end still comes at 2000, and `ENT MOAE` still
    works until then;
  - P-7: permission, track outside: stays; inside: `entered`; outside again: `ENDED` `LEFT`; no track: stays. The same for LTAN-B and IR-107;
  - MOAE: a flight that leaves the area keeps its permission while the block is hot.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; a flight counts as having had a booking's say when any `airspaceEntry` of it names the booking in `bookingId` or `earlier`.
- [ ] **Step 4:** Run with `tests/flight-world-feed*.test.mjs`: PASS. **Step 5:** Commit `feat(crc-sync): booked callsigns get their permission when the block goes hot`.

### Task 5: Changing an area

**Files:** Create `src/airspace/{authority,words,resolve,changes}.js`, `tests/airspace-words.test.mjs`, `tests/airspace-changes.test.mjs`.

**Interfaces, produces:**
- `mayChange(area, hats: string[]) → boolean`: one of `hats` is its using or controlling Position, and the area is bookable
- `readAreaLine(text, { areas, now, transitionAltFt }) → Wish | Refusal`, `Wish = { area, hot?: true, cold?: true, block?, untilMs? }` (mission ms)
- `resolveChange(change, ctx) → { send: { op, ... } } | { enter: { flightId, kind, args } } | Refusal`; pure; `ctx = { areas, hats, missionNow, realNow, transitionAltFt, flightNamed(callsign) }`
- `createChanges({ areas, sot, store, ... }).run(session, change) → Promise<{ ok: true } | { ok: false, refusal }>`
- Refusal codes: `UNKNOWN_AIRSPACE`, `NOT_YOURS` (with `by`), `NOT_BOOKABLE`, `ALREADY_HOT`, `AIRSPACE_COLD`, `BAD_BLOCK`, `BAD_TIME`, `BAD_WORD`, `CHOOSE` (with `candidates`: whole lines),
  `CONFLICT` (with `conflict: { block, start, end, callsigns }`, ready texts), `OVER`, `SOT_UNAVAILABLE`

- [ ] **Step 1: Failing tests.** Now 1842, hat OPS, MOAE booked 1945–2045 (5000–15000, `b4`), mission time an hour behind real time:

| typed | sent |
|---|---|
| `MOAE HOT` | `change b4 { startUtc: now }` |
| `MOAE HOT`, next booking starts in 3 days | `book` the whole area, now to 1942 |
| `MOAE HOT 090B180` | `book` 9000–FL180, now to 1942; with a booking 1915–2015 in its way, to 1915 |
| `MOAE HOT 050B150` | `change b4 { startUtc: now }` |
| `MOAE HOT 090B180 COLD @2000` | `book`, to 2000; a clash is the SOT's refusal, never shortened |
| `MOAE HOT 050B150 COLD @2000` | `change b4 { startUtc: now, endUtc: 2000 }` |
| `MOAE COLD` while hot (`b1`) | `change b1 { endUtc: now }` |
| `MOAE COLD @2015` | `change b1 { endUtc: 2015 }`; with nothing hot, the same on `b4` |
| `MOAE COLD @1830`, `@2561` | `BAD_TIME` |
| `MOAE 050B100` | `change b1 { floor, ceiling }`; with two blocks hot, the one it overlaps; overlapping both or neither, `CHOOSE` without candidates (the panel's row does it) |
| `MOAE COLD` with two blocks hot | `CHOOSE`, candidates `MOAE COLD 050B150`, `MOAE COLD 160B250` |
| `MOAE HOT` with a block hot and none coming | `ALREADY_HOT` |
| `MOAE COLD` while cold | `AIRSPACE_COLD` |
| `MOAE HOT 020B100` | `BAD_BLOCK`, detail `MOAE is 5000–FL300` |
| `P-7 HOT`, `LTAN-B COLD` | `NOT_BOOKABLE` |
| `MOAE WARM` | `BAD_WORD` |
| `MOAE HOT` by GC; by CTR | `NOT_YOURS` by OPS, CTR; sent |

  Edits: each `change` kind of "Shapes"; `callsign` on a cold row sends the whole new `callsigns`, upper case; on a hot row with a flight record it is `grant` or `end`
  of `airspaceEntry` by the hat `ENT` allows, without one it goes to the booking.
  Sending: no answer, a 5xx and no SOT at all are `SOT_UNAVAILABLE`; 409 with `conflict` is `CONFLICT` with block `5000–15000`, start `1945` (mission time) and `['UZI31']`;
  409 without it is `OVER` for a booking that is over, else the SOT's text; the actor is the controller's name; two `callsign` edits started together end with both callsigns.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. A coming booking is "the next" for `HOT` only when it starts within 2 hours (`HOT_REACH_MS`). A typed end must lie after now and
  within 12 hours (`hhmmToMs`). `COLD` takes an optional block before its time, so a `CHOOSE` can be answered. Changes of one area run one after another, and each ack waits for
  `bookings.refresh()`, at most 5 s.
- [ ] **Step 4:** PASS. **Step 5:** Commit `feat(crc-sync): an area is made hot and cold by word`.

### Task 6: What the client gets; the old store goes

**Files:** Create `src/airspace/{view,wire}.js`, `tests/airspace-view.test.mjs`, `tests/airspace-wire.test.mjs` (new content), `tests/one-airspace-system.test.mjs`; modify `src/app.js`, `src/ws-hub.js`,
`src/app/{sot-collections,tickers,http-routes}.js`, `src/efsp/{index,stores,kept-wire,kept-facility}.js`, `src/efsp/wire/{kept-frames,families/index}.js`, `src/state-paths.js`, `tools/{wire-surface,split-board}.js`,
`infra/docker-compose.yml`, `.env.example`, `crc-sync/.env.example`; delete `src/efsp/{airspace-store,airspace-schema,airspace-calendar,airspace-log-tail}.js`, `src/efsp/authority/airspace.js`,
`src/efsp/wire/families/airspace.js`, `src/airspace-service.js`, `config/efsp-airspaces.json`, and their tests and helpers; in crc-desktop the four tests that read deleted server files
(`airspace-capabilities-parity`, `airspace-validate-parity`, `web-airspace-parity`, `jurisdiction-geometry-parity`).

**Interfaces, produces:** `viewFor(hats, { areas, world, pointOf, times }) → { state, areas, rows, words }`;
`createAirspaceWire({ ... })` → `{ handles(type), handle(session, msg): Promise<ack>, snapshotFor(session), tick(), forget(session) }`, sent through the hub as the flight wire is.

- [ ] **Step 1: Failing tests**
  - row order: hot by code then floor, then `P-7`, `LTAN-B`, `IR-107` when a flight has `ENT` for them (`hot: null`, no times), then coming by start; a coming booking shows when it starts within 12 hours (a time
    without a date would mislead beyond that);
  - hot row callsigns: each `GRANTED` flight (`inside` from its position and altitude in the block) and each listed callsign without a flight record (`waiting: true`); after `X ENT` it is gone;
  - `mayChange` is true for OPS and CTR on MOAE and false for GC; `words.MOAE` is `['COLD']` while hot, `['HOT']` while cold, absent for GC;
  - times are mission time, and a jump of 5 minutes between the clocks changes the texts by 5 minutes;
  - wire: a snapshot at connect and after sign-on or a definition change; a delta only to sessions whose view changed; a malformed `airspace-change` is refused and changes nothing; the SOT away gives `state: 'OLD'` to all;
  - the guard: fails when a name of spec §5.3 is back in `crc-sync/src` or `crc-desktop/app/public/js`, when a file outside `src/airspace/` names `bookings.airspace` or `airspaces.all` (the wiring in
    `app/sot-collections.js` excepted), or when a fact, relation or store has a state `HOT` or `COLD`. Prove it once with a planted line. The client's half starts in Task 7.
- [ ] **Step 2:** FAIL. **Step 3:** Implement and delete. `split-board.js` drops the Board's `airspaces`; `stores.js` loses the store, its sync entry and its persisted shape. `AIRSPACE_SERVICE_TOKEN` and
  `CRCSYNC_SOURCEDCS_WEB_PUBLIC_URL` leave crc-sync's service in compose; the website's own lines go on the SOT's branch.
- [ ] **Step 4:** `npm run wire:record`, then the whole crc-sync suite once (this task touches its composition): PASS.
- [ ] **Step 5:** Commit `feat(crc-sync): airspace rows for each controller; the old airspace store goes`.

# Part B: the client

### Task 7: Store, map and layer menu; the old panel and editor go

**Files:** Create `panels/airspace/{airspace-store,airspace-messages,airspace-ws}.js`, `airspace-shapes.js`, `tests/{airspace-store,airspace-ws}.test.mjs`; rewrite `airspace-layer.js`, `airspace-layer-menu.js` and their
tests; modify `main.js`, `app.js`, `dock.js`, `index.html`, `drawing-highlight.js`, `settings.js`, `panels/efsp/{efsp-ws,efsp-state,efsp-change-bus,sync-cursor}.js`; delete `panels/efsp/airspace-*.js`,
`panels/efsp/jurisdiction-{section,geometry}.js`, `airspace-draw.js`, their css and tests, and the e2e specs `airspace-*`, `jurisdiction`.

**Interfaces, produces:** `airspace-store.js` (leaf): `applyAirspaces(frame)`, `clearAirspaces()`, `airspaceState()`, `airspaceAreas()`, `airspaceRows()`, `areaNamed(code) → AreaView|null`, `areaWords(id) → string[]`;
`airspace-ws.js`: `sendAirspaceChange(change) → Promise<{ ok, refusal? }>`, `airspaceRefusal(refusal) → string` (at most 60 characters: `5000–15000 booked 1945–2045 UZI31`). Change-bus topic `airspace`.

- [ ] **Step 1: Failing tests:** a delta replaces rows and words and keeps the areas; a lost connection clears nothing and answers open changes `CONNECTION_LOST`.
  Map features from `AreaView` and `RowView`: hot solid, label `MOAE` and `5000–15000 until 1930`; two hot blocks, two label lines; cold dashed with `from 1945`, or only its limits without a booking; P-7 solid;
  LTAG-CZ, A-211 and IR-107 thin with limits; a circle with a `cut`; an area with `geometry: null` is in the panel and not on the map. Menu: kinds gain ATCAA, ALERT, CFA, NSA; its states are HOT and COLD; a stored menu with
  the four old states is read as both on; per-area switches stay.
- [ ] **Step 2:** FAIL. **Step 3:** Implement and delete; extend the guard of Task 6 to the client.
- [ ] **Step 4:** `cd crc-desktop && nice -n 19 node --test tests/airspace-*.test.mjs tests/module-graph.test.mjs tests/no-window-globals.test.mjs tests/html-sinks.test.mjs` and crc-sync's guard: PASS.
- [ ] **Step 5:** Commit `feat(crc-desktop): the map draws airspace from the server's rows; the old panel and editor go`.

### Task 8: The RANGES Facility goes

**Files:** Delete `src/efsp/facility-ranges.js`; modify crc-sync `src/efsp/{index,facility-topology,position-stores,us-special-codes}.js`, `src/efsp/authority/roles.js`, `src/facility/schema.js`, and crc-desktop
`panels/efsp/{roles,facility-topology,acting-as-model,frequency-state}.js`, with the tests and fixtures that name it.

- [ ] **Step 1: Failing test:** the snapshot's Facility list holds only the facility files' Facilities and no Position has the role `RANGE`; add both names to the guard. **Step 2:** FAIL. **Step 3:** Remove it.
- [ ] **Step 4:** Both apps' `*facility*`, `*position*`, `*roles*`, `*frequency*`, `*acting*` tests: PASS. **Step 5:** Commit `refactor: the RANGES facility goes (H293)`.

### Task 9: The AIRSPACE panel

**Files:** Create `panels/airspace/{row-view,field-edit,book-area,airspace-panel}.js`, `css/airspace.css`, `tests/airspace-field-edit.test.mjs`; modify `dock.js`, `index.html`.

**Interfaces, produces:** `initAirspacePanel(host)`; `field-edit.js` (pure part) `editOf(row, field, text) → change | null` (null: unchanged, nothing sent).

- [ ] **Step 1: Failing tests:** each field of a row gives the right `change`; unchanged or empty text sends nothing, but an empty callsign removes it; a delta during an edit keeps text, caret and field, and closes the edit only
  when its row is gone; a refusal shows under the row and keeps the typed text.
- [ ] **Step 2:** FAIL. **Step 3:** Build it as the mockup: click a field and type, Enter commits, Esc and an outside click cancel; HOT/COLD is one click; `+` lists the areas with `bookable && mayChange`, then block and end. Rows without
  `mayChange` have no fields. `OLD` in the head when the SOT is away, `NO AIRSPACE DATA` when there is none. Waiting callsigns dim, inside bright.
- [ ] **Step 4:** PASS, then look at it at 380 and 900 px in a browser, the store fed by hand through `window.crc` (no SOT needed). **Step 5:** Commit `feat(crc-desktop): the airspace panel`.

### Task 10: Command line, suggestions and the strip's menu

**Files:** Modify `panels/flight/{command-line-model,line-runner,suggestions,strip-menu,word-notes}.js`, crc-sync `src/flight/suggest/candidates.js`; tests `flight-command-line*.test.mjs`, crc-sync `flight-suggest*.test.mjs`.

**Interfaces:** Consumes `areaNamed`, `areaWords`, `sendAirspaceChange` (Task 7). Produces `readLine` answers `{ kind: 'area', text }`.

- [ ] **Step 1: Failing tests:** `MOAE HOT` with and without a selected strip is `area`; `MOAE` alone is `none` and offers `MOAE HOT`; a runway goes before an area and an area before a callsign; `ENT MOAE` stays an entry on the strip;
  `MOA` offers the words of `MOAE`, `MOAN`, `MOAW` that this session may use; a `CHOOSE` shows its candidates as chips, and picking one sends that line; a refusal stays in the line with the typed text. Server: `ENT MOAE` is offered for a hot
  block and not for a cold one; `X ENT MOAE` only with a permission; `ENT LTAN-B` for a VFR flight only; `ENT ` open otherwise. The menu holds exactly the closed words whose `fact` is `airspaceEntry`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS with `flight-client-no-rules`. **Step 5:** Commit `feat(crc-desktop): area words on the command line, ENT in the strip menu`.

# Part C: together

### Task 11: With the real SOT

Starts when the SOT session says branch `ssot-p05-airspace` is built. Until then no Playwright run: the harness's SOT has no airspace, so no jurisdiction.

**Files:** Create `e2e/helpers/airspaces.js`, `e2e/airspace-walk.spec.js`; modify `e2e/helpers/{sot,sync-supervisor,harness-env}.js`, `e2e/tools/try-out/{start,traffic}.js`.

- [ ] **Step 1:** Ask the human for the merge of `ssot-p05-airspace` into `sm-s3`, merge, and run the sot, sot-client, crc-sync and crc-desktop suites. Run Tasks 2 and 5's tests once against the SOT's PGlite harness instead of the fake; a difference is a fault of the fake.
- [ ] **Step 2:** The supervisor puts one area of each kind into the SOT. The walk, keyboard first, two controllers (OPS, AP): (a) OPS types `MOAE HOT 090B180`, AP sees the row and the solid outline; (b) AP `ENT MOAE 120`, the callsign turns bright
  inside; (c) a booking with a callsign goes hot by itself and gives the permission; `X ENT`, reload: still gone; (d) a clash names the other booking; (e) `MOAE COLD`: the permission is gone; (f) `ENT B` for a VFR flight, in and out again;
  (g) the SOT stops: `OLD`, a change is refused, a booked time still runs.
- [ ] **Step 3:** The try-out starts with the same areas, two bookings and a flight that flies into MOAE. **Step 4:** `npx playwright test airspace- strips-`: PASS. Commit.

### Task 12: Documents, full check, the human's try-out

**Files:** Write `docs/adr/0183-one-airspace-system.md` (replaces 0098 and 0144, amends 0177; 0182 is the SOT's); update `docs/{strip-commands,efsp-usage-guide,glossary,efsp-briefing}.md`, `infra/RUNBOOK.md`, `CLAUDE.md`, `DES-AIRSPACE.md`; delete `AIRSPACE-mockup.html`.

- [ ] **Step 1:** Documents. **Step 2:** `nice -n 19 npm test` in crc-sync, crc-desktop, sot and sot-client; `npm run freeze`; `npm run e2e:sharded` with 2 lanes: all pass.
- [ ] **Step 3:** One review of the whole change in this session against the spec, and fix what it finds.
- [ ] **Step 4:** The human's gate: `npm run try-out`, one area of each kind. Not done before they say so.
- [ ] **Step 5:** Note in `STATE-MODEL-S4-HANDOFF.md` what is next: the openAIP import, then all alerts.

---

## Not in this plan

Alerts of any kind; the openAIP import; the SOT, the website and the import of production's areas (the SOT session's plan); cancelling a booking from CRC (the website does it); moving carrier airspace (with the carrier); release and merge to `main`.

## Calls I made, for the human to check

1. `MOAE HOT` takes the next booking only when it starts within **2 hours**; a later one stays, and the area gets a new one-hour block. The design had no limit.
2. The panel lists coming bookings of the next **12 hours**, because its times carry no date.
3. `X ROS` is new. `CLC` was the only word that took back "remain outside" for Class C and D, and it goes.
4. With two blocks hot, OPS may type the exact block (`ENT MOAE 160B250`) to say which; it assigns no altitude.
5. A flight booked in two blocks of one area gets the second permission when the first ends.
6. `COLD` takes a block too (`MOAE COLD 050B150`), so two hot blocks can be told apart.
