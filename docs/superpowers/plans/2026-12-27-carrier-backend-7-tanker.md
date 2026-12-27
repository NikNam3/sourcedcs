# Carrier backend 7: the recovery tanker. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (one session, one review at the end).

**Goal:** crc-sync puts the recovery tanker on deck, launches it when the Air Boss opens a catapult, flies its circle, racetrack and hawk round the moving ship, and brings it home; DEPARTURE controls it.

**Architecture:** What controllers know is on the records: a count on each recovery window, a fact `tanker` on the ship aircraft, a relation `tanking`. The pilot is crc-sync: pure geometry in `src/ship/tanker/`, one runtime in `src/flight-runtime/ships/tanker/` that reads the records, decides when one order is due and sends it through the shared queue `src/dcs-orders.js`.

**Spec:** `docs/superpowers/specs/2026-12-26-recovery-tanker-design.md`; machines G, T, V in `2026-12-26-carrier-state-machines/machines.py`.

## Global Constraints

- `src/flight/**`, `src/ship/**` pure. No quoted ids of Positions, ships, Facilities. Mission time in records, wall time for DCS.
- No new route while a jet is on the hose; speed by 15 kt at most then. Few orders: a route is 25 minutes long.
- Hawk: turns 2.7 NM or wider, 225 to 255 kt planned, 210 to 265 kt corrected, at the jet's 2 o'clock, 1 NM; new path when more than 0.3 NM off.
- Nothing is ordered unless the facility file says `tanker.orders: true`. Never tried on the DCS server without the human's leave. Wire protocol number: step 8.

## Does this duplicate any existing or new system?

Searched `src/` for tanker, refuel, spawn, setTask, route, hose, fuel.

| New | Nearest | Why |
|---|---|---|
| making the record and flight of a tanker | sensing (`ship/measured/inputs.js`), `flightsToMake` | **reused**: it stands on deck in DCS, so both are made as for every jet; new is only the mark that it is ours |
| launch and landing | facts `launch`, `recovery` | **reused**; the tanker holds the ship when it comes home like any jet |
| Lua | `traffic/dcs-lua.js` | separate file `dcs-tanker-lua.js`: start and landing on a ship, tasks, side, fuel. `number` and `text` shared |
| "ours by name", make, remove | `traffic/dcs-aircraft.js` | separate: that one takes its aircraft out of the picture (nobody else may show them); the tanker must stay in it to be measured |
| pilot | `traffic/dcs-pilot.js` | separate: fixed points against a moving ship |
| where the ship will be | `ship/route-reads.js` poseAt, axisAt | **reused**, never worked out again |
| who refuels from whom | relation kit | one relation module |
| refuelling events | grpc-client's event stream | **extended** by one callback |

New against new: `pattern.js` and `hawk.js` both give a `Way` (`way.js`), so the pilot measures "how far off" in one place.

## Decisions the design left open

1. A tanker needs a launch: it goes in the window that launches last before its recovery starts (a BOTH window: itself). No launch before a recovery: no tanker, shown as `NO_LAUNCH`.
2. It is put on deck 30 minutes before that launch, engines off. It starts when a catapult is LAUNCHING, its window is open and PRIFLY does not HOLD it.
3. SENT already puts it on the racetrack: the racetrack must be in the route before the jet connects.
4. After the hawk's goal: straight on to 10 NM ahead, then the racetrack.
5. It goes home when its recovery runs, nobody waits or comes down any more and 20 minutes or less are left; or at 4,000 lb. Then it is COMMENCED at once, so the ship sails straight on until it is down. No recovery runs and fuel is left: it stays up for the next one.
6. Give = fuel - 4,000 lb - what it burns until its recovery ends (3,360 lb/h).
7. Usual height 2,500 ft; DEPARTURE's altitude on the strip wins.

## Review Focus

1. A restart while a jet is on the hose, or on the hawk: no order that throws it off.
2. DCS says no spot, or the tanker crashes: no second one beside it, no endless spawning.
3. BRIDGE takes the tanker out, moves or cancels the window while it stands on deck, taxies or flies.
4. The ship turns, is steered by hand or lost while it circles.
5. The jet of a hawk is waved off to the stack, diverts or disconnects; the refuelling event never comes.

---

### Task 1: what the records say

**Files:** create `src/flight/facts/ship-aircraft/tanker.js`, `src/flight/relations/tanking.js`, `src/flight/ship/tankers.js`, `src/flight/grammar/tanker.js`, `src/facility/schema-ship-tanker.js`; modify `facts/index.js`, `relations/index.js`, `facts/place/air-plan.js`, `grammar/{air-plan,relations,index}.js`, `writer-rules.js`, `refusal.js`, `suggest/*`, `facility/schema-ships.js`, `facility/directory-ships.js`, `flight-runtime/lookups.js`, `docs/strip-commands.md`, client `refusal-words.js`, `word-notes.js`. Tests: `tests/tanker-records.test.mjs`, `tests/facility-ship-tanker.test.mjs`.

**Produces:**
- window key `tankers` (0 to 9; `add`/`change` take it; usual 1 for one that lands, 0 for LAUNCH); words `WIN RECOVERY T2`, `CHG W1 T0`.
- fact `tanker`: `NONE | UNCHECKED | SWEET | SOUR`, values `{ fuelLb, giveLb }`; kinds world `assign`, `sweet`, `report { fuelLb, giveLb }`; DEPARTURE `sour` (word `SOUR`).
- relation `tanking`: `SENT | HAWKED | RECEIVING | ENDED`, parties `receiver`, `tanker`, values `{ gaveLb }`; `send { tanker, hawk? }`, `hawk`, `contact`, `off { gaveLb }`, `end`; words on the jet's strip `TKR <CS>`, `HAWK <CS>`, `X TKR`. Writer `{ by: 'shipRole', role, party: 'tanker' }`.
- `tankersDue(world, ship, now)` -> `[{ window, launch }]`; `tankersOf(world, ship)`; `openTankings(world, flightId?)`; `tankingInputs(world)`: tankings that are over.
- file key `ships.<id>.tanker { orders, type, aircraft: [{ side, callsign, mhz, tacan: { channel, band, ident } }] }`, `directory.tankerOf(ship)`; lookup `minutesToDeck(ship, flightId)`.
- refusals `TANKER_NOT_SWEET`, `TANKER_EMPTY`, `HAWK_TOO_LATE`.

- [x] Tests first: every row of G and T; SOUR ends its tankings; a sent jet that lands ends its own; HAWK 7 minutes from the deck is refused, 8 is not; another Position than DEPARTURE is refused; BRIDGE's words. Fail, build, pass, commit.

### Task 2: where it flies

**Files:** create `src/ship/tanker/{way,pattern,hawk,give,deck-eta,tuning}.js`. Test: `tests/tanker-flying.test.mjs`.

**Produces:** `Way { points: [{ lat, lon, at, kt }], kind }`; `offWay(way, place, now)` -> `{ offNm, leftNm }`; `patternWay({ shape: 'CIRCLE'|'RACETRACK', from, now, shipAt, forMin, kt })`; `hawkWay({ tanker, goal, now })` -> `Way & { missSec }` or null; `goalOf({ ship, courseDeg })`; `giveOf`, `isHomeFuel`; `minutesToDeck({ rangeNm, kt, shipKt })`.

- [x] Tests: a tanker flown along the way stays within 0.1 NM of a circle of 2.5 NM with the ship on its right edge, and is over her on her course; racetrack within 10 NM ahead, 6 astern, 3 to 5 abeam, turns left; through a 120 degree turn of the ship no step is faster than the speed allows; hawk from 216 places with 8 minutes notice: at least 210 have a way, and each arrives within 0.2 NM. Fail, build, pass, commit.

### Task 3: the pilot in DCS

**Files:** create `src/flight-runtime/ships/tanker/{index,on-deck,pilot,hose,dcs-tanker-lua,going-home}.js`, `tests/helpers/{fake-dcs-tanker.js,tanker-kit.mjs}`; modify `flight-runtime/index.js` (ticker `tankers`), `grpc-client.js` (`onRefuel`), `app` wiring, `steering/index.js` (`aheadOf(ship)`), `wire/ship-view.js`. Tests: `tests/tanker-pilot.test.mjs`, `tests/tanker-app.test.mjs`.

**Produces:** `createTankers(d)` -> `{ tick, refuel({ unit, isOn }), viewOf(ship), minutesToDeck }`.

- [x] Tests over a flying fake: from the air plan to deck, catapult, circle, SWEET; a jet sent, plugged, no order until it is off; the hawk beside a jet as it passes the deck; home and landed, deck fouls, unit removed; every line of Review Focus. Fail, build, pass, commit.

### Task 4: its voice

**Files:** create `src/voices/tanker-calls.js`; modify `voices/{index,pilots,phrases}.js`. Test: `tests/voices-tanker.test.mjs`.

- [x] `sweet, <give> to give`, `plugged and receiving`, `<side> complete, <gave>, <give> to give`, `going home`; only where a human works, on DEPARTURE's frequency; read-backs as for every simulated pilot.

### Task 5: papers, whole suites, breaks, one review, one fix pass

- [x] ADR 0225, CLAUDE.md, design, handoff. Both suites. Break the hose rule, the 8 minute rule, `orders`, the spot retry, the home fuel: each must fail a test.
