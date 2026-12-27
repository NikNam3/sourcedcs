# 0223: What DCS shows of a ship is measured once a second

**Status.** Accepted (2026-12-27). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md` §5, 7 and 9, its state page
(machines C, S, F; events A1 to A5, A8, A10); backend step 3 (`docs/superpowers/plans/2026-12-27-carrier-backend-3-dcs-sensing.md`). Extends
[0219](0219-a-ship-is-a-place-with-catapults-of-her-own.md), [0220](0220-an-aircraft-at-a-ship-has-its-own-record.md),
[0221](0221-the-ships-route-follows-her-windows.md) and [0222](0222-facsfac-nicosias-sectors-and-a-ships-own-area.md), which waited for it.

## Context

The states of a ship and her aircraft ask what is really happening: is she steady in the wind, has a jet left the deck, did it touch, is the
landing area clear. crc-sync knew airfields only.

## Decision

1. **Positions are the source, not DCS's events.** DCS sends every moving unit once a second. That is enough to tell a launch, a trap, a bolter and a
   wave off, and it also works after a restart, when an event would have been missed.
2. **The measuring is pure** (`crc-sync/src/ship/measured/`): a memory and a second's picture in, the next memory out. The one impure part is
   `src/flight-runtime/ships/`: which unit is which, the ticker `ships` (before the world feed's, which opens a window by what she does), and
   sending. Nothing measured is stored.
3. **A facility file says which ship she is and how her deck lies** (`dcsType`, `deck.shape`). Two ships of her type in a mission are none, said once
   in the log: never a first match.
4. **What DCS shows is told as the world inputs of 0219 and 0220**, each against the world as the one before left it. An approach, a launch and a
   landing are told once each, since a controller may have decided something in between (a wave off stays one).
5. **Gone means gone from a live picture.** A unit away for 30 s while the others are there is lost; an empty picture is a lost link, and nothing
   ends or closes. A ship that is not in a picture 30 s old is lost too, so one sunk while crc-sync was down is noticed.
6. **After a restart in a window she is STEADY at once.** The window could only have opened with her steady. Without a window the 5 minutes start again.
7. **Unknown stays unknown.** No weather makes nobody STEADY and ends no STEADY; no grid convergence, no place.
8. **The alerts ask her.** Two of her aircraft have CV NATOPS 4.3's minima, none in her pattern; the low altitude alert is off on her final, in
   her pattern, within 2 NM and for 3 minutes after a launch. A stranger beside them keeps the usual minima.
9. **Helicopters are left out**, so that nothing takes the rescue helicopter for a jet. Whoever wants them adds them in `ships/find.js`.

10. **A final has a height and a speed.** Only a jet near her glidepath or under it, below 220 kt, is on it: a jet high above, or coming down fast for the
   break, is not. A climb is a wave off only above the glidepath.
11. **The wind limits have a margin**: 0.5 kt to become right, 1.5 kt to stop being right, since a ship does not hold her speed to the tenth.
12. **Dropped, diverted or handed away on the final stays so** for that approach. If the jet lands all the same, the landing area is foul and it is a
   new aircraft on deck.

## Measured (2026-12-27, read only)

Aircraft at rest on deck stand at 22 m, on every spot seen. Wind at 20 m is 1.157 times the mission's ground wind, on two days. The landing strip's
"start point" in DCS's deck file is its middle. The escorts of the squadron's mission are in the carrier's own group. The parts of a second's look at
290 units took at most 8 ms; the coast is worked out in 25 ms at the first question after a mission load.

## Not taken

- DCS's takeoff, touch and landing events: a second source for the same thing, silent after a restart.
- The deck in a config by ship type: the angle of the landing area is in the facility file already, and one ship has one deck.
- Side numbers from DCS: it does not send them. An aircraft keeps the one it had at her last.

## Consequences

- Backend 4b gives the escorts' stations (`stationsOf`); until then they have a place and no state. WAITING (S3) is an order's, so it is told there.
- Clients are sent none of this yet: that comes with the panels and the wire protocol.
- Two samples can be a second apart: up to 12 m along her course at 24 kt. Heights are not touched by it, so a touch is told by height.
- Not covered: a flight not yet tied to its radar track gets a second record when it comes down; a player who crashes on approach and is back on deck
  within 30 s counts as landed.
- No facility file ships a ship yet, so nothing runs in production.
