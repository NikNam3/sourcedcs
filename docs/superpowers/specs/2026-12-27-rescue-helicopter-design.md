# The rescue helicopter (plane guard)

2026-12-27. crc-sync flies the carrier's plane guard helicopter itself, in place of the mission's script (MOOSE `RESCUEHELO`). Decision: ADR 0230. Model: the recovery tanker (ADR 0225).

Why: on 2026-12-27 no player could launch from any catapult while the script's SH-60B stood at the bow between catapults 1 and 2; when it was replaced and stood at 56 m ahead, 32 m left, launching worked again.
That it was the cause is likely, not proven.

## 1. What it does

| When | What |
|---|---|
| 35 minutes before a window, no window running | it appears on the aft port spot with its rotor turning, and leaves at once |
| until its first window opens, and while a window runs | it flies the plane guard pattern on the starboard side, 300 ft |
| between two windows | it stays up when the next one begins within 50 minutes; else it lands |
| after the last window | it lands, and is taken off the deck a minute later |

- 35 minutes, because players appear 28 minutes before a launch and its spot lies on two of theirs (7 and 8). It is gone before they come. A window planned later than that: it is put up to 8 minutes before it opens, if the spot is free.
- 50 minutes, because landing, clearing the deck and going up again 35 minutes ahead take about that long.
- **It never stands on deck while a window runs.** A window that opens with it still on deck: it is taken away. One that runs without it: it stays below, and the ship has none for that window.
- It lands when the window is over, which is when the last jet is down (CV NATOPS 5.6.1: helicopters after all fixed-wing aircraft).
- Low on fuel it goes home between two windows, lands, and the next one is a full one. Only when nearly dry does it leave in a window.
- Sent home and a window is suddenly near (15 minutes) or open: it goes back to its station.

## 2. The station, and where it is from

CV NATOPS, NAVAIR 00-80T-105 (15 July 2004), public copy:

| What | Where | Used |
|---|---|---|
| The plane guard's pattern: starboard, a right-hand racetrack between 045 and 110 degrees relative, the turn on an arc of 3 to 5 NM, 1 NM abeam at its nearest, 300 ft | 3.6.2, figure 3-3 "Starboard Holding Pattern"; glossary | all of it, the arc at 3 NM |
| 80 knots | 5.2.3 | 80 kt over the ground (ours: the book does not say over what) |
| The same by night in visual conditions | 5.4 (Case III, helicopters) | one pattern, day and night |
| Nothing within 1 NM of her, nor 340 to 020 out to 5 NM, nor 150 to 190 out to 3 NM while she launches or recovers; at most 400 ft on her starboard side | 3.6.3, figure 3-4 | the pattern keeps out of all three |
| Not from 360 to 090 on the starboard side within 5 NM when jets with forward firing ordnance come back | 3.6.1, warning | **not flown**: nobody tells crc-sync what a jet carries |
| Within 20 NM by day, 10 by night, when it does another job at the same time | 3.6.2 | not needed: it has no other job |
| A departing helicopter leaves to port and does not cross the bow | 4.6.1 | it leaves over the port quarter and goes round astern, before the window opens |

The script flew 200 m ahead and 240 m to starboard at 70 m: inside the mile that has to be clear. Nothing here is from NAVAIR 00-80T-120.

## 3. The spot

DCS puts a helicopter on one of eight spots of its own (its file `USS_Nimitz_RunwaysAndRoutes.lua`, `HelicopterSpawnTerminal`), metres ahead and right of her middle. Against our deck plan (`plans/nimitz.js`):

| DCS spot | Place | In the way of |
|---|---|---|
| 1 | 147 / -0.2 | catapults 1 and 2: the bow, where the script's stood |
| 2 | 113 / -10.3 | catapult 2 |
| 3 | 55 / -31.5 | the landing area, the end of catapult 3 |
| 4, 5 | 20.6 / -28.8, -8.9 / -28.8 | catapults 3 and 4 |
| 6 | -39.7 / -28.8 | the start of catapult 3, catapult 4, its rotor the landing area |
| **7** | **-100.6 / -31** | no catapult, not the landing area. Elevator 4 with the players' spots 7 and 8 |
| 8 | -94.8 / 32.2 | elevator 3 with spots 9 and 10; starboard |

**No spot of DCS's is free of everything.** Number 7 is the aft port one and the only one that blocks no catapult; the time table above keeps it off the players' spots when they need them. The free places farther aft (S1, S2 of our plan) are
none that DCS starts a helicopter from.

DCS does not take a wish: for aircraft it used the lowest free spot, whatever was asked (12 of 12), and a display object on a spot shuts it (7 of 7). So spots 1 to 6 are shut for some seconds with display helicopters, only those with nothing on them, all in one go; then it is made;
DCS itself takes them away again after 20 seconds, also when crc-sync has died. Nothing is put within 18 m of a pilot or 50 m of a tow: then it is asked again every 20 seconds. If it still stands elsewhere, it is taken away after three seconds.

**One change to the deck plan.** For a recovery the deck was filled from the end of a list that ended with spots 7 and 8, so the two Hawkeyes went there, and no helicopter would ever have gone up before a recovery alone. Both are off that list now;
18 places are left for 17 jets. HANDLER can still tow a jet there: then the helicopter waits (`SPOT_TAKEN`).

## 4. On FLIGHT DECK, and side 612

While it stands on deck it is one of the units on deck (`lookups.deckUnits`), as a player is: the panel draws it, tows keep clear of it and wait for it, elevator 4 does not move, spots 7 and 8 are not offered.

**It is 612.** The rule for players does it without a new one: an aircraft that appears takes the place of a jet of the wing of its type (`deck-due.js`), so 612 leaves the hangar and is OUT; when it is gone from the deck after landing, 612 is below again. There are never two.

## 5. What DCS is told

All through `src/dcs-orders.js`, patient, one open order for each helicopter.

| Order | When |
|---|---|
| shut | the display objects on spots 1 to 6, with DCS's own timer to remove them |
| spawn | the group `CRCRES-<ship>-<side>`, parking hot, full of fuel. Is there one of that name, nothing is made |
| route | 25 minutes of the pattern along her planned track; a new one when it is 0.4 NM off its way, the plan has changed or it ends |
| home | land on her |
| fuel | read, once a minute |
| remove | after landing, or on the wrong spot |

**After a restart** nothing is remembered. For 20 seconds nothing is ordered; then the group is found by its name: in the air it gets a way or is sent home, on deck it is taken away if nobody needs it or it has not left after 8 minutes. None is made while one is there.

## 6. Not known until tried in DCS

| Not known | If it is not so |
|---|---|
| How high over the deck DCS has an SH-60B that stands (a jet's height is known) | up to 6 m above a jet's it counts as standing |
| Is a helicopter's spot also the lowest free one, and does a display helicopter shut it? | it stands on the wrong spot: away within seconds, `WRONG_SPOT` in the log, again later and later |
| Does it appear on a ship that sails? (The script's did; cold jets on a made-up ship did not) | `NOT_SEEN`, the same |
| Do the display objects disturb? One appearance of a group of them was fine for the jets | they come at most once for each start |
| Does it leave by itself, over port? | 8 minutes on deck: away |
| Does DCS's SH-60B follow a way with places a mile apart at 80 kt? | it is measured each second; off by 0.4 NM or 2 minutes late it gets a new way, at most every 2 minutes |
| Does it land on her, and where? The script's author found that it does not always; DCS's file has her landing point at -104 / -33, next to spot 7 | sent again after 15 minutes. Where it lands it stands a minute, with no window running |
| Its fuel flow | the fuel is read, not worked out |
| Does DCS launch players again with it in the air? | the reason for all this |

If DCS will not start it from spot 7, the way out is to make it in the air beside the port quarter: one change in the Lua. Not built.

## 7. Modules

| File | Job |
|---|---|
| `src/ship/rescue/tuning.js`, `pattern.js` | pure: the numbers; the pattern in the ship's frame and the way onto it |
| `src/flight-runtime/ships/rescue/when.js` | pure: put, stay, go home, by the windows and the fuel |
| `…/rescue/spot.js` | pure: whether the spot is free, and which others are to be shut |
| `…/rescue/dcs-rescue-lua.js` | its Lua |
| `…/rescue/index.js` | once a second: looks, decides, orders; who stands on deck |
| `src/facility/schema-ship-rescue.js` | `rescueHelicopter` in the facility file |

Shared with the tanker, moved out of it:

| File | Was in |
|---|---|
| `src/ship/flown/frames.js`, `way.js` | `ship/tanker/`: where the ship will be, where one is on its way |
| `src/ship/flown/round-ship.js` | `ship/tanker/pattern.js`: a shape in her frame, walked as she sails |
| `src/flight-runtime/ships/flown/dcs-flown-lua.js` | `tanker/dcs-tanker-lua.js`: spawn, route, home, fuel |
| `…/flown/orders.js` | `tanker/orders.js`: one open order, later and later, points through the wind |
| `…/flown/slot.js` | `tanker/slots.js`, `tanker/index.js`: what is remembered; appeared, not appeared, gone; settling after a start |
| `…/flown/keep-way.js` | `tanker/pilot.js`: whether a way still holds |
| `src/facility/schema-ship-flown.js` | `schema-ship-tanker.js`: side, callsign, frequency |

## 8. Does this duplicate any existing or new system?

Searched 2026-12-27 in `crc-sync/src`, `crc-desktop/app/public/js`, `tools/`.

- **Its own pilot?** Its decisions, yes: the tanker's hang on the flight records (which recovery, who is sent, the hawk, the hose), the helicopter has none of that and lands by the windows. Everything below the decisions was the same and is shared (section 7).
- **`steering.planeGuard`, `CVN72 GUARD DDG1`**: the escort astern as plane guard. CV NATOPS has both side by side (figure 3-5: a helicopter and a ship in lifeguard station). So the helicopter's key is `rescueHelicopter`, another word.
- **The wing's H60 612**: the same helicopter, not a second one (section 4).
- **The traffic's pilot**: published routes at airfields, as ADR 0225 says.
- **The deck's display objects** (`ships/deck/`): their Lua keeps them there until they are taken away by name. The ones here are gone by DCS's own timer. Six lines; not worth a common module.
- **The mission's script**: must go (section 10).

## 9. Left out

- **A ship aircraft record, a flight strip, a voice.** No controller works it: the air officer has it, and there is nothing to tell it. It is on radar as any aircraft.
- **A rescue.** It does not fly to an ejected pilot, as the script did (5 minutes over the place). The human's list does not ask for it; CV NATOPS 3.6.4 does. The next step if wanted.
- The escape from the forward sector for live forward firing ordnance (section 2).
- Why it is not up is in the log only, not on a panel.
- Side number, callsign, frequency: `612`, `ANGEL51`, 307.5 as in the mission. Nobody answers there.

## 10. The mission

Remove, both, before `rescueHelicopter.orders` is switched on; else there are two:
1. The trigger 22, "INITIATE RESCUE HELO", event "mission start": `RescueheloAbraham=RESCUEHELO:New(UNIT:FindByName("CVN-72 Abraham Lincoln"), "Rescue Helo") RescueheloAbraham:Start()`. In the file it stands in `trig.actions[22]`, `trig.conditions[22]`,
   `trig.flag[22]`, `trig.events["mission start"][22]` and `trigrules[22]`: easiest removed in the mission editor, which renumbers.
2. The late activated group "Rescue Helo" (unit "Angel 5-1", SH-60B, 307.5 MHz).

Must stay: the carrier as a unit of the mission (type CVN_72, alone of her type). MOOSE, if other scripts use it. To add: nothing. No helicopter `CRCDECK-CVN72-612` either: 612 is a display object.
Static objects must be off the aft port spot (elevator 4).

## 11. Switching it on

`ships.CVN72.rescueHelicopter.orders` to `true` in the state copy of the facility file, restart crc-sync. A state copy made before this has no `rescueHelicopter`: add the block of the shipped file. `deckPlan` must be there; its `orders` may be `false`.
