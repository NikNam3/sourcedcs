# Who a jet is at the ship, and a launch with two controllers

Date: 2026-12-27. Status: draft, nothing built. For the human to check.
Mockup: `2026-12-27-four-jet-launch/index.html` (four human jets, two controllers, every press and every call; today beside proposed).

Rule (the human, 2026-12-27): the ship's systems work as the real ones do. Where ours do not, that is a bug.

## What the real ship does

| What | Source |
|---|---|
| Air operations briefs, 2.5 hours before each event, the departure frequency **and the IFF mode and code** | CV NATOPS (2009), prelaunch briefing, item 7b |
| CATCC's radar computer (AN/TPX-42, "CATCC DAIR") holds a list of the flights, typed in up to 24 hours ahead. It matches the beacon reply to that list | NAVEDTRA 14089, DAIR chapter; Navy training plan E-50-8502 |
| It tracks and labels "selected aircraft by aircraft side numbers" | NAVEDTRA 14089 |
| A track can be started and kept on Mode 1, 2, 3, C, or on the bare radar return | training plan, (V)14 improvements |
| Mode 2 is a code "for a specific airframe" | NAVEDTRA 14308 ch. 8 |
| Mode 2 is the air wing's digit and the side number; the pilot cannot change it in flight | **a former F-14 crewman, quoted in a blog. No manual found** |
| Jets launch on the departure frequency, the tower listens in; CATCC keeps advisory control until the next agency accepts, **in every Case** | CV NATOPS 5.13, 5.13.2.1 |
| The pilot calls "up and ready" with gross weight to the tower before taxi | CNATRA P-816 |

So no board shows a squawk because the code is in the computer's list and in the pilot's briefing.

## What ours does wrong

Read in the code, and tried on the real engine with four jets (no DCS).

1. **The ship knows too much.** Side number, place and altitude come from DCS, not from a radar (`ships/picture.js`, client `radar/contacts.js`): also with the transponder off.
2. **Nobody tells the pilot his squawk.** It is drawn at random when the flight is made, and stands on the strip only.
3. **A player's side number is empty** until somebody types it.
4. **A player who appears before the window is planned has no event,** and keeps none when the window comes.
5. **Case I: PRIFLY has the flight, but no key to hand it to FACSFAC.** Only the strip can. NATOPS gives it to CATCC.
6. **Due regard has no key,** and the strip does not offer it: a flight the system makes for a Hornet is not marked military. Typed, it is taken.
7. **The four catapult keys do not matter for a player's launch:** with all four secured the jets still count as launched.

## Design

### Identity

1. **On deck** the line is tied to the DCS unit. The deck crew sees the number.
2. **In the air, on the ship's radars**, a jet with its transponder on answers Mode 2: its side number and, with Mode C, its altitude. The squawk plays no part. Off: a bare return, no number, no altitude. "On" for a player is what SRS says, so without SRS it is a bare return.
3. **A bare return can be tagged by hand** with the jet it is, after the radio. The tag goes when the return is lost.
4. **The lists** (STATUS BOARD, MARSHAL, DEPARTURE) keep their line. What was said (fuel, level, reports) stays; what only a radar knows (distance, place) is empty without a tagged or answering return.
5. **Launch and landing are seen from the deck**, by eye, and stay as they are.
6. **PRIFLY sees with its own eyes** inside the control zone (5 NM, daylight weather): numbers there without a transponder. Ours.
7. **FACSFAC and the shore** see the squawk only.

### Squawk

One fixed code for each side number, written in the ship's file beside the air wing, and in the mission briefing. The flight the system makes takes that code instead of a random one; the allocator keeps the list free for them.
A digit in front of the side number does not work for every jet: codes ending in 00 (100, 400, 600) belong to nobody. So it is a list, not a rule. Fixed codes are ours; the real ones come with each briefing.
A visitor, or a side number that is not in the list, gets a code as today, and a controller reads it out.

### Side number

Read from the jet in DCS if that works (the nose number is a drawn part of the model; **not tried**). Until then typed, as today.

### Launch

1. A jet on the list without an event joins the next launch as soon as one is planned.
2. **Departure has every flight from the catapult on, in every Case.** This replaces the draft of 2026-12-25 (Case I: PRIFLY), which had no source.
3. STATUS BOARD gets a column **UP**: one press on the jet's own cell.
4. PRIFLY gets one key **LAUNCH** for all catapults that may launch. The single keys stay.
5. DEPARTURE shows the next thing in the cell, dotted, as it does with the level: `KILO` under STAT, then `FACSFAC` under PROFILE, or `DUE` when FACSFAC is closed. One press.
6. A flight made for a jet of the air wing is military.

## Does this duplicate any existing or new system?

Searched in the code.

| New | Exists already | So |
|---|---|---|
| Mode 2 | `surveillance/transponder.js`: `transponderOf`, `mode4Of` | a third answer of the same class |
| what a ship's radar may show | `surveillance/presentation.js`, the one place that decides what a session is told | the ship picture asks it; it stops sending what no radar knows |
| tag by hand | `flight-bind` ties a strip to a track; `LINK` ties a jet to a flight | neither names a return for one radar. First try: `flight-bind` from the ship's radar. A new one only if that is not enough |
| fixed codes | `codes/code-allocator.js`; the air wing list in the ship's file | a field in that list, and codes the allocator leaves out |
| UP, KILO, FACSFAC, DUE keys | the words `UP`, `KILO`, `FC`, `DUE` | the keys send those words; no new rule |
| LAUNCH for all | `CAT1 LCH` | sends it for each |

## Order

1. Launch: points 1 to 6. Small, no change of what is known.
2. Fixed codes and the briefing text.
3. Identity on the ship's radars. The largest: RADAR, RACETRACK, MARSHAL and FINAL each checked for what they may know.
4. The nose number, after one try in DCS.

All after #193.

## Open

1. **A player without SRS is a bare return.** Real, but it needs a tag for each such player.
2. Point 6 of Identity (PRIFLY's eyes): 5 NM is my number.
3. The website could show the pilot side number and squawk before joining. Later.
