# State model research (2026-12-05)

Source notes for the state-model rework (stage 0 brainstorm). Four research passes on the FAA AIM, JO 7110.65, 14 CFR 91, the NATOPS LSO and F/A-18 manuals, the Navy ATC manual (NAVEDTRA 14342A ch. 11), JP 3-52, JP 3-30, JP 3-09.3, ATP 3-52.4 and ATP 1-02.1. CV NATOPS (00-80T-105) could not be read. Paragraph numbers are as the research agents reported them and still need checking against the text before any ADR cites them.

Each machine is a set of facts that run in parallel. Each fact has its own states. Values such as altitudes, codes, the Case number, fuel figures and the approach type are not states. Airspace (class A/B/C/D/E/G, TRSA, Restricted, MOA, warning) is computed from position, never set; a part-time tower closing changes it under a parked aircraft (AIM 3-2-5).

## ATC (VFR and IFR)

### Flight rules

States: VFR, SVFR, IFR

- VFR → SVFR: pilot asks, controller clears; inside a surface area, below 10,000 MSL (7110.65 7-5-1, 91.157) (controller)
- SVFR → VFR: leaves the surface area, or cleared to climb to VFR (AIM 4-4-6, 7110.65 7-5-6) (event)
- VFR → IFR: IFR clearance, on the ground or airborne pickup (7110.65 4-2-8) (controller)
- IFR → VFR: cancel IFR, in VFR conditions, not in Class A (AIM 5-1-15) (pilot)

Starts from the flight plan. A VFR aircraft flying a practice approach stays VFR (AIM 4-3-22).

### Flight plan

States: NONE, FILED, ACTIVE, CLOSED, CANCELLED, PURGED

- NONE → FILED: pilot files (base ops) (pilot)
- FILED → ACTIVE: first IFR clearance accepted (event)
- FILED → PURGED: not activated, about 2 h after the proposed time (AIM 5-1-13) (event)
- ACTIVE → CLOSED: landed at a towered field (AIM 5-1-15) (event)
- ACTIVE → CANCELLED: cancel IFR, airborne or after landing at an untowered field (AIM 5-1-15) (pilot)
- CANCELLED → FILED: re-file: a new plan and a new clearance (pilot)

Amend or re-file stays FILED (AIM 5-2-6). Composite VFR/IFR plans: ATC only sees the IFR part, from or to a fix (AIM 5-1-9).

### IFR authority: may it fly IFR now?

States: NOT CLEARED, HOLD FOR RELEASE, RELEASED, VOID EXPIRED, IFR ACTIVE, IFR ENDED

- NOT CLEARED → HOLD FOR RELEASE: clearance, hold for release (7110.65 4-3-4) (controller)
- NOT CLEARED → RELEASED: clearance with a release, release time and/or void time (7110.65 4-3-4) (controller)
- HOLD FOR RELEASE → RELEASED: released for departure (controller)
- RELEASED → VOID EXPIRED: not airborne by the void time; plan and clearance stay (AIM 5-2-7) (event)
- VOID EXPIRED → RELEASED: new release (controller)
- RELEASED → IFR ACTIVE: airborne (event)
- NOT CLEARED → IFR ACTIVE: airborne pickup (AIM 5-2-6, 7110.65 4-2-8) (controller)
- IFR ACTIVE → IFR ENDED: cancel IFR, or landed (pilot)

At a towered field 'released' is coordination between controllers. A void time over 30 min unreported means overdue (AIM 5-2-7).

### Lateral clearance: what it is cleared to do now

States: ROUTE, DIRECT, VECTORED, HOLDING, APPROACH CLEARED, MISSED APPROACH, LANDING, CLIMB OUT

- ROUTE → DIRECT: cleared direct (7110.65 4-2-5) (controller)
- ROUTE → VECTORED: heading (controller)
- VECTORED → ROUTE: resume own navigation (controller)
- ROUTE → HOLDING: hold, with an EFC; or reaches the limit with no further clearance (7110.65 4-6-2) (controller)
- HOLDING → APPROACH CLEARED: approach clearance (any of route, vectors, holding) (controller)
- VECTORED → APPROACH CLEARED: approach clearance: instrument, visual, contact (pilot asks), PAR/ASR, practice (controller)
- APPROACH CLEARED → MISSED APPROACH: missed approach; the published one is authorised (7110.65 4-8-9) (pilot)
- MISSED APPROACH → VECTORED: then another approach, hold or a new destination, on request (AIM 5-4-21) (controller)
- APPROACH CLEARED → LANDING: tower: land, touch-and-go, stop-and-go, low approach, option (controller)
- LANDING → CLIMB OUT: touchdown, stop or threshold: now a departure (7110.65 3-8-2) (event)
- CLIMB OUT → VECTORED: climb-out instructions, given before final descent (7110.65 4-8-12) (controller)

A diversion is a new clearance limit, not a state. Approach type, runway and landing type are values.

### Vertical clearance: how altitude is authorised

States: ASSIGNED, BLOCK, CLIMB/DESC VIA, CRUISE, VFR-ON-TOP, VFR CLIMB/DESC, ALTRV


Any to any by controller clearance (7110.65 4-5-7, 4-3-2). VFR-on-top only on pilot request, never in Class A (7110.65 7-3-1, AIM 5-5-13). VFR climb/descent on request (7110.65 7-1-2). ALTRV is a military mission plan (7110.65 4-2-7). MARSA is a flag between military aircraft, not ATC's (7110.65 2-1-11).

### Service a VFR flight receives

States: NONE, FLIGHT FOLLOWING, TRSA, CLASS C, CLASS B, TOWER

- NONE → FLIGHT FOLLOWING: pilot asks; controller's call, always revocable (AIM 4-1-15) (controller)
- FLIGHT FOLLOWING → NONE: radar service terminated, squawk VFR; or pilot cancels; automatic on landing (7110.65 5-1-9) (controller)
- NONE → CLASS C: communications established and radar identified, inside C or its outer area (AIM 3-2-4) (event)
- NONE → CLASS B: cleared into Bravo (7110.65 7-9-2) (controller)
- NONE → TOWER: communications established with the tower in its surface area (event)
- NONE → TRSA: voluntary; 'negative TRSA service' declines (AIM 4-1-18) (pilot)

Also SVFR separation and practice-approach separation. Leaving B, C or a TRSA ends radar service only when said (7110.65 7-9-2).

### Tower pattern (only while served by a tower)

States: INBOUND, IN PATTERN, CLEARED, GO AROUND, CLOSED TRAFFIC, DEPARTING

- INBOUND → IN PATTERN: enter (right) downwind etc. (AIM 4-3-2) (controller)
- IN PATTERN → CLEARED: land, touch-and-go, stop-and-go, low approach, option (7110.65 3-8-1) (controller)
- CLEARED → GO AROUND: go around (controller)
- GO AROUND → IN PATTERN: re-sequenced (controller)
- CLEARED → CLOSED TRAFFIC: closed traffic approved, on request (7110.65 3-10-11) (controller)
- CLEARED → DEPARTING: after a touch-and-go: straight out or 45 degrees (AIM 4-3-3) (event)

Pattern leg (upwind, crosswind, downwind, base, final) and sequence number are values.

### Surface / air

States: PARKED, TAXIING, ON RUNWAY, AIRBORNE

- PARKED → TAXIING: taxi (GC) (AIM 4-3-14) (controller)
- TAXIING → ON RUNWAY: line up and wait, or cleared for takeoff (LC) (controller)
- ON RUNWAY → AIRBORNE: takes off (event)
- AIRBORNE → ON RUNWAY: lands, touch-and-go, stop-and-go (event)
- ON RUNWAY → TAXIING: exits the runway (event)

An arrival is an arrival until touchdown, stop or threshold (7110.65 3-8-2).

### Communications (one per facility)

States: NONE, CALLING, ESTABLISHED, LOST

- NONE → CALLING: initial call (pilot)
- CALLING → ESTABLISHED: answered with the callsign; 'standby' counts (7110.65 7-8-4) (controller)
- ESTABLISHED → NONE: contact (next), or frequency change approved (7110.65 7-6-11) (controller)
- ESTABLISHED → LOST: radio failure: 7600, 91.185 decides what it flies (event)
- LOST → ESTABLISHED: contact re-established (event)

Entering Class C or D needs ESTABLISHED with that facility first (91.129, 91.130).

### Radar identification

States: NOT IDENTIFIED, RADAR CONTACT, CONTACT LOST, TERMINATED

- NOT IDENTIFIED → RADAR CONTACT: radar contact (7110.65 5-3-7) (controller)
- RADAR CONTACT → CONTACT LOST: radar contact lost: position reports resume (AIM 5-3-2) (event)
- CONTACT LOST → RADAR CONTACT: re-identified (controller)
- RADAR CONTACT → TERMINATED: radar service terminated; automatic on cancel IFR or landing (7110.65 5-1-9) (controller)

Not announced on a handoff, only on first identification and after a loss.

### Control

States: OWNED, HANDOFF INITIATED, OWNED BY NEXT

- OWNED → HANDOFF INITIATED: handoff before entering the receiver's airspace (7110.65 5-4-5) (controller)
- HANDOFF INITIATED → OWNED: refused or retracted (controller)
- HANDOFF INITIATED → OWNED BY NEXT: accepted; control moves at the coordinated point (7110.65 2-1-15) (controller)

While a handoff is pending, changes need the receiver's approval.

### Emergency

States: NORMAL, URGENCY, DISTRESS

- NORMAL → URGENCY: Pan-Pan (pilot)
- NORMAL → DISTRESS: Mayday (pilot)
- URGENCY → NORMAL: resolved (pilot)

Treated as an emergency even without the words (7110.65 10-1-1). Minimum fuel and 7700 details: unverified.

## Carrier

### Where it is relative to the ship

States: PARKED, TAXI, ON CAT, DEPARTURE LEG, OUTBOUND / KILO, AWAY, INBOUND, HOLDING, COMMENCED, PLATFORM, TEN MILE, FINAL, BREAK / DOWNWIND, GROOVE, BOLTER PATTERN, DELTA, DIVERTING

- PARKED → TAXI: plane director (NATOPS 8.2) (controller)
- TAXI → ON CAT: directed (controller)
- ON CAT → TAXI: suspend (pilot)
- ON CAT → DEPARTURE LEG: launch: Case profile, arc, departure radial (event)
- DEPARTURE LEG → OUTBOUND / KILO: 'Kilo' (ready for mission) or handoff to CDC (pilot)
- OUTBOUND / KILO → AWAY: leaves (event)
- AWAY → INBOUND: enters the 50 nm control area (event)
- INBOUND → HOLDING: marshal (Case II/III racetrack) or overhead (Case I) (controller)
- HOLDING → COMMENCED: at the expected approach time (pilot)
- COMMENCED → PLATFORM: passing 5,000 ft (event)
- PLATFORM → TEN MILE: 10 miles (event)
- TEN MILE → FINAL: final controller locks on (controller)
- FINAL → GROOVE: ball call (pilot)
- HOLDING → BREAK / DOWNWIND: Charlie (Case I) (controller)
- BREAK / DOWNWIND → GROOVE: at the 180 (event)
- GROOVE → PARKED: trap (event)
- GROOVE → BOLTER PATTERN: bolter or waveoff (event)
- BOLTER PATTERN → FINAL: Case III: back to final (controller)
- INBOUND → DELTA: 'Delta n': hold (controller)
- DELTA → COMMENCED: cleared (controller)
- HOLDING → DIVERTING: bingo: land at the named field (controller)

The Case (I, II, III) picks the path: Case I overhead and break, II/III marshal and final. Night is always Case III. Sources: NATOPS LSO manual, F/A-18 NATOPS ch. 8, Navy ATC manual ch. 11 (CV NATOPS itself not readable).

### Who controls it

States: PRIFLY, DEPARTURE, CDC / STRIKE, MARSHAL, APPROACH, FINAL, LSO

- PRIFLY → DEPARTURE: after launch (event)
- DEPARTURE → CDC / STRIKE: Kilo or handoff (controller)
- CDC / STRIKE → MARSHAL: handoff inside 50 nm, after radar contact (controller)
- MARSHAL → APPROACH: around commencing (controller)
- APPROACH → FINAL: coordinated handoff (controller)
- FINAL → LSO: Paddles contact, or 3/4 nm (Case III) (event)
- MARSHAL → PRIFLY: Case I: ship in sight (event)
- LSO → FINAL: after a bolter or waveoff (Case III) (controller)

Exact Marshal to Approach and Approach to Final points: unverified.

### Degree of control

States: POSITIVE, ADVISORY, MONITOR, NONRADAR

- ADVISORY → POSITIVE: weather, emergency or pilot request (controller)
- POSITIVE → ADVISORY: conditions allow (controller)

Positive is required at night, ceiling below 1,000 ft or visibility below 5 nm.

### Communications posture

States: NORMAL, ZIP LIP, EMCON, NORDO

- NORMAL → ZIP LIP: day VMC, prescribed (controller)
- NORMAL → EMCON: emission control (controller)
- NORMAL → NORDO: radio failure: emergency marshal, LSO lights (event)

Under ZIP LIP, EMCON or NORDO there is no ball call; the LSO takes control by light (LSO 6.4.3).

### Fuel and disposition

States: NORMAL, LOW STATE, TANKING, BINGO ORDERED, DIVERTING, EMERGENCY

- NORMAL → LOW STATE: fuel low (event)
- LOW STATE → TANKING: to the recovery tanker (controller)
- TANKING → NORMAL: plugged, received (event)
- LOW STATE → BINGO ORDERED: bingo (controller)
- BINGO ORDERED → DIVERTING: proceeds to the named field (pilot)
- NORMAL → EMERGENCY: declares (pilot)

Bingo fuel, fuel state and tanker give are values. A low-state bolter triggers the 'Hawk' tanker.

### Deck (a fact of the ship, not of the aircraft)

States: CLEAR, FOUL, CLOSED

- CLEAR → FOUL: arresting gear officer (event)
- FOUL → CLEAR: clear deck (event)

Foul or closed deck in the groove forces a waveoff. Pass result (trap, bolter, waveoff, foul-deck waveoff, own waveoff) is an event, recorded.

## Tactical

### Tasking: the flight against its ATO line

States: FRAGGED, CHECKED IN, WITH FINAL CONTROLLER, RETASKED, ABORTED, COMPLETE

- FRAGGED → CHECKED IN: check-in 'as fragged' or 'with exceptions' (ATP 3-52.4 II-4) (pilot)
- CHECKED IN → WITH FINAL CONTROLLER: switched to the final controller's net (controller)
- WITH FINAL CONTROLLER → RETASKED: redirect from the JAOC, read back (JP 3-30 III-25) (controller)
- RETASKED → WITH FINAL CONTROLLER: new task accepted (event)
- CHECKED IN → ABORTED: abort (pilot)
- WITH FINAL CONTROLLER → COMPLETE: in-flight report passed (pilot)

Check-in: mission number, number and type, position, ordnance, playtime, capabilities, abort code.

### What it is doing now

States: TRANSIT, MARSHAL, HOLDING, CAP, PUSHING, COMMITTED, TARGETED, ENGAGED, DEFENSIVE, SEPARATING, CAS ATTACK, EGRESS, REFUELING, RETURNING, DIVERT

- TRANSIT → CAP: CAP established (pilot)
- TRANSIT → MARSHAL: at the marshal point (pilot)
- TRANSIT → HOLDING: proceed, maintain (anchor, CP, IP) (controller)
- MARSHAL → PUSHING: pushing (pilot)
- CAP → COMMITTED: commit (who holds commit authority) (ATP 3-52.4 V-3) (controller)
- COMMITTED → TARGETED: targeted (controller)
- TARGETED → ENGAGED: engaged, merge (pilot)
- COMMITTED → CAP: skip it / reset (controller)
- ENGAGED → SEPARATING: bugout / retrograde (pilot)
- ENGAGED → DEFENSIVE: defensive (pilot)
- HOLDING → CAS ATTACK: JTAC clears the attack (controller)
- CAS ATTACK → EGRESS: egress (pilot)
- EGRESS → HOLDING: back to holding or reattack (controller)
- CAP → REFUELING: to the tanker (pilot)
- REFUELING → CAP: complete (event)
- CAP → RETURNING: RTB / return to force (pilot)
- CAP → DIVERT: proceed to alternate (controller)

A graph, not a line; escort is a package role, not a state. Refuelling sub-states: unverified.

### Control agency and method

States: ATC, CHECK-IN CONTROLLER, FINAL CONTROLLER, JTAC / FAC, RECOVERY APPROACH

- ATC → CHECK-IN CONTROLLER: handoff after departure (theatre ACP, unverified) (controller)
- CHECK-IN CONTROLLER → FINAL CONTROLLER: after check-in complete (controller)
- FINAL CONTROLLER → JTAC / FAC: CAS handoff (JP 3-09.3 V-15) (controller)
- JTAC / FAC → FINAL CONTROLLER: check-out (controller)
- FINAL CONTROLLER → RECOVERY APPROACH: tracked until under recovery approach control (ATP 3-52.4 II-12) (controller)

Method is POSITIVE or PROCEDURAL; 'negative contact, procedural control in effect' when the picture is lost (II-13).

### Fuel and weapons (each on its own)

States: GREEN, YELLOW, RED

- GREEN → YELLOW: one engagement option left: must report (event)
- YELLOW → RED: none left (event)

Relief is arranged before RED (ATP 3-52.4 III-6). Joker, bingo, winchester, playtime are values or calls.

### Communications

States: ON NET, CHATTERMARK, LOST

- ON NET → CHATTERMARK: to the alternate net (controller)
- CHATTERMARK → ON NET: net sweet (controller)
- ON NET → LOST: continues the mission or returns (JP 3-52) (event)

Airspace control measures (MRR, ROZ, CAP area, kill box, WFZ, IFF on/off lines) are computed from position, like ATC's airspace.
