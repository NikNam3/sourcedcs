# Carrier backend 4b: the ship is steered. Implementation Plan

> **For agentic workers:** executed inline by the session that wrote it (superpowers:executing-plans). Steps use checkbox (`- [ ]`) syntax.

**Goal:** The ship follows her windows in DCS, her escorts keep their stations, BRIDGE can take her by hand, and MARSHAL knows the final bearing before she is on the wind.

**Architecture:** The queue for orders to DCS leaves the traffic code and is shared. A runtime folder `flight-runtime/ships/steering/` joins what exists: measured ship (backend 3), air plan (backend 1), route maths (4a), the one airspace reader, and the queue. What BRIDGE orders is a place fact; the route is a derived plan and is kept in a file of its own, for a restart only.

**Tech Stack:** Node, CommonJS, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md` §5, 5a, 8a; `docs/superpowers/specs/2026-12-26-carrier-state-machines/machines.py`, machines H, S, F and RULES; ADR 0221. This step's ADR: 0224.

## Global Constraints

- Nothing is ordered in DCS unless the ship's facility file says `steering.orders: true`; no shipped file names a ship. No DCS test in this step.
- A ship is ordered only while she is the only unit of her DCS group: an order moves the whole group, and the squadron's own carrier group must stay untouched.
- Orders every 10 s, one call for all ships; planned radius 0.5 NM; while the deck is open only points straight ahead; speed follows the distance behind along the track (§5a).
- At most 3 calls open to DCS for aircraft **and** ships together. A ship's order leaves one free for an aircraft.
- Courses of ship and stations are true (HELM and FORMATION mockups). The final bearing and the radial stay magnetic.
- `src/ship/**` and `src/flight/**` are pure. No quoted Position, Facility or ship id in `src/`. No wire protocol number changes.

## Review Focus

1. crc-sync restarts, or the clock jumps, while the deck is open: she must sail straight on, not turn into a fresh route.
2. BRIDGE signs off with the ship on a course by hand: she must not sail onto the coast.
3. DCS is slow or away: no pile of orders, the overflights are not starved, no order from an old position.
4. The ships of the mission are in one group, or a unit name is wrong: nothing is ordered for them, and the log says so once.
5. Airspace, wind or terrain unknown (start-up, SOT away): she keeps her last route and nobody guesses one.

## Does this duplicate an existing or new system?

Searched in `crc-sync/src`, `crc-desktop`, `sot` and the branch `arrivals-path` on 2026-12-27.

| New piece | Nearest existing | Decision |
|---|---|---|
| `src/dcs-orders.js`, the queue | inside `traffic/dcs-aircraft.js` | moved out, one instance; the aircraft use it |
| Who the steering keeps a route for, and when it asks again | `traffic/dcs-pilot.js` (orders for aircraft) | separate: that one compares a strip with an aircraft's way; a ship is re-ordered every 10 s from where she is |
| Lua for a ship's route | `traffic/dcs-lua.js` `routeLua` | separate text: ships have no height, no options, and several go in one call. The number and text writers are taken from there |
| `state/ship-routes.json` | `traffic/fleet-file.js` | same pattern, `writeAtomic` and `checkShape` reused; another file, for another owner |
| Fact `shipOrder` | `airPlan`, `shipNumbers` | new: who steers and which stations; nothing in it is in another fact |
| Fact `ownFormations` | none | new, `acrossReset` as the ATIS letter |
| Ship's sea | `airspace/areas.js`, `ships.<id>.area.within` | reused; only the middle and the southern border are new in the file |
| A route by hand | `ship/planner.js` | same Route shape, so every read works; no planning in it |
| Escort's state WAITING | `ship/escort-steer.js` | told by the steering, shown by `ships/index.js` |

New pieces against each other: `ship/ship-points.js` turns a route into DCS points for the carrier and for an escort in station; `ship/escort-way.js` sails the ones that are not. The tanker (step 7) will send aircraft routes through `dcs-aircraft.js`, over the same queue.

## Module layout

| File | Job |
|---|---|
| `src/dcs-orders.js` | the queue: open calls, time out, pause |
| `src/facility/schema-ship-steering.js` | checks `ships.<id>.steering` |
| `src/flight/ship/formations.js` | pure: the stations that are ordered; may a station be given |
| `src/flight/facts/place/ship-order.js`, `own-formations.js` | the facts |
| `src/flight/grammar/ship-order.js`, `own-formations.js` | the words |
| `src/ship/hand-route.js` | the route of a course by hand |
| `src/ship/ship-points.js` | places and speeds to sail through, for the carrier and an escort in station |
| `src/ship/escort-way.js` | the same for escorts on their way, all together |
| `src/flight-runtime/ships/steering/index.js` | joins them, once a second |
| `…/steering/sea-charts.js` | each ship's sea, made again when the airspace or the terrain changes |
| `…/steering/route-keeper.js` | when a route is made again, and which |
| `…/steering/route-file.js` | `state/ship-routes.json` |
| `…/steering/helm.js` | the world inputs of machine H |
| `…/steering/dcs-ships.js`, `dcs-ship-lua.js` | the orders |

**Facility file** (`ships.<SHIP>.steering`, optional; needs `area`):

```json
"steering": { "orders": false, "middle": { "lat": 35.04, "lon": 34.82 }, "southLat": 34.45,
  "escorts": { "DDG1": "<DCS unit name>" },
  "formations": { "OPS": { "DDG1": [325, 5.9] }, "COLUMN": { "DDG1": [0, 2] } },
  "planeGuard": [165, 0.55] }
```
`southLat` may be null. Every formation places every escort. The first formation is the usual one. Without `steering` a ship is measured only.

**Fact `shipOrder`** states `TRACK_CONTROL`, `MANUAL`; values `{ courseDeg, kt, why, formation, stations, guard }`: `why` null, `HAND`, `NO_WAY`, `EDGE`; `formation`/`stations` null for the usual one.
Kinds: BRIDGE `take { courseDeg?, kt?, confirmed? }`, `release`, `form { name }`, `stations { stations }`, `guard { escort }` (null: none); world `lose { why, courseDeg, kt }`, `resume`.
**Fact `ownFormations`** state `KNOWN`, values `{ saved }`; BRIDGE `save { name, stations? }`, `drop { name }`.
**Words** on the ship: `HELM 020/18 [CFM]`, `HELM 020`, `HELM /18`, `X HELM`; `FORM <name>`; `STN <escort> 325/5.9`; `GUARD <escort>`, `X GUARD`; `SAVE <name>`, `X SAVE <name>`.
**Refusals**: `DECK_IN_USE` (again with CFM), `SHIP_NOT_STEERED` (her file has no `steering`), `STATION_TOO_NEAR`.

## Tasks

Each: failing test, code, test passes, commit.

- [x] **1. The queue.** `createDcsOrders({ evalLua, linkUp, wallClock, log })` → `{ canAsk({ isPatient }?), ask(what, lua, done, { isPatient }?), tick(), missionLoaded() }`, `done(ok, answer)`. `createDcsAircraft({ prefix, orders, linkUp, wallClock, log })`. One instance in `app.js`, ticker `dcs-orders` before `traffic-fleet`. Test `dcs-orders.test.mjs`: 3 open, a patient one only with 2 or fewer open after it; 10 s without an answer pauses everybody 30 s; a mission load drops answers of the old one. All `traffic-*` tests unchanged.
- [x] **2. File and facts.** Schema, `directory.steeringOf(ship)`, lookup `steeringOf`; both facts, words, suggestions, refusals, client texts, `strip-commands.md`. Tests `facility-ship-steering`, `ship-order`: second click with the deck open or a jet on its way down; the missing half of an order is what she does now; stations 1 to 10 NM and 1 NM apart, the plane guard's own station not counted; an own formation lives through a mission reset; undo.
- [x] **3. Points.** `handRoute`, `pointsOnRoute({ route, now, ship, station? })`, `escortWays({ escorts, guide, route, now, deckDeg })` → by id `{ points, isWaiting, offNm, minutes }`. Tests `ship-points`: nothing turns under an open deck; behind is faster, ahead slower, 4 to 30 kt; the points go on for two hours but stop where the leg must end; ten ships within 50 ms.
- [x] **4. Steering without DCS.** Charts, keeper, file, helm. Tests `ship-steering`: made again after a change of windows, wind, order, or 0.5 NM off; not made again otherwise; Review Focus 1, 2, 5; H4 and H5; `ship-routes-file`.
- [x] **5. Orders to DCS.** Lua, sending, a fake DCS that sails (`tests/helpers/fake-dcs-ships.js`). Tests `ship-steering-dcs`: an evening with a launch and a recovery, windows open on time, course held to the last second, escorts in station; Review Focus 3, 4; `orders: false` sends nothing.
- [x] **6. What the others are told.** `ships` gives the escorts state, minutes and WAITING; `finalBearing` from the coming recovery leg; `steering` on the ship's place for her Positions. App test with the whole wiring.
- [x] **7. Papers and checks.** ADR 0224, handoff, design §9, CLAUDE.md, strip-commands. Whole suites, deliberate breaks, one fresh review, one fix pass.
