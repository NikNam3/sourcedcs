# 0234: the hook lets the recovery tanker taxi

Status: accepted, 2026-12-28. Amends ADR 0225 (the recovery tanker), uses ADR 0221's hook.

## Context

A ship's tower in DCS keeps a status for each aircraft: 3 waits, 4 and 6 start their engines, 8 is ready to taxi, 9 taxies, 13 and 14 are on the catapult, 15 is away.
On the live server on 2026-12-28 the recovery tanker stayed at 6, for as long as anybody waited, with a cold start and when it was made with its engines running.
Told 8 by hand, DCS cleared it within seconds: it taxied to catapult 1, unfolded its wings and began its launch (it then hit a jet parked beside the catapult, ADR 0233).
Why DCS does not go from 6 to 8 by itself is not known. The jets parked around it were not the reason: with all of them marked as away it still stayed.

## Decision

- The hook has one more question, `deckTaxi { shipId, id }`: a tower's 6 becomes 8, any other status is left alone. `hello` says `taxi = 1`, so an older hook and a newer
  crc-sync, or the other way round, go on as before.
- crc-sync asks it for the recovery tanker only, three minutes after its start and at most every ten seconds, and only while the tanker may start: its launch window is
  open, a catapult launches, nobody holds it, and the catapult DCS sends it to has its area clear (ADR 0233).
- After that DCS does everything itself. Nothing stops it any more.

## Amendment 2026-12-29: which catapult

DCS sends an aircraft from each of a ship's spots to one catapult (`USS_Nimitz_RunwaysAndRoutes.lua`, `TaxiForTORoutes`; `catapultOf` in the deck plan). Tried in DCS on
2026-12-29 with an S-3B: from spot 5 it went to catapult 1, from 6 to 2, from 7 to 3, from 8 to 4. Another number written into the tower's record changes nothing, the way is the spot's.

- **The catapult is chosen with the spot** (`spotFor`): the first free one from which DCS sends it to a catapult that launches, or may launch in that window, with nothing in its
  area and a way there past the cold jets.
- DCS takes no wish for a spot (`parking` is ignored on a ship): it takes the first one with nothing on it, a frame after the call. So the free ones before it get a display
  object of the tanker's size in the same call, which DCS's own timer takes away after five seconds. A small object does not hold a spot, a second aircraft only once it has stood
  for a second.
- PRIFLY opens another catapult while the tanker's engines are off: it is taken away and put on a spot for that one. With its engines on it stays. Without a right spot it goes where DCS
  sends it, as before.

## Does this duplicate an existing system?

`leaveSpot` (ADR 0229) sets the same status to 15 for jets that never leave; it shares the way to the ship's tower. The airfield side has its own status (`drive`'s `tower`),
which knows airfield towers only; reading the status is now one function for both.

## Not known

An S-3's engines take 171 s in DCS until the tower has it at 6. Launches seen on 2026-12-29: catapults 1 to 4, with the hook's `deckTaxi`. Not tried: a spot other than 5 to 8.

## Amendment 2026-12-30 (live event)

The tanker drove into a player sitting on its catapult: a unit on the catapult's start was not counted. It is not started now while another pilot sits there, or stands within 11 m of the way the plan says DCS drives it from its spot. Once started nobody stops it, so a pilot who moves into the way afterwards is still not seen.
