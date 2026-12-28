# ADR 0231: side numbers and squawks are fixed, a launch deck is full, and two Positions held at once stay two jobs

Date: 2026-12-27 · Status: built, not tried in DCS · builds on ADR 0088 (the ATC scheme), 0201 (maps), 0210 (top down), 0220 (ship aircraft), 0227 and 0229 (the flight deck) · design: `docs/superpowers/specs/2026-12-27-ship-identity-and-launch-design.md`

## Context

Nobody at the ship could say what a pilot is to squawk without the STRIPS panel, and somebody had to type his side number. A recovery planned with ASAP had no event number. The deck held fewer jets than a real one before a launch. And a controller who held a
Center and STRIKE saw the Center map drawn half as STRIKE's: the ship's search radar is `TACTICAL` in `sensor-specs.json`, and what it sees was sent as a tactical contact to the whole session; the Center map also stood in for STRIKE's (ADR 0210).

## Decision

1. **A jet of the air wing has one code** (`code` in a ship's `deckPlan.airWing`): 5 and the side number, another where that is one the allocator may not draw (100, 400, 600 and 308). The allocator never draws a code that is kept there. Ours: CV NATOPS leaves the codes to the air plan.
2. **A pilot's side number is the one on his jet's nose** (`onboard_num`), asked of the mission once (`flight-runtime/ships/nose-numbers.js`): DCS tells it of no unit. In a dynamic slot he has none, and is given the cold jet he took the place of.
3. **His flight gets the code while he stands on deck**, not once a clearance names one or he flies, and not while another flight has it.
4. **A recovery is numbered** like the first launch before it that no recovery brings back yet, else with the next number (`flight/ship/events.js`).
5. **15 jets stand on deck for a launch**, two at the stern in the landing area. With four there, three more could not get out by a hand-ordered tow. In a respot jets of one type take each other's places, the deepest place first; else the first ones shut the bow.
6. **Every jet of the wing the mission has may roll.** The first 17 only could, for no reason that still stood.
7. **The map says how a contact is drawn, not the session.** On a TACTICAL map crc-sync's `scheme` holds as in ADR 0088. On a CENTER, APPROACH or GROUND map every contact is drawn as an ATC one (`maps/map-types.js` `isAtcOn`), so its level filter holds for all of them too.
8. **No Center map stands in for a ship's** (`maps/top-down.js`): nobody covers STRIKE. Her map opens at sign-on and can be closed (2.15.1): the rule that the highest map stays open (ADR 0210) is for flights with no other place, and hers are on MARSHAL and STATUS BOARD.
9. **A ship is drawn on her Facility's Approach map, and on a Center map only while a Position her airspace lies in is held** (`maps/ship-maps.js`), which is FACSFAC.
10. **A side number stands for the callsign only while one of her Positions has the flight.** To everybody else the jet is its callsign.

## Does this duplicate an existing system?

No (searched 2026-12-27 in `crc-sync/src` and `crc-desktop/app/public/js`). The codes are the wing's list, the one allocator keeps clear of them. The nose numbers go through the one queue of orders to DCS. The code reaches a flight by the link the ship aircraft already
has. The map rules are in the files that hold them already; `ship-maps.js` is apart because the layer draws and it decides.

## Known gaps

- A jet rolls only if the mission has it: 405, 310, 101 and 102 are display objects until the mission is edited. The Hornet slots need nose numbers of the wing.
- The places at the stern were not tried in DCS.
- The Mode 2 code and a transponder that is off are not modelled for a ship's jet.
