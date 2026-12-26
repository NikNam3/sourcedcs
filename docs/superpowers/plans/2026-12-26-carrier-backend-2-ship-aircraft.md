# Carrier backend 2: an aircraft at the ship. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. One agent builds the whole step. Steps use checkbox (`- [ ]`) syntax for tracking. The agent runs no tests; the supervisor runs them when the step is built, so "Test" below names what must exist.

**Goal:** crc-sync keeps one record for each aircraft at a ship, from the launch list to the wires, linked to the ordinary flight record.

**Architecture:** A **ship aircraft** is a third kind of record in the flight world, beside flights and places, with two facts, `launch` and `recovery`, run by the same engine. It names its flight and reads callsign, track, controller, frequency and altitude from there. Rules between the two are rows of the one effects table. Strips and airfield rules do not change.

**Tech Stack:** Node, CommonJS, `node --test`; no new dependency.

**Spec:** `docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md` §9 ("One flight record, and one ship aircraft for each aircraft"); `docs/superpowers/specs/2026-12-26-carrier-state-machines/machines.py`, machines O, R, U, N, and RULES. Row letters below are its rows; the row's own text is binding for conditions and effects.

## Global Constraints

- Those of step 1 (`2026-12-26-carrier-backend-1-ship-states.md`): `src/flight/**` pure, mission time in ms, no quoted Position id, role or Facility id, no default ship, files under 300 lines, a cite for every transition, nothing from NAVAIR 00-80T-120, no ship's facility file shipped, wire protocol number unchanged.
- **Nothing is stored twice.** No callsign, track, controller, frequency, radar contact or altitude on a ship aircraft.
- **An aircraft at the ship is not always a jet with a hook** (helicopter later): no rule assumes one.
- What DCS shows (source `world`) is always believed, never refused for a missing permission.
- `facts/surface.js`, `facts/pattern.js`, `sections.js`, `receivers.js`, `rows-handoff.js`, `rows-surface.js` are **not edited**: `arrivals-path` changes most of them, and the squadron uses them daily.
- ADR 0220. Commit trailer as in the session's instructions; push the work branch only.

## Does this duplicate an existing or new system?

Searched in the code on 2026-12-26.

| New piece | Nearest existing | Decision |
|---|---|---|
| Ship aircraft record | flight record (one for 1 to N aircraft) | new kind (the human, option C); holds only what a flight has not |
| Ship aircraft record | place `ship` | separate: a place lives as long as the facility file, a ship aircraft one flight |
| `launch` | `surface` (PARKED, TAXIING, AIRBORNE) | separate: `launch` is the plan and the pilot's reports, `surface` where the aircraft is; TAXI is `surface.taxi`, stored there only |
| `recovery` | `pattern` | separate: passes, approach time and the hold on the ship are per aircraft; the leg stays `pattern`'s |
| Marshal altitude | `vertical` | reused, on the flight |
| Splitting two jets | relation `formation`, `effects/split-record.js` | reused; the ship aircraft's link follows |
| Ending | `engine/end.js` | reused for flights; a ship aircraft has its own small end |
| Due regard | `facts/separation.js` names DUE_REGARD, nothing answers it | new flight fact, answered there |
| Side number | nothing | on the ship aircraft |

New pieces compared with each other: `launch` and `recovery` are never both under way. A ship aircraft with `recovery` other than NONE has `launch` NONE; the one exception is the moment of AGAIN, one item.

## The records

```
ShipAircraft = { kind: 'shipAircraft', id: 'sa<n>', ship, side: string|null, type: string|null, unit: number|null,
           flightId: string|null, life: { state: 'ACTIVE'|'ENDED', reason? }, facts: { launch, recovery } }
world.shipAircraft[id]
```

| Fact | States | Values |
|---|---|---|
| `launch` | NONE, LISTED, UP_AND_READY, LAUNCHED, POPEYE, ON_TOP, KILO | `event, order, catapult, told, hold, again, offAt, radialDeg` |
| `recovery` | NONE, CHECKED_IN, ASSIGNED, ESTABLISHED, COMMENCED, GOING_AROUND, ABOARD, DIVERTED | `friendly, event, approachAt, approach ('A'\|'B'\|null), fuelLb, hookUp, again, landingsWanted, passes: { bolter, waveOff, touchAndGo }, times` |
| `dueRegard` (flight) | WITH_ATC, DUE_REGARD | `since` |
| `shipNumbers` (ship) | FOLLOWS, BY_HAND | `marshalDeg, departureDeg, divertFields` |

**The link, decided here:**

| When | What happens |
|---|---|
| a plan from the ship posts (step 5) or HANDLER lists an aircraft | a ship aircraft LISTED; `flightId` the plan's flight, or null |
| it leaves the deck and has no flight | a flight is made: callsign from the unit, else the side number; rules VFR in Case I, else IFR; held by DEPARTURE, in Case I by PRIFLY (local) |
| two ship aircraft of one flight get different approach times, or one alone is COMMENCED, ABOARD or DIVERTED | formation split; that ship aircraft's `flightId` becomes the new flight |
| a visitor checks in | a ship aircraft for its existing flight, `launch` NONE |
| ABOARD, not AGAIN | the ship aircraft ends; its flight ends when no other ACTIVE ship aircraft names it |
| ABOARD and AGAIN | the same ship aircraft: `recovery` NONE, `launch` LISTED (O17); the flight goes on |
| the flight ends for another reason | its ship aircraft in the air end with it; one still on deck stays, `flightId` null |
| handed to FACSFAC (O10) | `launch` NONE; the ship aircraft stays, so the ship knows the jet when it comes home |

## Review Focus

1. Two jets launch as one flight and come back one by one: two flights in the end, each ship aircraft on the right one, neither ended early. (Task 4)
2. A crash or a player leaving while COMMENCED: the ship is let go at once. (Task 4)
3. A restart with ship aircraft in every state, and a world file from before ship aircraft existed. (Task 1)
4. PRIFLY undoes a record after the jet has landed: refused, no jet comes back into the air. (Task 4)
5. A jet takes off from HOLD, or lands on a closed deck: recorded as DCS shows it. (Tasks 2 and 3)

## Files this step owns

New: `src/flight/ship-aircraft/{record,reads,limits,create,end}.js`, `src/flight/facts/ship-aircraft/{index,launch,recovery}.js`, `src/flight/facts/due-regard.js`, `src/flight/facts/place/ship-numbers.js`, `src/flight/effects/rows-ship-aircraft.js` (rows 41 up), `src/flight/grammar/{launch,recovery,due-regard,ship-numbers}.js`, `src/flight/suggest/ship-aircraft-words.js`, their tests, `tests/helpers/ship-aircraft-kit.mjs`, ADR 0220.
Changed: `src/flight/{record-shape,record-io,authority,writer-rules,options,options-shape,entry-input,refusal}.js`, `src/flight/engine/{world,step,apply,undo,end}.js` (`end.js`: the reason `ABOARD`, source `world`), `src/flight/ship/reads.js`, `src/flight/facts/{index,separation}.js`, `src/flight-runtime/store/{persist,persist-shapes,retention,places}.js`, `src/flight-runtime/wire/{index,session-view}.js`, `src/facility/schema.js`, crc-desktop's `word-notes.js`, `refusal-words.js`, `fact-text.js`, `docs/strip-commands.md`.
Not touched: `src/ship/`, `src/airspace/`, `src/flight-runtime/plans/`, `tools/`, `config/`.

---

### Task 1: The ship aircraft as a record

**Interfaces, produces:** `newShipAircraft({ id, ship, side, type, unit, flightId })`; `world.shipAircraft`; engine input `{ source, hat?, shipAircraft: { ship, side?, type?, unit?, flightId? } }` that makes one; change refs `{ type: 'record', subjectId }` for ship aircraft too and `{ type: 'link', subjectId }` for `{ flightId, unit, side }`; reads `shipAircraftOf(world, ship)`, `shipAircraftOfFlight(world, flightId)`, `flightOfShipAircraft(world, id)`.

- [x] **Test** `tests/ship-aircraft-record.test.mjs`: made, written, read back; an unknown ship or flight is refused; one ACTIVE ship aircraft for each DCS unit and for each ship and side number (`SHIP_AIRCRAFT_EXISTS`); undo of its making removes it; a world file without `shipAircraft` starts with none, one with an unknown key or a ship no file names stops start-up with the reason; a mission reset leaves none.
- [x] **Build** the third table. Each place that picks the registry by `kind` reads one table, `REGISTRY[record.kind]` in `record-shape.js`, instead of a second `? :`.
- [x] **Commit.**

### Task 2: Launch (O1 to O17)

**Interfaces, produces:** kinds `list, plan, hold, release, ready, down, off, popeye, onTop, kilo, handOff, comeBack, stay, again, nextLaunch`; `off, stay, again, nextLaunch` are `world`'s.

- [ ] **Test** `tests/ship-aircraft-launch.test.mjs`: one test for each row O1 to O17; `plan` refuses a catapult that is not one of the ship's, and 3 or 4 for a window of the kind BOTH (`CATAPULT_NOT_CLEAR`); `off` from LISTED and from HOLD is taken; two ships, a HANDLER writes only his own.
- [ ] **Build** the fact, the writer rules on `shipRole`, the words `EVT 4`, `ORD 3`, `CAT 2`, `HOLD`, `X HOLD`, `UP`, `DOWN`, `POPEYE`, `ONTOP`, `KILO`, `AGAIN`, `X AGAIN`. A head another word has already is changed here, not there, and the change noted in ADR 0220.
- [ ] **Commit.**

### Task 3: Recovery (R1 to R20)

**Interfaces, produces:** kinds `friendly, checkIn, assign, established, commence, leaveStack, seen, passed, waveOff, turnIn, spin, clearZone, resume, delta, divert, aboard, hook, again`; `leaveStack, seen, passed, delta, aboard` are `world`'s. `holdsShip(world, ship)` answers ship aircraft ids.

- [ ] **Test** `tests/ship-aircraft-recovery.test.mjs`: one test for each row; `assign` needs an altitude on the flight, at least 2,000 ft in Case I, else 6,000 ft (`NO_MARSHAL_ALTITUDE`); `commence` refused without a time or in a CLOSING window; `leaveStack` with six in the pattern refused; `seen` and `aboard` taken from every state; a wave off by PRIFLY followed by DCS's own `passed` counts one pass; a touch and go with HOOK UP does not hold the window open once it is over.
- [ ] **Build** the fact and the words `SWEET`, `CKIN 5.5`, `EAT 26`, `ESTB`, `COMM`, `WO`, `SPIN`, `ZONE`, `BINGO`, `HOOKUP`, `HOOKDN`; move `holdsShip` to ship aircraft and correct step 1's tests for it.
- [ ] **Commit.**

### Task 4: The link to the flight

- [ ] **Test** `tests/ship-aircraft-link.test.mjs`: every row of the link table; Review Focus 1, 2 and 4; an ended flight never leaves a ship aircraft that holds the ship.
- [ ] **Build** `effects/rows-ship-aircraft.js`: `off` gives the flight `surface` airborne; `aboard` gives it `surface` landed, which `surface.js` already takes from the world with no runway named (`surface-values.js`: LANDED needs no runway end); the split; the ends.
- [ ] **Commit.**

### Task 5: What the ship's windows do to ship aircraft

- [ ] **Test** `tests/ship-aircraft-windows.test.mjs`: O15 and Y3, a jet left on deck is last in the next launch; W8, W11, W12, closing or removing a recovery with jets waiting is refused with their number until sent again with `confirmed: true` (`JETS_WAITING`); L3, a Delta ends when every waiting jet has a new time; R9 above 7,000 ft; R13 after a Case change.
- [ ] **Build** as effect rows and in `airPlan`'s own kinds, no second clock.
- [ ] **Commit.**

### Task 6: Due regard and the ship's numbers

- [ ] **Test** `tests/due-regard.test.mjs`: refused over land or within 12 NM of a coast (`lookups.coastNm`), allowed when that is not known with a warning in the answer; ended by a clearance with radar contact; `computeSeparation` answers DUE_REGARD, nobody of ours responsible. `tests/ship-numbers.test.mjs`: marshal radial follows the ship, by hand it stays; two ships.
- [ ] **Build** both facts and their words `DUE`, `X DUE`, `MRAD 200`, `DRAD 020`, `X MRAD`, `X DRAD`.
- [ ] **Commit.**

### Task 7: What her controllers are sent

- [ ] **Test** `tests/ship-aircraft-wire.test.mjs`: a session on a ship's Position gets her ACTIVE ship aircraft and their flights, with options and suggestions for each; one at Incirlik gets none; a ship's Positions with no sections may still cover for each other (`consolidation`), an airfield Position with none still may not.
- [ ] **Build** `shipAircraft` in `session-view.js`, snapshot and delta; the test ship's `sections` become empty.
- [ ] **Commit.**

### Task 8: Papers

- [ ] ADR 0220 (option C, why, what was rejected), CLAUDE.md's `src/flight/` line, `docs/strip-commands.md`, the head comments of changed files, `CARRIER-HANDOFF.md`.
- [ ] **Commit and push** the work branch.

## Waits for later steps

What sees a take-off, a landing, a pass or a jet in the pattern is step 3; until then tests send the `world` inputs. A plan from a ship posts in step 5. Alerts near the ship are step 3. Hot refuelling and the tanker's own fact are step 7.
