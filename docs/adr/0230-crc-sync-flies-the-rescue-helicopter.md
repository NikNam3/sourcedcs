# ADR 0230: crc-sync flies the rescue helicopter

Date: 2026-12-27 · Status: built, not tried in DCS · builds on ADR 0224 (orders to DCS), 0225 (the recovery tanker) and 0227 (the flight deck) · design: `docs/superpowers/specs/2026-12-27-rescue-helicopter-design.md`

## Context

A script of the mission (MOOSE `RESCUEHELO`) flew the plane guard helicopter. On 2026-12-27 its SH-60B stood at the bow between catapults 1 and 2, no player could launch from any catapult, and launching worked again when it stood elsewhere. That it was the cause
is likely, not proven. The script knows no windows, no deck and no air plan.

## Decision

1. **crc-sync flies it**, one for each ship whose facility file has `rescueHelicopter` with `orders: true`. Shipped with `false`: DCS is told nothing.
2. **Its spot is DCS's helicopter spot 7**, aft on the port side (100.6 m astern of her middle, 31 m left). It is the only one of DCS's eight on that side that is clear of every catapult and of the landing area. It is on elevator 4 and the players' spots 7 and 8.
3. **It is there for a few minutes only**: put on deck 35 minutes before a window with its rotor turning, which is before players appear, and up at once. **While a window runs it is never on deck**: it is taken away, and that window has none.
4. **The lower spots are shut** for 20 seconds with display helicopters, because DCS takes the lowest free one whatever is asked for. DCS's own timer takes them away. If it stands elsewhere all the same, it is taken away after three seconds.
5. **It flies the plane guard's pattern of CV NATOPS** (NAVAIR 00-80T-105, 3.6.2 and figure 3-3): starboard, between 045 and 110 degrees relative, 1 NM abeam, out to 3 NM, right turns, 300 ft, 80 kt, by day and night.
6. **It lands when the window is over**, unless the next one begins within 50 minutes. A minute after landing it is off the deck.
7. **It is the wing's helicopter 612.** On deck it is one of the units with a pilot, so by the rule for players 612 is out while it is there and below again afterwards; tows wait for it, elevator 4 does not move.
8. **It has no record, no strip and no voice.** Nobody controls it. It is known by its DCS name, so a restart neither loses it nor makes a second one.
9. **What it shares with the tanker is shared code** (`src/ship/flown/`, `src/flight-runtime/ships/flown/`, `src/facility/schema-ship-flown.js`), moved out of the tanker without a change to it. Its decisions are its own (`src/flight-runtime/ships/rescue/`).
10. **Spots 7 and 8 are off the list for a recovery** (`plans/nimitz.js`): the Hawkeyes stood there. HANDLER may still tow a jet there; the helicopter then waits.

## Does this duplicate an existing system?

No (searched 2026-12-27 in `crc-sync/src`, `crc-desktop/app/public/js`, `tools/`). The tanker's pilot decides by flight records, which the helicopter has not; what lies below the decisions is shared. `steering.planeGuard` is the escort astern, another unit with the same duty,
hence the other name. The mission's script must go: with both there are two.

## Known gaps

- Nothing of it was tried in DCS; each point that is not known, and what happens then, is in the design, section 6.
- It does not fly to an ejected pilot, which the script did and CV NATOPS 3.6.4 asks for.
- It stays on its station when jets come back with live forward firing ordnance (CV NATOPS 3.6.1 wants it elsewhere): crc-sync does not know what a jet carries.
- A window planned less than 8 minutes ahead has none, unless it is up already.
- Why it is not up is in the log only.
