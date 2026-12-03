# V26 piece 1: filed plans post themselves by adaptation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** crc-sync posts every IFR/part-IFR DD1801 plan as a DEPARTURE Strip at the Facility adapted for its departure
field, 45 min (real time) before its proposed time; a pilot's amendment updates it, a cancellation removes it, it is
purged 2 h after; beacon codes are drawn at random from the US-assignable discrete codes; the OPS card queue goes.

**Architecture:** the SOT gets an atomic `amend` op (same plan id) and sourcedcs-web an Amend flow, so a refile is one
change. In crc-sync a new `src/efsp/plan-post/` folder: routing (which Facility and Position takes a field), time (real
P-time and the wall/mission shift), decide (a pure function from plans + posted Strips + clocks to actions) and poster
(applies them through new BoardStore system methods in a new `board/plan-system.js`, returns board deltas). It runs on
every flight-plan answer and on a named 30 s ticker. Pickup fields (DES-V26 §4) are routed but not posted: plan 1b.

**Tech Stack:** TypeScript (SOT, Node type stripping), CommonJS crc-sync, ES-module crc-desktop renderer, Express +
static HTML in sourcedcs-web; `node --test` everywhere.

**Spec:** `docs/wip/DES-V26.md` §3 (and §8). Read it before any task. Rulings since the spec (human, 2026-12-03):
**a refile is an atomic SOT amend** (1b); **codes are minted at posting** (2a), **at random**, never a US special code;
**no ATO binding** (3b: the tactical side is redone in v4, ignore it until then).

## Global Constraints

- Post only `flightRules` `I`, `Y`, `Z`; never `V`.
- `depTime` is **real-world Zulu**; posting, the window and the purge read the **wall clock** (`WALL_CLOCK`). The Board
  shows mission time: `missionMs = realMs + (missionNow − wallNow)`. Only `src/efsp/plan-post/plan-time.js` converts,
  both ways (`toMissionMs`, `toRealMs`).
- Defaults per facility file: `planPostLeadMin` 45, `planPurgeMin` 120.
- Every field a Facility receives plans for (explicit `planFields` or the default own tower field) needs exactly one
  `"*"` file in the deployment; two files naming one field, two `"*"`, or fields with no `"*"` stop start-up. Test
  fixtures that receive plans get a `"*"` file.
- System writes: audit `actorId: 'system'`, `actingPositionId: null`, a `reason` (`PLAN_POSTED`, `PLAN_AMENDED`,
  `PLAN_CANCELLED`, `PLAN_PURGED`, `PLAN_RESHIFT`), with `before`/`after` (the traffic count reads them).
- `planRef` and a seed's mission-time `flightPlanDepartureUtc` are accepted **only on the system path**; a client
  CreateStrip carrying them is stripped of them.
- No Position id, role string or Facility id literal in `src/**` (`tests/no-position-ids.test.mjs`: it matches quoted
  role names, so routing kinds are `ROLES.X` values, never `'OPS'`); no default Facility.
- One job per file, split before ~300 lines; `board-store.js` (551 lines) gets only thin delegating methods.
- New persisted keys join `efsp/stores.js` shapes (`STRIP_SHAPE`, flight data, PERSISTED_SHAPE) with `anyOf(...)`
  sub-shapes, or start-up stops.
- Lanes run no gates; the supervisor runs `nice -n 19` the named test files.
- Wire: `cd crc-sync && npm run wire:record -- --bump` (record contents are not scanned).

## Review Focus

1. **The SOT is `NONE` or `old` for 20 min, then back with plans gone.** Expected: nothing posts or cancels from a
   missing/stale answer; purge and reshift still run (they need no SOT). Test: Task 6.
2. **crc-sync restarts mid-session.** Expected: nothing posts twice; "posted" is read from the Board (every Strip,
   DROPPED included, with a `planRef`). Test: Task 7.
3. **A controller dropped a posted Strip while its plan is still in the SOT.** Expected: it never re-posts. Test: Task 6.
4. **Mission paused 10 min after posting.** Expected: a ground-state Strip's P-time moves 10 min later; post/purge
   (wall) do not move; nothing reshifts while the clock is `WALL`. Test: Tasks 3 and 6.
5. **Code pool under load** (every plan of the catch-all minted 45 min early). Expected: a free code is always found
   while any eligible code is free; exhausted → the post is skipped and logged, and retried next tick. Test: Task 2.

---

### Task 1: SOT `amend` and the web's Amend

**Files:**
- Modify: `sot/src/domains/flight-plans/validate.ts` (a third change kind), `domain.ts` (apply it),
  `store.ts` (`updatePlan(tx, id, plan)`), `sourcedcs-web/routes/fpl1801.js` (`PUT /fpl1801/:id`),
  `sourcedcs-web/public/flightplan.html` + its script (an AMEND button on each of the pilot's own plans in
  `fpl1801PlansList`; it loads the plan into the form and submits as amend), `sourcedcs-web/public/flightplan.html:158`
  (the note under DEPARTURE TIME (Z): "Real-world UTC. Your plan goes to the controllers 45 minutes before this
  time.", the page's hint style)
- Test: `sot/tests/flight-plans-amend.test.ts`, `sourcedcs-web/test/fpl1801-amend.test.js`

**Interfaces:**
- Produces: change `{ op: 'amend', id: number, plan: <same fields as file> }` → event payload `{ op: 'amend', id }`
  (same id), `result: { id }`. The amended record keeps `id`, `submittedBy` and `submittedAt`, gets `amendedAt`.

- [ ] **Step 1: Write the failing tests.** SOT: amend of an existing id replaces its fields and keeps the id; unknown id
  → 404; amend to an `aircraftId` another plan holds → 409; event `{op:'amend', id}`. Web: `PUT /fpl1801/:id` by the
  plan's filer sends `amend`; by another non-admin user → 403 (the same owner rule as DELETE); admin allowed.
- [ ] **Step 2: Run** `cd sot && npm test -- tests/flight-plans-amend.test.ts` and `cd sourcedcs-web && nice -n 19 node --test test/fpl1801-amend.test.js` → FAIL.
- [ ] **Step 3: Implement**, then update `docs/adr/0169` with an amendment note (amend added, refile no longer needs delete + file).
- [ ] **Step 4: Run** the two tests and the existing `sot` flight-plans and `sourcedcs-web` fpl1801 tests → PASS.
- [ ] **Step 5: Commit** `feat(sot,web): amend a flight plan in one change; the real-time note (DES-V26 §3)`.

### Task 2: Random codes, never a US special code

**Files:**
- Modify: `crc-sync/src/efsp/code-allocator.js` (random pick; the exclusion set; `_cursor` replaced by a recently
  released list), its persistence in `flight-data-store.js` / `stores.js` (the snapshot's cursor key becomes
  `recentlyReleased: [{code, at}]`)
- Create: `crc-sync/src/efsp/us-special-codes.js` (the table, with its source)
- Test: `crc-sync/tests/efsp-code-allocator-random.test.mjs`; update `tests/efsp-code-allocator*.test.mjs`

**Interfaces:**
- Produces: `isAutoAssignable(code) -> boolean`; `CodeAllocator#allocate(flightDataId, { random = Math.random, now })`
  → a free assignable code or `null`; `CodeAllocator#release(code, now)`.

The excluded set (US rules, from the FAA JO 7110.66 allocation as summarised on Wikipedia "List of transponder codes",
read 2026-12-03); never auto-minted, reserved ones also never assignable by hand as today:
- every **non-discrete** code `xx00` (0100, 0200, … 7700);
- `0000`; `1200`–`1277` (VFR, gliders, DVFR, firefighting, CPME, ADIZ, SAR); `4000`; `4400`–`4477` (above FL600, law
  enforcement, weather recon); `5061`, `5062` (Potomac); `7400` (UAS lost link); `7500`–`7577` (hijack, CONR);
  `7600`–`7607` (lost comms, FAA special); `7700`–`7707` (emergency, FAA special); `7777`;
- the synthetic AI block (`config/sensor-specs.json`, 6000–6777), as today.

- [ ] **Step 1: Write the failing tests:** `isAutoAssignable` false for each excluded code and range boundary
  (`1277`, `4477`, `7577`, `7607`, `7707`, `0300`, `5061`), true for `1300`'s neighbours `1301`, `4500`'s `4501`,
  `7610`; `allocate` with a seeded `random` returns different codes for consecutive calls and never an excluded one
  over 10 000 draws; a code released < 60 min ago is not drawn while another is free; with every eligible code taken,
  `null`; an old snapshot with `cursor` loads (the key is accepted and ignored, then dropped on the next save).
- [ ] **Step 2: Run** `cd crc-sync && nice -n 19 node --test tests/efsp-code-allocator-random.test.mjs` → FAIL.
- [ ] **Step 3: Implement.** Draw uniformly from the free assignable codes not released in the last 60 min; fall back
  to recently released ones before returning `null`. Amend ADR 0081's cursor rule in a note at its end.
- [ ] **Step 4: Run** it and every `tests/efsp-code-allocator*.test.mjs`, `tests/efsp-flight-data-store*.test.mjs` →
  PASS. `npm run freeze:update` if goldens carry minted codes; check the diff is codes only; commit goldens separately.
- [ ] **Step 5: Commit** `feat(efsp): beacon codes drawn at random, never a US special code`.

### Task 2b: The controller's own code, and a new random one

Human, 2026-12-03: a controller may try their own code and is **refused when another flight holds it**, or ask for a
new random code. This replaces D23's warning for a controller-typed code only; the system paths that share a code on
purpose (ADR 0023 pop-up return leg, ADR 0099 formation split/join) keep sharing. By hand, only `RESERVED_CODES` stay
refused (a controller may still type 1200 or 4000); the Task 2 exclusions govern the random draw only.

**Files:**
- Modify: `crc-sync/src/efsp/code-allocator.js` (`validateAssignment(..., { controllerEntered: true })` returns
  `{ ok: false, reason: 'CODE_IN_USE', detail: <callsign holding it> }` for a code another flight data holds),
  `crc-sync/src/efsp/refusal-codes.js` (`CODE_IN_USE`), `crc-sync/src/efsp/board/ops/set-block.js` (the beacon path
  passes `controllerEntered`), a new op `crc-sync/src/efsp/board/ops/new-code.js` (`{ kind: 'NewCode', stripId }`:
  releases the Strip's code and draws a random one; same permission as editing the beacon block), its registration in
  the Board op table and `wire/families/`, crc-desktop `panels/efsp/bay/block-edit.js` (the commit at `:519-526`) and `panels/efsp/strip-template.js`
  (`blockInputPlaceholderFor`). **No button, no menu entry** (human: the Strip's layout stays clean): Block 5 is
  edited as today; **clearing it and pressing Enter on an IFR Strip sends `NewCode`**. While the input is empty it
  shows a grey placeholder, `NEW CODE` on an IFR Strip and `VFR` on a VFR Strip, so the controller sees what Enter
  will do before pressing it. This matches the existing VFR rule (an emptied Block 5 on a VFR Strip already means
  squawk VFR, `CancelFlightFollowing`, ADR 0146): empty means "the system decides". Escape reverts as always. A
  refusal (`CODE_IN_USE`) shows in the field as other block refusals do
- Test: `crc-sync/tests/efsp-code-own-and-new.test.mjs`, `crc-desktop/tests/efsp-new-code-empty-block.test.mjs`

- [ ] **Step 1: Write the failing tests:** typing a free code assigns it; typing a code held by another flight →
  `CODE_IN_USE` with the holder's callsign, the Strip keeps its code; typing a reserved code → `VALIDATION_ERROR` as
  today; the ADR 0023/0099 paths still share a code (their existing tests stay green); `NewCode` gives a different,
  auto-assignable code and frees the old one; `NewCode` by a Position that may not edit the beacon block → refused;
  client: emptied Block 5 + Enter on an IFR Strip sends `NewCode`, on a VFR Strip still `CancelFlightFollowing`;
  the empty input's placeholder is `NEW CODE` (IFR) or `VFR` (VFR); a typed taken code shows `CODE_IN_USE` in the field.
- [ ] **Step 2: Run** `cd crc-sync && nice -n 19 node --test tests/efsp-code-own-and-new.test.mjs` and the client test → FAIL.
- [ ] **Step 3: Implement**; note the change at the end of ADR 0081 and in the D23 references (`docs/adr/0028`, `0038`).
- [ ] **Step 4: Run** them plus `tests/efsp-code-allocator*.test.mjs` and the ADR 0023/0099 tests (`grep -l "DUPLICATE_IGNORED_WARNING" tests/`) → PASS.
- [ ] **Step 5: Commit** `feat(efsp): own code refused when taken; NEW CODE draws a random one`.

### Task 3: Facility keys, routing, plan time

**Files:**
- Create: `crc-sync/src/efsp/facility-schema-plans.js`, `crc-sync/src/efsp/plan-post/plan-routing.js`,
  `crc-sync/src/efsp/plan-post/plan-time.js`
- Modify: `crc-sync/src/efsp/facility-schema.js` (one call in `validateConfig`; doc block `:395-401`),
  `crc-sync/src/efsp/facility-files.js` (`checkAcrossFiles(loaded, derivedIds)`, which takes `[{file, config}]`),
  `crc-sync/src/efsp/facility-load.js` (`checkReplacement` runs it too), `crc-sync/config/efsp-facility-center.json`
  (`"planFields": ["*"]`), `tests/helpers/fixture-facilities.mjs` (a `"*"` in `centerFacility`; a fixture set that
  receives plans without one gets it)
- Test: `crc-sync/tests/efsp-plan-routing.test.mjs`, `crc-sync/tests/efsp-plan-time.test.mjs`

**Interfaces:**
- Produces:
  - `validatePlanKeys(candidate) -> string|null`; `checkPlanFieldsAcross(loaded) -> string|null`.
  - `createPlanRouting({ getFacilityIds, getFacilityConfig, positionsWithRole, hasRole }) -> { routeField(field) }`;
    `routeField(field) -> { facilityId, role: ROLES.OPS|ROLES.CD|ROLES.AP|ROLES.CTR, pickup: boolean, positionId,
    leadMin, purgeMin } | null`.
  - `realDepartureMs(plan) -> number|null`; `toMissionMs(realMs, wallNow, missionNow)`;
    `toRealMs(missionMs, wallNow, missionNow)`; `RESHIFT_MS = 60000`.

- [ ] **Step 1: Write the failing tests.**
  - `validatePlanKeys`: `planFields` is an array of ICAO codes (`/^[A-Z0-9]{4}$/`), ship names (any non-empty string
    up to 32 chars, DES-V26 §3.2) or `"*"`; lead/purge integers 1–1440; else a problem naming the key.
  - `checkPlanFieldsAcross`: `LTAG` explicit in an approach file and defaulted by INCIRLIK →
    `"planFields LTAG is in both <fileA> and <fileB>"`; two `"*"`; INCIRLIK's default with no `"*"` anywhere → problem;
    the shipped `config/` files → `null`.
  - `routeField`: INCIRLIK (OPS, CD, LC, `runwayStatus.airportIcao 'LTAG'`) + CENTER `["*"]`: `'LTAG'` →
    `{facilityId:'INCIRLIK', role: ROLES.OPS, pickup:false, positionId:<OPS>, leadMin:45, purgeMin:120}`; without OPS →
    `ROLES.CD`; `'OLAA'` → CENTER, `ROLES.CTR`, `pickup:true`; an approach file `planFields:['LTAH']` with AP →
    `ROLES.AP`, `pickup:true`; `'ZZZZ'` → the `"*"` Facility; `planPostLeadMin: 30` → `leadMin: 30`.
  - `realDepartureMs`: `depTime '1930'` + `otherInfo 'DOF/261203'` → `Date.UTC(2026,11,3,19,30)`; no DOF → the
    occurrence nearest the plan's `submittedAt` ±12 h (`resolveZuluHhmm(depTime, Date.parse(submittedAt))`), so it is
    fixed once and never rolls to the next day; for an amended plan, `amendedAt` instead of `submittedAt`; `'25xx'` → `null`.
  - `toMissionMs(19:30Z, wall 19:00Z, mission 06:00Z)` → 06:30Z; mission 05:50Z → 06:20Z; `toRealMs` inverts it.
- [ ] **Step 2: Run** `nice -n 19 node --test tests/efsp-plan-routing.test.mjs tests/efsp-plan-time.test.mjs` → FAIL.
- [ ] **Step 3: Implement.** Own tower field = `runwayStatus.airportIcao` when `hasRole(fac, ROLES.LC)`; own field →
  first OPS, else first CD; other field → first AP, else first CTR; none → `null`. DOF parse copied from
  `sot/src/domains/flight-plans/validate.ts:29` (no cross-service import).
- [ ] **Step 4: Run** them plus `tests/efsp-facility-config.test.mjs tests/efsp-facility-discovery.test.mjs tests/no-position-ids.test.mjs` → PASS.
- [ ] **Step 5: Commit** `feat(efsp): planFields, plan routing and plan time (DES-V26 §3.1-3.2)`.

### Task 4: Flight data, Strip fields and the Board's system methods

**Files:**
- Create: `crc-sync/src/efsp/board/plan-system.js`
- Modify: `crc-sync/src/efsp/board-store.js` (thin methods delegating to plan-system), `crc-sync/src/efsp/flight-data-store.js`
  (`planRef`; `setPlanDeparture`; a system-only seed path), `crc-sync/src/efsp/board/ops/create-strip.js` (strip
  `planRef`/`flightPlanDepartureUtc` from a client seed), `crc-sync/src/efsp/board/ops/set-block.js` (a controller's
  filed-data or P-time edit clears `planNote` and sets `planRef.pinned = true`), `crc-sync/src/efsp/stores.js`
  (shapes), `crc-sync/src/efsp/flight-plan-lookup.js` (`toPostedSeed`)
- Test: `crc-sync/tests/efsp-plan-system.test.mjs`

**Interfaces:**
- Produces:
  - flight data `planRef: { planId, aircraftId, realDepUtc, stripId, pinned }` (`pinned`: a controller changed P-time
    or filed data; no reshift, no field overwrite).
  - Strip `planNote: 'CHANGED'|'CANCELLED'|null`.
  - `toPostedSeed(plan, missionDepMs) -> seed`: `toFlightDataFiledSeed(plan)` plus `callsign: plan.aircraftId`,
    `flightSize` from `numAircraft`, `flightPlanDepartureUtc: missionDepMs`.
  - `BoardStore` system methods (each returns `{ touched: Strip[], flightData: FlightData[] }`, audits with
    `actorId 'system'`, `actingPositionId null`, `reason`, `before`/`after`):
    `postPlan({ positionId, bayId, rackId, initialState, seed, planRef })` (bypasses `canMutate`/replay cache; runs
    the CreateStrip checks except permission; mints the code),
    `amendPlan(stripId, changes: { [writablePath]: value }, planRef)`,
    `setPlanNote(stripId, note)`, `retireForPlan(stripId, reason)`, `reshiftPlan(stripId, missionMs)` (derived: a
    `PLAN_RESHIFT` system entry, no undo history).

- [ ] **Step 1: Write the failing tests:** `postPlan` creates a DEPARTURE with the callsign, a code, `planRef.stripId`
  set, an audit entry `actorId 'system'` `reason 'PLAN_POSTED'`; a client CreateStrip with `planRef` in its seed gets
  a Strip without it; `amendPlan` writes only the given paths; a controller SetBlock on route sets `pinned` and clears
  `planNote`; `retireForPlan` DROPs with `before`/`after`; snapshots with and without the new keys pass
  `checkPersistedShape`.
- [ ] **Step 2: Run** `nice -n 19 node --test tests/efsp-plan-system.test.mjs` → FAIL.
- [ ] **Step 3: Implement** in `board/plan-system.js`, modelled on `reassignPositionStrips`/`resetForMission`
  (`board-store.js:441-527`), using `this._stripOps.retire(strip, 'system', { force: true })` and `recordSystem`.
- [ ] **Step 4: Run** it plus `tests/efsp-cd-create-strip.test.mjs tests/efsp-flight-data-store*.test.mjs` → PASS.
- [ ] **Step 5: Commit** `feat(efsp): the Board's plan system methods, planRef and planNote (DES-V26 §3.3)`.

### Task 5: Decide (pure)

**Files:**
- Create: `crc-sync/src/efsp/plan-post/plan-decide.js`
- Test: `crc-sync/tests/efsp-plan-decide.test.mjs`

**Interfaces:**
- Consumes: Task 3's `routeField`, `realDepartureMs`, `toMissionMs`, `toRealMs`, `RESHIFT_MS`.
- Produces: `decidePlanActions({ answer, posted, handMade, routeField, wallNow, missionNow, clockSource }) -> Action[]`
  - `posted`: every DEPARTURE Strip **on the receiving Facility's Board** whose flight data has a `planRef` and
    `planRef.stripId === strip.id`, any state including DROPPED: `[{ stripId, state, flightDataId, planRef,
    missionDepUtc, edctUtc, lastControllerEditWall }]`.
  - `handMade`: `Set` of normalised callsigns (upper case, spaces removed) of live DEPARTURE Strips without a
    `planRef`, per Facility (`Map<facilityId, Set>`).
  - `Action`: `post {plan, route, realDepMs, missionDepMs}`, `amend {stripId, changes, planRef}`,
    `note {stripId, note}`, `cancel {stripId}`, `purge {stripId}`, `reshift {stripId, missionDepMs}`.

Ground states (where a plan still acts): `PROPOSED`, `PENDING_CLEARANCE`. "Before departure": also `CLEARED`, `READY`,
`TAXI`, `RUNWAY_QUEUE`, `LUAW`.

- [ ] **Step 1: Write the failing tests** (wall 19:00Z, mission 06:00Z, LTAG → OPS; one `test()` each):
  - `V` → none; `Y`, `Z` → post.
  - P 19:46Z → none; 19:45Z → post, `missionDepMs` 06:45Z; 18:00Z → post; 16:59Z → none.
  - `handMade` holds `VENOM11` at INCIRLIK → none; `VENOM 11` normalises the same; a hand-made VENOM11 at CENTER does
    not block an INCIRLIK post.
  - a `posted` entry with the same `planId`, any state incl. DROPPED → no post.
  - event-driven amend: `posted` PROPOSED, plan fields changed (route) → `amend` with only `{ 'filed.route': … }`;
    `pinned` and route changed → `note CHANGED`, no amend; state CLEARED/READY/TAXI → `note CHANGED`; DEPARTED or
    later → none.
  - plan gone: PROPOSED/PENDING_CLEARANCE → `cancel`; CLEARED…LUAW → `note CANCELLED`; DEPARTED or later → none.
  - answer `NONE` or `old` → no post/amend/note/cancel, but purge and reshift still decided.
  - purge: ground state and `wallNow ≥ max(realDep, toRealMs(edct)) + purgeMin` → `purge`; also deferred while
    `lastControllerEditWall` is within 5 min.
  - reshift: ground state, not `pinned`, offset moved ≥ 60 s → `reshift`; `clockSource 'WALL'` → none; DEPARTED → none.
  - an amend moving `depTime` 2 h later carries the new `realDepUtc` in `planRef` (re-arms window and purge).
  - `routeField` `pickup: true` or `null` → no post.
- [ ] **Step 2: Run** `nice -n 19 node --test tests/efsp-plan-decide.test.mjs` → FAIL.
- [ ] **Step 3: Implement.** Pure: no clock reads, no store access.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(efsp): plan-post decisions (DES-V26 §3.2-3.3)`.

### Task 6: Poster

**Files:**
- Create: `crc-sync/src/efsp/plan-post/plan-poster.js`
- Modify: `crc-sync/src/efsp/index.js` (build it; `efsp.reconcilePlans(answer)`; `_persist` after writes)
- Test: `crc-sync/tests/efsp-plan-poster.test.mjs`

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces: `createPlanPoster({ boardStoreFor: (facilityId) => BoardStore, flightDataStore, routing, clock, wallClock,
  bays: { getBay, bayImpliesState }, log }) -> { reconcile(answer) -> { messages } }`;
  `efsp.reconcilePlans(answer) -> { messages }` (board deltas as `efsp/index.js:299-307`).

- [ ] **Step 1: Write the failing tests** (efsp level, a fake follower answer, `steppedWallClock`, a mission clock
  object `{ now, source }`):
  - due plan → OPS's `ops-proposed` holds a PROPOSED DEPARTURE with the callsign and a code; no OPS → CD's
    `cd-pending-clearance`, PENDING_CLEARANCE.
  - the receiving Position's Bay for the state: the Bay whose `impliesState` equals it, its `rackIds[0]`; none → logged
    and skipped (never the fallback Bay).
  - drop by a controller → never re-posts (Review Focus 3).
  - answer `old` 20 min, plan gone, then OK → cancel only after the OK answer (Review Focus 1).
  - mission clock 10 min behind after posting → `flightPlanDepartureUtc` moved, one `PLAN_RESHIFT` entry, not one per
    tick; clock `WALL` → no reshift (Review Focus 4).
  - code pool exhausted → post skipped and logged once, retried next run (Review Focus 5).
- [ ] **Step 2: Run** `nice -n 19 node --test tests/efsp-plan-poster.test.mjs` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(efsp): the plan poster (DES-V26 §3)`.

### Task 7: Wiring

**Files:**
- Modify: `crc-sync/src/app/sot-collections.js` (`onAnswer: (k) => onFlightPlans(k)` on the flight-plans follower;
  expose `flightPlanAnswer()`), `crc-sync/src/app.js` (pass `onFlightPlans` that calls `efsp.reconcilePlans` and
  delivers through `hubLink`; pass `collections` to `buildTickers`), `crc-sync/src/app/tickers.js` (`{ name:
  'plan-post', periodMs: 30000, tick }`), `crc-sync/src/app/sim-wiring.js` (`wireSessionRolls`: reconcile right after
  the reset frames), `crc-sync/tools/soak/host-core.js` (drive `ticker['plan-post']` beside `obligations-nla`),
  `crc-sync/tests/app-boot.test.mjs` (EXPECTED gets `['plan-post', 30000]`)
- Test: `crc-sync/tests/efsp-plan-post-app.test.mjs`

- [ ] **Step 1: Write the failing tests** (app level, `fakeSot` as `tests/efsp-flight-plan-lookup-routes.test.mjs:24-31`,
  `createApp({ ..., deps: { clock } })`): a plan cued on `flight-plans.dd1801` posts and a board delta reaches a
  connected client; the ticker posts a plan that becomes due; an `amend` event updates the same `stripId`; restart on
  the same state dir → no second Strip (Review Focus 2); mission reset → a plan in its window posts again at once.
- [ ] **Step 2: Run** `nice -n 19 node --test tests/efsp-plan-post-app.test.mjs tests/app-boot.test.mjs` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them, `tests/no-require-time-config.test.mjs`, then `npm run soak:selfcheck` → PASS.
- [ ] **Step 5: Commit** `feat(crc-sync): wire plan posting (DES-V26 §3)`.

### Task 8: The card queue goes

**Files:** (survey of 2026-12-03)
- crc-sync: `config/efsp-facility-incirlik.json:101-107` (`ops-filed`), `src/efsp/bay-kinds.js`,
  `src/efsp/facility-schema-bays.js:6,9,11` (refuse `view: "filed-plans"` with a reason), `src/efsp/facility-bays.js:11,70`,
  `src/efsp/receipt-bay.js:14,24`, `src/efsp/board/placement.js:16,400`, `src/efsp/facility-schema.js:344`,
  `src/efsp/flight-plan-lookup.js` (`list()`), `src/app/http-routes.js:178-203` (`GET /api/flight-plan-list` only),
  `tools/soak/orderkey-probe.js:36,43,48`; tests `efsp-filed-plans-bay.test.mjs` (delete),
  `efsp-flight-plan-lookup.test.mjs` (list part), `efsp-flight-plan-lookup-routes.test.mjs:68,77`,
  `efsp-cd-create-strip.test.mjs:82`, `efsp-facility-config.test.mjs:82,255`, `efsp-facility-discovery.test.mjs:125,128`,
  `no-position-ids.test.mjs:169`; `tests/freeze/freeze-traces.mjs:151` (the trace moves a Strip into `ops-filed`:
  rewrite it to another OPS Bay).
- crc-desktop: `app/public/js/panels/efsp/bay/ops-cards.js` (delete), `bay-kinds.js`, `bay-view.js`, `bay-views.js`,
  `panel/tabs.js`, `panel/create-strip.js` (`createStripFromFiledPlan`), `efsp-flight-plan-lookup.js`
  (`listFiledFlightPlansClient`), `app/proxy-routes.js:22`, `public/css/efsp-panel.css:1036`; tests
  `efsp-ops-filed-bay.test.mjs` (delete), `efsp-flight-plan-lookup-client.test.mjs:102-151`,
  `server-proxy-routes.test.js:38-39`, `tests/fixtures/module-graph-exports.json`; e2e `l5-arrivals.spec.js:155`,
  `e2e/fixtures/facilities/efsp-facility-konya.json:143-147`.
- docs: `docs/efsp-usage-guide.md:14,119,217-223` (describe posting).

- [ ] **Step 1:** Test in `efsp-facility-config.test.mjs`: a file with `view: "filed-plans"` stops start-up naming the
  view as removed; a persisted Strip in a Bay that no longer exists is refused as today (check, do not change). Run → FAIL.
- [ ] **Step 2:** Remove the code and tests above.
- [ ] **Step 3: Run** both suites' touched files; `cd crc-sync && npm run freeze:update`; check the diff is the trace
  change and the removed Bay; commit goldens separately.
- [ ] **Step 4: Commit** `refactor(efsp): the OPS card queue is gone (DES-V26 §3.3)`.

### Task 9: Client mark, wire, ADR, release check

**Files:**
- Modify: `crc-desktop/app/public/js/panels/efsp/bay/strip-element.js` (the plan mark), the client
  `panels/efsp/time-chains.js` consumer that renders Block 6 (the filed real time beside P-time)
- Create: `docs/adr/0175-filed-plans-post-by-adaptation.md`
- Modify: `crc-sync/src/wire-protocol.js` + client copy (`npm run wire:record -- --bump`); `infra/RUNBOOK.md` (release
  note: delete a `state/efsp-facility-incirlik.json` that still has `ops-filed`; prod check)
- Test: `crc-desktop/tests/efsp-plan-note.test.mjs`

- [ ] **Step 1: Write the failing tests:** `planNote 'CHANGED'` → an amber "PLAN CHANGED" mark (`--efsp-attn`);
  `'CANCELLED'` → "PLAN CANCELLED"; null → nothing; a posted Strip's detail shows `FILED 1930Z REAL` beside its P-time;
  a hand-made Strip shows neither.
- [ ] **Step 2: Run** `cd crc-desktop && nice -n 19 node --test tests/efsp-plan-note.test.mjs` → FAIL.
- [ ] **Step 3: Implement**; write ADR 0175 (context, the rulings incl. amend/random codes/no ATO binding, the FAA refs
  AIM 5-1-13, JO 7210.3 ¶8-1-4); `npm run wire:record -- --bump`; RUNBOOK note.
- [ ] **Step 4: Run** the test, `crc-sync/tests/wire-protocol.test.mjs`, and before merge: R-check prod `state/`
  read-only (`ssh sdcs-prod`, list `/opt/sourcedcs` crc-sync state for `efsp-facility-*.json` and Strips in `ops-filed`).
- [ ] **Step 5: Commit** `feat(crc-desktop): plan changed/cancelled mark; ADR 0175; wire protocol`.
