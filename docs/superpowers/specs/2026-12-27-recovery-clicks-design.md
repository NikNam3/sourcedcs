# A recovery with two controllers, and nothing typed at the ship

Date: 2026-12-27. Status: built 2026-12-27 for crc-desktop 2.14.4 (the human: "yes", the receiver still takes each jet).
Mockup: `2026-12-27-four-jet-recovery/index.html` (four human jets, two controllers, every press and every call; today beside proposed).
It is the other half of the launch (`2026-12-27-ship-identity-and-launch-design.md`, "Launch").

Rule (the human, 2026-12-27): nobody at a Position of the carrier has to type a command or open STRIPS. The panels are obvious to use.

## What ours does today

The handoffs were run in crc-sync's engine with the shipped facility files; the rest is read in the panels' code.

| Needed | Today | |
|---|---|---|
| take a jet another controller offers (FACSFAC to STRIKE, MARSHAL to PRIFLY) | the strip and the space bar | **no ship panel has it** |
| "it has checked in with me" after that | the strip, `CI` | **no ship panel has it** |
| due regard | the strip, `DUE` | in the launch step, being built |
| minimum fuel, urgency | the strip, `MINFUEL`, `PAN`; the menus have EMERGENCY only | **no ship panel has it** |
| two jets on one flight, or apart again | the strip, `FORM`, `X FORM` | **no ship panel has it** |
| refuse an offered jet | the strip, `UN` | **no ship panel has it** |
| back on the launch list after `X LIST` | `LIST` | **no ship panel has it** |
| undo | STRIPS | **no ship panel has it** |

A handoff between two Positions of one controller moves at once, without accept and check-in. So the first two show only when two people work, or FACSFAC is staffed.

Clicks and keystrokes for four jets: Case III 85 and 32, Case I 64 and 48. Proposed: 28 and 12, 19 and 12.

## Design

One idea, as on DEPARTURE: **the next thing stands dotted in the cell where its answer will stand. One press says it.** The menus stay for what is not the ordinary way.

1. **An offered jet has a line at the receiver**, its side number dotted. A press takes it. The menu has UNABLE.
2. **Its first call is one press:** the fuel cell is dotted; the press asks the fuel, and Enter says all of it: it is on this frequency (`CI`), friendly (`SWEET`), checked in with that fuel (`CKIN 5.5`). Without a fuel state: Enter alone.
3. **MARSHAL gives angels, time and approach with one press**, as it is one transmission. The system proposes the lowest free angels, the time as today, and A and B by turns. Each can still be pressed and changed alone, before and after.
4. **ESTABLISHED and COMMENCED** are dotted in their own columns (HD/TM, COM/TM), one press each.
5. **To the approach:** once it has commenced its letter is dotted (`▸ A`), one press.
6. **Case III ends there.** The jet stays with its approach until it is aboard, also after a bolter; nobody hands it to PRIFLY.
7. **Case I:** `TOWER` is dotted once it has its angels. PRIFLY takes it and it is checked in with one press (1 and 2 together: nothing is left to ask).
8. **The landing area is prepared by itself** when the ship is on the wind for a recovery and no jet stands in it. PRIFLY's green stays a press: it is the Air Boss's decision.
9. **The menus get what is missing:** MIN FUEL, URGENCY, FORM UP WITH …, BREAK UP, BACK ON THE LIST, UNDO.
10. **A guard test:** each word the server takes at a ship has a place in a panel, or stands in a short list with its reason.

## Does this duplicate any existing or new system?

Searched in the code.

| New | Exists already | So |
|---|---|---|
| dotted next step | `m-sug` cells in MARSHAL and DEPARTURE, `picture.proposed` from `ship/proposals.js` | angels and approach are two more proposals there |
| one press, several words | `enterLine` takes several actions in one line, for one subject | a press that writes to the jet and its flight sends two lines; the server takes or refuses each |
| take, unable | the request's `grant` and `unable`, sent by STRIPS (`flight-ws.js`) | the panels send the same message |
| undo | `flight-undo` | the same message |
| landing area prepares itself | `ship/due.js` closes it by itself | one more input there |

## Open

1. Point 2 takes the friendly check and the check-in as one press. In real life they are two calls to two people (Red Crown, then Strike). With one controller for both it is one. When Red Crown comes with tactical, the friendly check goes there.
2. Between two Positions of the ship worked by two people, does the receiver have to take the jet? The human's rule (H205) says each transfer is an offer. The mockup keeps that.
3. Not tried in DCS: whether four pilots keep to this pace.
