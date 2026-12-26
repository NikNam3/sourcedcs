# Carrier backend 4a: the ship's route. Implementation Plan

**Goal:** Pure modules in `crc-sync/src/ship/` that answer, from the wind, the ship, her sea area and her air plan: the course and speed into the wind, a route that meets the windows, how late she is, where each escort belongs and steers, and how far the coast is.

**Architecture:** The planner approved in the mockup (`docs/superpowers/specs/2026-12-24-ship-panel-mockup/planner.js`, `escorts.js`), rebuilt as small modules on the server's own data: the SOT's outlines for the area, DCS's terrain grid for the coast, step 1's windows as they are. Inside it works in NM and minutes on a plane; outside in degrees true, knots and mission time in ms. It holds no state: what must survive to the next plan (`run`, `kept`, `axisDeg`) goes in and comes out.

**Spec:** design `2026-12-24-carrier-facsfac-design.md` §5 and §5a; state page `2026-12-26-carrier-state-machines/machines.py`, machines W, H, C, S, F and RULES. ADR 0221.

**Not in this step:** reading or ordering anything in DCS, the fact `shipOrder`, measured states (machines C, S, F), steering by hand, the points sent to a ship.

## Does this duplicate an existing or new system?

Searched in `crc-sync/src`, `sot`, `weather`, `tools`, `crc-desktop` and the branch `arrivals-path` on 2026-12-26.

| New piece | Nearest existing | Decision |
|---|---|---|
| Wind over the deck | `src/wind.js`: heading and airspeed to course over the ground, wind as "where the air goes" | separate: it solves for a ship's course **and** speed from a wanted wind; an aircraft's speed is given. No shared formula but adding two vectors |
| Angles | `flight-runtime/nav.js` `norm`, `angleDiff` | reused |
| NM plane about a point | `airspace/geometry/containment.js` `projector` (not exported, one way), `nav.js` `localM` (metres, one way) | new, 10 lines: it is needed both ways. `src/airspace/` may not be edited now; the two could be joined later |
| Is a place in the area | `airspace/geometry/containment.js` `insideOutline`, `boxOf` | reused; the area is given in the SOT's own outlines. No SOT item is read here |
| Whose airspace | `airspace/geometry/jurisdiction.js` | not needed: the caller says which outlines are hers |
| Way with turns | `src/traffic/draw-route.js`, `fly.js`, `flight/along.js`: great circles over fixes, no turn arcs, no time to meet | separate: a ship arrives at a place **on a heading at a time**, with arcs of 0.5 NM |
| Distance to the coast | `src/terrain.js` holds DCS's heights, answers sight lines only; `sot/tools` and `tools/fir_outlines` have borders, no coast; `tools/terrain/surface-core.js` asks DCS, by hand | new, on the grid the `TerrainStore` has loaded already: DCS's sea is height 0. No second reader, no new data file |
| Windows, gap, lock, usual wind | `src/flight/ship/windows.js`, `limits.js` | reused, never copied |
| Queue for orders to DCS | `src/traffic/dcs-aircraft.js` | not touched |

New pieces compared with each other: `sea.js` answers for any place and is also the due regard lookup; `sea-chart.js` is one ship's area, made with it. `windows.js` (step 1) says when a window is **wanted**; the planner says when it **will be**, and writes nothing back. The tanker's pilot (step 7) reads the route, it does not plan one.

## Module layout (`crc-sync/src/ship/`)

| File | Job | Gives |
|---|---|---|
| `tuning.js` | every number, with its source | `SHIP` |
| `plane.js` | degrees to NM about a middle, and back | `planeAt(middle)` |
| `wind-course.js` | wind over the deck; courses into the wind | `deckWind`, `isWindRight`, `coursesIntoWind` |
| `track.js` | one part of a track: straight or arc | `step`, `minutesOf` |
| `ways.js` | the ways from one place and heading to another, and the best that arrives in time | `waysTo`, `transit` |
| `sea.js` | the coast out of DCS's heights | `createSea(grid)` with `coastNm(lat, lon)` |
| `sea-chart.js` | one ship's area: where she may be, how far it is clear ahead and astern | `createSeaChart` |
| `leg.js` | where a leg into the wind lies, on which course | `chooseLeg`, `roomMin`, `goodStarts` |
| `schedule.js` | which windows share a leg, and when each really runs | `openTimes`, `takeGroup` |
| `idle.js` | laps while there is nothing to do | `lapsFrom` |
| `planner.js` | joins them: the route | `planRoute` |
| `route-reads.js` | reads of a route, all a later step needs | `poseAt`, `aimAt`, `axisAt`, `carryOn` |
| `stations.js` | an escort's place at a time; minutes to it | `stationAt`, `placeOf`, `minutesOff` |
| `fairway.js` | the approach and departure path near the ship | `isInFairway`, `crossesFairway` |
| `escort-steer.js` | one escort's next course and speed | `steerEscort` |

## Interfaces

- **wind** `{ fromDeg, kt, gustKt }`: true, where it comes **from**, at deck height; `gustKt` above the mean. **area** `{ outlines, holes, southLat, middle: { lat, lon } }`: SOT outlines; `southLat` null for no border of her own. **ship** `{ lat, lon, headingDeg, kt }`: the lookup `shipPosition`'s.
- `coursesIntoWind(wind, { deckDeg, minWindKt })` → `[{ courseDeg, kt, alongKt, crossKt, cost }]`, best first; `[]` when none is allowed; null without a wind.
- `createSeaChart({ area, coastNm })` → chart, or null when no place in it is known to be allowed.
- `planRoute({ now, ship, windows, wind, minWindKt, deckDeg, chart, isHeld, run, kept, axisDeg })` → **Route** or null (wind, ship or chart unknown: she keeps her last route).
- **Route**, plain JSON: `{ plannedAt, middle, axisDeg, readyDeg, segments: [{ kind, fromAt, toAt, from: { lat, lon, courseDeg }, nm, kt, leg, isDeckLeg }], legs: [{ courseDeg, finalDeg, kt, alongKt, crossKt, startAt, steadyAt, closeAt, mustTurnAt, start, lands, windows }], windows: { W1: { startAt, endAt, lateMin, cutMin, leg } | { reason } }, trouble: null | { reason, edgeMin } }`.
- `carryOn(route, now)` → `{ run, kept, axisDeg }` for the next `planRoute`.
- `stationAt(route, station, at)` → `{ lat, lon, courseDeg, kt }`; station `{ bearingDeg, nm, from: 'AXIS'|'HEADING' }`.
- `steerEscort({ escort, station, others, route, now, isDeckBusy })` → `{ courseDeg, kt, offNm, isWaiting }`.

## Rules the tests pin

| File | What |
|---|---|
| `ship-wind-course` | every wind direction, 0 to 40 kt, with gusts: headwind at least the minimum, 7 kt across at most, bow to stern; the design's examples (37, 25, 16, 12 degrees; 10 kt from 250 is 275 and 18 kt); null and [] |
| `ship-route-ways` | every way ends on its place and heading; arrives on the minute; never under steerage way; laps when far too early |
| `ship-coast` | hand-made grid; the shipped Syria grid at known places; null outside, and where the edge is nearer than the coast |
| `ship-route-plan` | on a real coast, many winds and schedules: always in the area, no jump between parts, on course 5 minutes before a window and to its end, stack and bow clear, LATE with minutes, a shared leg, a locked course, a held ship, back upwind, laps |
| `ship-route-reads` | position at a time; nothing turns early while the deck is open; a plan carried on stays the plan |
| `ship-stations` | same-moment turns; plane guard on the carrier's heading; relaying; crossing waits; escorts sailed for two hours keep apart |

## Tasks

- [x] 1. Wind, plane, tuning. - [x] 2. Track and ways. - [x] 3. Coast and sea chart. - [x] 4. Leg, schedule, laps, planner. - [x] 5. Reads, stations, fairway, escorts. - [x] 6. ADR 0221; the private check against the live area.
