# Carrier backend 3: what DCS shows

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline). Steps use checkbox syntax.

**Goal:** crc-sync measures the carrier, her escorts and the jets at her from DCS, and tells the flight store the world inputs that
steps 1 and 2 already accept.

**Architecture:** Pure measuring in `src/ship/measured/` (ship coordinates, the carrier's machine C, escorts S and formation F, one jet's
machine, the inputs that follow, the minima). One impure part, `src/flight-runtime/ships/measure.js`, reads the track store once a second,
keeps the memories and answers the late-bound lookups (`shipMotion`, `shipPosition`, `coastNm`). The inputs go through
`world-feed/world-send.js` like every other world event.

**Spec:** `docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md` §5, 7, 9; state page `2026-12-26-carrier-state-machines/machines.py`
(C1-C7, S1-S5, F3, A1-A5, A8, A10).

## Measured (2026-12-27, read only, one player far away)

- With crc-sync's own options DCS sends each moving unit once a second. Positions are enough; DCS's takeoff and landing events are not read.
- A jet at rest on deck stands 22.0 m above the sea (S-3B, and 72-74 ft in the landing test). A trap: 84 kt, then 5 kt within about a second.
- Wind at 20 m is 1.157 times the mission's ground wind, on two days (5.4 of 4.67 kt; 15.5 of 13.4 kt), same direction.
- The landing strip's "start point" in DCS's deck file is its middle: 240 m on from -45 m would end past the bow.
- The mission's escorts are in the carrier's own DCS group.

## Does this duplicate an existing system?

| New | Compared with | Result |
|---|---|---|
| `measured/frame.js` ship coordinates | `ship/plane.js`, `track-geometry.js` (runway ends) | uses `planeAt`; a runway end stands still, a deck moves and turns, so `finalNm` cannot serve |
| `measured/motion.js` | `ship/wind-course.js` | uses `deckWind`, `isWindRight` |
| `measured/jet.js` | `surveillance/airborne.js`, `track-view.js` | separate: those know airfields only, and answer airborne or not. The flight's `surface` stays theirs |
| wind at deck height | `src/wind.js` `windAt` | extends its answer by the measured share; no second interpolation |
| `ships/measure.js` | `world-feed/ticker.js` | own ticker before it, same `createWorldSend` |
| coast | `ship/sea.js` | reused, made again when the terrain grid changes |
| alert rules | `low-altitude-kind.js`, `conflict.js` | extended by one question each; no second alert |
| weather at the ship | `sim/field-observations.js` | extended with `at(place)`; `observeField` reused |

## Global constraints

- `src/ship/measured/` is pure. No Position id, role string or ship id in `src/`. Files under 300 lines. Any number of ships and jets.
- No first match: two DCS ships of the ship's type measure as none, said once in the log.
- Unknown is null, never a guess. A lost DCS link is not a sunk ship or a gone jet.
- Helicopters are never a ship aircraft (the rescue helicopter). Only aircraft of the ship's own coalition are.
- DCS server: read only.

## Review focus

1. The DCS link drops for 20 s with a window open: nothing is LOST or GONE, nothing closes. (Task 3, 5)
2. crc-sync restarts during a recovery: she is STEADY at once, and jets in the air stay so. (Task 2, 5)
3. A jet flies over at 800 ft for the break: no pass, no recovery. (Task 4)
4. A controller drops a jet that stands on deck: it is not made again until it has flown. (Task 5)
5. The rescue helicopter hovers beside her, and a tanker stands on catapult 3. (Task 4, 5)

---

### Task 1: The ship in DCS and her deck, as data

**Files:** `src/facility/schema-ships.js`, `src/facility/directory-ships.js`, fixture `efsp-facility-carrier.json`, create `src/ship/measured/frame.js`; tests `facility-ships.test.mjs`, new `ship-measured-frame.test.mjs`.

**Produces:** facility `ships.<ID>.dcsType: "CVN_72"` (required) and `deck.shape: { restM, bowM, sternM, halfWidthM, landingArea: { aheadM, rightM, lengthM, widthM } }`
(required; metres in ship coordinates, the landing area's by its middle; its angle stays `landingAreaDeg`). `directory.dcsTypeOf(ship)`.
`frameOf(ship: { lat, lon, headingDeg, courseDeg, kt }, deck) -> { placeOf(jet) }`; `placeOf` answers
`{ aheadM, rightM, alongM, acrossM, behindNm, rangeNm, altM, relKt, kt, climbMs, offDeg, isInHull, isInLandingArea, isAtDeck }`
(`alongM` from the strip's middle, `behindNm` out on the final, `offDeg` course against the landing direction 0-180).

- [ ] Failing tests: rows for a missing `dcsType`, a missing and an upside-down shape; the S-3B at 38 m aft, 20 m left lies in the landing area; heading 90 turns the axes; a jet 2 NM out on the final has `behindNm` 2, `acrossM` 0.
- [ ] Implement, run, commit.

### Task 2: The carrier's machine

**Files:** create `src/ship/measured/motion.js`, `src/ship/measured/deck-air.js`; `src/ship/tuning.js`; test `ship-measured-motion.test.mjs`.

**Produces:** `stepMotion(was|null, { at, courseDeg, kt, wind, deckDeg, minWindKt, wasSteady }) -> { state, since, isWindAlarm, over, … }`, `state` null in the first 10 s;
`deckAir(weather) -> { fromDeg, kt, gustKt }|null`.
TURNING: over 2 degrees in 10 s; straight again: under 1 degree in 20 s. Straight with the right wind is STEADYING, 5 min of it STEADY; out of the limits STEADYING with the alarm, STEADY again at once.
`wasSteady` (a window runs at the first measurement) skips the 5 min. Unknown wind never makes STEADY and never ends it.

- [ ] Failing tests for C1-C6, unknown wind, `wasSteady`, 359/001 degrees; implement; commit.

### Task 3: Who is there, and who is lost

**Files:** create `src/ship/measured/presence.js`, `src/ship/measured/formation.js`; tests `ship-measured-presence.test.mjs`, `ship-measured-formation.test.mjs`.

**Produces:** `createPresence()` with `note({ clears, ids, at })`, `isMissing(id)` (true only when the picture is live, has refilled, and the unit has been away 30 s), `wasSeen(id)`;
`stepEscort(was, offNm|null, isLost)` -> `IN_STATION|MOVING|LOST|null` (in at 0.15 NM, out at 0.3), `formationOf(states)` -> `FORMED|CHANGING|null`.
Stations are given by step 4b; until then an escort's state is null and only her place is measured. WAITING is 4b's.

- [ ] Failing tests, among them the link that drops; implement; commit.

### Task 4: One jet's machine

**Files:** create `src/ship/measured/jet.js`; test `ship-measured-jet.test.mjs`.

**Produces:** `stepJet(was|null, place, at) -> { phase: 'DECK'|'AIR'|'PATTERN'|'FINAL', hasLeftDeck, leftAt, hasLanded, passed: { touched }|null, … }`.
DECK: in the hull, at deck height, under 40 kt against her, 2 s. AIR from DECK: outside the hull, over 80 kt. FINAL: 10 NM to 0 behind, inside the 5 degree wedge (at least 0.15 NM), course within 20 degrees, descending, 3 s.
PATTERN: under 750 ft, inside 3 NM, opposite course, left of her, 3 s. Pass: from FINAL or PATTERN past the strip still flying, `touched` when it was within 2 m of rest height over the strip; or 5 s climbing or turned away from a final inside 3 NM.

- [ ] Failing tests: launch, trap, bolter, wave-off over the deck, wave-off before it, break at 800 ft, downwind, a departure climbing out, taxi at 20 kt; implement; commit.

### Task 5: The inputs, and the runtime

**Files:** create `src/ship/measured/inputs.js`, `src/flight-runtime/ships/{measure,coast,index}.js`; modify `flight-runtime/index.js`, `world-feed/world-send.js`, `app.js`; tests `ship-measured-inputs.test.mjs`, `ship-measure.test.mjs`, `ship-area-app.test.mjs`.

**Produces:** `jetInputs(world, ship, unit, jet, type)`, `goneInputs(world, isMissing)`, `areaInputs(world, ship, isAreaEmpty)`;
`createShips(deps) -> { tick, motionOf, positionOf, coastNmAt, escortsOf, formationOf, jetAt(trackId) }`; ticker `ships`, before `flight-recheck`.
Order for one jet: make the record (on deck, or on final), `seen`, `off`, `passed`, `ABOARD`. A record is made with the side number the unit had last.

- [ ] Failing tests on the real store: jet appears, launches, comes back, bolters, traps, taxies clear, leaves; the five review lines; two ships of one type; implement; run every `ship-*` and `flight-*` test; commit.

### Task 6: Alerts near her

**Files:** create `src/ship/measured/minima.js`; modify `alerts/low-altitude-kind.js`, `alerts/conflict.js`, `alerts/index.js`, `app/monitors.js`; tests `ship-measured-minima.test.mjs`, `low-altitude-kind.test.mjs`, `alerts-conflict.test.mjs`.

**Produces:** `minimaOf(a, b) -> { lateralNm, verticalFt }|'NONE'|null` (null: the usual ones): 3 NM, 2 when both are on approach inside 12, 1.5 when both are on final inside 5; 1,000 ft, 800 when both are inside 12 (CV NATOPS 4.3); none when one is in her pattern and both are inside 5.
LA is off on her final, in her pattern, within 2 NM of her and for 3 min after a launch.

- [ ] Failing tests; implement; commit.

### Task 7: Her weather

**Files:** `sim/field-observations.js`, `app/atis-wiring.js`, `flight-runtime/ships/index.js`; test `field-observations.test.mjs`.

**Produces:** `observations.at({ lat, lon, elevM }) -> Observation|null`; `ships.observationOf(ship)`.

- [ ] Failing test; implement; commit.

### Task 8: Papers and the end

ADR 0223, handoff, state page where a ruling changed it, CLAUDE.md line, ADR 0177's facility format. Then a read-only run of the new code against the live server, both whole suites, one fresh review, one fix pass.
