# 0203: The label is worked from the map

**Status.** Accepted (2026-12-23, human: EuroScope's tags "similarly", then "make sure you implement the label state machines properly").
Builds on ADR 0088 (the STARS blocks), 0164 (the drawn heading), 0200 (the Center label) and 0201.

## Context

EuroScope's detailed tag is where a controller works: every value of it is clicked, and picked from a list. Ours had a popup to type into.
What a label was doing was spread over four memories in `atc-scope.js` and five fields of each map, so two exchanges about one flight could
get in each other's way: a click stepped a handoff that was not drawn while the point-out was what stood on the scope.

## Decision

1. **Two state machines, each one table.**
   - `contact-state.js`, one per scope: `PRIMARY`, `CODE`, `OTHER`, `OPENED`, `OFFERED`, `MINE`, `SENT`, `SENT_READ`, `POINTED_OUT`,
     `POINT_OUT_TAKEN`, `POINT_OUT_READ`. The server's facts choose the state; only what was read here is kept here. The table says the
     block, the colour and what a click does, so a click always steps what is shown. Alerts stay beside it (`atc-scope.js`): they open a
     block and are acknowledged first, whatever the state.
   - `maps/label-machine.js`, one per map: `IDLE`, `HOVER`, `PRESSED`, `MOVING`, `TURNING`, `MENU`. An event a state does not name changes
     nothing. Under an open popup the label stays open; a contact that goes takes every state with it.
2. **Center and Approach alike.** An Approach block stays STARS's; under the pointer it opens as the Center label does. STARS has no such
   label: ours.
3. **The values.** Level and speed: a list, at the assigned value or the present one, beside the typed field. Next fix: the fixes ahead with
   their times, which stand on the map too while the list is open. Heading: dragged, a line from the aircraft (0164 §3: magnetic, 5 degrees,
   Esc or a lost window gives it up); clicked, its field. Callsign: Accept, Unable, Stand by, and to whom it can go. Next sector: to whom.
4. **No rule in the client.** What may be changed is the server's `options`, the words are its `flight-suggest`, a pick is an entry as typed,
   and a refusal stays in the popup. A value nobody here may change is not lit and does what the rest of the label does.
5. **A click on a value that opens something does only that**, and selects the flight. The rest of the label and the target do what they did:
   one click there still accepts a handoff.

**On frequency** (2026-12-25): a `•` begins the label while the pilot is on one of this controller's frequencies (the `frequency` fact is
`ON_FREQUENCY` there), whoever holds control. It is ERAM's VCI ("checked in on frequency", vNAS CRC's ERAM manual); there the controller sets
it, here the strip's check-in does. The Ground map has none.

## Left out

Exit levels and exit points between sectors (an LOA's, said on the landline). The assigned climb rate: no fact holds one. A tag editor:
everybody reads the same label.

## Does it duplicate anything?

The lists are in the strip field's popup (`field-editor.js`), the menu's words and answers are the strip menu's (`strip-menu.js`), the
heading line is 0164's drawing (`map-layers-gestures.js`), unused since the state-model rework. `label-drag-gate.js` went into the machine.
