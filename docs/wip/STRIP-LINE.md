# Several actions on one line

Approved by the human 2026-12-15 (H290). Branch `sm-s3`. Plan: `STRIP-LINE-PLAN.md`.

**Why:** one radio call is one line. "Turn left 090, maintain 6,000, speed 210" is `V11 L090 060 S210`.

## Approaches

- **No separator (picked).** The grammar says where an action ends: whatever is one command today stays one command, and the
  next action starts behind it. Costs a splitter that knows the flight.
- A comma between actions. Never unclear, but a key more on every line, and the grammar already knows the ends.
- The client splits. Rejected: the client holds no rule (H197).

## What the controller gets

| Line | Actions |
|---|---|
| `L090 060 S210` | heading with altitude, speed |
| `C SID 060 E 240 10M GC` | clearance, SID, expect, contact ground |
| `L090 ILS 05 030` | vector to final; the strip shows the approach, as after two entries today |
| `GA 030 L090 AP` | go around, altitude, heading, contact approach |
| `T A B 05 LC` | taxi, contact tower |

1. **Longest first.** An action takes as many words as the grammar takes for one command.
2. **All or nothing.** One action refused: nothing is entered, the line stays, the message names that action.
3. **One history item.** One Ctrl+Z takes the line back; superseded (H95) when anything it wrote changed since.
4. **Left to right**, each action on what the ones before it left. So a handoff goes last: `LC 240` can be refused.
5. **No action wipes out an earlier one** of the line: `S210 S250`, `ILS 05 L090`, `KEMER L090` are refused. What leads to
   the later one is no contradiction: a heading or a direct before an approach (5-9-1, 5-9-4, 4-8-1), a direct before a hold,
   climb-out instructions behind an approach (4-8-12).
6. **Said in one line is said together.** An altitude and a crossing both stay, in either order (4-5-7), and a speed said
   with an approach clearance is restated (5-7-1 e). Entered one after the other, the altitude still cancels the crossings
   (4-3-2 e) and the approach clearance the speed.
7. **`R` and `CO` go last**: free text.
8. **`CW AP` at the end** is for every action of the line.
9. **Suggestions** follow the action being typed. Words behind a callsign (`V11 L…`) get none, as today.
10. Each action is made as the Position that may make it, when the controller holds it (the server's choice now, not a second
    message of the client's). The item is under the first action's Position.
11. A runway's words (`05 HFR`) stay one per line.

Fixed with it: a taxi route stops at an altitude, heading, speed or Position, and a route at the first word that is no fix or
airway. `T A B 05 240` made `240` a taxiway. `L090` has the shape of an airway, and an airway joins two fixes, so a typed route
does not end in such a word.

12. An action says what it changes on its own fact or names. What follows from it is no instruction: `GA` puts a flight on the
    missed approach, and `GA 030 L090` gives it another heading (P/CG GO AROUND).

## Anti-goals

Guessing between two meanings (asked, with whole lines to pick from); a rule in the client; a second entry path.
