# ADR 0232: A cold jet is on deck or below for a reason

Status: accepted (the human, 2026-12-28). Amends ADR 0227.

## Context

A respot sent every jet below that found no place in its list. A launch and recovery at once (BOTH) had four places, so eleven of fifteen went down, and
AUTO brought none up again. The human asked what the two decks are for, and wanted no fixed rules: AUTO should do what is best for the ship.

What a ship does (CNA, *USS Nimitz and Carrier Airwing Nine Surge Demonstration*, CRM 97-111, 1998, pp. 12, 44-46, 59-62): the flight deck is where jets are
turned round and fly, the hangar where they are repaired and where ready ones wait that would be in the way. 50 of her 68 aircraft began on deck, 18 below;
14 were broken, and those on deck went below soon. Above 80 % of her room a deck works worse; her crew thought 25 aircraft best. An elevator ran about once a
cycle, and sorties were lost when a ready jet was below.

## Decision

1. **A jet in the way goes to the first place that has room for it, below only when there is none.** BOTH has nine places (`R1`-`R6`, `P1`, `P2`, `13`) that need
   no jet to leave, and those of DCS's places after landing that nobody will need: one is kept for every pilot there is, and two more.
2. **AUTO keeps the stock on deck in quiet time** (`flight/ship/deck/stock.js`): no window within 8 minutes, none running, no tow. A broken jet goes below, if it
   gets to an elevator; those that stand on that one go first. While the deck is set for a launch a ready one comes up, as long as there is a place for it, a spot stays
   free for the next player, and there are fewer than 25 aircraft and spots.
3. **What HANDLER lowered stays below** until the deck is set for something else, as a jet he put somewhere on deck does.
4. **The wing is 27** (it was 21): 15 on deck, 12 of the hangar's 17 places, so five are free. Four begin broken (`downMin` in the facility file) and are ready later.

## Does this duplicate anything?

No. The places, ways, tow times, elevators and marks are ADR 0227's and 0229's; a respot still does the moving. `stock.js` only names the next `lower`, `raise` or `tow`.

## Consequences

- The numbers 8 minutes, two places more and `downMin` are ours. The new places are worked out from the ship's drawing and DCS's guide, not tried in DCS.
- P1 and P2 are behind catapult 4: with them there, nobody should launch from it while BOTH goes on.
- A broken jet that is shut in at the stern stays until others have left; the search for a way is the quick one, so that crc-sync never stands still for it.
- Clearing an elevator takes two jets below and AUTO brings one up on it, so the deck may stay two short of full until the next respot.
- A crc-sync before this one refuses a stored world with `fixedAt` in it, and a facility file with `downMin`.
