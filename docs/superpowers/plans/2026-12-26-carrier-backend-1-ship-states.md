# Carrier backend 1: the ship's own states. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (the human wants no subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** crc-sync knows a ship as a place with an air plan, a landing area, four catapults, a Case and a Delta, with every rule between them, stored, undoable and sent to her controllers.

**Architecture:** A ship is a place of the flight world, as an airfield is; a catapult is a place of its own, as a runway end is. Their states are place facts of the one engine (`src/flight/`), the rules between them rows of the one effects table, time comes from the one 1 Hz world feed, and a controller changes them by typed words through `flight-entry`. What the ship really does in DCS is a lookup that answers null until backend 3.

**Tech Stack:** Node, CommonJS, `node --test`; no new dependency.

**Spec:** `docs/superpowers/specs/2026-12-26-carrier-state-machines/` (machines W, D, Y, K, L; letters below are its rows) and `docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md` (§5, §8a, §9).

## Global Constraints

- `src/flight/**` stays pure: no `fs`, `Date`, timers, `process` (`tests/flight-purity.test.mjs`). Every time is mission time in ms (`ctx.now`).
- No Position id, role string or Facility id quoted in `src/` (`tests/no-position-ids.test.mjs`): rules name `ROLES.X`.
- No default ship and no first match: with two ships every rule must answer for the one named. The deck (number of catapults, which are clear of the landing area) is data in the facility file, never a number in code.
- A new refusal code goes into `src/flight/refusal.js`, `tests/flight-kit.test.mjs` and crc-desktop's `panels/flight/refusal-words.js` in the same commit.
- Files under 300 lines, one job each. Every transition has its cite (CV NATOPS paragraph or `local`).
- Nothing from NAVAIR 00-80T-120.
- **No ship's facility file is shipped in this plan.** The only one is a test fixture, so no installed CRC sees anything new and the wire protocol number stays. It is bumped when the file ships.
- Tests: `nice -n 19`, only the files a task names; both whole suites once, in the last task.

## Does this duplicate an existing or new system?

Searched in the code (`origin/main` and `origin/arrivals-path`) on 2026-12-26.

| New piece | Nearest existing | Decision |
|---|---|---|
| Ship, catapult | `PLACE_KINDS` has `ship`, never made; `runwayEnd` places | the same place records; `catapult` is one more kind |
| Landing area, catapult states | `runwayStatus` (OPEN, CLOSED, SUSPENDED_…) | separate facts: a runway has no "ready", and its CLOSED means works |
| Air plan windows | `bookings.airspace` in the SOT | separate: a booking is real time, made on the website and never waits; a window is mission time, opens only when the ship is steady and moves the others |
| Who may write | rule `fieldRole` (`writer-rules.js`) | one sibling, `shipRole`, on the same helper |
| Time | `world-feed/ticker.js`, `clock-events.js` | reused; one more source of world inputs |
| Entry, undo, history, saving | `flight-entry`, `engine/undo.js`, the flight store | reused unchanged |
| Rules between facts | `flight/effects/` | reused; one more file of rows |

New pieces compared with each other: the window's own state (OPEN) and a catapult's (LAUNCHING) are not the same thing twice. The window says when, the ship's side; the catapult and the landing area say yes or no, the Air Boss's. LATE is worked out (start passed, not OPEN) and never stored.

## File Structure

| File (`crc-sync/`) | Job |
|---|---|
| `src/facility/schema-ships.js` | checks a facility file's `ships` |
| `src/facility/directory-ships.js` | answers questions about ships; spread into `directory.js` |
| `src/flight/ship/limits.js` | the numbers |
| `src/flight/ship/windows.js` | pure window arithmetic: place, move, push back |
| `src/flight/ship/reads.js` | reads of the world: `openWindow`, `deckIsOpen`, `holdsShip` |
| `src/flight/ship/due.js` | what time and the ship's motion cause: world inputs |
| `src/flight/facts/place/{air-plan,landing-area,catapult,flying-case,delta}.js` | one fact each |
| `src/flight/effects/rows-ship.js` | rules between them |
| `src/flight/grammar/{air-plan,landing-area,catapult,flying-case,delta}.js` | the typed words |
| `tests/fixtures/facility-s2/efsp-facility-carrier.json` | the test ship |
| `tests/helpers/ship-kit.mjs` | world, lookups and store with the test ship |

## Review Focus

1. A restart in the middle of a launch: windows, catapults and landing area come back as they were, and nothing closes because the ship's motion is not known yet. (Task 8)
2. A window that opens late: it keeps its full length and pushes the next ones back, never overlaps. (Task 7)
3. Two ships in the files: a catapult of one never reads the other's window or landing area; PRIFLY of one cannot write the other. (Tasks 3 and 6)
4. The mission clock jumps forward by hours, or a new mission loads: a window whose time is wholly over never opens; a new mission starts with an empty air plan and everything closed. (Tasks 7 and 8)
5. PRIFLY undoes READY after the system has already closed the landing area: refused, UNDO_SUPERSEDED, nothing opens. (Task 8)

---

### Task 1: A current base

**Files:** none of ours.

- [ ] **Step 1:** `git fetch origin && git merge origin/main` on `carrier-facsfac` (checked 2026-12-26: no conflict). `arrivals-path` is not needed before backend 4; do not merge it.
- [ ] **Step 2:** `cd crc-sync && npm ci`, then `(cd ../sot-client && npm ci)` if its tests are missing modules.
- [ ] **Step 3:** Run `nice -n 19 node --test tests/flight-*.test.mjs tests/facility-*.test.mjs`. Expected: all pass. A failure here is reported before anything is built.
- [ ] **Step 4:** Commit the merge and push.

### Task 2: A facility file may name ships

**Files:** Create `src/facility/schema-ships.js`, `src/facility/directory-ships.js`, `tests/fixtures/facility-s2/efsp-facility-carrier.json`, `tests/facility-ships.test.mjs`. Modify `src/facility/{roles,schema,checks,directory}.js`.

**Interfaces (produces):**
- `ROLES.CV_BRIDGE`, `ROLES.CV_HANDLER`, `ROLES.CV_STRIKE`
- optional file key `ships`: `{ "<SHIP>": { positions: [pos], deck: { landingAreaDeg: 9, catapults: { "1": { clearOfLandingArea: true }, … } } } }`. Ship id `/^[A-Z][A-Z0-9]*$/`; `catapults` may be `{}` (a ship without any). Elevators and the DCS unit name come with backend 3 and 6.
- `checkShips(config) -> string|null`
- directory: `shipIds()`, `shipsOfFacility(facilityId)`, `shipsOf(pos)`, `deckOf(ship) -> deck|null` (a copy), `catapultsOf(ship) -> ["CVN72/CAT1", …]` in number order, `shipOf(placeId) -> ship|null` (the ship's own id, or her catapult's)

The fixture: Facility `CARRIER`, ship `CVN72`, `fields: {}`, Positions `CV_BRIDGE CV_PRIFLY CV_HANDLER CV_DEP CV_STRIKE CV_MARSHAL CV_APP_A CV_APP_B` with their roles, catapults 1 and 2 clear, 3 and 4 not.

- [ ] **Step 1: Write the failing test**

```js
test('a file names a ship and the directory answers for her', () => {
  const d = directoryOf(['incirlik', 'carrier']);
  assert.deepEqual(d.shipIds(), ['CVN72']);
  assert.deepEqual(d.shipsOf('CV_PRIFLY'), ['CVN72']);
  assert.deepEqual(d.shipsOf('LC'), []);
  assert.deepEqual(d.catapultsOf('CVN72'), ['CVN72/CAT1', 'CVN72/CAT2', 'CVN72/CAT3', 'CVN72/CAT4']);
  assert.equal(d.shipOf('CVN72/CAT3'), 'CVN72');
  assert.equal(d.shipOf('CVN72/CAT9'), null);
  assert.equal(d.deckOf('CVN71'), null);
});
test('bad ships are named', () => {
  const bad = (change) => { const c = structuredClone(CARRIER); change(c.ships.CVN72, c); return validateFacility(c); };
  assert.match(bad(s => { s.positions = ['LC']; }), /^ships\.CVN72\.positions: names unknown Position LC/);
  assert.match(bad(s => { s.deck.catapults['1'] = {}; }), /^ships\.CVN72\.deck\.catapults\.1\.clearOfLandingArea: must be true or false/);
  assert.match(bad(s => { s.deck.landingAreaDeg = 95; }), /^ships\.CVN72\.deck\.landingAreaDeg: /);
  assert.match(bad((s, c) => { c.ships['cvn 72'] = s; }), /^ships: "cvn 72" is not a ship id/);
});
test('one ship, one file', () => assert.match(checkAcross([file('a', CARRIER), file('b', OTHER_WITH_CVN72)]).reason, /ship CVN72 is in both/));
```

- [ ] **Step 2:** Run `node --test tests/facility-ships.test.mjs`. Expected: FAIL (`unknown key` / `shipIds is not a function`).
- [ ] **Step 3:** Implement. `ships` is optional in `schema.js`; `landingAreaDeg` is 0 to under 45. A ship id must not be a field id of any file (checked in `checks.js` with `unique`).
- [ ] **Step 4:** Run it with `tests/facility-*.test.mjs tests/no-position-ids.test.mjs tests/no-default-facility.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(crc-sync): a facility file may name ships`.

### Task 3: The ship and her catapults are places, written by her own Positions

**Files:** Modify `src/flight/{record-shape,fact-kit,writer-rules}.js`, `src/flight-runtime/store/places.js`, `src/flight-runtime/lookups.js`, `src/flight-runtime/wire/session-view.js`, `tests/helpers/flight-lookups.mjs`. Create `tests/helpers/ship-kit.mjs`, `tests/ship-places.test.mjs`.

**Interfaces:**
- Consumes: Task 2's directory.
- Produces: place kind `catapult`, its `values` `{ ship }`; writer rule `{ by: 'shipRole', role }`; lookups `shipOf(placeId)`, `shipsOf(pos)`, `deckOf(ship)`, `catapultsOf(ship)`, and `shipMotion(ship) -> null | { state }` with state `ON_THE_WAY TURNING STEADYING STEADY LOST` (dep `shipMotionOf`, default `() => null`, as `procedureOf` has it).
- `shipKit({ ships = ['CVN72'], motion = 'STEADY', now }) -> { world, ctx, setMotion(state|null), as(role, subjectId, fact, kind, args), world_(subjectId, fact, kind, args) }`, both last ones through the engine's `apply`, keeping the new world and answering `{ item } | { refusal }`.

- [ ] **Step 1: Write the failing test** (a throwaway fact with `writers: { set: { by: 'shipRole', role: ROLES.CV_PRIFLY } }`, as `tests/flight-authority.test.mjs` makes them)

```js
test('one place for the ship, one for each catapult', () => {
  const ids = placeSpecs(directoryOf(['carrier'])).map(s => [s.id, s.placeKind]);
  assert.deepEqual(ids, [['CVN72', 'ship'], ['CVN72/CAT1', 'catapult'], ['CVN72/CAT2', 'catapult'], ['CVN72/CAT3', 'catapult'], ['CVN72/CAT4', 'catapult']]);
});
test('shipRole: her PRIFLY, not another ship\'s and not another role', () => {
  assert.equal(evaluateRule(RULE, q({ hat: 'CV_PRIFLY', place: 'CVN72/CAT1' })), null);
  assert.equal(evaluateRule(RULE, q({ hat: 'CV_BRIDGE', place: 'CVN72/CAT1' })).refusal, 'NOT_WRITER');
  assert.equal(evaluateRule(RULE, q({ hat: 'PRIFLY_71', place: 'CVN72/CAT1' })).refusal, 'NOT_WRITER');
  assert.equal(evaluateRule(RULE, q({ hat: 'CV_PRIFLY', place: 'LTAG/05' })).refusal, 'NOT_WRITER');
});
test('her Positions are sent her places, Incirlik\'s are not', () => {
  assert.deepEqual([...viewOf(['CV_DEP']).places.keys()], ['CVN72', 'CVN72/CAT1', 'CVN72/CAT2', 'CVN72/CAT3', 'CVN72/CAT4']);
  assert.ok(![...viewOf(['LC']).places.keys()].some(id => id.startsWith('CVN72')));
});
test('a stored ship no file names stops start-up', () => assert.match(mergePlaces({ CVN71: stored }, directoryOf(['carrier'])).error, /CVN71 is not in any facility file/));
```

- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. `fieldRole` and `shipRole` share one helper `(home, positionsAtHome) -> null|refusal`; `placeSpecs` gives ship and catapult an empty `facts` list, filled by Tasks 5 and 6; `session-view.js` gets `placesOfShip` beside `placesOfField`. The head comments of `places.js` and `writer-rules.js` name the new kind and rule.
- [ ] **Step 4:** Run it with `tests/flight-authority.test.mjs tests/flight-store-persist.test.mjs tests/flight-place-facts.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(crc-sync): a ship and her catapults are places of the flight world`.

### Task 4: Window arithmetic

**Files:** Create `src/flight/ship/limits.js`, `src/flight/ship/windows.js`, `tests/ship-windows.test.mjs`.

**Interfaces (produces):**
- `LIMITS`: `gapMin 5`, `lockMin 20`, `prepareMin 20`, `lateMaxMin 60`, `minutes { min: 5, max: 120 }`, `launchMin 15`, `recoveryMin 20`, `minWindKt { min: 15, max: 30, usual: 22 }`, `deltaMin 4`, `deltaMax 60`, `keptEnded 6`
- `Window = { id: 'W<n>', kind: 'LAUNCH'|'RECOVERY'|'BOTH', event: number|null, startAt, minutes, openedAt: number|null, state }`, state `PLANNED LOCKED OPEN CLOSING DONE CANCELLED`
- `endOf(w)` = (`openedAt` or `startAt`) + minutes; `isAhead(w)` (PLANNED or LOCKED); `lands(w)` (RECOVERY or BOTH); `launches(w)` (LAUNCH or BOTH)
- `place(windows, w, now) -> Window[] | null`: puts `w` in at its start or the next free place, sorted by start; `null` when there is no room

Rules of `place`: a start before `now` becomes `now`. At least `gapMin` lie between two windows. A RECOVERY never starts before the end plus gap of a LAUNCH with the same event. OPEN, CLOSING and LOCKED windows never move: `w` goes behind them. PLANNED windows behind `w` are pushed back, one after the other; one pushed onto a LOCKED window goes behind that. `null` only when `w` itself is LOCKED or OPEN and its longer end reaches a LOCKED window.

- [ ] **Step 1: Write the failing test** (`T(14, 0)` is 14:00 in ms, `at(list)` gives `id hhmm` strings)

```js
test('a free place is taken as asked', () => assert.deepEqual(at(place([], W(1, 'LAUNCH', T(14, 0), 15), T(13, 0))), ['W1 1400']));
test('an overlap goes behind, with five minutes between', () =>
  assert.deepEqual(at(place([W(1, 'LAUNCH', T(14, 0), 15, 'LOCKED')], W(2, 'RECOVERY', T(14, 10), 20), T(13, 0))), ['W1 1400', 'W2 1420']));
test('a longer window pushes the planned ones back, one after the other', () =>
  assert.deepEqual(at(place([W(2, 'RECOVERY', T(14, 20), 20), W(3, 'LAUNCH', T(14, 45), 15)], W(1, 'LAUNCH', T(14, 0), 30), T(13, 0))), ['W1 1400', 'W2 1435', 'W3 1500']));
test('an event lands after it has launched', () =>
  assert.deepEqual(at(place([W(1, 'LAUNCH', T(15, 0), 15, 'PLANNED', 3)], W(2, 'RECOVERY', T(14, 0), 20, 'PLANNED', 3), T(13, 0))), ['W1 1500', 'W2 1520']));
test('a locked window is never pushed', () => {
  const locked = W(2, 'RECOVERY', T(14, 20), 20, 'LOCKED');
  assert.equal(place([locked], W(1, 'LAUNCH', T(14, 0), 30, 'OPEN'), T(14, 5)), null);
  assert.deepEqual(at(place([locked], W(1, 'LAUNCH', T(14, 0), 30), T(13, 0))), ['W2 1420', 'W1 1445']);
});
test('the past is now', () => assert.deepEqual(at(place([], W(1, 'LAUNCH', T(12, 0), 15), T(13, 0))), ['W1 1300']));
```

- [ ] **Step 2:** Run it. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit `feat(crc-sync): the arithmetic of a ship's launch and recovery windows`.

### Task 5: The air plan, the Case and the Delta

**Files:** Create `src/flight/facts/place/{air-plan,flying-case,delta}.js`, `tests/ship-air-plan.test.mjs`, `tests/ship-case-delta.test.mjs`. Modify `src/flight/facts/index.js`, `src/flight/options-shape.js`, `src/flight/refusal.js` and its two companions, `src/flight-runtime/store/places.js`.

**Interfaces (produces), all `placeKinds: ['ship']`:**
- `airPlan`, one state `IN_FORCE`, values `{ next: <n>, windows: Window[] }`. Each window has its state in the list: a window is made and ended at run time, a place is not. Kinds: `add { kind, startAt?, minutes?, event? }` (no `startAt`: as soon as possible), `change { window, startAt?, minutes? }`, `cancel { window }` (writer BRIDGE); `close { window }` (BRIDGE or PRIFLY); `lock`, `open`, `finish`, `done`, each `{ window }` (world).
- `flyingCase`, states `CASE_1 CASE_2 CASE_3` (the recovery's), values `{ launch: 1|2|3 }`, initial CASE_1 and 1. Kinds `recovery { case }`, `launch { case }`, writer PRIFLY.
- `delta`, states `NONE DELTA`, values `{ minutes: number|null }`. Kinds `give { minutes }` (MARSHAL or PRIFLY), `clear {}` (world).
- refusals `WINDOW_NO_ROOM`, `WINDOW_OVER`, `CASES_DO_NOT_MATCH`

| Row | Rule the test pins |
|---|---|
| W2 | `change` while LOCKED keeps the lock unless the new start is more than 20 min ahead (W4: back to PLANNED); while OPEN only `minutes`, a `startAt` is BAD_ARGS; DONE or CANCELLED is WINDOW_OVER |
| W3 | `lock` only a PLANNED window that lands |
| W5, W6 | `open` from PLANNED or LOCKED, sets `openedAt` to now and places the later ones again |
| W7 to W10 | `finish` OPEN to CLOSING; `done` from OPEN or CLOSING; `close` acts as `done` when `holdsShip` answers nobody, else as `finish` |
| W12 | `cancel` from PLANNED or LOCKED only; OPEN is BAD_TRANSITION (close it) |
| K | launch 3 with recovery 1 or 2 is CASES_DO_NOT_MATCH, whichever is set second |
| L1, L2 | odd, under 4 or over 60 is BAD_ARGS; a shorter Delta than the present one is BAD_TRANSITION; PRIFLY only while the state is CASE_1, else NOT_WRITER |

`holdsShip(world, ship) -> flightId[]` in `src/flight/ship/reads.js`: ACTIVE flights whose fact `recovery` is COMMENCED or GOING_AROUND at that ship (`values.ship`). The fact comes with backend 2; a flight without it holds nothing. The last `keptEnded` ended windows stay in the list, older ones go.

- [ ] **Step 1:** Write the tests with `factTable` (`tests/helpers/flight-kit.mjs`), one row per cell above, and:

```js
test('two windows: the second goes behind the first', () => {
  const k = shipKit({ now: T(13, 0) });
  k.as(ROLES.CV_BRIDGE, 'CVN72', 'airPlan', 'add', { kind: 'LAUNCH', startAt: T(14, 0), minutes: 15, event: 1 });
  k.as(ROLES.CV_BRIDGE, 'CVN72', 'airPlan', 'add', { kind: 'RECOVERY', startAt: T(14, 0), event: 1 });
  assert.deepEqual(windows(k), ['W1 LAUNCH 1400 15 PLANNED', 'W2 RECOVERY 1420 20 PLANNED']);
});
test('stored windows are checked: overlap, unknown state, an id not below next', () => { /* persist.check answers a reason for each of the three */ });
```

- [ ] **Step 2:** Run both. Expected: FAIL. **Step 3:** Implement; the three facts join the ship's `facts` in `placeSpecs`; their shapes in `options-shape.js` are `none` until Task 9 gives them words.
- [ ] **Step 4:** Run both with `tests/flight-kit.test.mjs tests/refusal-codes.test.mjs tests/flight-options.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(crc-sync): a ship's air plan, Case and Delta`.

### Task 6: The landing area and the catapults

**Files:** Create `src/flight/facts/place/{landing-area,catapult}.js`, `tests/ship-deck.test.mjs`. Modify as Task 5, and `src/flight/ship/reads.js`.

**Interfaces (produces):**
- `landingArea` (ship), states `CLOSED FOUL READY`, values `{ why: 'PREPARED'|'HAND'|'LANDING'|null, until: ms|null, minWindKt: 22 }`. Kinds by PRIFLY: `prepare {}`, `ready {}`, `foul { minutes }`, `minWind { kt }`; by the world: `landed {}`, `cleared {}`, `close {}`.
- `catapult` (catapult), states `SECURED LAUNCHING`, values `{}`. Kinds `launch {}`, `secure {}` by PRIFLY; `shut {}` by the world and effects.
- `openWindow(world, ship) -> Window|null` (OPEN; CLOSING does not count), `deckIsOpen(world, ship, lookups) -> boolean` (READY or any catapult LAUNCHING)
- refusals `NO_WINDOW_OPEN`, `SHIP_NOT_STEADY`, `LANDING_AREA_IN_USE`, `CATAPULTS_IN_USE`

- [ ] **Step 1: Write the failing test** (`open(kind)` is a kit with one window of that kind OPEN)

```js
const deck = (k) => [k.fact('CVN72', 'landingArea').state, ...[1, 2, 3, 4].map(n => k.fact(`CVN72/CAT${n}`, 'catapult').state[0])].join(' ');
test('a launch: all four, and no landing', () => {
  const k = open('LAUNCH');
  for (const n of [1, 2, 3, 4]) assert.ok(k.as(PRIFLY, `CVN72/CAT${n}`, 'catapult', 'launch', {}).item);
  assert.equal(deck(k), 'CLOSED L L L L');
  assert.equal(k.as(PRIFLY, 'CVN72', 'landingArea', 'ready', {}).refusal, 'BAD_TRANSITION');
});
test('both: 1 and 2 launch while the landing area is READY, 3 and 4 do not', () => {
  const k = open('BOTH');
  k.as(PRIFLY, 'CVN72', 'landingArea', 'prepare', {});
  k.as(PRIFLY, 'CVN72', 'landingArea', 'ready', {});
  assert.ok(k.as(PRIFLY, 'CVN72/CAT1', 'catapult', 'launch', {}).item);
  assert.equal(k.as(PRIFLY, 'CVN72/CAT3', 'catapult', 'launch', {}).refusal, 'LANDING_AREA_IN_USE');
});
test('a recovery launches nobody', () => assert.equal(open('RECOVERY').as(PRIFLY, 'CVN72/CAT1', 'catapult', 'launch', {}).refusal, 'NO_WINDOW_OPEN'));
for (const motion of [null, 'TURNING', 'STEADYING']) test(`nothing opens while the ship is ${motion}`, () => {
  const k = open('BOTH'); k.setMotion(motion);
  assert.equal(k.as(PRIFLY, 'CVN72/CAT1', 'catapult', 'launch', {}).refusal, 'SHIP_NOT_STEADY');
});
test('a landing makes it FOUL and clear makes it READY; a foul by hand stays', () => {
  const k = ready(); k.world_('CVN72', 'landingArea', 'landed', {}); assert.equal(deck(k), 'FOUL S S S S');
  k.world_('CVN72', 'landingArea', 'cleared', {}); assert.equal(deck(k), 'READY S S S S');
  k.as(PRIFLY, 'CVN72', 'landingArea', 'foul', { minutes: 5 });
  assert.equal(k.world_('CVN72', 'landingArea', 'cleared', {}).refusal, 'BAD_TRANSITION');
});
test('two ships: the open window of one opens nothing on the other', () => { /* shipKit({ ships: ['CVN72', 'CVN71'] }), window on CVN71: CVN72/CAT1 is NO_WINDOW_OPEN */ });
```

Further rows: `prepare` needs a window that lands, OPEN or starting within `prepareMin`; `minWind` 15 to 30 in any state, else BAD_ARGS; D3 leaves `until` null; `foul` 1 to 60 minutes, from READY.

- [ ] **Step 2:** Run it. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run it with Task 5's files. Expected: PASS.
- [ ] **Step 5:** Commit `feat(crc-sync): the landing area and each catapult have their own state`.

### Task 7: Rules between them, and time

**Files:** Create `src/flight/effects/rows-ship.js`, `src/flight/ship/due.js`, `tests/ship-rules.test.mjs`. Modify `src/flight/effects/index.js`, `src/flight-runtime/world-feed/{ticker,clock-events}.js`.

**Interfaces (produces):** `shipInputs(world, lookups, now) -> Input[]` (source `world`), sent by the world feed in `clockEvents` before `store.recheck()`, as `voidInputs` is.

| Effect row (next free ids) | Causes |
|---|---|
| landing area `prepare` | `shut` every LAUNCHING catapult that is not clear of the landing area (Y4) |
| window `done` or `close` ending DONE | landing area `close`, every LAUNCHING catapult `shut`, `delta clear` when it was a recovery (W9, D8, Y3) |

| `shipInputs`, for each ship | When |
|---|---|
| `lock` | a window that lands starts within 20 min |
| `open` | its start has come, motion STEADY, no other window OPEN or CLOSING |
| `done` without ever opening | `lateMaxMin` after its start it is still not open (Review Focus 4). An hour, so that a short window called "as soon as possible" outlives the ship's turn |
| `finish` or `done` | `endOf` passed: `finish` when `holdsShip` names somebody, else `done`; a CLOSING window with nobody left is `done` |
| landing area `close`, catapult `shut` | motion TURNING or LOST. **null closes nothing** |
| landing area `close` | it is not CLOSED and no window that lands is OPEN, CLOSING or starting within `prepareMin` (D10: its window was cancelled or moved away) |
| all windows `cancel`led | motion LOST (C7) |

- [ ] **Step 1:** Write the failing test: one whole cycle driven only by the clock.

```js
test('a cycle: launch, then recovery, with nobody clicking the windows', () => {
  const k = shipKit({ now: T(13, 30) });
  plan(k, 'LAUNCH', T(14, 0), 15, 1); plan(k, 'RECOVERY', T(14, 20), 20, 1);
  k.runTo(T(14, 0));  assert.deepEqual(states(k), ['OPEN', 'LOCKED']);
  launchAll(k);       k.runTo(T(14, 15)); assert.equal(deck(k), 'CLOSED S S S S');
  k.as(PRIFLY, 'CVN72', 'landingArea', 'prepare', {});
  k.runTo(T(14, 20)); assert.deepEqual(states(k), ['DONE', 'OPEN']);
  k.as(PRIFLY, 'CVN72', 'landingArea', 'ready', {});
  k.runTo(T(14, 40)); assert.deepEqual(states(k), ['DONE', 'DONE']); assert.equal(deck(k), 'CLOSED S S S S');
});
test('late: it keeps its length and pushes the next back', () => {
  const k = shipKit({ now: T(13, 55), motion: 'TURNING' });
  plan(k, 'LAUNCH', T(14, 0), 15); plan(k, 'LAUNCH', T(14, 20), 15);
  k.runTo(T(14, 8)); k.setMotion('STEADY'); k.runTo(T(14, 8, 1));
  assert.deepEqual(times(k), ['W1 1408 to 1423', 'W2 1428 to 1443']);
});
test('a jet on the approach keeps the window from ending', () => { /* a flight with facts.recovery COMMENCED at CVN72: CLOSING at 14:40, DONE one tick after it is gone */ });
test('motion unknown closes nothing; turning closes all', () => { /* launchAll; setMotion(null): 'CLOSED L L L L'; setMotion('TURNING'): 'CLOSED S S S S' */ });
test('a cancelled recovery closes the landing area that was prepared for it', () => { /* prepare at 14:05 for 14:20, cancel: CLOSED one tick later */ });
test('a jump of five hours opens nothing that is over', () => { /* both windows DONE with openedAt null, deck closed, no EFFECT_LOOP */ });
```

- [ ] **Step 2:** Run it. Expected: FAIL. **Step 3:** Implement; every input is legal from the state it is made for (a refused one is a bug, as with `voidInputs`). `shipKit` gets `runTo(t)`: once a second of mission time, `shipInputs` through `apply`.
- [ ] **Step 4:** Run it with `tests/flight-effects*.test.mjs tests/flight-world-feed.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(crc-sync): a ship's windows run on the mission clock`.

### Task 8: Restart, new mission, undo

**Files:** Create `tests/ship-store.test.mjs`; modify what it finds.

- [ ] **Step 1:** Write the tests on the real store (`storeKit({ directory: directoryOf(['carrier']) })`):
  - restart with an OPEN window and catapults 1 and 2 LAUNCHING, `shipMotion` null: the same after `make()` and three ticks (Review Focus 1)
  - mission reset: empty air plan, `next` 1, all closed, Case 1, no Delta (Review Focus 4)
  - PRIFLY's `ready`, then the world's `close`, then PRIFLY's undo: `UNDO_SUPERSEDED`, still CLOSED (Review Focus 5)
  - PRIFLY's `prepare` with catapult 3 LAUNCHING, then undo: catapult 3 is LAUNCHING again
  - a world file without `landingArea` for the ship: made at its initial, start-up goes on
  - the SOT is sent nothing by any ship entry
- [ ] **Step 2:** Run it, fix, run it. Expected: PASS. Then `tests/flight-store-*.test.mjs`. Expected: PASS.
- [ ] **Step 3:** Commit `test(crc-sync): a ship's states through restart, reset and undo`.

### Task 9: Words, and the whole way through the wire

**Files:** Create the five grammar files, `tests/ship-words.test.mjs`, `tests/ship-wire.test.mjs`. Modify `src/flight/grammar/index.js`, `src/flight/options-shape.js`, `src/flight/suggest/candidates.js`, `docs/strip-commands.md`.

One entry path: a panel's button sends the same words. On the ship:

| Words | Does |
|---|---|
| `WIN LAUNCH\|RECOVERY\|BOTH [hhmm] [<min>M] [E<n>]` | add; no time: as soon as possible |
| `CHG W<n> [hhmm] [<min>M]` | change |
| `CLOSE W<n>`, `X WIN W<n>` | close, cancel |
| `PREP`, `RDY`, `FOUL <min>`, `MINWIND <kt>` | landing area |
| `CASE 1\|2\|3`, `LCASE 1\|2\|3` | Case of the recovery, of the launch |
| `DELTA <min>` | Delta |
| on a catapult: `LCH`, `SEC` | launching, secured |

`hhmm` is Zulu mission time, read by `grammar/time.js` as every other time.

- [ ] **Step 1:** Write the failing tests: every line of the table to its `{ fact, kind, args }`; `RDY` on a catapult and `LCH` on a flight are UNKNOWN_TOKEN; over the wire kit, a session holding `CV_BRIDGE` and `CV_PRIFLY` plans, opens and closes a cycle and gets the deltas, `CV_DEP` gets the same places and `writable: false`, and `flight-suggest` on `CVN72/CAT3` offers `LCH` only when the engine would take it.
- [ ] **Step 2:** Run them. Expected: FAIL. **Step 3:** Implement.
- [ ] **Step 4:** Run them with `tests/flight-grammar*.test.mjs tests/strip-commands-doc.test.mjs tests/wire-protocol.test.mjs`. Expected: PASS, protocol number unchanged.
- [ ] **Step 5:** Commit `feat(crc-sync): typed words for a ship's deck and air plan`.

### Task 10: Whole suites and the record

- [ ] **Step 1:** Write the decision record `docs/adr/<next free number over all branches>-a-ship-is-a-place-with-catapults-of-her-own.md`: places instead of a ship module with its own store; catapults as places, windows as a list; why not `runwayStatus` or the SOT's bookings; what stays open for backends 2 to 7.
- [ ] **Step 2:** Add the ship to CLAUDE.md's crc-sync section (three lines) and `infra/RUNBOOK.md` "Adding or removing a Facility" (the key `ships`).
- [ ] **Step 3:** At the same time, each in its own background job: `nice -n 19 npm test` in `crc-sync` and in `crc-desktop`. Expected: all pass.
- [ ] **Step 4:** One review of the whole diff by me against the state page, row by row: W, D, Y, K, L. Commit, push.

## Rows of these machines that wait, and for what

| Row | Waits for |
|---|---|
| second click with the number of waiting jets (W8, W11, W12); Delta clears when every jet has a time (L3) | backend 2, the recovery fact |
| the landing area prepares itself after the last launch (D3, second half); jets left on deck go to the next launch (Y3, O15) | backend 2, the launch fact |
| the real motion of the ship, landings seen in DCS | backend 3 |
| route and LATE minutes worked out ahead (W1, W2) | backend 4, the planner |
| not READY with a parked jet, elevator 4 up, "a jet already on it launches first" (D4, Y4) | backend 6, the deck |
