# Step 2, DCS aircraft: what the trial settled

Plan: `2026-12-22-center-overflights-2-and-4.md`, "Step 2". Design: `../specs/2026-12-22-center-overflights-design.md` §6.
One A320 of the Civil Aircraft Mod (CAM) flew in the live mission on 2026-12-22, 23:00 to 23:40.

| Asked | Seen |
|---|---|
| `coalition.addGroup(82, Group.Category.AIRPLANE, ...)` at FL350 and 450 kt | neutral side (0), steady from the first second (a 26° roll at most for 10 s) |
| speed | the ordered number is true airspeed, held to the knot; the wind (89 kt at FL350) comes on top |
| a new route with `Controller:setTask` `Mission`, `airborne = true` | taken at once; bank 35° |
| a heading, as two points on a line 8 km and 300 km ahead | overshot the line in the turn, then flew 26° across to get back on it. DCS flies the leg between two points, not to the point |
| +3,000 ft with the first point 8 km ahead | up to 5,900 ft/min: it climbs as steeply as the next point asks for |
| -13,000 ft over about 110 NM | 2,000 to 2,300 ft/min |
| `Orbit`, race-track | flown cleanly, level, at 25° to 35° of bank |
| a player without CAM | can join, and sees a green Su-27 in its place |
| fuel | 6 % in 35 minutes |

**Settled by it**
- The points given to DCS come from the simulation's own look ahead (`fly.js`), turn, wind and climb included, never from a second
  idea of how an aircraft flies.
- Our simulated flights know no wind; they need the mission's, or a flight jumps by up to 90 kt at the map edge.
- Options set in the trial: ROE weapon hold, no reaction to threat, radio silence, `SetInvisible` (AI leaves it alone, so AI air
  defence needs no further test). Not `SetImmortal`: a player may shoot one down (design §6).
