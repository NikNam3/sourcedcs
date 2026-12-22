# Stage 4 alerts: what the FAA and its systems do, and what we take (research, 2026-12-18)

The human's rulings (2026-12-18): stage 4 does **not** restore the alerts production had; it re-evaluates what is
realistic and useful. Research first, then mockups of a few display ideas, then the plan. Sound comes later.

Sources, read on faa.gov on 2026-12-18 (JO 7110.65BB, JO 7210.3EE, P/CG), plus two SESAR technical specifications for
the European systems, which write down what the FAA orders only use:

- 7110.65 2-1-6 (safety alert), 3-6-4 (ASDE safety logic responses), 4-6-1/4-6-2 (holding, clearance beyond fix),
  5-1-6 (deviation advisories), 5-2-3..5-2-5, 5-2-11, 5-2-12, 5-2-15 (codes, Mode C validity), 5-13-1/5-13-2/5-13-9
  (ERAM: CA/MCI, E-MSAW, hold data), 5-14-6..5-14-9 (STARS: CA/MCI, MSAW, ARV), 9-3-2 (SUA), 10-3-1 (overdue),
  13-1-2/13-1-5/13-1-6/13-1-8 (EDST probe, notifications, coordination colour).
- 7210.3 8-2-4/8-2-5 (ERAM CA/MCI parameters), 10-3-8 (LUAW), 12-6-7/12-6-8/12-6-12 (STARS MSAW, CA, ARV, MCI).
- P/CG: CONFLICT ALERT, MODE C INTRUDER ALERT, MSAW, ATPA, SAFETY ALERT, SAFETY LOGIC SYSTEM (ALERTS), CONFORMANCE,
  CONFORMANCE REGION, FINAL MONITOR AID.
- SESAR 10.04.02 D44 "Consolidated Conformance Monitoring System Requirements" (the EU monitoring aids, MONA) and
  10.04.03 D32 "Final Technical Specification for Safety Nets" (STCA, MSAW, APW, APM).

## 1. What the official systems alert on

Three kinds, and they behave differently.

### 1.1 Safety alerts: the machine says two things may hit, or one thing may hit the ground

| Alert | System | Fires on | Source |
|---|---|---|---|
| Conflict Alert (CA) | STARS, ERAM | two tracked targets predicted too close | P/CG; 5-13-1, 5-14-6 |
| Mode C Intruder (MCI) | STARS, ERAM | a tracked target and an untracked Mode C target | P/CG; 7210.3 8-2-5, 12-6-12 |
| Low altitude (MSAW / E-MSAW, "LA") | STARS, ERAM | a tracked Mode C aircraft below, or predicted below, the minimum safe altitude; STARS adds the Approach Path Monitor on finals | P/CG MSAW; 5-13-2, 5-14-7; 7210.3 12-6-7 |
| Approach Runway Verification (ARV) | STARS | an arrival aligned with the wrong surface, a closed runway or the wrong airport | 5-14-9; 7210.3 12-6-8 |
| Safety logic | ASDE-X, ASSC (tower) | predicted collision on a runway; one aircraft arriving to or departing from a closed runway; an arrival lined up with a taxiway | 3-6-4; P/CG SAFETY LOGIC SYSTEM ALERTS |
| ATPA | STARS | spacing on the final approach course: yellow cone 45 s, red cone 24 s before the predicted loss; distance in line 3 of the trailing aircraft's block | P/CG ATPA |
| Emergency codes | STARS, ERAM | 7700/7600/7500/7400 shown in the data block as EM/RF/HJ/LL (ERAM EMRG/RDOF/HIJK/LLNK) instead of the code | 5-2-3..5-2-6 |

The rules they share:

1. **Act at once.** "Evaluate the reason for the alert without delay and take appropriate action" (5-13-1 a, 5-14-6 a).
   Issuing the safety alert is first priority once the controller recognises the situation (2-1-6 note), and the
   phraseology is fixed: "TRAFFIC ALERT ... IMMEDIATELY", "LOW ALTITUDE ALERT, CHECK YOUR ALTITUDE IMMEDIATELY".
2. **Suppressing one alert is the acknowledgement.** "Computer entry of a message suppressing a CA/MCI alert
   constitutes acknowledgment for the alert and signifies that appropriate action has or will be taken" (5-13-1 c.3,
   5-14-6 c.3; the same for LA, 5-13-2 c, 5-14-7 b, and ARV, 5-14-9 c). The suppress is **for one pair, for that
   alert** (ERAM Conflict Suppress).
3. **Never for someone else.** Not "at or for another control position without being coordinated" (5-13-1 c.4,
   5-14-6 c.4, 5-14-9 d). "If another controller is involved in the alert, initiate coordination" (b).
4. **Inhibit only where separation does not apply.** Group suppression / CA inhibit "must only be used" for operations
   where approved separation criteria do not apply: air refuelling, practice intercepts, air shows (5-13-1 c.1(b),
   5-14-6 c.2). MSAW: inhibit for VFR and for aircraft that cancelled IFR (5-14-7 a); indefinite suppression for flights
   cleared below the minimum IFR altitude, such as military low-level routes (5-13-2 b.2).
5. **The facility sets the boundaries**, not the controller: CA inhibit areas and positions, the MCI base altitude
   (STARS ground to 500 ft AGL, ERAM up to 5,000 ft MSL), ARV per workstation, MSAW aural alarm areas in the tower
   (7210.3 8-2-4, 8-2-5, 12-6-7, 12-6-8, 12-6-12).
6. **Hard outcome on the runway.** An arrival that sets off a safety-logic warning before the threshold, or one lined
   up with a taxiway, **must** be sent around (3-6-4 a, b; a known formation at the threshold may be disregarded).
7. **An alert ends when its condition ends.** The D32 status chain is Predicted → Close → Actual → Solved; a solved
   alert disappears without anyone touching it.

### 1.2 Conformance: the aircraft is not doing what it was cleared to do

The FAA describes the duty, not the tool: "Inform an aircraft when it is observed in a position and on a track which
will obviously cause the aircraft to deviate from its protected airspace area" (5-1-6; RNAV routes are protected
4 NM each side, aircraft must stay within 2 NM). ERAM builds a **conformance region** around each aircraft from its
current plan (P/CG CONFORMANCE, CONFORMANCE REGION). The European monitoring aids (D44, MONA) spell the checks out:

- **Route deviation:** outside the flight path by more than a distance and outside the radius around a waypoint; under
  a heading clearance, the heading flown does not match the one cleared (REQ 0030).
- **Cleared level deviation:** once reached, the level differs from the cleared level by more than a threshold
  (REQ 0151); not yet reached, the level is outside the band between the previous level and the cleared one (0152).
- **Level bust:** close to the cleared level, the vertical rate is too high to level off (0181).
- **Vertical rate:** the rate differs from a cleared rate.
- **Removal:** the warning goes when the aircraft is back in conformance, **or when the controller enters a new
  clearance the track conforms to** (0050, 0153). There is no acknowledge button: the entry is the answer.

A Mode C readout is valid within 300 ft of the reported altitude (5-2-15), which is the natural vertical band. And the
data block's altitude "must always reflect the current status of the aircraft" (5-13-3 a.1): conformance is only as
good as the entries, which is the reason ERAM insists on them.

### 1.3 Reminders: something needs doing

EDST shows "automated notifications that require sector team action" (13-1-5 b): highlighted entries, yellow
coordination indicators until the action is taken (13-1-6 b), yellow point-outs until approved (13-1-8 b), the hold's
EFC (5-13-9), a remarks flag (13-1-5 c). The conflict probe also predicts **aircraft-to-airspace** conflicts (13-1-1,
13-1-2), which is the base for our predictive airspace alert. The orders give the times our reminders need:

- clearance beyond the limit at least **5 minutes** before the fix (4-6-2 a);
- an EFC whenever a delay is expected (4-6-1 c);
- overdue **30 minutes** after an ETA at a clearance limit, a void time, or a missing cancellation at an airport
  without a tower (10-3-1 a); at once on an abnormal simultaneous loss of radar and communications (10-3-1 b);
- the assigned code not displayed: tell the pilot to reset and squawk (5-2-12 a).

None of these is a safety alert: no red, no sound, nothing to suppress. They go when the action is taken.

## 2. Our stage-4 list, re-evaluated

DES §6.3 is the list we started from. "Exists" means the stage-3 code already shows it.

| Item | Verdict | Kind | Why |
|---|---|---|---|
| CA / MCI | **keep** (exists) | safety | Real (1.1). Stage 4 work: measure from the lead and drop the wingman recognition (H207; `conflict-alert.js` still has it), and read the inhibits from the relations (MARSA, formation, refuelling), which the adapter answers "none" to today. |
| Conformance, vertical | **keep** | conformance | ERAM and MONA both do it. Bands: 300 ft once level (5-2-15), the previous-to-cleared band while climbing, level bust by rate. |
| Conformance, lateral | **keep** | conformance | The human's "probably". Heading (after a turn allowance), direct-to (not tracking to the fix), route (more than 2 NM off, the RNAV requirement; 4 NM is the protected edge). |
| Airspace conflict (predictive) + no permission | **keep, as one function** | conformance, then safety | EDST probes aircraft-to-airspace; Europe has APW. One geometry, two levels: amber when the prediction crosses the 9-3-2 buffer, red on penetration without permission. Two separate alerts would duplicate the geometry. |
| Spill-out of a participant | **fold into the airspace function** | conformance | The same geometry the other way round. |
| VFR advisory near an active MOA / warning area | **drop** | | No system or paragraph alerts the controller to it; VFR is not prohibited there. A VFR on flight following still gets the predicted-penetration line, quieter. |
| Emergency, minimum fuel | **keep** (exists) | safety | Marks and the EM/RF/HJ substitution are built. |
| CONTROL UNCOVERED | **keep** (exists) | reminder | The NOBODY mark. |
| STALE / contact lost | **keep** (exists) | reminder | RADAR LOST. |
| Void passed | **keep** | reminder | 10-3-1 a 2; amber at the void time. |
| Offer not accepted near the boundary | **keep** | reminder | 5-4-5 a; the offer's own mark turns amber within a few minutes of the boundary. No new alert. |
| NOT CHECKED IN | **keep, ours** | reminder | No real system does it, but the receiving controller's first contact is easy to miss with voice on SRS. Our only invented reminder; the human may drop it. |
| LC combined while LUAW | **question** | | 7210.3 10-3-8 c.3 forbids LUAW while LC is combined with a non-local Position. A refusal is FAA-true but blocks LUAW for every one-person tower. See question B. |
| Clearance limit within 5 min | **keep** | reminder | 4-6-2 a. Needs the time to the limit from the track. |
| EFC passed | **keep** | reminder | 4-6-1 c, 5-13-9. |
| AWAITING CANCEL overdue | **keep** | reminder | 10-3-1 a 3, 30 min. |
| Time chains | **move out** | | A display rule (italic estimates), not an alert. |
| HUNG | **keep as a mark** | | ADR 0069 already made it an advisory, not an alert. |
| GEAR | **defer** | | Belongs to the carrier, which is off (H204). |

Added by the research:

| Item | Verdict | Kind | Why |
|---|---|---|---|
| Runway safety logic (simplified) | **add** | safety | 3-6-4 makes the go-around mandatory. We know the runway's state (LUAW, crossing, rolling, closed) from the surface fact and the runway status. Only the single-runway cases: arrival to an occupied or closed runway, departure from a closed one. No intersecting runways. |
| ARV | **add** | safety | Wrong runway, closed runway, wrong airport. A facility file holds its fields' runway ends (threshold, true heading, FAF distance; `directory.endGeometry`), today Incirlik's; other fields need the same. Common in DCS. |
| Low altitude (LA) | **add, IFR only** | safety | crc-sync has the DCS terrain grid. We have no MVA/MIA charts, so the floor is our own (terrain plus a margin, marked SOURCE-DEFINED). Inhibited for VFR (5-14-7 a); a low-level route clearance suppresses it for the flight. The approach path monitor part replaces production's PAR glidepath alert. |
| Code not displayed | **add** | reminder | 5-2-12 a. The transponder model exists; DCS pilots mis-squawk often. |
| ATPA | **defer** | | Needs final approach courses and wake categories, and only pays off with a busy final. |

## 3. Who sees an alert (the open question 3)

The orders answer it, and ADR 0147 already does it for CA/MCI:

- **Safety alerts and conformance:** the Positions with **track control** of the aircraft; for a CA between two
  controllers' aircraft, both, each suppressing at their own Position only (5-14-6 b, c.4).
- **Runway safety logic and ARV:** the tower's local control as well (ASDE is the tower's; ARV reaches the tower's
  display, 7210.3 12-6-8), whoever holds control of the arrival.
- **LA inside a tower's area:** the tower as well (MSAW's tower aural alarm areas, 7210.3 12-6-7 d).
- **Reminders:** the Position that holds control (the strip's hat), nobody else.

## 4. What this means for the display

- Three tones, which the strip already uses: red (`bad`) safety, amber (`attn`) conformance and reminders, grey
  (`quiet`) facts. Red flashes until acknowledged; amber never flashes.
- Safety alerts are acknowledged one at a time, at one Position, and the acknowledgement means "action taken". They
  stay on screen, steady, until the condition ends (production's grey CA).
- Conformance and reminders have no acknowledge: they go when the aircraft conforms or the controller enters the new
  clearance or action. Entering the clearance must be one gesture from the alert.
- Each alert lands on the field of the fact it checks (DES §6.3): the altitude field for a level bust, the heading for
  a heading deviation, the EFC for an EFC passed.

The mockups (separate artifact) try three layouts for this.

## 5. The ruling: exactly as the FAA does it (human, 2026-12-18)

"I'd like to do it exactly like the FAA does it." So we alert on what the FAA's own systems alert on, show it the way
they show it, and leave to the controller what the orders leave to the controller. §2's verdicts and §4's display
ideas are replaced by this section; the three-idea mockup is replaced by one screen ("The FAA way").

How the systems show it. Sources: **TC-17-61** (FAA William J. Hughes Technical Center, "NextGen ATC and Tech Ops
alarms and alerts", 2017; Appendix F catalogues the STARS G4 and ERAM alarms and alerts with their presentation) and,
where the FAA report is silent, the **vNAS CRC documentation** (docs.virtualnas.net/crc/{stars,eram,asdex}; a
simulator built to copy STARS, ERAM and ASDE-X: secondary, marked "vNAS" below).

### 5.1 The scope (STARS)

| Alert | Shown as | Source |
|---|---|---|
| CA, MCI | flashing red `CA`/`MCI` in **line 0** of the data block "for a limited amount of time, before turning steady red"; audible, silenced by acknowledgement | TC-17-61 |
| LA (MSAW, with the approach path monitor) | flashing red `LA` in line 0, then steady red; audible | TC-17-61 |
| LA/CA/MCI list | a STARS system list naming the tracks in LA, CA or MCI | vNAS |
| EM, RF, HJ (LL, MI) | flashing red in line 0, then steady red; audible; in the status area too | TC-17-61; vNAS |
| MF (minimum fuel) | flashing yellow `MF` in line 0, then steady yellow; set by the controller | TC-17-61; vNAS |
| RWY (ARV, wrong runway/airport) | flashing red `RWY` in line 0, steady after acknowledgement; voice "<callsign> WRONG RUNWAY" once | TC-17-61 |
| ATPA | a cone from the trailing to the leading aircraft and the in-trail distance in **line 3** of the trailing block: yellow 45 s before the predicted loss, red at 24 s | P/CG ATPA (vNAS says orange: P/CG wins) |
| Beacon mismatch | the reported code flashes white in the data block | TC-17-61 (taxonomy) |
| Duplicate beacon | white `DB` in line 2 | TC-17-61 |
| Coast | `CST`; own tracks coasting 30 s go to the Coast/Suspend list | TC-17-61; vNAS |

**Acknowledge** is a click on the track (vNAS: "click either of the two tracks. The tone will be silenced and the CA
text will be displayed in solid red"). **Suppress** is a separate command that removes that one alert's display at
that Position (5-14-6 c.1); it is the acknowledgement as well. Today's crc-desktop does it the other way (a click
suppresses and a grey CA stays): that changes.

### 5.2 The runway (ASDE-X safety logic, the tower)

Alerts (vNAS list; 3-6-4 and P/CG SAFETY LOGIC SYSTEM ALERTS): landing on a closed runway, landing on an occupied
runway, two landings on converging runways, a landing converging with a departure, departing on a closed or occupied
runway, taxiing onto a runway occupied by an arrival or departure, landing on a taxiway. Shown as: a red octagon around
each target, the targets flash red, full data blocks for them, the **alert message box** (runway; callsigns;
description), and an audible alert silenced by a key. Inhibit per target (a square around it), `MIL` in the
scratchpads of formation members, arrival alerts off per position for three minutes. Alerts show for the runways of
the active tower positions. The response is 3-6-4: an arrival before the threshold is sent around.

### 5.3 Flight data (our strips, ERAM's aircraft list)

- **No safety alert on a strip.** None of the systems puts CA, LA or a runway alert on flight data.
- **The altitude field is ERAM's field B** (vNAS table 3): `300C` reached; `300↑253`, `230↓253` climbing or descending
  to it; `230+253` climbed through; `230-212` descended below; `100T253` interim; `VFR/055`; `230XXXX` no Mode C.
  No colour and no flashing: the character is the whole conformance display.
- **Airspace probe**: EDST predicts aircraft-to-airspace conflicts and marks them in the aircraft list (13-1-1,
  13-1-2); the colour is not in our sources, so amber until someone checks.
- ERAM's field E shows **the received code when it differs** from the assigned one.

### 5.4 What the ruling drops

No FAA system raises these; the orders leave them to the controller, whose strip already shows the times:
lateral off-route conformance (5-1-6 is the controller's observation), the red airspace-penetration alarm (APW is
European), the VFR MOA advisory, void passed, offer not accepted near the boundary (the offer already flashes at the
receiver), NOT CHECKED IN (ERAM's check-in indicator is a toggle with no timer), clearance limit within 5 min, EFC
passed, AWAITING CANCEL overdue. Time chains are a display rule; GEAR waits for the carrier.

LUAW while local control is combined with a non-local Position is **refused** (7210.3 10-3-8 c.3).

Kept as built: NOBODY, RADAR LOST, the emergency and minimum-fuel marks (facts the controller recorded, not alerts),
CA/MCI routing (ADR 0147). To change: the acknowledge/suppress split above, the wingman recognition goes (H207,
relations inhibit instead), PAR's glidepath alert becomes LA's approach path monitor.

### 5.5 Data we do not have yet

- **ATPA** needs a wake category per aircraft type (`config/aircraft-types.json` has labels only) and the final
  approach courses (runway ends: Incirlik only).
- **ARV and ASDE-X** need runway geometry per field (Incirlik only); landing on a taxiway and converging runways need
  taxiway and runway-intersection geometry, which no file has.
- **LA** has no MVA/MIA charts: the floor is ours (terrain plus a margin, SOURCE-DEFINED); the approach path monitor
  needs the glidepath per runway end.
- **CA parameters** are site adaptation in STARS (not public); ERAM's are 4 min look-ahead, 5 NM (3 NM at or below
  FL230), 1,000 ft (vNAS). Ours stay SOURCE-DEFINED.
