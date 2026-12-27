# ADR 0229: Cold jets roll on the deck

Date: 2026-12-27 · Status: accepted (in production since 2026-12-27; 10 to 12 added the same day) · builds on ADR 0221 (the hook in DCS) and 0227 (the flight deck); replaces decision 2 of 0227 for the jets named here

## Context

Players saw jets vanish and appear elsewhere (ADR 0227). Trials on the live server on 2026-12-27, with the human connected, gave this: a display object that is moved is not seen moving. An aircraft of the mission is, smoothly, once it was
told to start. Without fuel its engines and propellers stay still and its wings folded. Four at once looked right.

## Decision

1. **The air wing's jets are aircraft of the mission**: uncontrolled, no fuel, named `CRCDECK-<ship id>-<side number>`. crc-sync tells them to start and never lets one fly. A jet the mission does not have, and the helicopter, is a display
   object as before; a mission without them works as before.
2. **The hook moves them** (`tools/dcs-ground/deck.lua`): over a way in the ship's own frame, 2 m/s, slower in turns, standing where pulling changes to pushing. crc-sync sends the whole way once.
3. **The ways are found by pure code** (`src/flight/ship/deck/way*.js`): first what a deck crew would do (straight, a curve, pushed back into the place), else a search. All three wheels stay on the deck, nobody is towed onto a taken place, and
   two tows never come within 22 m.
4. **A tow waits** while a player, or a tow that began earlier, is on its next 18 metres. After a minute AUTO breaks it off and looks for another way.
5. **DCS says when a tow is over**, not the clock. Without an answer the clock does.
6. **Below is the real hangar.** Each jet has a place of its own there. Elevators carry the jets themselves. A jet a player took stands below too.
7. **A ship's spots are given back.** DCS keeps the spot a jet began on for that jet, also when it is elsewhere, and players got "your flight is delayed". The hook has the ship's tower forget it, with DCS's own functions.
8. **These jets are no tracks** and no pilots: `feed-handlers.js` leaves them out.
9. **No tractor.** A smooth one needs a program on each player's computer; there is to be none (human, 2026-12-27).

10. **At the start all move in one moment**, once every jet that DCS has room for is there and awake. DCS puts those that come late where nobody stands, which may be where another is to go: on 2026-12-27 seven pairs stood in each other and four
   jets were destroyed.
11. **A destroyed jet is `LOST`** until the next mission: DCS has it no more, so nothing takes its place on deck. Before, a display object did, and that one jumps.
12. **What HANDLER orders begins at once** when its way is free; the 12 seconds between two tows are for a respot. The panel shows the way of a tow that waits (not begun, or held) dashed, of one that rolls as a line.

## Does this duplicate an existing system?

No (searched 2026-12-27 in `crc-sync/src`, `tools/` and on `main`). The hook, its one client (`src/ground/hook.js`), the queue for orders and the look at the deck are extended, not copied. `src/ground/{route,network,mover}.js` find ways on a
field's fixed taxiways in latitude and longitude, for jets under their own power that DCS steers; a deck has no taxiways, moves, and its jets are pushed backwards. `way-search.js` is the only free search. The display objects (ADR 0227) stay
for what the mission does not have.

## Known gaps

- Two jets on one elevator stand on its two places, not its middle: a wide one may touch the wall on the way down.
- A jet that came down is put at its hangar place at once, it does not roll there.
- Without the simulated traffic (`dcsGroups`) there is no hook client, and such jets stay on the spots they began on. Do not use such a mission then.
- After a DCS update the numbers the hook uses may differ; it checks and then moves nobody.
