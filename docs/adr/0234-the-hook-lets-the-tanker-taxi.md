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

## Does this duplicate an existing system?

`leaveSpot` (ADR 0229) sets the same status to 15 for jets that never leave; it shares the way to the ship's tower. The airfield side has its own status (`drive`'s `tower`),
which knows airfield towers only; reading the status is now one function for both.

## Not known

How long an S-3's engines take in DCS, so whether three minutes are enough after a cold start. A whole launch from the ship by an aircraft crc-sync made has not been seen yet.

## Amended 2026-12-29: to the catapult that launches

DCS sends an aircraft to a catapult by the spot it stands on, whatever PRIFLY opened. Its tower keeps the number with the aircraft; changed in the same moment as it is told that it
may taxi, before DCS has worked out its way, it goes to the one we name (tried: from the same row of spots one left from catapult 1 as DCS chose, one from 2 as told. Changed while it
taxies it does nothing good). So `deckTaxi` takes a `catapult`, and `hello` says `catapult = 1`.

`catapultFor` (`flight/ship/deck/to-catapult.js`) names it: DCS's own choice while that one launches and is clear, else another that launches, is clear and has a way. With an older
hook all is as it was: DCS chooses, and the tanker waits until that one is clear. Catapults 3 and 4 are not tried.

An S-3B's engines need 171 s from the start until it may taxi. A jet beside its way stops it for as long as it stands there, and it goes on by itself when that is gone.
