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
| `launch` | `surface` (PARKED, TAXIING, AIRBORNE) | separate: `surface` is one for the flight, and two jets of one flight taxi and leave one after the other. TAXI is the mark `told` on the ship aircraft, never `surface` TAXIING. The first one off makes the flight's `surface` AIRBORNE |
| `recovery` | `pattern` | separate: passes, approach time and the hold on the ship are per aircraft; the leg and GO_AROUND stay `pattern`'s |
| Linking by DCS unit | `world-feed/bindings.js` (a flight and its radar track, by code or by hand) | reused: the flight's bound track names the unit; nothing new looks for tracks |
| Making a flight without a plan | `engine/create.js` | extended by one form of its world input |
| PRIFLY writes `pattern` | writer rule `runwayOwner` | extended in `writer-rules.js`: with no field named, the runway of a flight at a ship is her Air Boss's |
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
| `launch` | NONE, LISTED, UP_AND_READY, LAUNCHED, POPEYE, ON_TOP, KILO | `event, order, catapult, told, hold, offAt` |
| `recovery` | NONE, CHECKED_IN, ESTABLISHED, COMMENCED | `friendly, approachAt, approachCase, approach, fuelLb, hookUp, again, zone, wavedOff, passes: { bolter, waveOff, touchAndGo }` |
| `dueRegard` (flight, Task 6) | WITH_ATC, DUE_REGARD | `since` |
| `shipNumbers` (ship, Task 6) | FOLLOWS, BY_HAND | `marshalDeg, departureDeg, divertFields` |

**Decided with the human, 2026-12-26 (evening).** No existing machine gets a new state. Not states of `recovery`: ASSIGNED (the hold and the altitude on the flight say it, the time stands here), GOING_AROUND (the flight's `pattern` GO_AROUND; here the pass is counted and the jet stays COMMENCED), ABOARD and DIVERTED (reasons the ship aircraft ends).

**Who links, and by what.** The system links, never guessing; the ship's controllers (HANDLER, STRIKE, MARSHAL, PRIFLY) correct by hand. FACSFAC has no part, so an empty FACSFAC changes nothing. The common key is the **DCS unit**: the ship aircraft has it from the start, a flight has it once its track is bound.

| When | What happens |
|---|---|
| a plan posts (step 5) | a flight record only. **Never a ship aircraft: that always means a real aircraft.** The launch list is the jets on deck and the filed flights with no jet yet, one row once linked |
| a player spawns on deck, a jet lands unannounced (step 3) | a ship aircraft with its unit |
| a flight in the air comes under a Position at the ship (handoff taken, picked up, or its record made there) and has none | a ship aircraft for it |
| a flight's bound track is the unit of a ship aircraft that has no flight | linked; it stays so if the code changes or the radar loses it. A link by hand is never changed by the system |
| HANDLER puts a jet with no flight on the list, or one leaves the deck or comes back without | a flight is made, with a beacon code: callsign as DCS has it, else the side number; held by DEPARTURE on its way out (since 2026-12-27, ADR 0220), VFR in Case I, else IFR (local). None is made while an ACTIVE flight has that callsign: `LINK` is suggested instead |
| two on one flight record, one COMMENCED or with a time of its own | it gets a flight of its own (the one the flight's track is not) |
| landed for good | the ship aircraft ends ABOARD, the flight with the last of them |
| landed, marked AGAIN | both stay; it stands on the launch list |
| the flight ends for another reason | in the air: the ship aircraft ends GONE. On deck: it loses its flight and leaves the list |
| handed to FACSFAC (O10) | `launch` NONE; the ship aircraft stays, so the ship knows the jet when it comes home. One that only passed through (never launched here, never checked in) ends LEFT |

A radar contact is never named from the ship aircraft's unit: that would show what no radar knows. DEPARTURE's radar finding the new contact off the bow (as 7110.65 5-3-2) needs the ship's position: step 3.

## Review Focus

1. Two jets launch as one flight and come back one by one: two flights in the end, each ship aircraft on the right one, neither ended early. (Task 4)
2. A crash or a player leaving while COMMENCED: the ship is let go at once. (Task 4)
3. A restart with ship aircraft in every state, and a world file from before ship aircraft existed. (Task 1)
4. PRIFLY undoes a record after the jet has landed: refused, no jet comes back into the air. (Task 4)
5. A jet takes off from HOLD, or lands on a closed deck: recorded as DCS shows it. (Tasks 3 and 4)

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

### Task 2: Linking

**Interfaces, produces:** Derived `{ aircraft }` (a ship aircraft made by an effect); world create `{ callsign, rules, holder, airborne, shipAircraft, aircraft?, beacon? }`; `flight/ship-aircraft/link-due.js` `linkInputs(world)`, `flightsToMake(world, lookups)`; lookup `unit(id)` -> `{ callsign, type, group }`; ticker `ship-aircraft`; words `LINK <callsign>`, `X LINK`, `SIDE <number>`.

- [ ] **Test** `tests/ship-aircraft-link.test.mjs`: every row of the link table that needs no sensing. **Build. Commit.**

### Task 3: Launch (O2 to O17)

**Interfaces, produces:** kinds `list, delist, plan, hold, release, ready, down, tell, off, popeye, onTop, kilo, leave, nextLaunch`; `off, leave, nextLaunch` are the world's or an effect's.

- [ ] **Test** `tests/ship-aircraft-launch.test.mjs`: each row; a catapult not the ship's; 3 or 4 in a window BOTH (`CATAPULT_NOT_CLEAR`); `off` from every state on deck is taken; two ships.
- [ ] **Build** the fact and the words `LIST`, `X LIST`, `EVT 4`, `ORD 3`, `CAT 2`, `HOLD`, `X HOLD`, `UP`, `DOWN`, `TAXI`, `POPEYE`, `ONTOP`, `KILO`. **Commit.**

### Task 4: Recovery (R1 to R20)

**Interfaces, produces:** kinds `friendly, checkIn, fuel, assign, established, commence, seen, passed, waveOff, spin, clearZone, resume, delta, hook, again, over`; `seen, passed, delta, over` are the world's or an effect's. `holdsShip(world, ship)`: the COMMENCED.

- [ ] **Test** `tests/ship-aircraft-recovery.test.mjs`: each row; `assign` needs an altitude on the flight, at least 2,000 ft in Case I, else 6,000 ft (`NO_MARSHAL_ALTITUDE`); `commence` refused without a time in Case II and III (`NO_APPROACH_TIME`) or in a CLOSING window (`RECOVERY_CLOSING`); `seen` from every state; a wave off by PRIFLY and DCS's own `passed` count one pass; HOOK UP does not hold the ship once the window is over; landing for good, landing to go again; Review Focus 1, 2, 4, 5.
- [ ] **Build** the fact and the words `SWEET`, `CKIN 5.5`, `FUEL 4.1`, `EAT 26`, `ESTB`, `COMM`, `X COMM`, `WO`, `SPIN`, `ZONE`, `BINGO`, `HOOKUP`, `HOOKDN`, `AGAIN`, `X AGAIN`. **Commit.**

### Task 5: What the ship's windows do to ship aircraft

- [ ] **Test** `tests/ship-aircraft-windows.test.mjs`: W8, W11, W12, closing or removing a recovery with jets waiting is refused with their number until sent again with `confirmed: true` (`JETS_WAITING`); L3, a Delta ends when every waiting jet has a new time. (O15, R9 and R13 are built with Tasks 3 and 4.)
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

`lateral`'s hold as the Marshal hold (a bearing and distance from the ship, and leaving it on COMMENCED) comes after `arrivals-path` is in `main`, which changes `lateral.js`. `frequency`'s limit for single-piloted jets under 2,500 ft may stop the Case I switch to DEPARTURE: an exception needs CV NATOPS read first.

What sees a take-off, a landing, a pass or a jet in the pattern is step 3; until then tests send the `world` inputs. A plan from a ship posts in step 5. Alerts near the ship are step 3. Hot refuelling and the tanker's own fact are step 7.
