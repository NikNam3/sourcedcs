# FAA lane: the design against the FAA text (2026-12-05)

Sources read from faa.gov on 2026-12-05: **JO 7110.65BB** (atc_html; ch. 2-1, 2-2, 2-3, 2-4, 2-7, 2-9, 3-1, 3-3,
3-7 to 3-11, 4-1 to 4-8, 5-1 to 5-7, 5-9, 5-10, 7-1 to 7-9, 9-1 to 9-3, 10-1 to 10-4), **AIM** (4-1, 4-3, 4-4, 5-1
to 5-5, 6-1 to 6-4), **Pilot/Controller Glossary** (A-W), and **JO 7210.3 ¶10-3-8** (for the LUAW alert). Local text
copies: `/tmp/claude-1000/s/167868036279/scratchpad/faa2/*.txt`. "Design" = BRIEF.md's fact list. Ordered by weight
inside each section. [guess] marks my own judgement where the text does not settle it.

## MISSING

**M1. Speed is not a fact.** 7110.65 5-7 (speed adjustment): assigned speed, "resume normal speed", "delete speed
restrictions" (5-7-4); no speed in holding, on a high-altitude approach, inside the FAF/5 NM (5-7-1 d); **an approach
clearance or a climb via/descend via clearance cancels assigned speeds unless restated** (5-7-1). Changes to speed
during or after a handoff need the receiver's approval (5-4-5 b) and airspeed restrictions must be passed (5-4-5 c 2).
Today's code has a speed cell (`crc-sync/src/efsp/block-map.js:188`, `'9A-SPEED'` → `clearance.speed`). ADR 0101's
DR-11 ruled out a speed *control-release axis*, not the speed instruction. Put speed in the vertical/lateral instruction
facts or its own small fact.

**M2. Vertical clearance kinds beyond ALT/block/OTP.** 7110.65 4-5-7 and P/CG:
- **CRUISE** (4-5-7 a; P/CG CRUISE): a block from the minimum IFR altitude up to the altitude, pilot's discretion, no
  return to a reported-left altitude, **and an approach authorisation at the destination**. It touches the approach fact.
- **Climb via / descend via** (4-5-7 h; 4-3-2 e; P/CG CLIMB VIA, DESCEND VIA), with "except maintain" (interim
  altitude). **"Maintain (altitude)" alone cancels SID/STAR altitude restrictions** (4-3-2 e note), and a direct-to
  after climb/descend via must restate it (4-5-7, interpretation 12-1-2015).
- **Crossing restrictions** ("cross X at/at or above Y"), **"maintain X until (fix/time)"**, time restrictions "reach
  by", **pilot's discretion** (4-5-7 b-e; strip symbol PD, TBL 2-3-11), cancelled by a new altitude ("amended
  altitude", 4-5-7 e).
- **Expected altitude**: "expect (alt) (time) after departure" (4-3-2 e 3) and "expect higher" (4-5-8). Lost-comms
  altitude rule (91.185, quoted in 4-3-2's note) uses it. Not a state, but a value the vertical fact must carry.
- ALTRV (4-2-7) and IR-route altitudes (9-2-6: "maintain IR altitudes", "at or below") are probably out of scope [guess].

**M3. Clearance limit, EFC, "expect further clearance via".** The ROUTE block holds route + current instruction but
no clearance limit. FAA: clearance limit is a fix or airport, not always the destination (4-3-2 a, 4-7-1 a, 4-6-1 a;
strip symbols A/F/H/O, TBL 2-3-11); holding carries an **EFC time** and possibly "expect further clearance via"
(4-6-1 c; P/CG EXPECT FURTHER CLEARANCE); issue clearance beyond the limit at least 5 min before the fix (4-6-2 a);
transfer early enough that the receiver can clear beyond the limit (4-7-9). EFC also times the lost-comms leave of the
hold (4-6-1 note, 91.185). A nonstandard formation is cleared to the **breakup fix** as clearance limit (9-2-21 e).
Holding needs: fix, direction, leg, turns (4-6-4) as values. Alert candidate: "clearance limit < 5 min, no onward
clearance" and "EFC passed".

**M4. SVFR is missing from flight rules.** The design says IFR/VFR. 7110.65 7-5: SVFR only on pilot request, inside
a B/C/D/E surface area, below 10,000 MSL (7-5-1); **fixed-wing SVFR gets nonradar or visual separation only, never
radar separation** (7-5-3 a); "local SVFR operations authorized until (time)" is a timed authority (7-5-5); climb to
VFR (7-5-6). The research file has SVFR; the brief's design dropped it.

**M5. IFR ends automatically at the overhead's initial point.** 7110.65 3-10-12 d and AIM 5-4-27: "an aircraft
conducting an overhead maneuver is VFR and the IFR flight plan is canceled when the aircraft reaches the initial
point". This is the F-16's normal recovery. The flight-rules fact needs an **event** transition IFR → VFR on "initial"
(reported or observed), besides the pilot's cancel. At a field without an operating tower the pilot must cancel before
the overhead or after landing (3-10-12 note). The research file only has pilot cancel (its IFR → VFR line).

**M6. IFR arrival to a field without a tower: "awaiting cancellation".** 4-8-8 (communications release: "change to
advisory frequency approved", the frequency fact ends while IFR continues), 4-2-10 (tell the pilot how to cancel;
"IFR cancellation received"), 10-3-1 a 3 (overdue 30 min after if no cancellation). Also 4-8-1: in nonradar, clear
the next approach only after the preceding aircraft "has landed or canceled IFR". Needs a state on flight rules/plan
(IFR, off frequency, cancellation outstanding), feeding the overdue alert. (The "field blocked" part is deferred to
piece 3 by ruling; the state is still needed for 1b's pickups the other way round.)

**M7. Lost communications / NORDO.** The frequency fact has "whose frequency, check-in" but no LOST state. 10-4-4
(re-establish by any means, 7600, ident/turns), 5-2-4 (radio failure code), AIM 6-4-1 / 91.185 (route: assigned,
vectored, expected, filed; altitude: highest of assigned, minimum, expected). 2-1-17 c: restore comms within a
"reasonable time" = 5 min after entering the area. **Simultaneous unexpected loss of radar and comms = emergency,
ALNOT immediately** (10-3-1 b; 10-2-5 b). 5-10-4: radar-approach lost-comms instructions (USAF facilities need not
give them to military aircraft, 5-10-4 note).

**M8. Emergency fact: who may set it, and minimum fuel.** 10-2-5 a: an emergency is declared by the pilot, **facility
personnel**, operators, or **a system-generated transmission**; also by loss of radar + comms (b), a forced landing
(c), and an emergency transponder code displayed or reported (e: 7700, 5-2-3; 7500, 5-2-5 and 10-2-6). 10-1-1 c: treat it as one without the words. The research file has only pilot transitions. **Minimum fuel** is not
an emergency but must be told to every facility control passes to (2-1-8; AIM 5-5-15) and is the one block-9A item a
facility may not omit (2-3-4 TBL 2-3-3, block 9A). In a shared system it rides the strip, but the design must hold it
(state NORMAL / MINIMUM FUEL / URGENCY / DISTRESS). 10-2-2: keep an emergency aircraft on its frequency; 10-1-7:
fighters, minimise frequency and code changes (an input to the frequency fact's advice, not a state).

**M9. Coordination with restrictions; operational-request answers.** 2-1-18: a request is answered APPROVED,
**(restrictions) APPROVED**, UNABLE, or **STAND BY** ("not an approval or denial"). The pending-transition design has
grant and UN only. Restrictions are central in coordination: the receiver issues restrictions before accepting a
handoff (5-4-6 b) or approving a point-out (5-4-7 b 3), the transferring side must comply (5-4-5 h 4, 5-4-7 a 3) and
pass separation restrictions before releasing control (5-4-5 i). Something must hold "accepted/approved with
restriction R" until control moves or the flight leaves the area.

**M10. After a handoff is accepted, before control moves: changes need the receiver's approval.** 5-4-5 b
("verbally obtain the receiving controller's approval prior to making any changes to flight path, altitude, speed, or
data block information while the handoff is being initiated or after acceptance"); same after an approved point-out
(5-4-7 a 2). The design's control fact is "who may give instructions"; it needs a third value (holder X, changes
coordinated with Y), or the command line must check it. The research file says it ("while a handoff is pending,
changes need the receiver's approval") but no fact owns it.

**M11. Point-out after approval is a lasting relation.** P/CG RADAR POINT OUT: radar identification moves, **comms
do not**. 5-4-7: the receiver then owns separation of its traffic from the pointed-out flight (b 2), and the
transferring side keeps handoff and comms duties (a 4). The design lists point-out only as a pending transition; it
needs a holder after grant (on the radar-identification fact: "also identified by Position P, until it leaves P's
area" [guess on the end condition: 7110.65 gives none]).

**M12. Comms-transfer variants that the check-in rule does not see.** 2-1-17 b 3 "contact X **at** (time, fix,
altitude)" (the pilot listens on the old frequency until then); 2-1-17 e **"monitor tower/ground"** (on the ground,
the pilot does not call); 4-7-3 **SFA**: no frequency change at all; 4-7-4 / 3-9-3 b 2 / 10-1-7: military single-seat
jets, no frequency or code change below 2,500 AGL, during turns, after a high-altitude approach starts, or on a missed
approach before the missed-approach altitude. **3-9-3 a 2: departing military turbojets (F-16) are told "change to
departure" before takeoff**: the frequency moves while the strip is still on the runway. See C2.

**M13. Runway values and runway-crossing coordination.** Departure **intersection** is a value of the runway fact
(3-1-4 b GC must tell LC; 3-9-4 h/i; 3-9-10 b; wake 3-9-7; AIM 4-3-10). **Cleared for takeoff** is its own state,
cancellable (3-9-11), distinct from LUAW (3-9-4) and holding short. Hold-short points and taxi route are values
(3-7-2). **Runway crossing**: GC must obtain LC's approval, naming the crossing point (3-1-3 b) - a pending transition
whose target is the runway's owner, not the strip's controller. Landing side: "continue" (landing clearance withheld,
3-10-5 e) vs "cleared to land/option/T&G/S&G/low approach" (3-8-1, 3-10-5); altitude-restricted low approach "at or
above" (3-10-10); runway exit with hold-short (3-10-9).

**M14. Approach-clearance limits.** 4-8-1: "maintain (alt) until established" (4-8-1 b 2, links vertical and
approach), "cleared straight-in" (must be restated, 4-8-1 note), **"cancel approach clearance"** (a transition back),
circling (4-8-6), side-step (4-8-7). Visual approach: needs airport/runway or preceding traffic in sight and "follow"
(7-4-3 b), **has no missed approach segment**; a go-around after it goes to the pattern or as instructed (7-4-1).
Contact approach only on pilot request (7-4-7 a). **Practice approaches**: VFR practice approach gets "maintain VFR"
and IFR separation only where a facility directive says so (4-8-11 d), separation ends at the MAP; **a VFR aircraft is
not automatically authorised the missed approach**, it must be requested and approved (4-8-11 e). Climb-out
instructions before final descent (4-8-12). PAR: **the final controller obtains the tower's clearance to land/T&G/low
approach and relays it, or says "tower clearance canceled/not received"** (5-10-13): a PAR→LC request in the pending
mechanism, and the landing clearance fact must record that the PAR issued it on LC's behalf. Radar contact lost before
final: clear to a NAVAID for an instrument approach (5-10-5); on final: missed approach (5-10-14).

**M15. Relations between two flights besides MARSA and formation.**
- **Visual separation** (7-2-1): tower-applied, or pilot-applied ("traffic in sight, maintain visual separation"); not
  when wake separation is required. A relation flight-to-flight that feeds the separation fact.
- **Sequence / follow** (3-8-1 "number N", "follow (traffic)"; 7-4-3 b 2): an instruction to the pilot, not only a
  controller's manual order.
- **Wake turbulence intervals** (2-1-19; 3-9-6, 3-9-7: 2-4 min by category; a pilot-initiated waiver, "a request for
  takeoff does not initiate a waiver request", 3-9-6). Wake category is a value today (`identity.wakeCategory`).
- **LUAW vs landing on the same runway** (3-9-4 c 1; 3-10-5 c): no landing clearance with traffic in position, no LUAW
  with traffic cleared to land (no safety logic system here) - a runway rule over two strips.

**M16. Formation details.** 2-1-13: join only on request, all concur, one reports the other in sight; **standard vs
nonstandard formation** decides who squawks (lead only, or each); breakup = clearances/codes to the leaving element.
5-5-8 additional separation for formations. 9-2-21 nonstandard/cell: MARSA inside the cell until ATC acknowledges
separation, 500 ft intra-cell spacing, clearance limit = breakup fix. The design keeps split/join; it needs the
formation type and the lead as values.

**M17. SUA/ATCAA participation and MTRs.** 9-3-1/9-3-2: an aircraft the using agency has authorised is
"participating"; ATC separates *nonparticipating* traffic from the area (500/1000 ft, 3 NM), not the participant
inside it. 9-3-4 transits. 9-2-6 IR routes ("cleared into IR", exit fix estimate, requested altitude after exit;
MARSA routes). 9-2-13 aerial refueling (block, MARSA begins when the tanker accepts it, **ends when ATC advises "MARSA
terminated"**). The design keeps "airspace entry approval and transits, bookings" but no fact says a flight is inside
area X as a participant; the separation fact needs that value. Today's code carries MTR data
(`military.mtr.*` in `block-map.js`); the design does not name where it goes.

**M18. Smaller ones.**
- **Requested reports** ("report initial/break/high key/low key/traffic in sight/leaving", RP/RX in TBL 2-3-12;
  3-10-12, 3-10-13): an expectation the controller set, the inverse of a pending transition [guess: a value with an
  optional alert].
- **"Remain outside Delta/Charlie and standby"** (3-1-13, 7-8-4): comms established, entry not approved.
- **Pop-up IFR below the minimum IFR altitude**: ask "able to maintain own terrain and obstruction clearance until X"
  before clearing (4-2-8 c); composite VFR-first plans are treated as VFR departures (4-2-8 b).
- **Vector off a SID cancels the DP** (4-3-2 c 1 a); a DVA heading must be given no later than the takeoff clearance
  (4-3-2 c 1 b).
- **Departure frequency and beacon code before takeoff** (3-9-3 a 1) are values of the frequency fact.
- **ATIS code acknowledged per flight** (2-9-2 c; AIM 4-1-13): today `assigned.atisCode` (`block-map.js:133`). No re-ack
  needed after a broadcast change (2-9-2 c note), so no per-flight "stale ATIS" state.
- **Wheels-down check**: 2-1-25 in 7110.65BB is marked **USA/USN** only; USAF's comes from its own directive
  [not verified]. A reminder alert for PAR/tower at most.
- **SFO/ELP** (3-10-13): needs an LOA, high-key altitude before approval, low-approach clearance at low key.
- **Altimeter**: 2-7-1, 3-9-1, 3-10-1 make it an item of departure/landing information; nothing per-flight to track
  beyond the ATIS code [guess].

## CONFLICT

**C1. Release: the tower's "own hold" is not an FAA hold for release.** 4-3-4 b and P/CG HOLD FOR RELEASE: HFR is
ATC's instrument "to delay an aircraft for traffic management reasons", telling a pilot *or a controller* that "an IFR
departure clearance is not valid until a release time or additional instructions have been received"; it is issued
for the facility responsible for the IFR departure (departure control, P/CG DEPARTURE CONTROL: "a function of an
approach control facility"; or the Center). A tower that delays its own departure does so by not clearing it for
takeoff (or gate hold, 3-9-2, which is **USA/USAF/USN not applicable**). Recommendation: keep "who holds it" only for
holds the radar side placed; model the tower's own delay as the runway/surface fact (hold short, expect delay), not as
an HFR the tower may lift. If the human wants a tower-originated HFR, it is a local rule; mark it so in the ADR.

**C2. "Control never before check-in" (ADR 0122) is stricter than 2-1-15 and breaks on monitor/SFA.**
2-1-15 a 1: control transfers "at a prescribed or coordinated location, time, fix, or altitude" - not on a call;
a 2: "at the time a radar handoff **and frequency change** to the receiving controller have been completed" (when an
LOA/directive says so). 2-1-17 c then makes the *receiver* restore comms within 5 min. With "monitor" (2-1-17 e), SFA
(4-7-3) and "change to departure" before takeoff (3-9-3 a 2) there is no check-in call the receiver can press on
time; the transferring side then keeps control inside the receiver's area, which 5-4-5 a (handoff complete before
entry) and 2-1-15 c intend to avoid. Standing ruling (H142); suggest: check-in or an equivalent event (monitor
instruction issued, SFA leg, airborne for a pre-takeoff departure change) satisfies the gate.

**C3. Automatic release at a field without an operating tower.** 4-3-4 (lead text): "Departures from an airport without an
operating control tower **must** be issued either a departure release, a hold for release, or a release time" (also
AIM 5-2-7). The design's default "automatic: CAF = cleared and released" is fine at a towered field (the release is
tower-departure coordination, the pilot hears nothing) but at an untowered pickup the clearance must carry the release
words, normally with a void time and "advise intentions no later than 30 min after" (4-3-4 f). The switch must not
make the release silent there.

**C4. The release answer set is wider than "REL or a void time".** 4-3-4: departure release (a), **release time** =
earliest departure (c; P/CG RELEASE TIME), **void time** = latest, attached to a release, and its expiry "does not
cancel the departure clearance or IFR flight plan" (f note); **departure restrictions** (heading/altitude) (4-3-4
intro); HFR with "expect (time) departure delay" (b; departure delay info is required with HFR). ADR 0174 already
answers RELEASED / REL AT / HOLD + expect N, with optional heading, altitude, void; keep that set. Also: a void time is
not an alternative to REL, it is part of it.

**C5. Divert/return as a "destination change".** FAA distinguishes the **clearance limit** from the destination
(4-3-2 a, 4-7-1 a, 4-6-1; P/CG EXPECT FURTHER CLEARANCE VIA). A divert is a new clearance limit (and usually a new
destination); a return to the departure field too. Holding short of the destination needs the limit (M3). Not a big
conflict: store a clearance limit that defaults to the destination.

**C6. MARSA is not ATC's to grant.** 2-1-11: "ATC facilities do not invoke or deny MARSA"; 9-2-13 c: it begins when
the tanker advises it accepts MARSA, and ends when the tanker reports vertical positioning **and ATC advises "MARSA
terminated"**. If MARSA joins the pending-transition mechanism, it must not offer "grant/UN" to the controller for its
start; only its end has a controller step.

**C7. Separation responsibility can stay with approach after comms go to the tower.** 5-9-5: "the radar controller
performing the approach control function is responsible for separation of radar arrivals unless visual separation is
provided by the tower, or an LOA/facility directive authorizes otherwise." P/CG TRANSFER OF CONTROL equates control
with separation responsibility, and ADR 0122 moves `separationResponsibilityRef` with control. For an arrival switched
to tower, LC gets the landing clearance but approach keeps radar separation to touchdown (2-1-19 note too). [guess:
fine if the squadron's directive says LC takes it; then write that in the facility adaptation, not in code.]

**C8. "Released" collapsed to all-or-nothing.** 2-1-15 a 2 requires the LOA to specify "the type and extent of
control that is transferred" (turns, climb, descent). ADR 0122 chose one switch. Acceptable as the squadron's
directive; note it in the ADR as a deliberate simplification of a 2.

**C9. Research-file citations that are off** (fix before any ADR cites them):
- "ROUTE → DIRECT (7110.65 4-2-5)": 4-2-5 is Route or Altitude Amendments; direct clearances are **4-4-6**.
- "hold, with an EFC (7110.65 4-6-2)": EFC is **4-6-1 c**; 4-6-2 is Clearance Beyond Fix.
- "PARKED → TAXIING (AIM 4-3-14)": 4-3-14 is Communications; taxiing is **AIM 4-3-18**.
- "IFR → VFR: cancel IFR (pilot)" only: misses the overhead's automatic cancel (M5).
- Emergency transitions "pilot" only: misses facility personnel and 7700 (M8).
- "VFR practice approach stays VFR (AIM 4-3-22)" is right, but the separation and missed-approach rules are in
  7110.65 4-8-11 d/e (M14).

Corrected during the stage-1 build (faa.gov, plain `curl`, 2026-12-06; DES-STATE-MODEL §13):
- "heading (4-2-7)": 4-2-7 is ALTRV CLEARANCE; headings are **5-6-1, 5-6-2**. This file had listed it as confirmed.
- Go-around: **P/CG GO AROUND, 3-8-1**; AIM 4-3-23 is the option approach.
- Radar service terminated: **5-1-9** a, b (7110.65 has no 5-1-13). Radar contact: **5-3-7** a, not 5-3-1.
- 10-2-5 lettering: a who declares, b lost radar and comms (was "a 2" here), e an emergency code displayed (7700).
- 4-3-4 lettering: lead text (untowered departures; departure restrictions), a departure release, b hold for
  release, c release times, d EDCT, e call for release, f void times. C3, C4 and G2 had a and c shifted.

## GOAL RISK

**G1. Many FAA rules cross two facts at once.** Vector off a SID ends climb via (4-3-2 c 1 a); a bare "maintain"
cancels SID/STAR altitude restrictions (4-3-2 e note); approach or climb/descend via clearance cancels speeds (5-7-1);
landing or a change to advisory frequency terminates radar service (5-1-9 b); cancel IFR terminates radar service
except in B/C/TRSA (5-1-9 b 1); reaching initial ends IFR (3-10-12 d); touchdown/threshold turns an arrival into a
departure (3-8-2, 4-8-12); a direct-to after climb via must restate it (4-5-7). If each fact is "its own small
machine", these need one declared place where an entry or event fans out to several machines; otherwise the rules end
up in the command parser or the client (goal 4). Suggest the design name that composition layer now.

**G2. Field-type rules must come from adaptation, not code.** Tower operating or not (4-3-4 lead text, 4-8-8, 4-2-10, 7-4-3
c, 3-10-12 note), USAF vs FAA procedures (2-1-12: the facility's parent service applies to all traffic at the base;
e.g. LAHSO "USA/USAF/USN NOT APPLICABLE" 3-10-5 b, wheels-down USA/USN 2-1-25, gate hold n/a 3-9-2), SFA by LOA
(4-7-3), SFO by LOA (3-10-13), LUAW directive (7210.3 10-3-8). These are per-field/per-facility switches, never a
single default field.

## CUT (FAA-backed)

- **LAHSO**: 3-10-5 b is "USA/USAF/USN NOT APPLICABLE"; a USAF-run field applies USAF procedures to all traffic
  (2-1-12 a). Nothing to build.
- **EDCT / call for release / ground stop** (4-3-4 d/e, 4-3-5) are traffic-management programmes with no source in
  DCS; dropping them is consistent with the text.
- **Gate hold** (3-9-2): USA/USAF/USN not applicable.
- **AIT** (5-4-8): a facility-directive method of transferring data without verbal coordination; a shared system makes
  it moot, as the design says.
- **Forwarding departure times / data** (4-3-8 b, 4-3-10, 2-2): 4-3-10's note itself names automatic departure
  messages as the alternative; moot in a shared system.

## VERIFIED (text read, current edition)

7110.65BB: 2-1-8, 2-1-11, 2-1-12, 2-1-13, 2-1-14, 2-1-15 (a 1, a 2, b, c), 2-1-16, 2-1-17 (a, b, c 5-min note, e
monitor), 2-1-18, 2-1-19, 2-1-24 (points to Appendix A, not read), 2-1-25 (USA/USN only), 2-3-4 (TBL 2-3-3 block 9A),
2-3-9, 2-3-10 (TBL 2-3-11/12; FIG 2-3-7/8 are images, not read), 2-4-12 (APREQ named), 2-7-1, 2-9-2, 3-1-3, 3-1-4,
3-1-13, 3-7-2, 3-8-1, 3-8-2, 3-9-1, 3-9-2, 3-9-3, 3-9-4, 3-9-6 (waiver lines), 3-9-7, 3-9-10, 3-9-11, 3-10-5, 3-10-8,
3-10-9, 3-10-10, 3-10-11, 3-10-12, 3-10-13, 4-2-8, 4-2-10, 4-3-1, 4-3-2, 4-3-4 (full), 4-3-5 to 4-3-10, 4-4-6,
4-5-7, 4-6-1, 4-6-2, 4-6-3, 4-6-4, 4-7-1, 4-7-3, 4-7-4, 4-7-5, 4-7-9, 4-8-1, 4-8-8, 4-8-9, 4-8-11, 4-8-12, 5-1-9,
5-3-7, 5-4-3, 5-4-5, 5-4-6, 5-4-7, 5-4-8, 5-4-9, 5-7-1, 5-7-4, 5-9-5, 5-10-4, 5-10-5, 5-10-8, 5-10-11, 5-10-13,
5-10-14, 7-1-2, 7-2-1, 7-3-1, 7-4-1, 7-4-3, 7-4-7, 7-5-1, 7-5-3, 7-5-5, 7-5-6, 7-6-11, 7-8-4, 7-8-8, 9-2-6, 9-2-13,
9-2-21, 9-3-1, 9-3-2, 9-3-4, 10-1-1, 10-1-7, 10-2-2, 10-2-5, 10-3-1, 10-4-4.
7210.3: 10-3-8 (LUAW: **LC must not be combined with any non-local position: CD, FD, GC, CIC, cab coordinator**;
a local assist/monitor must be staffed for more than one LUAW on a runway, sunrise-sunset). The design's alert
"LUAW while GC+LC combined" is right but too narrow: CD+LC and FD+LC count too.
AIM: 3-2-5 (part-time Class D), 4-1-13, 4-1-15, 5-1-13 (2 h purge), 5-2-3, 5-2-6, 5-2-7, 5-4-21, 5-4-27, 5-5-15.
P/CG: CLEARED AS FILED (excludes altitude and DP), CLEARANCE VOID IF NOT OFF BY, CLIMB VIA, COORDINATION FIX, CRUISE,
DEPARTURE CONTROL ("a function of an approach control facility": supports the no-DEP-role ruling), DESCEND VIA,
EXPECT FURTHER CLEARANCE (TIME/VIA), HANDOFF, HOLD FOR RELEASE, MARSA, MINIMUM FUEL, OPTION APPROACH, RADAR CONTACT,
RADAR CONTACT LOST, RADAR POINT OUT, RADAR SERVICE TERMINATED, RELEASE TIME, TRANSFER OF CONTROL.
Research-file citations confirmed: 7110.65 2-1-11, 2-1-15, 3-8-1, 3-8-2, 3-10-11, 4-2-8, 4-3-4,
4-8-9, 4-8-12, 5-1-9, 5-3-7, 5-4-5, 7-1-2, 7-3-1, 7-5-1, 7-5-6, 7-6-11, 7-8-4, 7-9-2 (heading), 10-1-1; AIM 3-2-4/3-2-5,
4-1-15, 4-3-2, 4-3-22, 5-1-9, 5-1-13, 5-1-15, 5-2-6, 5-2-7, 5-4-21, 5-5-13 (headings). Wrong ones in C9.

## Could not verify

- 14 CFR 91.185 / 91.129 / 91.130 text (cited through 7110.65's notes only).
- 7110.65 FIG 2-3-7/2-3-8 (control information symbols, images).
- 7110.65 Appendix A (position relief).
- USAF directives (AFMAN 13-204v3 etc.): wheels-down check, option, SFO local rules, release practice at USAF towers.
- AIM 4-1-18 ("negative TRSA service") and 4-3-3 (departure from the pattern) were not re-read.
- A release revoked after it was given ("release cancelled") is common practice; I found no 7110.65 phraseology for it
  (3-9-11 covers only takeoff clearance).

## Read 2026-12-06 (the FAA-doubt round and stage-1 planning; rulings H209–H213)

Source: faa.gov `atpubs/atc_html` pages, fetched with plain `curl` 2026-12-06 (7110.65 chapters 2-3, 3-9, 3-10, 4-2,
9-2, 9-3). Quotes are verbatim.

**5-9-5 (separation of radar arrivals; H209).** "The radar controller performing the approach control function is
responsible for separation of radar arrivals unless visual separation is provided by the tower, or a letter of
agreement/facility directive authorizes otherwise." → DES §5.2 separation: approach keeps it after the tower holds
control, until the tower applies visual separation or the route says `separation: "receiver"`.

**2-1-15 a 2 (control at check-in; H209).** Control moves "at the time a radar handoff and frequency change to the
receiving controller have been completed" where a directive or letter authorises it. Who confirms the frequency change
is not said: our check-in confirmation is a local reading (DES §5.8).

**3-9-4 LINE UP AND WAIT (H210).** Rules for a facility *without* a safety logic system (ours):
- "Do not clear an aircraft for a full-stop, touch-and-go, stop-and-go, low approach, or option on the same runway with
  an aircraft holding in position or taxiing to LUAW until the aircraft in position has exited the runway or starts
  takeoff roll." Phraseology "RUNWAY (number), CONTINUE, TRAFFIC HOLDING IN POSITION".
- "Do not authorize an aircraft to LUAW if an aircraft has been cleared for a full-stop, touch-and-go, stop-and-go, low
  approach, or option on the same runway."
- "When an aircraft is authorized to LUAW, inform it of the closest traffic within 6 flying miles requesting a
  full-stop, touch-and-go, stop-and-go, low approach, or option to the same runway." (left to the controller)
- "Do not authorize an aircraft to line up and wait when the departure point is not visible from the tower, unless the
  aircraft's position can be verified by ASDE or the runway is used for departures only."
- Intersection LUAW between sunset and sunrise only with Service Area approval, in a facility directive, on a
  departure-only runway, one aircraft at a time; never when the intersection is not visible from the tower.
- "Do not authorize aircraft to simultaneously line up and wait on the same runway, between sunrise and sunset, unless
  the local assist/local monitor position is staffed."
- "USN. Do not authorize aircraft to line up and wait simultaneously on intersecting runways." (USN only: not built)
- "USAF/USN. When issuing additional instructions or information to an aircraft holding in position, include
  instructions to continue holding or taxi off the runway, unless it is cleared for takeoff."
- NOTE: "An aircraft should not be in LUAW status for more than 90 seconds without additional instructions."

**3-10-5 LANDING CLEARANCE**, the LUAW lines: facilities "without a safety logic system … must not clear an aircraft
for a full-stop, touch-and-go, stop-and-go, low approach, or option on the same runway with an aircraft holding in
position or taxiing to LUAW until the aircraft in position has exited the runway or starts takeoff roll"; "Inform the
closest aircraft that is requesting a full-stop, touch-and-go, stop-and-go, low approach, or option when there is
traffic authorized to LUAW on the same runway"; "Anticipating separation must not be applied when conducting LUAW
operations, except as authorized in subparagraph 3-10-5e2."

**3-10-10 ALTITUDE RESTRICTED LOW APPROACH.** "A low approach with an altitude restriction of no less than 500 feet
above the airport may be authorized except over an aircraft holding in position or a departing aircraft."

**Wake turbulence (3-9-6, 3-9-7; H209).** Intervals are the tower controller's; no automation duty. Not modelled
beyond the wake category on the record. (Paragraph text not re-read this round.)

**9-3-1 APPLICATION (IN AREA, DES §5.10).** The 9-3 procedures do not apply when "the pilot informs you that permission
has been obtained from the using agency", "the using agency informs you they have given permission", "the
restricted/warning area, MOA, ATCAA, or stationary ALTRV has been released to the controlling agency", or the aircraft
is on an approved ALTRV (not for an ATCAA). **There is no "operate within (area)" clearance paragraph** in 7110.65
chapter 9: the IN AREA lateral state and its containment conformance are our rule. 9-3-4: with an LOA and the using
agency's permission to transit, "comply with the instruction/clearances issued by the Using Agency".

**TBL 2-3-11 Clearance Abbreviations** (the basis of the typed codes, plan Tasks 2–7): A cleared to airport · B center
clearance delivered · C ATC clears (relayed) · CAF cleared as filed · D cleared to depart from the fix · F cleared to
the fix · H cleared to hold and instructions issued · L cleared to land · N clearance not delivered · O cleared to the
outer marker · PD climb/descend at pilot's discretion · Q fly specified sectors of a NAVAID · T cleared through · V
cleared over the fix · X cleared to cross · Z tower jurisdiction.

**TBL 2-3-12 Miscellaneous Abbreviations:** BC back course · CT contact approach · FA final approach · FMS · GPS · I
initial approach · ILS · MA missed approach · NDB · OTP VFR conditions-on-top · PA precision approach · PT procedure
turn · RA resolution advisory · RH runway heading · RNAV · RP report immediately upon passing · RX report crossing · SA
surveillance approach · SI straight-in approach · TA TACAN approach · TL turn left · TR turn right · VA visual approach
· VR VOR approach. FIG 2-3-7/2-3-8 (control information symbols) are images, still not read.

**Agencies no CRC screen staffs (H213).** Not an FAA question: control ends at the route's trigger, released outside
CRC; a pickup takes the flight back. The carrier/tactical fit check that raised it: `fit-carrier-tactical.md`.
