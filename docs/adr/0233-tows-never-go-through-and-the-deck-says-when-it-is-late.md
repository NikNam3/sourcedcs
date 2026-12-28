# ADR 0233: Tows never go through a jet, and the deck says when it is late

Date: 2026-12-28 · Status: proposed · builds on ADR 0225 (recovery tankers), 0227 (the flight deck) and 0229 (cold jets roll); replaces decision 4 of 0229. The number 0232 belongs to the branch `deck-weighs`.

## Context

On 2026-12-28 the deck was respotted for a recovery with a tanker parked on it. Two tows were broken off in the middle of the deck. The jets stood there as the last in line to be fetched, the other tows rolled through them, and two jets were
destroyed. The window opened with the deck not ready and nobody had been told; two jets stood on catapult 1 and the panel said it was clear.

The recordings gave three causes:

1. DCS looks at the ship and at an aircraft on her at different moments, up to a second apart. At 15 knots a parked aircraft seemed to jump by up to 4 m, so it counted as one that taxis, and tows near it were held and then broken off.
2. A tow looked out for pilots and for other tows, never for a cold jet that stands.
3. A tow that was broken off put its jet at the end of the line, and a catapult counted only jets that were on their way to it.

## Decision

1. **Ship and aircraft are compared at one moment.** Each track keeps the mission time DCS looked at it (`sampledAt`); the ship is moved along her course to the aircraft's moment before its place on her is worked out. More than 10 s apart is not
   corrected. An aircraft counts as moving when it is 1 m from where it was 3 s ago.
2. **A tow never goes through a jet.** It waits for a cold jet that stands on its next metres, for tows that began before it and for where any other tow is now, by the outlines of the two. Beside what it is parked next to it may be as near as there. A jet left between the parking places is given no such nearness: no other is parked where the two would touch, and one left askew on an elevator is towed to its place on it before it goes below.
3. **Another way first, then the line.** When somebody has come to stand on the rest of its way, or it has waited 15 s, a new way is looked for from where it is (`reroute`), whether AUTO or HANDLER runs the deck. After two minutes without one the
   tow is broken off (`halt`): the jet keeps where it is to go and waits in line.
4. **A jet left in the open is fetched first**, before what HANDLER ordered and beyond the four tractors: the others cannot pass it.
5. **A catapult is blocked** by a jet that stands in its area until its tow has begun, and by one that is on its way there. The area is the ground a launch needs (`deck/catapult-area.js`): from behind the jet's place to the edge of the deck its
   track leads over, as wide as the widest that is launched, the S-3B with its wings open, and half a metre more on each side. What is parked counts by its outline, wings folded. On 2026-12-28 the tanker opened its wings on catapult 1 and hit the
   Hawkeye on the place F1, 15 m beside the track: the track alone, 7 m to each side and 95 m long, had been looked at. While the deck is set for a launch nothing stays in the area of any catapult, for both at once in none of those clear of the
   landing area, and no tow crosses one that launches. F1 and F2 are filled by nobody any more (HANDLER may still name them); a new place F3, 20 m aft of F1, takes their turn. A test holds every place against every catapult and type.
6. **The ship says which windows the deck misses** (`deck.late`, in the picture): from the moment a window is set until its deck is ready, with the minute it will be, also when nothing has begun to move. For later windows it is thought that each
   one before is flown for all its minutes.
7. **She says why a recovery's tanker cannot take off** (`missing`, which her Positions were sent already and nobody drew). New: a tanker that stands on deck counts too. `NO_LAUNCH`: no launch before that recovery; `NO_CATAPULT`: jets stand on
   every catapult that may launch in its window; `NO_WAY`: cold jets stand in every way to those that are free.
8. **Both stand in AIR PLAN's ALARM SUMMARY. They warn and block nothing.**
9. **The ship's own tanker is not started while its catapult's area is not clear**, nor while a tow leads through it. DCS picks the catapult by the spot the aircraft begins on (`catapultOf` in the plan, from DCS's own file), whatever was chosen
   here. That holds back our aircraft only; a pilot is never stopped.

## Consequences

- No change of the wire protocol: `late` is one more key inside a record of the picture, `missing` has more reasons. A client that does not know them shows what it did; the new client shows nothing of them from an older crc-sync.
- The times are the estimate RESPOT uses, good to about two minutes in most of the tests and four in the worst, where jets have to wait for one another. A jet for which there is no way is not in it; the panel names it (`noWay`).
- The tanker taxis by DCS's own rules. `NO_WAY` is our search for its size among the cold jets, pilots' aircraft left out: they move.
- Looking for a way still takes up to half a second of the server's time, as before. That is for the next step, which also replaces the fixed lists of places.

## Does this duplicate anything?

Searched in `crc-sync/src` and `crc-desktop/app/public/js`:

- **A moment for each sample**: `src/par/` and the tracker extrapolate single tracks to now. Neither compares two tracks of one look; `ship/measured/frame.js` is the one place that puts an aircraft on the ship, and it is changed there.
- **Touching**: `way-room.js` has the outlines and the room a planned way needs. `isTouching` uses the same outlines for a jet under way and is the only such test; `rolling.js` had a distance of its own for pilots, which stays, because their wings are open.
- **The catapult's area**: `isOnCatapult` in `geometry.js` was a second, narrower idea of it and is gone. The outlines are `way-room.js`'s, the widths `types.js`'s.
- **Stop, reroute, halt**: HANDLER's `stop` ends a tow for good. `halt` differs in one thing, the jet still has its place to go to; both use `stopAt`.
- **Late**: AIR PLAN's `NOW 0114, PLANNED 0105` is the ship's route, `minutesLeft` and `minutes` are one respot from now. `deck.late` uses their estimate (`minutesFor`, `respotMoves`) and adds the windows.
- **Missing tanker**: `missing` is extended, there is no second list.
