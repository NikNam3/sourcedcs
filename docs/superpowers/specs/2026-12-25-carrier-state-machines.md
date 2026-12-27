# The carrier: state machines and radio calls

> **2026-12-26: the states and their transitions are now in `2026-12-26-carrier-state-machines/index.html`** (built from `machines.py` by `build.py`). Where the two differ, that page holds; the radio calls and panel notes here still stand. Waits for the human's three decisions at its end.

**Status.** Draft for the human, 2026-12-25. Belongs to `2026-12-24-carrier-facsfac-design.md` (§8a has the positions). Same form as the appendix of
`2026-12-25-simulated-pilots-design.md`: every change of state with who causes it, what follows and what is said.

Sources: **N** = CV NATOPS (NAVAIR 00-80T-105), **P** = CNATRA P-816 ch. 2, **A** = NAVEDTRA 14342 ch. 11, **own** = no source found, our proposal.
Typed words are proposals. Side number 405 stands for any flight.

## 1. What is stored where

One rule: a thing already on the strip is not stored again.

| Thing | Where | Verdict |
|---|---|---|
| who has the flight, whom it talks to, radar contact | `control`, `frequency`, `radarId` | exist, unchanged |
| heading, altitude, speed, holding, approach, missed approach | `lateral`, `vertical`, `speed` | exist; a fix may also be a bearing and distance from the ship |
| on deck, airborne, landed | `surface` | exists; the ship is a place like a field |
| initial, break, going around | `pattern` | exists; new transition `bolter`, new `spin` |
| fuel emergency, mayday | `emergency` | exists |
| **place in the recovery**: check-in, stack, approach time, fuel state | `recovery` (flight) | **new** |
| **Case** for launch and for recovery | `case` (ship) | **new** |
| **deck** | `deck` (ship) | **new** |
| **Delta** | `delta` (ship) | **new** |
| **marshal radial**, expected final bearing | `marshalInfo` (ship) | **new** |
| course, speed, phase, formation | the ship's planner (`src/ship/`), not a fact: it follows from the windows | **new** |

Departure reports (arcing, established outbound, on top) change nothing on the strip, so they are no states.

## 2. The ship

### 2.1 Phase (from the planner; nobody types it)

`IDLE → TURNING → STEADYING → OPEN → (GAP → OPEN) → TURNING → IDLE or RUNNING BACK → TURNING …`

| Change | When | Follows | Said |
|---|---|---|---|
| IDLE → TURNING | a window is set, or LAUNCH NOW / RECOVER NOW | all ships turn together | - |
| TURNING → STEADYING | on the course into the wind | wind over the deck is checked | - |
| STEADYING → OPEN | 5 min steady, window starts, deck wind in limits (own) | launch or recovery may start | Bridge to PriFly on the ship, no radio |
| OPEN → GAP → OPEN | launch and recovery share one course | deck changes from launch to ready | - |
| OPEN → TURNING | last window over **and** nobody still to recover | runs back or idles | Marshal, if the course changes with flights in the stack: "99, new final bearing 020." (P) |
| any → HAND | BRIDGE takes course or speed | planner waits; the panel says so | - |

A turn never starts while the deck is open or a flight is past commencing (own; the course is locked 20 min before a recovery).

### 2.2 Formation

`IN STATION → CHANGING → IN STATION`. BRIDGE orders it; it ends when every ship is within limits. With the deck about to open: a warning, not a refusal (own).

### 2.3 Case (`case`): one value for launch, one for recovery

| Change | Who | Condition | Said |
|---|---|---|---|
| launch I / II / III | PRIFLY (N 4.1.3, 4.2) | launch III is refused while recovery is I or II (N 6.2 note, 6.3 note) | - |
| recovery I / II / III | PRIFLY | same rule the other way; III with launch I or II is allowed (N 6.4 note) | "99, Case III recovery, …" by MARSHAL (own wording) |

The weather proposes the Case (3,000/5, 1,000/5, night); PRIFLY decides. A flight keeps the Case it was given until Marshal gives it another.

### 2.4 Deck (`deck`)

| From → to | Who | Follows | Said |
|---|---|---|---|
| CLOSED → LAUNCHING | PRIFLY, phase OPEN | launch list is live | - |
| LAUNCHING → FOUL | PRIFLY, or last launch | time to ready deck runs | - |
| FOUL → READY | PRIFLY | Case I: first flight may leave the stack | "99, Charlie." (P; not said in zip lip) |
| READY → FOUL | by itself after a trap; or PRIFLY | next aircraft: waveoff if still foul | LSO: "Wave off, foul deck." (outside CRC) |
| READY → CLOSED | last one aboard | ship may turn | - |

A trap makes the deck foul for a few seconds each time. That is only shown, never typed (own).

### 2.5 Delta (`delta`)

| From → to | Who | Follows | Said |
|---|---|---|---|
| NONE → DELTA n | MARSHAL; even minutes, at least 4 (N 6.4.9) | in marshal: hold, new times. Commenced above 7,000 ft: level at the next lower odd altitude, hold at angels + 15. At or below 7,000: continue | "99, Delta 6." (own wording) |
| DELTA n → DELTA m | MARSHAL | the same again | "99, Delta 8." |
| DELTA → NONE | every flight has a new time | - | new times **from the top of the stack down** (N): "405, expected approach time 34." |

In the Case I pattern PRIFLY gives the Delta: hold the pattern at 600 ft, or 1,200 ft spin if not in it yet (N 6.2.1).

## 3. A flight goes out

| # | State before → after | Typed, or when | Said | From |
|---|---|---|---|---|
| 1 | `surface` PARKED, strip on the launch list | PRIFLY | - (deck signals, not radio) | N |
| 2 | `surface` → AIRBORNE; `control` → DEPARTURE in every Case (since 2026-12-27, ADR 0220) | by itself, off the bow | III: "Departure, 405, airborne." | P |
| 3 | Case I: 500 ft along the ship's course to 7 NM, then climbs | - | nothing | N 5.13.3.1 |
| 3 | Case II: 500 ft to 7 NM, 10 NM arc, departure radial | - | only reports asked for | N 5.13.3.3 |
| 3 | Case III: 1,500 ft or more at 5 NM, 10 NM arc from 7 NM, radial | - | "405, passing 2.5." "405, arcing." "405, established outbound." | N 5.13.2.3, P |
| 4 | in cloud at FL180: `vertical` ASSIGNED | DEPARTURE types the altitude | "405, popeye, angels eighteen." / "405, maintain flight level two two zero." (own wording) | N 5.13.3.6 |
| 5 | on top | - | "405, on top, angels twelve." | P |
| 6 | ready for the mission | - | "Departure, 405, kilo." | P |
| 7 | `control` offered → FACSFAC has it; `frequency` SENT → ON_FREQUENCY | handoff | "405, contact (FACSFAC), (frequency)." | own |
| 7b | due regard: no FACSFAC | DEPARTURE → STRIKE | "405, switch Strike." | own |

Launch interval in Case III at least 30 s (N 5.13.3.4). Shown on the launch list.

## 4. A flight comes back (`recovery`)

`NONE → CHECKED IN → ASSIGNED → ESTABLISHED → COMMENCED → (aboard) NONE`; from COMMENCED a Delta goes back to ASSIGNED.

| From → to | Who | Condition | Also changes | Said |
|---|---|---|---|---|
| NONE, mark FRIENDLY | the Red Crown job, today STRIKE | a step of its own: the IFF answer CRC already has is shown, the controller sets the mark | nothing | "405, sweet/sweet" (P) |
| NONE → CHECKED IN | STRIKE | before 50 NM; stores fuel state, number in flight, faults. Does not wait for the mark (own) | `control` to STRIKE (own: from FACSFAC) | 405: "Strike, 405, Mother's 250 for 55, angels 12, state 2.4. No alibis." Strike: "405, sweet/sweet, Mother is VFR, Case I. Contact Marshal." (P) |
| CHECKED IN → ASSIGNED, Case I | MARSHAL | - | holding overhead, left, 2,000 ft or more | "405, Case I. BRC is 015, expected Charlie time 22. Report see me." (P) |
| CHECKED IN → ASSIGNED, Case II, III | MARSHAL | altitude free, 6,000 ft or more; time free | `lateral` HOLDING, `vertical` ASSIGNED; stores time and A or B | "405, Mother's weather is 600 overcast, visibility 3 miles, altimeter 29.87. Case III recovery, CV-1 approach. Marshal on the 160, 22, angels 7. Expected final bearing 015, expected approach time 22. Approach button 18." Readback: altimeter, marshal, time. (P) |
| ASSIGNED → ASSIGNED | MARSHAL | new time, new altitude | the same fields | "405, expected approach time 26." |
| ASSIGNED → ESTABLISHED | pilot's report | at its altitude, at the fix | fuel state | "405, established angels 7, state 2.3." (P) |
| ESTABLISHED → COMMENCED, Case II, III | pilot's report, at its time | no Delta | `lateral` APPROACH_CLEARED; altitude down to 1,200 ft | "405, commencing, 29.88, state 2.2." "405, roger." (P) |
| COMMENCED → ASSIGNED | Delta, above 7,000 ft | - | HOLDING at the next lower odd altitude | "405, established angels 9." (own wording) |
| ESTABLISHED or COMMENCED → NONE | aboard, or diverted | - | `surface` LANDED, or a new clearance | - |

There is no "cleared for approach": the approach time is the clearance to commence. Late or early, the pilot says so (N 6.4.4).

## 5. The landing

### 5.1 Case I

| Change | When | Said |
|---|---|---|
| `frequency` MARSHAL → PRIFLY | ship in sight, about 10 NM | "405, see you at 10." "405, switch Tower." (P, N 6.2) |
| `pattern` NONE → INBOUND | leaves the stack on Charlie | nothing (zip lip). Low visibility: "405, commencing." (N 6.2.5) |
| INBOUND → IN PATTERN | 3 NM astern, 800 ft, break | zip lip: nothing. Else "405, initial." "405, breaking at 2." |
| INBOUND → SPIN → INBOUND | six in the pattern already | "405, spinning." |
| `surface` → LANDED | trap | "405, Goshawk ball, 2.2." LSO: "Roger ball." |
| IN PATTERN → GO AROUND → IN PATTERN | waveoff or bolter | LSO: "Wave off." or "Bolter, bolter." (the latter from memory) |

### 5.2 Case II

Section 4 and 5.3 until the ship is in sight, then 5.1. The two ends:

| Change | When | Said |
|---|---|---|
| to PRIFLY | in sight inside 10 NM | "405, see you at 8." "405, switch Tower." |
| to the bolter pattern, then Case III | not in sight at 5 NM (N 6.3) | vectors by APP |

### 5.3 Case III

| Change | When | Said |
|---|---|---|
| `control`, `frequency` MARSHAL → APP A or B | after commencing, **before platform** (5,000 ft; N 6.4.6) | "405, switch Approach, button 18." "405, checking in, state 1.5." "405, final bearing 017." (P) |
| platform, ten miles | reports only | "405, platform." "405, ten miles." (N 6.4.13.1) |
| no change of `control`: APPROACH goes on with the FINAL panel | on the final bearing, 8 to 3.5 NM | With needles: "405, say needles." "405, fly up, on." "405, fly your needles." (P). Talkdown: azimuth, glidepath and range (N 6.4.7.8) |
| ball | 3/4 NM | "405, three quarter mile, call the ball." "405, Goshawk ball, 2.0." (P). LSO takes it |
| `surface` → LANDED | trap | - |
| `lateral` → MISSED APPROACH | waveoff or bolter | climbs straight ahead to 1,200 ft; back on APP |
| MISSED → VECTORED | APP, by 4 NM ahead | "405, turn left heading 195, downwind." (own wording). Abeam: "405, abeam, state 1.8." |
| VECTORED → APPROACH CLEARED | APP has a hole | turn to final 4 to 8 NM past abeam (P); fuel state is shown for divert or tanker |

**One frequency for approach and final.** N 6.4.6 wants every frequency change done by platform, so a final controller would talk on his approach controller's frequency. In P one voice does both. The human (2026-12-26): no FINAL seats, APPROACH A and B each do both.

## 6. Who hands to whom

| From | To | Case I | Case II | Case III | Radio change |
|---|---|---|---|---|---|
| PRIFLY | DEPARTURE | leaving the control zone, 5 NM, by itself | at launch | at launch | none: launched on departure's frequency, the tower listens (N 5.13.2.1) |
| DEPARTURE | FACSFAC | after 7 NM | on top or kilo | on top or kilo | yes, not below 2,500 ft with one pilot (N 5.13.2.2) |
| FACSFAC | STRIKE | before 50 NM | same | same | yes |
| STRIKE | MARSHAL | at 50 NM | same | same | yes |
| MARSHAL | PRIFLY | in sight, 10 NM | in sight inside 10 | - | yes |
| MARSHAL | APP A / B | - | when it becomes Case III | before platform | yes |
| APP A / B | LSO | - | - | ball | none |

A transfer counts only when the receiver has radar contact (N 6.4.12): our ordinary offer and accept.

## 7. When something goes wrong

| What | State | Who | Said |
|---|---|---|---|
| too low on fuel for its time | `emergency` MINIMUM FUEL; board sorts it out | MARSHAL | "405, minimum fuel." (FAA wording) |
| cannot get aboard | diverted: `recovery` NONE, new clearance | APP or MARSHAL, then FACSFAC | divert field, bearing, distance (own wording) |
| no radio, in the stack | goes at the **last acknowledged** time (N 6.4.9) | board keeps the slot | - |
| no radio, outbound | emergency marshal, 150 degrees from the final bearing, right turns (N 6.4.1.3) | MARSHAL | - |
| ship must turn with flights commenced | refused by the planner; by hand only | BRIDGE | - |

## 7b. Bridge, PRIFLY and MARSHAL among themselves

**What the Navy does.** The *facts* stand on boards everybody reads: each status board carries type of recovery, expected final bearing, BRC and ramp time (A 11-B-8, 9), and ISIS was
bought to replace those boards and automate them (A 5-E-6). *Agreeing* is done by voice: 15 minutes before a recovery the air officer confirms the time with CATCC and the bridge, gets the
expected BRC and gives CATCC the ramp time (N 6.5.1); asks the bridge for permission to launch (N 5); tells the bridge when only two are left to recover (N 6.5.4.1); has a
direct phone line to the LSO (LSO NATOPS). The Delta is CATCC's in Case II and III, PRIFLY's in Case I (A 11-E-14).

**Our split (proposal).** The system holds the result and shows it to everybody. Asking, refusing, explaining and hurrying are said on the intercom we have. No request, no accept, no chat.

- **One ship line** on every ship Position: Case, BRC, final bearing, altimeter, deck, ramp time, *must turn at*, *next open deck*, jets left to recover, lowest fuel state.
- **A changed value stays marked** until that Position clicks it. Whoever changed it sees who has not. A read mark, not an approval.
- **The system never speaks to a pilot** and gives no jet a new time. MARSHAL does; times that no longer fit the ramp time are marked on the board, new ones stand beside them in grey
  until given.
- **Cancelling a recovery with jets holding takes a second click (human)**, which shows how many are waiting.
- **The ship never turns under a jet that has commenced**, whatever is cancelled. Only the bridge can, by hand.

| Case | In the system | Said on the intercom | Said on the radio |
|---|---|---|---|
| turn after the last trap | counts down on the ship line | nothing | nothing |
| must turn in 5 min, jets still in the stack | *must turn at*, *next open deck*, jets left | "Marshal, bridge, turning in five, next deck at 42." | MARSHAL: "99, Delta 12", then new times from the top down |
| recovery later | ramp time moves, marked; the planner moves the ship | only if it is close | Delta, or new times |
| recovery cancelled | window gone, all its times marked, *next open deck* or none | always: why, and what now | Delta if there is another deck, else divert |
| course changes | final bearing and marshal radial, marked | if jets are holding | "99, new final bearing 020." |
| deck foul for longer | PRIFLY sets FOUL with minutes | yes | Delta (Case I: PRIFLY) |
| deck foul, jet on the ball | - | no time for it | LSO waves it off |
| a jet is low on fuel | fuel state, MINIMUM FUEL on the strip | "Bridge, marshal, need the deck at 30." Bridge moves the window or RECOVER NOW | new time |

A Delta is even and at least 4. The planner knows the next open deck, so the minutes can stand there ready; MARSHAL decides.

## 8. Overlap with the simulated pilots (talked through with that session, 2026-12-25)

| Piece | Who builds it | How |
|---|---|---|
| queue for orders to DCS | carrier, as a small change of its own, before the arrivals' step 3 | `ask`, `canAsk`, the open calls, the pause and the time-out leave `traffic/dcs-aircraft.js`; **one** instance for aircraft and ships, else 3 open calls become 6. Ship orders wait for urgent aircraft orders (a go-around is two orders 2 s apart). A mission load still clears it |
| state machines | carrier, as flight facts and place facts | every new flight transition carries the `pilot` word (`FLIES`, `SAYS`, `NOTHING`, `CANNOT`) the pilots' step 1 introduces; `CANNOT` or `NOTHING` for now |
| what a pilot says | the pilots' system, `src/voices/`, only there | carrier calls are later detectors there and cite CV NATOPS |
| a simulated pilot that lands on the ship | nobody yet | its aircraft steps are made for airfields; a second table is only written if the human wants it |
| offers, check-in, frequency change | exist in the state model | STRIKE, MARSHAL and the others are Positions with roles; nothing new. Their spoken names go into `voices/words.js` |

Step 1 of the pilots changes every flight fact file, so the carrier's facts are built after it. ADR 0214 is theirs.

## 9. Open

1. FACSFAC to STRIKE to MARSHAL is ours; no source shows it.
2. Settled 2026-12-26: no FINAL seats, so the question whether APP and FINAL share a frequency is gone.
3. **Replaced 2026-12-27: DEPARTURE has it from the catapult on, in every Case (ADR 0220).** Case I departure, researched 2026-12-25 (human asked): PRIFLY by eye inside the control zone (5 NM, 2,500 ft; N 4.1.3), then DEPARTURE with advisory control until the next agency takes it
   (N 5.13: "after launch, CATCC shall ... maintain advisory control ... until control is accepted"). Our reading: 5 NM as the moment; the text names no handover. No standard voice reports (A 11-D-5).
4. Whether simulated aircraft should ever fly from the ship.

## 10. From the ship to an airbase, or to an area outside FACSFAC

- **A flight plan is required** when the flight ends ashore, crosses an ADIZ without an advisory, or goes over land (CV NATOPS 3.4). The squadron files the DD1801
  with CATCC. Here: departure `ZZZZ` with `DEP/` and the ship (already read by `plans/ship-departure.js`), destination `LTAG` or the area.
- **FACSFAC is the link** between the ship and civil ATC (JO 7610.14B 3-7-5). Flights between the sea areas and the airspace system go through it (3-7-1 a).
- **Out**: ship (DEPARTURE) → FACSFAC → Center (Ankara S15) → Incirlik approach → tower. CATCC watches a point-to-point flight until the pilot
  shifts to the en route frequency (5.13). FACSFAC → Center is an ordinary radar handoff (7110.65 5-4).
- **To an area outside FACSFAC**: the same as far as Center, then the area's controlling Position; entry as for Incirlik's own flights (`ENT`).
- **Back**: Center → FACSFAC → Strike → Marshal.
- **Bingo or divert**: no filed plan is waited for; FACSFAC gets the flight, its fuel and the field, Center gets the handoff.
- Our reading, no source found: where the ship and FACSFAC transfer, and that the IFR clearance reaches the ship through FACSFAC before launch.

## 11. Panels, approved one at a time

- **MARSHAL: approved (human, 2026-12-25)**, as `2026-12-24-ship-panel-mockup/marshal.html`. Based on the old panel's design (ADR 0114): one table in landing order, the
  Case III picture beside it, TO GO. No button column: aircraft are commanded by keyboard (the strips' command line, the side number says who; words open).
  DELTA is a dropdown like the strips' popup. A suggested EAT is dotted grey until given and clicked. Open: Case I picture (with PRIFLY), the low fuel limit.
- **PRIFLY: approved (human, 2026-12-25).** `prifly.html`. Refused before: too close to MARSHAL; then a display without the decisions, and clickable boxes among readings.
  - **Top is read, never clicked**: DECK with minutes left or why it is foul, WIND along the angled deck and XW, BRC with the next turn, TO LAND with the lowest fuel, PATTERN n/6 (6.2.1).
  - **Bottom bar decides for the deck**, one kind of button, the choice in force lit: LAUNCH CASE and RECOVERY CASE (4.1.3), DECK CLOSED / FOUL / LAUNCH / READY, CHARLIE / BREAK / RAMP
    (6.5.1), DELTA (Case I), MIN WIND (5.2.2; the ship's plan follows it). CLOSED with aircraft waiting shows how many and takes a second click; it lets the ship turn.
  - **A click on an aircraft's line decides for it**; only the words that fit: CHARLIE, SPIN, WAVE OFF, BINGO, EMERGENCY (first in order, straight in), CLEAR ZONE (4.1.3), launch HOLD / RELEASE.
    The same words by keyboard later. The words change our record and the lists; the Air Boss says them on the radio.
  - AIR PLAN: the next five windows with aircraft and minutes. All lines solid; a wind barb, bow up. No deck plan: the Air Boss has a window (human).
  - DECK is FOUL by itself while a jet is in the landing area (my proposal). BINGO: the captain decides, the air officer recommends (6.7); here the Air Boss only enters it.
  - **Colours: CRC's themes, nothing of our own** (ADR 0208: GREY, BLACK, LIGHT, WHITE, a class on the body; the mockup uses a copy of `css/theme.css` from main). Data `--text-hi`, captions
    `--text-dim`, lines `--line-2`, what cannot be pressed `--text-off`, FOUL `--danger`. One new colour for theme.css: `--clear`, the green of an open deck, darker in light.
    The pictures are black in every theme, like CRC's radar. MARSHAL uses the same.
  - READY: arresting gear set, landing area clear, jets may land ("ready deck", N glossary). LAUNCH and READY go back to CLOSED when their window ends. AIR PLAN is the Navy's word (N 3.1).
- **FINAL, second version (2026-12-25), after the real AN/SPN-46 console, approved; replaces the look described elsewhere here.** *(Approved by the human 2026-12-25.)* Source: Navy photo 041108-N-4204E-026 (console labelled SPN-46B) and 070807-N-9864S-003 (CV 63, both final consoles). Elevation over azimuth on one fixed range scale to 10 NM that is wide near the ship and close-set far out, so nothing zooms; glidepath and its limits; radar returns, a cross on the followed jet; needles; HDG and HOLD; lamps for the deck (READY, FOUL, LAUNCH, CLOSED, TURN). White, as the photo. The grid is measured from it: a line each mile and each 600 ft (the jets in the photo then sit at 1,200 ft and the glidepath reaches that at 3 NM), limits drawn to 2 NM. The small box holds the needles, two full lines and a flight path marker (human); the bar below is taken to be the echo along the beam.
- **PRIFLY, third version (2026-12-25), after the tower's real equipment, approved 2026-12-26.** The wind display is AGI's MORIAH repeater MFCR-15 (manufacturer's picture; seen with its blue area in Pri-Fly on CVN 77, Navy photo 170725-N-SO730-020; the other screen on CVN 73, DVIDS 8660422, is most likely ship's data: heading, speed, shafts, rudder): boxes with the caption under the value,
  polar grid, blue allowed area, dot for the wind. Area: along the angled deck at least MIN WIND, across it at most 7 kt (LSO NATOPS); the real launch and recovery bulletins were not found, so launch uses the same area. BEACON red/green is the air officer's (N 5.2, 6.5.3), green only after the wind check;
  the deck status light (LSO NATOPS 6-8) is foul by itself. The racetrack exists on ISIS (LSO NATOPS 4.5), its look is unknown. Lists: rebuilt as the real Pri-Fly status board (`prifly-board.js`) (Navy photos 020604-N-6913J-004 and 041018-N-7568S-001 CV 67, 050324-N-3241H-001 CVN 70, 040612-N-9742R-006 CVN 65): totals LAUNCH, AIRBORNE, RECOVERY; per event a block with EVENT, LAUNCH time, RECOVERY time and columns EVT, S/N, PILOT, F/S, PROFILE. ISIS replaced it with 2 executive displays and 3 workstations (ADMACS NTSP); no picture of an ISIS screen found. Ours: TYPE in place of EVT, PROFILE is the aircraft's state in words, the landing order is a number beside the jet in the racetrack, a block keeps its event's colour (colours per block: CVN 70). Then split into two panels: PRIFLY (wind display, NEXT AIRCRAFT lamps, keys: `prifly.js`, `prifly-next.js`, `prifly-keys.js`) and STATUS BOARD (`prifly-board.js`, as many events side by side as fit). A PATTERN panel was built and dropped (human: looks like a web app): the Air Boss has the window. The lamps follow the Air Officer Indicator Station (training plan; no photo): the type is lit when it is next and the landing area is clear. A close-in radar for the Air Boss stays possible. Waits for approval.
- PRIFLY is next, the same way: display with a round dial and two small ones (CVN 73, DVIDS 8660422), light box and dial (CVN 68, DVIDS 6467871), the PRI-FLI indicators that repeat the data of both SPN-46 consoles (NAVEDTRA 12414 p. 2-16).
- **SHIP: fourth version, the same four jobs as a ship's display (2026-12-25), approved 2026-12-26.** The human could not see the third version's look on a real ship. Modelled on the helm screens of CVN 68 and CVN 77 (DVIDS photos 5399656, 6379827, 4730331) and the Navy steering pages in NTSB MAR-19/01 fig. 5 and 6: yellow captions, green values, grey keys, chosen key blue, white compass band, status blocks, alarm summary. Its colours are its own in every theme, as the radar's. Added: compass with the ordered course, wind on a ring with the arc it may come from, a block for each ship with the minutes to its station, all problems in ALARM SUMMARY.
- **SHIP, third version, built around its four jobs (history of the look; the jobs and controls still hold).** Deck times, wind, steering, formation; the radar is a panel of its own. Replaces the table, bar and line described below.
  - **Deck**: the next six hours; each window a block, picked by a press, dragged to move, right edge for its minutes, five-minute steps, Esc drops a drag; under it the ship's courses and turns. The picked window (else the next) has one line: START, MIN, END, BRC, time to go, REMOVE or CLOSE, and one amber word when something is wrong (LATE, SHORT, NO TRACK, WIND, STATIONS, BY HAND), which also rings its block.
  - **Wind**: HW and XW now, at that window, and the limit; true wind. **Steering**: course and knots now and ordered (buttons by hand), next turn or EDGE. **Formation**: stations, which ship is in the way with bearing and distance, plane guard, FLIGHT OPS or COLUMN.
- SHIP, second version (history): `ship.html`, for BRIDGE. `index.html` with no panel named shows it beside the map.
  - Duties: agrees recovery times and permits the launch (N 5, 6.5.1), passes every coming turn to PriFly early (N 7.1: "the OOD shall ensure all anticipated turns are passed to PriFly"),
    gets the wind the launch needs from the air officer (N 5.2.4).
  - **Line**: phase, heading, knots, wind along the angled deck, XW, the minimum the Air Boss asks for, next turn with its heading, minutes until the escorts are on station.
  - **Radar: APPROVED AND FINISHED 2026-12-25, third version (the second looked hand-painted, "fully realistic")**; what is around the radar on SHIP is still to be discussed: the received signal is simulated bearing by bearing (`radar-video.js`): beam 1.23°, 24 turns a minute, echoes as wide as the beam, sea clutter by wind,
    noise, land from the coast outlines with invented hills, trails in true motion, no turning line, no submarines. Look: two real ship-radar captures, NTSB MAR-20/02 fig. 6. The carrier's bridge radar is the AN/SPS-73 (DVIDS 7086472, 9727952), which the Navy says
    meets the IMO requirements; its own screen, beam and colours were not found. Symbols: IMO SN.1/Circ.243/Rev.2 (`bridge-radar.js`). Scales, rings and antenna values: Furuno FAR-21x7 manual.
    Ours: danger at CPA under 2 NM within 30 min, ship types as names, the deck's lanes 0.5 NM each side (7 NM ahead, 10 NM astern). Station crosses are gone; STATIONS in the top line says it.
    Tracker (`tracker.js`, Furuno 3.1, 3.5): broken circle at first, vector after 20 antenna turns, solid after 60; figures lag 1 to 2 min after a turn. CPA is on both ships' present course and speed, never on our planned route. Our own ships never alarm.
    For the real build: land from crc-sync's DCS terrain grid, not invented hills.
    **RADAR is a panel of its own (human, 2026-12-25)**, `radar.html`; SHIP keeps the windows, formation and steering, `ship.html`. The two are developed separately; `deck-lanes.js` is shared.
    The measuring line follows the mouse while the button is held. `winding.js` is an example route for the mockup only.
    **Horizon for the real build:** crc-sync's `terrain.js` already has it (4/3 earth, every radar, through `coverage.js`), but a ship is taken at its waterline (`track.alt` about 0): 14 NM from a 40 m radar instead of about 25 for a ship 25 m high. The bridge radar needs a target height for ships. In the carrier's scope (human, 2026-12-25).
    The deck lanes stay orange and always on (human, 2026-12-25).
    Red flashes until clicked. Click on the sea sets the bearing line and range marker, on the centre clears it. The planner does not steer round other ships (open).
  - PRIFLY keeps its picture: manuals give the air officer the zone by eye (N 4.1.3), and no source or photo found shows a radar in PriFly. DEPARTURE's radar is a map panel anybody can open.
  - **Table**: one row a window. Start and minutes are clicked (type or pick); BRC grey until fixed; LATE, SHORT, NO TRACK in amber. A recovery with jets waiting takes a second click.
  - **Next hours**: deck open, steady, turns, drawn. **Bar**: FORMATION, PLANE GUARD, STEER PLAN / HAND with CRS and KT, deck as soon as possible. HAND with the deck open takes a second click.
- **FINAL: approved 2026-12-25.** `final.html`, one panel per approach button (A for APP1, B for APP2).
  - Duties (N 6.4.7.8, LSO NATOPS 6): azimuth, glidepath and range until the ball or "Paddles contact"; then the LSO has the jet. So nothing is red inside the 3/4 NM ball mark.
  - Layout (human): the two scopes over the whole width and one small line: HDG, HOLD (the heading that holds the final bearing), DECK. No words on the scopes (the bend is the tipover, the tick the ball). Symbol (human): a small **cross** for the followed jet, dots for the others; a ring was too big, it made the error look small. The left/right scope shows 2° each way (human). A trail of 5 dots behind the followed jet shows the trend and never turns red (human). **What a scope shows is not written again**: no range, glidepath or azimuth as numbers, no list of jets, no ship line. Own jets white, the other button's grey; zoomed out or not, a click on another own jet follows it.
  - It has **no command**: trap, bolter and wave off are seen by the system. After a bolter APP has the jet (N 6.4.8). Controls as the PAR panel: a dropdown in the head for the approach button, preset from the Position; **no automatic zoom** (human: it distorts the geometry); 8 NM fixed, the wheel zooms height and range together so the slope keeps its angle, a double-click goes back to 8. No bottom bar.
  - Any number of panels, each with its own button, jet and zoom: two controllers have one each, one controller for both opens two.
  - Glidepath as flown: level 1,200 ft to the tipover (3.1 NM at 3.5 degrees), then down. Red outside +1 / -0.5 degree and 1 degree left or right: CRC's PAR settings, not Navy limits.
  - Holding heading: from the wind over the angled deck, which has the ship's own movement in it. An airfield PAR takes the field wind; that would be wrong here.
  - Slope: LSO NATOPS 4.2 gives 3.5 normally, 3.75 from 32 kt over the deck, 4 from 38. Open: what DCS's lens does; the panel must show the lens's.
  - **Duplicate check:** CRC's PAR panel (`panels/par/`, `crc-sync/src/par/`, ADR 0190) does the same work for a runway. Build: extend it with a ship as the reference (moving touchdown point, level part,
    wind over deck, ship facts), no second scope, sampler or tolerance code. ADR 0116 ("no PAR for the carrier") is replaced by the human's ruling of 2026-12-24.
- **DEPARTURE: first version, approved 2026-12-25.** `departure.html`. The departure status board (NAVEDTRA 14342 11-B-8, 11-B-9), grouped by radial.
  - Duties: separation by radial until kilo or handoff, a level for who is in cloud at FL180 (N 5.13.3.6), the count launched and to go, tanker control (N 6.10), DRR.
  - Board: RAD (the squadron's offset from the DRR, 20 degrees apart), SIDE, TYPE, OFF, LEVEL, STATUS (POPEYE, ON TOP, KILO, or who it is offered to). After POPEYE the highest
    free of FL220/210/200/190 on that radial stands dotted until clicked. A click on a line offers the words, as in PRIFLY; keyboard later. The one setting is DRR.
  - Beside it the tanker (GIVE, ALT, FOR) and the four lowest to come aboard, because this Position brings them together.
  - **Its radar is a CRC map panel beside it (human: "this should work")**, `ship-radar.js`: centred on the ship and moving with it, north up, 55 NM, the wheel zooms by hand.
    **Not the STARS look (human asked why):** drawn after the CATCC radar of USS Gerald R. Ford (DVIDS photo 8006315, 5 Sep 2023): dark green rings, gold lines, amber two-line labels with a small circle,
    white washed-out radar returns that fade (the formation's ships too, with no label), bearing scale round the square edge, cursor bearing/range in cyan. Ours, not readable there: what the two lines say (side number, altitude), others dimmer with their
    Position's letter, the ship's heading as a mark on the scale (NAVEDTRA 14342 names a heading marker, not its look). More screens (USS Wasp 2020, a departure controller 2006, USS John C. Stennis 2007: Wikimedia Commons, category "Carrier Air Traffic Control Center") confirm it: a tracked aircraft
    has an identity and an altitude line, an untracked one its altitude only; a cyan block gives time, altimeter, weather, fields with bearing and range, FB, BRC, SPD, MV; one gold line is the final bearing. A click on an own aircraft gives the same words as its line. Lines: BRC to 7 NM, the 10 NM arc, the radials in use.
    MARSHAL and APP get the same map with their own lines.
  - **Duplicate check:** build it as a map type of CRC's maps (ADR 0199-0201), no second radar; new are the ship's look (a palette beside ADR 0088's) and that the map follows a ship. No distance on the board: the radar shows it.
  - Left out: the radio check with the plane guard helicopter every 20 minutes (talk only). The reports passing 2.5, arcing and outbound are not recorded: radar shows them.
  - Case I: DEPARTURE has the jet from the catapult on, no radial.
  - Its radar also shows the coast (orange), the FACSFAC border and danger areas (grey), the altimeter setting and the divert fields with bearing and distance (a list the ship sets).
- **FLIGHT DECK: a panel of its own (human's idea), approved 2026-12-26, see `CARRIER-HANDOFF.md`.** The deck from above (`deck-view.js`), and moving the jets between catapults, landing area and parking for cyclic ops.
  Whose: the aircraft handling officer in flight deck control (CV NATOPS 5.1 assigns jets to events, launch spots, recovery spots; 5.10 respot; ch. 7). DCS lets us move display objects, not AI jets.
- A Delta of n moves the ramp time by exactly n minutes from the ramp time or from now, whichever is later.

**MARSHAL, rebuilt after the real board** (approved 2026-12-26; replaces the approved first version). Source: Naval Postgraduate School thesis on the CATCC status boards (Jensen and Spegele, September 1988, AD-A200 626, on Wikimedia Commons), appendix A, CCA board 4 "Marshal status board": header CASE, CV, FB, ALT; columns SIDE, ST/TM, RAD, DME, ANG, EAT, BN, HD/TM, COM/TM, M, SIDE, RMK. RAMP and BRC stand on its overflow board (CCA board 3). Colours: Navy photo 050415-N-1590R-001, CV 67. Times are minutes, as they are said ("expect approach time four eight"). RAD and DME are the assigned marshal point, not the live position. Our reading, not stated in the thesis: HD/TM is the minute established in holding, COM/TM the minute it commenced, M the mode of the approach. Ours: DELTA in the header, the grey dotted proposal. The type column, the live distance, SEQ and the drawn picture are gone. Appendix A also has the approach board (5 and 6), general information (1), divert (8), Delta (2, fuel figures) and the Air Ops boards.

**RACETRACK, and the ISIS look for the boards** (2026-12-26, approved 2026-12-26). The human remembered the picture beside the old MARSHAL panel from a real photo, and found it: DVIDS 1548126 and 1548129 (USS Carl Vinson, 11 September 2014; also 1548132, 1548121, and Navy photo 050615-N-9079D-026). It is the ISIS racetrack screen, before it the "glow" board (thesis page 127). Panel `racetrack.js`, lines `race-track.js`. From the photos: near-black ground, one light line, the loop with the ship on its right leg, a short and a long turn back, miles 2 to 10, a jet symbol on the line with side number, channel letter and fuel; orange side numbers with green under them at the top left; a jet symbol at the top right; TO GO. Ours: what stands at the top left (the stack, by angels) and top right (starboard delta, spin, zone request), as the photos do not say what is there; the lane beside the line for jets at the initial in Case I.
STATUS BOARD (`prifly-board.js`) is now one list for all events with a line per event above it, after Navy photo 020801-N-7871M-001 (EVT, SIDE, PILOT, MSN, ATD, BN, SIDE, ST/TM, B/T, PROFILE, ATA) and DVIDS 1548126 (event lines with the Case in red); TYPE stands for MSN, BN and B/T are left out. It replaces the coloured blocks above. MARSHAL keeps its columns in the same look; DVIDS 1548126 shows a real one: EVENT, CASE, then side number, marshal radial, DME, angels, EAT in minutes.
DVIDS 1548129 also shows the flight deck table with model aircraft: a source for FLIGHT DECK.

All panels on one page and one simulation, with what every value means: the mockup's `index.html#ALL` (`all-panels.js`).

**DEPARTURE rebuilt** (2026-12-26, approved 2026-12-26). The panel (`departure.js`) follows the ISIS departure screen on Navy photo 020801-N-7871M-001: top line CASE, LAUNCH, DRR, EBRC, BRC, TIME, ALT; the launch at the left with TO GO and the blue L/C; TANKERS (SIDE, STAT, ST/GIVE, TIME, ANG), RECEIVERS (SIDE, ST/TM), COMMENTS at the right. The board of 1988 (thesis figure 4.12) had event, call sign, airborne, arcing, radar contact, button, time off, remarks. Aircraft handed on stay on the list in grey. Ours: TYPE for MSN, RAD, no BTN, the receiver's tanker, L/C read as launch complete, S as sweet.
Its radar (`ship-radar.js`) now has a received picture as the bridge's (`radar-video.js` with a look of its own, shared keys `radar-keys.js`, coast `sea-map.js`): sweep, echoes as wide as the beam, clutter, coast, trails, the radar horizon by altitude; fixed ranges 6 to 100 NM, GAIN, trails, vectors, a measuring line while the button is held, the picked aircraft's bearing, range, altitude and speed. AN/SPN-43: 50 NM from the manual; beam 1.7 degrees and 15 turns a minute are our values, no source found.

**Look of the ISIS screens** (2026-12-26): lettering checked against Navy photo 020801-N-7871M-001. Round wide capitals of the Avant Garde kind (which font the Navy uses is not known; ours is TeX Gyre Adventor, `fonts/`, GUST licence), text that nearly fills its line, everything centred, headings as large and white as the data, bright lines across and thin ones down, slate ground, one running line on top, whole cells filled orange or yellow for a warning.

**All panel mockups approved by the human, 2026-12-26:** SHIP, RADAR, PRIFLY, STATUS BOARD, RACETRACK, MARSHAL, DEPARTURE with its radar, FINAL. FLIGHT DECK followed the same day.

**MAP FACSFAC** (2026-12-26, `facsfac.js`, waits for approval). *Does this duplicate an existing system?* It would: FACSFAC's role is CTR, so it gets CRC's Center map (ADR 0200) as it is, no new map type. New on it is only the ship: symbol with Case, expected course, course and speed; her next 90 minutes; her area (50 NM, cut at FACSFAC's border); the control zone (5 NM); the marshal radial with the stack. The Navy's own system is FACTS (AN/FYK-39), a computer display fed by digitized radar; no photo of it was found. No training areas are set up yet: they appear from the SOT's airspaces when they are.

**MAP CVN MARSHAL and MAP CVN APPROACH** (2026-12-26, `ship-radar.js` with `ship-maps.js`, `ship-traffic.js`; wait for approval). *Does this duplicate an existing system?* No: Departure, Marshal, Approach A and Approach B share one ship radar; a Position only brings its lines and what stands behind the altitude of its own jets. CRC's own Approach map is not used on the ship.
- Source of the look: Navy photos 070303-N-9928E-103 (Stennis 2007, the whole screen in focus), 060505-N-9079D-025 (approach controller), 061209-N-5248R-001 (departure controller). Read from them: ranges 15/30/60/120/240, rings set apart from the range (OFF/2/5/10/20/40), the line TIME, FB, BRC, SPD at the bottom, blue readings, green settings, yellow map lines and labels. They also have SWEEP CENTER/OFFSET. No photo of a screen known to be Marshal's.
- One radar, three jobs (duties: NAVEDTRA 14342 chapter 11, CV NATOPS glossary):
  - **Departure, direction and fuel:** radials; the four lowest on fuel with their state; for a picked one the bearing and miles from its tanker.
  - **Marshal, time:** radial, holding points (angels + 15 NM), the 50 NM circle where jets are identified, approach times, minutes late or early (+2, orange); a jet not checked in is bright. Case I: the 5 NM circle.
  - **Approach, distance:** final bearing, marks at 3, 8, 10, 12, the 12 NM arc, speeds, miles between jets (orange under 3, inside 12 NM 2, inside 5 NM 1.5, unless 1,000 ft, inside 12 NM 800 ft, lie between them: 4.3.1, 4.3.2), both Approaches' jets alike, the bolter pattern with its turn at 4 NM (6.4.8), and a dashed circle on the final bearing where a jet that missed will fit in.
  - How these are shown is ours; the photos do not show it.
- OFFSET: the ship stands off the middle, away from where the Position works, on 15 and 30 NM. Marshal and Approach open with it, Departure without, or it would lose the stack with the jets low on fuel.
- Handover: Marshal to Approach at platform, 5,000 ft, at the latest (CV NATOPS 6.4.6); final control acquires between 8 and 3.5 NM (6.4.7.4).

**SHIP becomes HELM, AIR PLAN and FORMATION** (human, 2026-12-26: more control over how she moves; mockups approved by the human the same day). One panel for each of BRIDGE's three real jobs. *Does this duplicate an existing system?* No: they take over SHIP's parts (`helm-gauges.js`, `deck-lanes.js`, the drag of the windows), SHIP is gone. AIR PLAN and the STATUS BOARD both name launch and recovery times: the board only shows them, for PRIFLY. FORMATION and RADAR both show the ships: ordered stations here, what the antenna sees there.
- **HELM** (`helm.js`, `helm-gauges.js`). Laid out as the helm screens of CVN 68 and 77 (compass band, the rudder's U below it, readings in boxes between, grey keys) and NTSB MAR-19/01 fig. 5 and 6 (Steering Control, Steering Mode, the throttle's engine orders, CANCEL, ACCEPT).
  - Steering mode **TRACK CONTROL** or **MANUAL**. Track control is the real name of a ship following a planned track by herself (IEC 62065); "PLAN" and "autopilot" are not used. If it fails: alarm and MANUAL.
  - COURSE AND SPEED shows what she does now beside what the order brings: wind along and across the deck, STEADY (the turn is done), SEA ROOM (time to the edge of her area). By hand every order holds at once: no ACCEPT (human: "if you put in a heading it doesn't do it"). Under track control the keys are off; MANUAL first, with the deck open pressed twice. A new course goes the short way round; LEFT or RIGHT changes the side while she turns.
  - No map: the 1 hour track was refused by the human ("very odd name, looks like shit").
  - Ours: 5, 10, 15 degrees of rudder as turns of 1.5, 0.75 and 0.5 NM, INTO WIND, knots per engine order (5, 10, 15, 20, 25).
- **AIR PLAN** (`airplan.js`, `airplan-chart.js`). The FLIGHT DECK strip of the old SHIP panel, wanted back by the human instead of a table in the ISIS look: windows on one line of hours, the ship's courses under them, the picked window's values below, with the recovery tankers and sunset. Content: CV NATOPS 3.1.1. No picture of a real one was found.
- **FORMATION** (`formation.js`, `moboard.js`). Its own panel beside RADAR, because every ship's station can be dragged and RADAR would get cluttered (human). Look: the green maneuvering board (Frantzen and Ehresman, 2001, fig. 5: a students' program, no proof of use on a ship). A grey planning board was tried and refused.
  - Symbols as on Navy displays (NTDS): surface ship a circle, submarine its lower half, a line for the course; a station is a cross; plain thin lines, no dashes, no blue dots (human: "a mix of modern webapp symbology and early 2000s").
  - Several ships are moved, then accepted together. Refused under 1 NM from the carrier or another station (my number). Any ship can be plane guard. Own layouts are kept under a name.
- **Later (human)**: a proper alarm system: collision with other ships, the coast.
