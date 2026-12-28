# 0228: The ship's route follows her windows

**Status.** Accepted (2026-12-26). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md` §5 and §5a, its state page
`2026-12-26-carrier-state-machines/` (machines W, H, C, S), the path algorithm approved in the panel mockup; the pure half of backend step 4
(`docs/superpowers/plans/2026-12-26-carrier-backend-4a-ship-route.md`). Extends [0219](0219-a-ship-is-a-place-with-catapults-of-her-own.md) and
[0133](0133-terrain-heights-come-from-dcs-cached-once-per-map-by-a-human-run-command.md).

## Context

BRIDGE says when jets launch and land. The ship must then be on a course with the wind down her landing area, in her sea, at that minute, and
between two windows get back upwind. Nothing in crc-sync plans a way that has to arrive at a time and on a heading.

## Decision

1. **`crc-sync/src/ship/` is pure maths.** Wind, ship, windows and sea go in, a plain route comes out. No DCS, no clock, no stored state: what the
   next plan must know (the leg she is on, a fixed course, where the formation points) is read out of the last route by `carryOn`. So a
   restart needs only the stored route.
2. **The planner is the mockup's** (approved): courses into the wind with a price each, starts all over her sea, a turn, straight on and a turn to
   get there, the cheapest leg wins; time first. The numbers are in one file, `tuning.js`, each with its source or marked `local`.
3. **Her sea is the outline she is given, in the SOT's own geometry, and DCS's coast.** The sea in DCS's terrain heights is 0, so the coast comes out
   of the grid `TerrainStore` has loaded (ADR 0133), not out of a new file. A cell of the chart counts only when all of it is allowed. An
   unknown coast is no sea.
4. **`coastNm` answers null where the terrain ends nearer than the coast it shows.** It is the same function for the ship and for due regard.
5. **The planner answers, it changes nothing.** `lateMin`, `cutMin` and `reason` stand beside a window; the air plan stays BRIDGE's.
6. **She never turns under an open deck or a jet that holds her.** She is planned two minutes at a time then, and `trouble` names the minutes to the
   edge when they are fewer than 15.
7. **Orders given while the deck is open never contain the turn** (`aimAt`), and speed follows the distance along the track (`offTrack`): both
   measured in DCS (§5a).
8. **An escort keeps her true bearing**, so all ships turn at the same moment on the same track shifted. The formation goes round to the next course
   for flying while the deck is closed. The plane guard's station follows the carrier's own heading instead. An escort whose way crosses the
   approach or departure path waits beside it while the deck is open.

## Where it differs from the mockup

| | Mockup | Here | Why |
|---|---|---|---|
| Slowest speed | 1 kt | 5 kt, steerage way | what is left over becomes full circles, or more time on course |
| A shared leg | gap under 30 minutes | under 25 | the design's text |
| After a locked course fails | another course | the same course, elsewhere or shorter, else NO_WAY | W3: only BRIDGE changes it then |
| Room after a recovery | none | 6 minutes, given up before a window is cut | the state page asks for one more go-around |
| Chart | 2.4 NM cells | 1 NM, wholly inside | the ship may not stand outside her airspace by a rounding error |
| Who crosses under an open deck | not asked | waits | state page S3 |

Land blocks the airspace ahead and the stack as in the mockup, although the design's text names the airspace only.

## Not taken

- `src/traffic/`'s ways: great circles over fixes, without turns to scale or a time to meet.
- A borders file for the coast (Natural Earth, as the mockup had): DCS's ships sail on DCS's coast.
- A search over whole evenings: each leg looks one window ahead (a way back to a good start). In a calm with only 30 minutes between windows it
  falls behind a little more each cycle; a first leg laid farther back would put that off, and is left for when it hurts.

## Consequences

- Nothing calls these modules yet. The next half connects them: the measured ship and wind, `coastNm` and the area bound to their sources, the
  fact `shipOrder`, and the orders to DCS.
- A chart takes about 0.4 s to make, once for an area; a plan of an evening about 0.1 s, on the event loop, when something changes.
- Wind must be given at deck height: 15.5 kt there against 13.4 in the mission's ground wind (measured).

## Amendment 2026-12-28: a start she cannot make

- A start BRIDGE gives is marked `isNew` until her route is made. One she cannot make becomes the first one she can (`settle`, sent by
  `flight-runtime/ships/steering/`), a recovery's once it is locked, which makes the route anew. Before, the asked time was kept and the window
  alarmed as late for good. A window that is late after that is late by something that happened, and alarms.
- A locked window keeps the course of its leg, and the leg's start only where that costs no time (`planner.js` `legKept`). Before, she sailed a whole
  circle, about 12 minutes, back to a start she had just come a little too near to.
- AIR PLAN draws a moved window where it was let go, with a moving outline, until the server has settled it; it never shows the old place in between.
