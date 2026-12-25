# DES-STATE-MODEL: flight strips as FAA facts (ATC)

Status: **approved by the human 2026-12-06; stage 1 built (sm-s1)** 2026-12-07; **stage 2 built (sm-s2)** 2026-12-08:
crc-sync runs the model and the old one is cut, server and client (ADR 0177 "Stage 2 as built"). Rulings
**H193–H213**, stage 1's **H214–H231** and stage 2's **H232–H270** folded in below (`docs/parallel/decisions.md`).
ATC only; carrier and tactical get their own machines later and reuse the mechanisms of §5.3–§5.8. Cites corrected
during the builds are listed in §13. Stage 4 starts from `STATE-MODEL-S4-HANDOFF.md`.

Inputs: `STATE-MODEL-HANDOFF.md` (why), `STATE-MODEL-SURVEY.md` (today's `state`, file:line),
`STATE-MODEL-RESEARCH.md` (FAA facts; its citation errors are fixed here, see `state-model-audit/faa.md` C9), the four
audits in `state-model-audit/` (FAA texts, server, client, rulings record, all 2026-12-05), the strip mockup (design
canvas a6481927, concept only) and the whiteboard (1d3bd2d7). FAA texts: JO 7110.65BB, AIM, P/CG, JO 7210.3, read
2026-12-05. A paragraph marked *(unverified)* was not read in the text.

## 1. Intent

A Strip's `state` does four jobs today: the flight's phase, who may act, where it is shown, and which procedure is
next. Every new feature (pickups, conversions, PAR, the release) had to bend all four at once, which is why piece 1b
stopped. The human's diagnosis: the system "feels off as a whole".

The rework replaces `state` with what the FAA actually tracks for one flight: a set of **facts** (flight rules,
clearance, altitude, frequency, control, …), each a small state machine with FAA-sourced transitions. Who may act,
where a strip is shown and what is pending are **answers computed from the facts**, never stored beside them.

## 2. Goals, non-goals, anti-goals

**Goals** (H194):
1. FAA adherence: every transition cites 7110.65, the AIM, the P/CG or 7210.3; local rules are marked local.
2. N Facilities: no count, default Facility, default Position, literal Position id or single field anywhere.
3. Self-contained machines: one fact = one pure module, no I/O, no clock read, no UI.
4. UI and Strip separated: the client holds no rule (H197).
5. Fix what is bad today; much less code (§9).

**Non-goals:** carrier and tactical machines; the openAIP airspace import itself (a dependency, §6.5); AI traffic;
new radio features; UI pixels.

**Anti-goals** (a build that works but fails):
- a rule that exists twice (server and client, or two server places);
- a fact written as a side effect of display (a Bay, a Rack, a section);
- a Facility file that names another Facility;
- a "first match" anywhere a controller should pick;
- an alert list the controller has to read to learn a fact the strip could show.

## 3. Constraints

- Wire protocol bumps once for the switch-over (`npm run wire:record -- --bump`); the deploy gate holds crc-sync
  until a matching crc-desktop release (ADR 0103).
- **Fresh start at the switch-over** (H201): the new crc-sync starts with an empty flight store at a mission reset;
  old `state/efsp-board.json` and friends are refused at start-up with the file named (the ADR 0095 strictness rule
  stays), and the RUNBOOK says to delete them. Check prod's `state/` read-only before the release (memory
  `feedback_check_prod_state_before_release`).
- Facility files keep discovery (ADR 0172: every `efsp-facility-*.json` in `config/` and the state dir) and change
  format (§6.4); the shipped files are rewritten, a `state/` copy in the old format stops start-up.
- No god files: one job per file, split before ~300 lines, no central manager objects (§8 lists the layout).
- Mission clock for every EFSP time (ADR 0079); the machines take time as an argument.
- Old-code ADRs do not bind (H194); §10 lists what this supersedes.

## 4. Approaches considered

| Question | Picked | Rejected, and why |
|---|---|---|
| Where are the rules? | **Server decides, client displays** (H197): the server pushes a field description per strip and hat | Client holds the model (shared module or copy): needs data the client never has (true track, other Facilities' staffing, topology), so it offers moves the server refuses, and rules creep back into the UI |
| Where do facts live? | **One record per flight** (H201); each Facility's strip is a view | One strip per Facility kept in step (today's replicas, `board/coordination.js`, `handoff-control.js`) |
| What are Bays? | **Views only**: three sections per Position (H198) | Bays implying state (today: 24 Bays at Incirlik, the Rack sets the runway, the SFA Rack the frequency) |
| How are routes between Positions written? | **Facility files only; receivers between Facilities by airspace; each side writes its half** (H200) | LOA files per Facility pair (clean but N² files and a second kind of file); routes in the sender's file (Center edited for every new field) |
| Point-out, MARSA, formation? | **Relations**, each a small machine (H203) | Annotations or flags on one strip (no clean end, no second party) |
| Next action? | **Pending transitions only** (H195) | A next-action guess (today's NLA table and inhibit clock) |

## 5. The model

### 5.1 The flight record and its views

```
Flight
  id, callsign, aircraft (type, wake, equipment), beacon code, correlation (track id or none)
  planRef (the SOT DD1801 plan it posted from or adopted, H193), life (ACTIVE | ENDED + reason)
  facts: { rules, plan, clearance, vertical, lateral, speed, surface, pattern,
           radarId, frequency, control, vfrService, separation, emergency }      each { state, values, version }
  requests: [ pending transitions, §5.4 ]
  history: [ entries, §5.10 ]
Relation (own store): pointOut | marsa | formation | visualSep | follow, §5.5
View (per Facility, per flight): section (computed, §6.1), manual order, colour, remarks
Place (§5.10): id, kind (field | runway end | ship | airspace), binding, position (may move), facts, history
```

- A flight has **one** record however many Facilities see it. A Facility sees a flight when one of its Positions is a
  party: holds or is offered radar identification, control or frequency, is the target of a request or relation, or
  the flight's plan routes to it and nobody controls the flight yet (plan posting, ADR 0175; once given on, it leaves the target's list).
- `life` replaces DROPPED and its 131 literals: `ENDED` with a reason (landed and parked, left the area, cancelled,
  purged, dropped by hand). A Facility can also **dismiss** its view of a flight it no longer works (today's Drop);
  the record ends when no Facility is a party any more and nothing is pending.
- Versions are per fact. Every entry names the version it was based on; a stale one is refused (`STALE_FACT`,
  "changed by AP"), so two controllers never overwrite each other silently.

### 5.2 The facts

States are the machine's states; values ride with them. "C" = controller entry, "E" = event from the world (track,
clock, SRS, transponder), "R" = request from another party (§5.4). Every transition is a pure function
`(fact, input, ctx) → fact | refusal`; `ctx` carries time and read-only lookups, never I/O.

**rules** — VFR · SVFR · IFR
- VFR → IFR: IFR clearance on the ground or airborne pickup (4-2-8) C. Pop-up below the MIA asks "able to maintain
  own terrain and obstruction clearance" first (4-2-8 c) — a prompt on the entry, not a state.
- VFR → SVFR on request, inside a surface area below 10,000 MSL (7-5-1) C; SVFR → VFR on a climb to VFR (7-5-6) C or on leaving the surface area (14 CFR 91.157) E.
- IFR → VFR: pilot cancels (AIM 5-1-15) C; **reaching the overhead's initial point** (3-10-12 d, AIM 5-4-27) E;
  at a field without an operating tower the cancel comes before the overhead or after landing (3-10-12 note).
- SVFR gets no radar separation, only nonradar or visual (7-5-3 a): an input to `separation`.

**plan** — NONE · FILED · ACTIVE · AWAITING CANCEL · CLOSED · CANCELLED · PURGED
- FILED from the SOT (posting, piece 1; a pickup too, ADR 0191); ACTIVE on the first IFR clearance; CLOSED on landing
  at a towered field. A flight with no plan adopts the callsign's filed plan on its first IFR clearance (ACTIVE) or on
  `IFR` typed (FILED), effect rows 11 and 36 (H193; ADR 0191 §7). `X IFR` cancels a FILED plan too (AIM 5-1-15).
- ACTIVE, CLOSED, CANCELLED and PURGED are **sent back to the SOT's `flight-plans.dd1801`** as the plan's status
  (H211); nothing else of the flight leaves crc-sync.
- **AWAITING CANCEL**: IFR arrival to a field without an operating tower after communications release (4-8-8,
  4-2-10); overdue 30 min after arrival time (10-3-1 a 3) → alert. CANCELLED when the cancel is received.
- PURGED when not activated (AIM 5-1-13, 2 h; posting keeps its own purge rule, ADR 0175).
- Adoption (H193): a hand-made flight or a VFR→IFR conversion links the callsign's filed I/Y/Z plan scoped by Facility,
  field and time, fills empty fields only, shows later amends; Z plans never post.

**clearance** — NONE · CLEARED · HOLD FOR RELEASE · RELEASED · VOID PASSED
- Values: cleared route (§ lateral), clearance limit (defaults to the destination; C5), departure frequency and code
  (3-9-3 a 1), expected altitude (4-3-2 e 3), release time (earliest), void time (latest).
- The release (H202, 4-3-4): at a towered field the switch is **per runway end**, owned by the **receiver of
  departures** (`release` on that transfer route, §6.4). AUTO: CLEARED implies RELEASED. REQUIRED: when LC holds the
  flight in the runway queue (surface = HOLDING SHORT or LUAW for that end, or cleared while already there: 3-9-4,
  "delivers or amends an ATC clearance to an aircraft ... holding short ... or holding in position"), a release
  request opens to the owner (R);
  answers REL (4-3-4 a), REL AT time (4-3-4 c), void time (4-3-4 f; part of a release, not an alternative), HOLD with
  expected delay (4-3-4 b 2), with optional heading/altitude restrictions (4-3-4 lead text). **The tower never holds
  a release on itself**: it delays by not clearing for takeoff.
- At a field **without an operating tower** the release is never silent (4-3-4 lead text): the clearance carries REL,
  HFR or a release time, normally with a void time and "advise intentions no later than 30 min after" (4-3-4 f). The
  release owner there is the clearance issuer (the plan's target, else the control holder; 4-3-4 a, b; H219).
- VOID PASSED (E, clock) while still on the ground: the clearance and plan stay (4-3-4 f note); a new release lifts it.
- No takeoff clearance while HOLD FOR RELEASE or VOID PASSED (`NOT_RELEASED`; P/CG HOLD FOR RELEASE, 4-3-4 b, f; H228),
  nor while RELEASED before its release time (4-3-4 c, "the earliest time an aircraft may depart") or at or after its
  void time before the clock's VOID PASSED arrives (4-3-4 f), nor CLEARED at an end whose switch is REQUIRED (never
  released, H202; H231). An airborne IFR pickup (4-2-8) is no departure: its clearance states no release.
- Today's per-field switch revert rules stay as behaviour: back to AUTO when no release owner is staffed (H189), not
  inside the start-up grace (H190).

**vertical** — ASSIGNED · BLOCK · CRUISE · CLIMB/DESCEND VIA · VFR-ON-TOP · VFR CLIMB/DESCENT · AT PILOT'S DISCRETION
- Values: altitude or block, interim "except maintain", crossing restrictions (fix, at/at-or-above/at-or-below), maintain-until
  (fix/time), expected altitude. CRUISE also authorises an approach at the destination (P/CG CRUISE) → input to lateral.
- A bare "maintain" cancels SID/STAR altitude restrictions (4-3-2 e note): CLIMB VIA → ASSIGNED (§5.3 fan-out).
- VFR-on-top only on an IFR flight's request, never in Class A (7-3-1, AIM 5-5-13).

**lateral** — ROUTE · DIRECT · VECTORED · HOLDING · IN AREA · APPROACH CLEARED · MISSED APPROACH · CLIMB OUT
- The **ROUTE block** (H195): the cleared route plus the current instruction. DCT to a fix on the route trims the
  route to start there (4-4-6); a fix off the route is DIRECT with the route kept behind it; a heading is VECTORED
  (5-6-1, 5-6-2); "resume own navigation" returns to ROUTE.
- A vector off a SID cancels the SID (4-3-2 c 1 a) → fan-out to vertical.
- HOLDING: fix, direction, leg, turns (4-6-4), **EFC** (4-6-1 c), "expect further clearance via"; onward clearance
  at least 5 min before the limit (4-6-2 a) → alert.
- APPROACH CLEARED: type, runway, "maintain until established" (4-8-1 b 2), straight-in (restated, 4-8-1 note),
  circling/side-step (4-8-6, 4-8-7); **cancel approach clearance** returns to VECTORED. Visual approach has no missed
  approach segment (7-4-1); contact approach only on request (7-4-7 a); a VFR practice approach is not authorised the
  missed approach unless approved (4-8-11 e).
- MISSED APPROACH (E or C) → VECTORED/HOLDING/new limit (AIM 5-4-21). A go-around on an instrument approach is its
  missed approach (P/CG GO AROUND; not on a visual or contact approach; H229) → fan-out. CLIMB OUT: climb-out
  instructions before final descent (4-8-12), kept beside the approach until the threshold; a go-around or missed approach
  before it flies the published one.
- Divert / return to field (today's ConvertToArrival, divert): a **new clearance limit** and destination (C5); no
  strip-type change.

**speed** — NONE · ASSIGNED
- Value: speed or Mach, "or greater/less" (5-7). Cancelled by an approach clearance or climb/descend via unless
  restated (5-7-1 e) → fan-out; "resume normal speed" / "delete speed restrictions" (5-7-4). Not inside the FAF or
  5 NM from the threshold, whichever is closer (5-7-1 c 4), and not in a holding pattern (5-7-1 c 3) → refusal (H247);
  at or above FL390 without the pilot's consent (c 1) and on a high-altitude approach (c 2) deferred.

**surface** — PARKED · TAXIING · HOLDING SHORT · LINE UP AND WAIT · CLEARED FOR TAKEOFF · AIRBORNE · CLEARED TO LAND · LANDED
- Values: runway end, intersection (3-9-4 h/i, 3-1-4 b), taxi route and hold-short points (3-7-2), landing type
  (full stop, touch-and-go, stop-and-go, low approach, option; 3-8-1, 3-10-5), "continue" (landing clearance withheld, 3-10-5 e).
- TAXIING (AIM 4-3-18) C by the Position owning the movement area; HOLDING SHORT/LUAW/CLEARED FOR TAKEOFF C by the
  Position owning the runway (3-9-4, 3-9-11; takeoff clearance cancellable); AIRBORNE E (track) or C (the AIRBORNE?
  hint stays); CLEARED TO LAND C (or relayed by PAR, 5-10-13, §5.4); LANDED E/C at touchdown, stop or threshold; after
  a touch-and-go the arrival is a departure again (3-8-2).
- Runway crossing: GC asks the runway's owner, naming the point (3-1-3 b) → a request (§5.4).
- **LUAW** (3-9-4, 3-10-5, read 2026-12-06; we have no safety logic system, so its "without" rules apply), checked
  over flights in `effects` (§5.3):
  - no LUAW with an aircraft cleared for a full stop, touch-and-go, stop-and-go, low approach or option on that
    runway; no such clearance with an aircraft holding in position or taxiing to LUAW until it exits or starts the
    takeoff roll (the arrival gets "continue, traffic holding in position": the surface value `continue`). A flight
    cleared for takeoff from LUAW is still in position until the roll is known (stage 1 has no track: it blocks;
    3-10-6, no anticipating separation with LUAW);
  - no altitude-restricted low approach over an aircraft holding in position or departing (3-10-10);
  - a second LUAW on the same runway only by day and only with a local assist / local monitor Position staffed
    (a role); at night one at a time (H210's reading: 3-9-4 bars it only "between sunrise and sunset");
  - LUAW at an intersection between sunset and sunrise only where the facility file allows it for that runway
    (facility directive, departure-only runway); never at a point the file marks not visible from the tower;
  - a grey cue on the surface field after 90 s in LUAW without further instructions (3-9-4 NOTE);
  - traffic information (closest arrival within 6 flying miles, intersecting runways) stays the controller's job;
    USN-only rules (intersecting-runway LUAW) are not built; sunrise and sunset come from the field's position and
    the mission date.
- LUAW while LC is combined with any non-local Position: alert (7210.3 10-3-8, §6.3).
- LAHSO is not built (3-10-5 b: USAF/USA/USN not applicable).

**pattern** (only while a tower serves the flight) — INBOUND · IN PATTERN · GO AROUND · CLOSED TRAFFIC · DEPARTING
- Values: leg, sequence number, "follow" (relation §5.5), requested reports ("report initial / high key / low key",
  RP in TBL 2-3-12): an expectation with an optional reminder.
- GO AROUND (C or E; P/CG GO AROUND, 3-8-1) re-sequences; the go-around hand-back to approach is an ordinary transfer route (§6.4, `when:
  GO_AROUND`), offer and accept like every other (H205).

**radarId** — NONE · IDENTIFIED · CONTACT LOST · TERMINATED
- Values: identifying Position, offered-to Position (handoff), point-out holders (relation).
- IDENTIFIED (5-3-7) C; handoff offer → accept/refuse/recall (5-4-5, 5-4-6) R; CONTACT LOST E (track) → alert;
  TERMINATED C or by fan-out on landing / cancel IFR / change to advisory frequency (5-1-9 b).

**frequency** — NONE · SENT · ON FREQUENCY · LOST
- Values: Position, mode **contact / monitor / stays** (H199), "contact at (time/fix/alt)" (2-1-17 b 3).
- An instruction by the receiver implies the pilot is on its frequency (H205), except on routes whose frequency
  `stays`, and only once the flight was sent to that receiver (frequency SENT or ON FREQUENCY to it): after a bare
  `HO X`, or an accept whose frequency change was restricted (H225), nobody told the pilot to call X, so X's word
  implies nothing and X may not write yet (2-1-15 a 2). The explicit confirm stays available.
- `FC <Position>` along a transfer route is **only the offer** (H214): the entry opens the handoff request, carrying
  the frequency mode and `at`; the frequency stays until the receiver accepts, and the accept applies control
  `agree` and frequency SENT (MONITOR: ON FREQUENCY) as one item. The receiver then confirms the call (one key, offered
  when SRS hears the aircraft transmit on the receiver's frequency; voice packets carry the DCS unit id,
  `crc-sync/src/radio/srs/voice-packet.js`). `FC` with no route (frequency only, H212) or to an outside agency → SENT at
  once. `MON` → ON FREQUENCY (2-1-17 e). `stays` for single-frequency approaches (4-7-3).
- LOST: a 7600 squawk (5-2-4; it enters as this fact's world event, H222), or no contact 5 min after entering the area
  (2-1-17 c) E/C; lost radar and comms together is an emergency at once (10-3-1 b) → fan-out to emergency.
- Military jets: no frequency or code change below 2,500 AGL, in turns, after a high-altitude approach starts, on a
  missed approach below the missed-approach altitude (4-7-4, 3-9-3 b 2; in an emergency 10-1-7): refusals on `FC`, not states. When
  the change is restricted at the moment of the accept, the accept moves control only and the holder's later `FC`
  sends the frequency (H225).

**control** — NONE · HELD · TRANSFER AGREED · (moved)
- Values: holder Position, receiving Position, trigger, restrictions agreed (M9), "released" (all-or-nothing:
  2-1-15 a 2 lets the LOA name the extent; the squadron's directive is one switch, C8).
- Control moves when the handoff is accepted **and** the route's trigger condition holds; triggers are conditions,
  re-checked on every change including the accept, so a late accept still moves control (H205). Triggers (H199, 2-1-15): CHECK_IN, IN_AIRSPACE, AIRBORNE, `atFix`/`atAltFt`/`atTime`,
  `onFinalNm`, release granted. A handoff entry overrides for one flight (`HO AP @TARSU`, `HO CTR NR`). Combined
  Positions move at once.
- From the offer to the move, changes to path, altitude, speed or data need the receiver's approval: 5-4-5 b, "while
  the handoff is being initiated or after acceptance" (H224), and 5-4-7 a 2. The holder's entry is refused with the
  receiver named, unless it carries the "coordinated with" attestation (today's control-axis attestation, kept).
- One control offer at a time: a new offer withdraws the flight's other open control requests (5-4-5, H205; H227).
- Control says only **who holds control**. Who separates is the `separation` fact's (H212).
- **NONE** (H213): no CRC Position holds the flight. A VFR flight nobody works, and a flight **released outside
  CRC**: a route whose receiver is `outside: "<agency>"` (the LSO at paddles contact, a JTAC, a neighbouring facility
  nobody staffs) ends control at its trigger, with no offer and no accept (nobody to give or take it), and the agency's
  name stays on the strip. NONE never raises CONTROL UNCOVERED; radar, conformance and CA/MCI keep running. A Position
  takes the flight back with a **pickup**, the same entry as any uncontrolled flight (piece 1b), offered first to the
  Position a route names for the return (`when: BOLTER` → final control, the CAS check-out → the tactical
  controller). How the outside agency works the flight is not modelled.
- Invariants kept from ADR 0101/0122: nobody holds control without having had comms or a trigger that stands for it;
  a holder whose Position nobody staffs raises CONTROL UNCOVERED.

**vfrService** — NONE · FLIGHT FOLLOWING · CLASS C · CLASS B · TOWER
- On request, always revocable (AIM 4-1-15); RADAR SERVICE TERMINATED (5-1-9) C or fan-out (landing, change to
  advisory). Terminating service **does not end the flight record**; it ends this Position's party-ness. VFR
  handoff = a handoff on radarId + frequency for a VFR flight; across Facilities none (H178 stands: termination,
  then a new tag).
- "Remain outside (Class C/D) and stand by" (3-1-13, 7-8-4): comms established, entry not approved: a value.

**separation** — ATC · VISUAL · MARSA · VFR (see and avoid) · USING AGENCY · DUE REGARD
- Computed, and the **one place** that says both the regime and the **responsible Position** (H212), from rules
  (VFR/SVFR), control, the route's `separation` key, and the relations (MARSA, visual separation, formation, airspace
  participation, tactical control). Shown only when it differs from ATC by the control holder for an IFR flight.
  Feeds CA/MCI exemptions.
- Responsibility moves with control (P/CG TRANSFER OF CONTROL), **except for radar arrivals to a tower** (5-9-5, H209):
  the Position performing the approach control function keeps separation of radar arrivals after the tower holds
  control, until the tower applies visual separation (7-2-1 a 1; the applying Position is recorded, H223) or the route says `separation: "receiver"` (the
  letter-of-agreement case).
- In airspace released to an MRU, the using agency separates (USING AGENCY, 7610.14 8-1-10 c); DUE REGARD when the
  tactical-control relation says so. Both arrive with the tactical machine; the fact's shape holds them now.
- **Participation in special use airspace is not a regime** (H208): inside an area ATC works, ATC still separates the
  participants unless MARSA applies or the area is released to an MRU (7610.14 3-3-4 a, 8-1-10 c). Participation is a
  relation (§5.5) that only lifts the 9-3-2 boundary rule.

**emergency** — NORMAL · MINIMUM FUEL · URGENCY · DISTRESS
- Declared by the pilot or **facility personnel** (10-2-5 a) C, or by an emergency code displayed (10-2-5 e) E;
  treat as one without the words (10-1-1 c). Minimum fuel is not an emergency but travels with the flight (2-1-8) and
  is the one 9A item a Facility may not omit (2-3-4). Emergency (7700, 5-2-3) and hijack (7500, 5-2-5, 10-2-6) arrive
  as E from the transponder; lost comms (7600, 5-2-4) arrives as the frequency fact's LOST, not here (H222).
- Keep an emergency on its frequency (10-2-2): advice on `FC`, not a block.

**Military values** (not states; carried on the record, shown when set): hook (+ GEAR alert), ordnance (+ HUNG),
alert/scramble pad (H56, OPS writes), MTR/IR route (9-2-6), aerial refuelling (9-2-13, MARSA relation), ATO line.

### 5.3 Events and fan-out

Many FAA rules cross facts. They live in **one place**, `effects`, as a table `event → transitions on other facts`,
never in the parser or the client:

| Event | Effects |
|---|---|
| bare "maintain" altitude | vertical CLIMB/DESCEND VIA → ASSIGNED (4-3-2 e) |
| heading off a SID | lateral → VECTORED, SID cancelled (4-3-2 c 1 a) |
| approach clearance; climb/descend via | speed → NONE unless restated (5-7-1 e) |
| reaches the overhead's initial | rules IFR → VFR, plan CLOSED/CANCELLED (3-10-12 d) |
| landing; change to advisory frequency | radarId TERMINATED, vfrService NONE (5-1-9 b) |
| touchdown / stop / threshold | arrival becomes a departure (3-8-2); pattern DEPARTING after a T&G |
| airborne | clearance → (IFR active), surface AIRBORNE, control trigger AIRBORNE fires |
| radar and comms lost together | emergency DISTRESS, ALNOT alert (10-3-1 b) |
| 7700 / 7500 | emergency DISTRESS (10-2-5 e; 5-2-3; 5-2-5, 10-2-6). 7600 is not an effect: it enters as frequency LOST (5-2-4, H222) |
| go-around on an instrument approach | lateral MISSED APPROACH (P/CG GO AROUND, H229) |
| control moves | PROPOSED and APPROVED point-outs end (handed off; local, H216; 5-4-7 a) |
| area goes COLD | its participations end (H216) |
| void time passes on the ground | clearance VOID PASSED |
| LUAW / landing clearance on one runway | refuse the conflicting one (3-9-4 c 1, 3-10-5 c) |

`effects` is pure: it returns the transitions; the store applies them in one write with one history entry naming the
cause. That entry holds every transition it caused, on every fact and flight, and is undone as one (§7, H211).

### 5.4 Pending transitions (requests)

One mechanism for everything another party proposes (H195): handoff offer, release request, point-out, strip
request, runway crossing, PAR's landing-clearance relay (5-10-13), approval of a change during an accepted handoff
(5-4-5 b), check-in confirmation, and pilot requests the system can see (datalink, SRS).

```
Request { id, flightId, fact, transition, from (Position | pilot | system), to (Position), restrictions?,
          state: OPEN | STANDING_BY | GRANTED | GRANTED_WITH_RESTRICTIONS | REFUSED | WITHDRAWN | VOID }
```

- `to` is always one Position, resolved when the request opens (transfer route, release owner, runway owner); several
  candidates → the proposer picks (CHOOSE, also when only routes with a `when` lead there, H220); never the first
  match.
- A handoff offer made by `FC`/`MON` carries the frequency change; the grant applies both (H214). One control offer at
  a time (H227).
- Answers (2-1-18): grant, grant with restrictions (kept on the control fact or the relation until it ends, 5-4-5 i,
  5-4-6 b, 5-4-7 b 3), **stand by** (not an answer, the request stays), unable. The proposer may withdraw (today's
  Cancel proposal / VFR Recall). A request turns VOID when its fact moved on (version).
- The strip's only button is the oldest open request addressed to the hat; Space grants, `UN` refuses.
- Pending requests replace the coordination Bays; a request to a Position makes the flight visible to it (§5.1).

### 5.5 Relations

Each relation is a small machine in its own store, with a clean end. A relation whose request closes without a grant
(refused, withdrawn, void) ends in the same item (H216). Its parties are a **list**, each with a role
(lead, member, receiver, ATC, MRU, …) and an optional order (H212): a pair is a list of two, and a package, a tanker
with several receivers, a formation's members and the tactical-control relation have the same shape.

| Relation | States | Source |
|---|---|---|
| point-out | PROPOSED (a request) → APPROVED (with restrictions, by the receiver only, 5-4-7 b) → ENDED when the flight leaves the receiver's area or is handed off (also an unanswered PROPOSED one) | P/CG RADAR POINT OUT, 5-4-7; end condition is a local rule *(7110.65 gives none)* |
| MARSA | RECORDED → TERMINATED ("MARSA terminated", ATC's only step, or the participants end it); no void on an instruction (H206: today's interlock is ours, removed) | 2-1-11 (ATC neither invokes nor denies), 9-2-13 |
| formation | JOINED (lead, standard/nonstandard, members) → SPLIT; never detected from the radar picture, a nonstandard one is declared (H207) | 2-1-13, 5-5-8, 9-2-21 (nonstandard: clearance limit = breakup fix) |
| visual separation | APPLIED (by tower or pilot) → ENDED | 7-2-1 (not where wake separation is required) |
| airspace participation | REQUESTED (a request to the using agency) → AUTHORISED as participant or transit (by: pilot reported, using agency, joint-use letter) → ENDED (leaves, recalled, area cold) | 14 CFR 73.15, 9-3-1, 9-3-4 (H208) |
| follow / sequence | ISSUED → ENDED (landed / re-sequenced) | 3-8-1, 7-4-3 b 2 |
| tactical control (with the tactical machine; shape fixed now) | PROPOSED (a request) → AGREED (regime, control method) → EFFECTIVE (inside the released airspace) → EXIT PROPOSED → ENDED when ATC accepts; parties flight, ATC Position, MRU Position; ATC keeps control and radar-follows, the MRU directs the flight; its MRU comes from the area's using agency or the tasking, never from the receiver lookup (§6.4) | 7610.14 8-1-7, 8-1-10, 8-1-11 (H212) |

Relations feed `separation` and CA/MCI exemptions (today's rules). Wake turbulence intervals (3-9-6, 3-9-7) stay the
tower controller's job, as in the FAA: no alert; the wake category is a value on the record (H209).

### 5.6 Authority: who may write what

One pure function, `may(hat, subject, entry) → ok | refusal` (subject = a flight or a place, §5.10), replaces today's
four gates (holder, per-role op grants, per-state owner table, control interlock). It holds **no list of its own**:
each fact and relation module declares its writer as a rule over the record and its relations (the control holder,
the runway's owner, a relation's party, a role), and `may` evaluates it (H212). Today's ATC writers:

- **Instructions to the pilot** (vertical, lateral, speed, frequency `FC`/`MON`, approach, pattern): the control holder,
  or anyone with the "coordinated with" attestation; during TRANSFER AGREED, the receiver's approval (§5.2 control).
  Later the MRU party of an EFFECTIVE tactical-control relation, for the facts that relation names.
- `FC <Position>` with no transfer route to that Position moves the frequency only; control stays (H212). Along a
  route it is the offer (H214).
- A grammar never refuses on authority: it parses, and the writer rules decide (H221). A creating relation kind is
  judged over the parties it would create; a `party` rule counts only ACTIVE flights (H217). An entry on an ENDED
  record is refused; a relation's other ENDED parties (joined formation members) are not (H215).
- **Surface**: the Position the Facility file names for the movement area (taxi) or the runway (runway entries).
- **Clearance**: the Position the plan routes to (posting) or the control holder; the release: the route's owner, and
  at a field without an operating tower the clearance issuer (4-3-4 a, b; H219).
- **Requests**: the request's `to` answers; the proposer withdraws.
- **Relations**: any party; MARSA terminated: the control holder.
- **Own marks** (section order, colour, remarks): the Facility's Positions.
- **Creating a flight**: any Position with the Facility's `create` grant (today's creation rights, ADR 0010's safety).
- A hat = a Position the session holds or covers by consolidation; every hat is checked separately, the entry names
  the hat it acts as.

### 5.7 Field descriptions (server → client)

Per flight and per hat, recomputed from current state on every change and a 1 Hz clock check, sent as diffs (H197):

```
{ fact: "vertical", writable: true,
  shape: "range" | "choice" | "text" | "none", range: [20, 250] | choices: [...],
  tokens: ["^\\d{3}$", "^B\\d{3}\\d{3}$", "^OTP$", ...],   // routes typed text to this fact
  reason: "AP holds control" }                             // when not writable, shown as a tooltip
```

- The client filters, completes and sends the typed line with every version it read (`STRIP-LINE.md`, H290); the server
  parses and decides. A commit waits for the answer; the field shows pending.
- Text facts (route, remarks, void time) are checked only on commit. Completion lists (fix names) are reference data.
- Requests ride as `shape: "none"` entries on the receiving hat (AC, REL, …).
- The field description replaces today's client Block Map, per-strip-type menu rules and NLA copy (§9).

### 5.8 Local rules (ours, not FAA; H209)

Marked so nobody cites them as FAA. Each fills a gap the FAA leaves to a facility, its automation or a person:
- control moves at the receiver's **check-in confirmation** (our reading of 2-1-15 a 2's "frequency change completed");
  a receiver's instruction counts as proof the pilot is on its frequency (H205);
- an **accept for every transfer inside a tower** (H205; a real cab passes the strip by hand);
- CA/MCI thresholds and straight-line prediction (STARS adapts them per facility); no MCI over Class D (as a STARS
  inhibit area);
- the airspace-conflict look-ahead time (the FAA does not publish EDST's);
- random beacon codes (no FAA code allocation here);
- the point-out end condition (no FAA text);
- the release request opening when LC holds the flight in the queue (local practice; 4-3-4 says who, not when).

### 5.9 Ownership, identity, persistence, tests (H211)

- **crc-sync owns the flight records**, relations and requests (its `state/`). The SOT receives only what another app
  needs: the plan's status (§5.2 plan). The SOT is never on an entry's path.
  This makes crc-sync a second sender of `flight-plans.dd1801` (ADR 0169 names only sourcedcs-web): one status op,
  allowed to app `crc-sync` only, in the SOT's plan domain (stage 2); a refused or unanswered send is retried and
  never blocks the flight.
- **Identity:** a flight's id is its own. Every link to the world is an optional binding: radar track, DCS unit, SRS
  voice unit (check-in), DCS group. A flight with no binding is valid (hand-made, a synthetic flight of the dynamic
  air traffic work, a pilot between respawns); a binding is made, lost and made again without touching the facts.
- **Persistence:** each fact persists its own shape with a version. A fact missing on disk starts in its initial state
  (adding a fact, e.g. carrier's, needs no migration); a changed shape needs that fact's migration step; unknown data
  still stops start-up with the file and the reason (ADR 0095's strictness kept for the rest).
- **Tests:** each fact's machine is tested by tables that quote the FAA paragraph. Walks across facts and flights are
  one scenario format the unit tests replay.

### 5.10 Places, outside agencies, areas (H212; `state-model-audit/fit-carrier-tactical.md`)

- **Places carry facts too.** A record is a **Flight** or a **Place** (field, runway end, ship, airspace). A place has
  its own id, an optional world binding (a ship's DCS unit, by the §5.9 rule), a position that may move, and facts.
  Entries, versions, history, undo, `may`, field descriptions, `effects` and alerts work over both, and one entry's
  effects may cross from a place to many flights as one history item. ATC's three machines that sat outside the
  model become place facts in stages 1–2: **runway status, the release switch per runway end (§6.2), SUA status
  (§6.4b)**. The carrier's deck, Case, BRC, ramp time, Delta, comms posture and marshal stack come later as ship
  facts, with no new mechanism.
- **Positions relative to a place.** A fix or course may be a bearing and distance from a place, evaluated when
  asked (`atFix` triggers, holding fixes, conformance, the route grammar). A destination or clearance limit may name a
  place, not only an ICAO code.
- **IN AREA.** `lateral` gains IN AREA (area id; the block on `vertical`), entered when the airspace-participation
  relation authorises the flight (9-3-1) and left by a new route or clearance; conformance checks containment, not
  track (our conformance rule; 7110.65 has no "operate within" paragraph). Needed now for IFR participants (H208); a
  transit keeps its route through the area (9-3-4).
- **Agencies no CRC screen staffs** (LSO, JTAC, an outside facility): control goes NONE, released outside CRC (§5.2
  control, H213); no external Positions, no exception to H205.

## 6. Positions, sections and Facility files

### 6.1 Sections (H198)

Every Position shows at most **Outbound / Inbound / Transit**. A flight's section at a Position is computed from its
facts and the transfer routes (`flow`); sort order inside a section from the facts (surface phase, sequence,
time), then the controller's manual order. Optional grouping per section (`LC` Outbound by runway end, `AP` Inbound by
SFA frequency). Strips never move under the pointer (re-sorting waits until the pointer leaves the section). A flight
that left a Position stays, dimmed, until control has moved, then leaves.

### 6.2 Releases per runway end

`release` on the transfer route that receives departures names the owner; the switch value lives per runway end
(`<ICAO>/<end>`, today's store). A field whose departures go to several routes (by runway or direction) names the owner
on each.

### 6.3 Alerts

Each alert is a pure function over facts, relations and the world, and lands on the field of the fact it checks
(the "smarter" display is a later step; the checks stay):

conformance (vertical/lateral vs track) · CA/MCI (separation, relations; ADR 0147 routing kept; measured from the lead,
no formation detection, H207) · **airspace conflict**: predictive, for IFR without authorisation, with the 9-3-2
buffer (H208) · no-permission alert for restricted / prohibited (VFR too, 73.13) · VFR advisory prompt near an active
MOA / warning area · spill-out of a participant · void passed on the ground · OFFER NOT ACCEPTED near the receiver's boundary (5-4-5 a: the handoff is complete before entry) · NOT CHECKED IN (frequency SENT too long) · CONTROL
UNCOVERED · **LC combined with any non-local Position while LUAW** (7210.3 10-3-8: CD, FD, GC, CIC; wider than
today's GC+LC) · STALE / contact lost · clearance limit within 5 min with no onward clearance (4-6-2 a) · EFC passed ·
AWAITING CANCEL overdue (10-3-1 a 3) · minimum fuel / emergency · time chains (estimated times from fallback sources,
italic) · HUNG ordnance, GEAR.

### 6.4 Facility file format (H200)

```json
{
  "facility": "incirlik",
  "positions": ["OPS","CD","GC","LC","AP","PAR"],
  "sections": { "OPS": [], "CD": ["outbound"], "GC": ["outbound","inbound"],
                "LC": [{"outbound": {"groupBy": "runwayEnd"}}, "inbound"],
                "AP": [{"inbound": {"groupBy": "sfaFrequency"}}, "outbound", "transit"], "PAR": ["inbound"] },
  "airspace": { "AP": ["LTAG-RAPCON"], "LC": ["LTAG-CTR"] },
  "surface": { "movementArea": "GC", "runways": "LC" },
  "transfers": [
    { "from": "CD", "to": "GC", "flow": "outbound" },
    { "from": "GC", "to": "LC", "flow": "outbound" },
    { "from": "LC", "to": "AP", "flow": "outbound", "controlAt": "AIRBORNE",
      "frequency": "contact", "release": true },
    { "from": "AP", "to": "LC", "flow": "inbound", "controlAt": "CHECK_IN", "frequency": "contact" },
    { "from": "AP", "to": "LC", "flow": "inbound", "when": "SFA",
      "controlAt": { "onFinalNm": 3 }, "frequency": "stays" },
    { "from": "AP", "to": "PAR", "flow": "inbound", "controlAt": "CHECK_IN" },
    { "from": "LC", "to": "GC", "flow": "inbound" },
    { "from": "LC", "to": "AP", "flow": "inbound", "when": "GO_AROUND", "controlAt": "CHECK_IN" }
  ],
  "outbound": { "AP": { "released": true, "frequency": "contact" } },
  "inbound":  { "AP": { "controlAt": "CHECK_IN" } },
  "consolidation": { "CD": ["GC","LC","AP"], "GC": ["LC","AP"], "LC": ["AP"], "PAR": ["AP"] }
}
```

- **Every route is a handoff** (H205): the sender's frequency entry makes the offer (`FC GC` = offer; "contact
  ground" is said at GC's accept, H214), the receiver accepts deliberately (Space or the button). An entry on a strip offered to you is refused
  ("offered by CD: accept first"). No plain pass; H150 is superseded. Routes without `controlAt` move control at the
  accept.
- `controlAt`: `CHECK_IN` · `IN_AIRSPACE` · `AIRBORNE` · `{ atFix }` · `{ atAltFt }` · `{ atTime }` · `{ onFinalNm }`.
- `frequency`: `contact` · `monitor` · `stays`. Optional `separation: "receiver"` on an arrival route to a tower: the tower takes radar separation with control (the LOA exception of 5-9-5; default: approach keeps it).
- `when`: selects among routes between the same two Positions (`SFA`, `GO_AROUND`; new ones are code).
- Between Facilities no file names another: the receiver is the owner of the next airspace along the route (outbound)
  or around the destination (inbound); several owners → the controller picks; Class G → nobody, shown on the strip.
  The sender's `outbound` half gives `released` and `frequency`, the receiver's `inbound` half gives `controlAt`
  (2-1-15 c). Overrides per flight on the handoff entry.
- Field-type adaptation (G2): tower operating hours (none: `towered: false` on the field), USAF procedures (the parent
  service, 2-1-12), single-frequency approaches, SFO, LUAW allowed, all per field in the file, never in code.
- **Removed** from the format: `bays` (and `impliesState`, `holdsStripType`, `view`), `departureHandoff`, `arrivalFrom`,
  `handBack`, `positionRoles`-driven flow, `singleFrequencyApproach.jurisdiction`, `aitAuthorized`, `dataOnly`,
  `fallbackFacility` (in `efsp-airspaces.json`), `runwayStatus.airportIcao` as the one field (a Facility lists its
  fields; satellite fields become possible).
- Start-up refuses a route naming an unknown Position, trigger, fix or `when`, a Position without a section, and a
  field without a runway owner.
- **As built (stage 2, H238):** the `airspace` key is dropped (area owners live only in `efsp-airspaces.json`); the
  `surface` owners move into each field under `fields` (towered only), with `positions` (who works the field), its
  runways and their ends (threshold, true heading, `fafNm`, LUAW rules); `create` names who may make a flight; a fix is
  checked for shape only at start-up (H267). The schema is `crc-sync/src/facility/schema*.js`; the shipped files are
  Incirlik and the Center; RUNBOOK "Adding or removing a Facility".

### 6.4b Special use airspace (H208, `state-model-audit/sua.md`)

- Each area: type (prohibited, restricted, MOA, warning, alert, CFA, NSA, ATCAA), **using agency** (a Position) and
  **controlling agency** (a Position), joint-use and boundary-exempt flags; status **cold / pend / hot**.
- The using agency activates, releases and recalls; the controlling agency authorises only when the area is released
  to it (14 CFR 73.15, 73.17). A joint-use area counts only once it is released to the controlling agency; the
  joint-use flag alone authorises nothing (JO 7400.2 23-1-5 a; H218). The SOT booking (`bookings.airspace`) is the one
  schedule; ATC's ScheduleAirspace window goes.
- Participation and transits are relations (§5.5) answered by the using agency; with nobody staffing it, the strip's
  control holder records the permission as "pilot reported" or "using agency by phone". A cold area needs nothing.
- ATC's duty: nonparticipating IFR 3 NM / 500 ft from a hot area (6 NM at FL600+, 1,000 ft above FL290) unless an LOA
  says otherwise (9-3-2); VFR in a MOA / warning area: advisories only; restricted: permission for everyone (73.13);
  alert, CFA, NSA: no ATC duty.
- Removed (ours): SCHEDULED/ACTIVE/RELEASED/RETURNED, the untracked-contact airspace alert, the amber SAA tag and its
  filters, transit complete by hand, the not-active-area badge and its obligation, MRU TOFI as approval.

### 6.5 Dependency: jurisdiction areas

Receivers between Facilities need an area for every Position that receives from another Facility. The openAIP round
(Center areas per FIR, FL limits, outside = Class G) delivers them; until then the shipped files carry hand-drawn
areas for Incirlik AP and the Center (SYRIA-CENTER, H266). Outside every area is Class G, nobody's: the fallback
Facility is gone. A handoff with no receiver says so on the strip.

An area may be **anchored to a place** (§5.10) and move with it: the carrier's area follows the live hull and is
nowhere while the hull is not found. A moving area wins over static ones; static areas never overlap (ADR 0125,
H142, H144, kept by H212). The openAIP round keeps both rules.

## 7. Entries, undo, history

- One grammar for the command line, the strip fields and the scope's data block; the tokens come from the field
  descriptions (§5.7), so the grammar is data, not code, on the client.
- A line is one action or several, all or none, one history item (`STRIP-LINE.md`, H290).
- History is the list of entries (who, hat, fact, from → to, cause); struck-through values on the strip come from it;
  the audit log is the same list.
- **Undo** = the inverse of the controller's own last entry on that flight, **with all its effects** (one history
  item, §5.3), refused when a later entry of anyone touched any fact it changed (fact versions) or when the transition has no inverse (an event). A later change the item's facts do not show supersedes it too: a request or relation that names a record or relation the undo would remove, an open request based on a fact the undo would write, or a record that ended since. The undo's result then runs steps 7 and 8 (§5.3, §5.4). Picking the "last" entry is the store's job (stage 2); the engine's undo checks only supersession. Versions never go backwards: an undo writes the old content with a new version (H226). Replaces ADR 0100's
  per-action undo; keeps its rule that undo never voids another controller's later change (H95).
- Popups: Esc and an outside click **cancel**, commit closes; nothing commits on blur.

## 8. Module layout

Stages 1 and 2 as built are listed in ADR 0177 ("Module layout", "Stage 2 as built"): `effects/` and `engine/` are
folders, `scenario/` is new, `options*.js`, `sections.js`, `visibility.js`, `receivers.js` and `world-reads.js` are
in `src/flight/`, and the store, the lookups, the world feed, the plan link and the wire are the impure
`src/flight-runtime/` (not `src/flight/store/` and `wire/` as sketched below). `alerts/` comes in stage 4.

**crc-sync** (new `src/flight/`, replacing most of `src/efsp/`):

```
src/flight/
  record.js              Flight shape, versions, life
  facts/<fact>.js        one machine each (14 files), pure
  effects.js             the fan-out table (§5.3), pure
  requests.js            pending-transition machine, pure
  relations/<kind>.js    point-out, marsa, formation, visual-sep, follow; pure
  authority.js           may(hat, flight, entry), pure
  options.js             field descriptions per flight and hat, pure
  grammar/<fact>.js      token → transition parsers, pure
  sections.js            section and sort per Position, pure
  receivers.js           receiver lookup (routes, airspace), pure over lookups
  alerts/<alert>.js      one check each, pure
  store/                 flight store, relation store, request store: apply, persist, history, versions
  wire/                  frames, deltas, option diffs (one delivery path, as WsHub#deliverEfsp today)
src/facility/            file schema, discovery, routes, fields (from today's facility-*.js, trimmed)
```

Kept with small changes: plan posting (`plan-post/`), the release switch store (`release-gate.js` is the model to
copy), runway status, correlation, the archiver, audit, metrics, the SFA pool, stereo routes (typed into the route
block, expanded by the route parser), time chains.

**crc-desktop** (`panels/efsp/`): a generic strip renderer that builds fields from descriptions, the command line,
sections, the request chip, the colour/remark/order controls. Every `*-rules.js`, `efsp-nla.js`, `dot-command*`,
`authority-mirror.js`, the Block Map copy and `strip-menu.js`'s gates go. A guard test fails if `panels/efsp/**`
imports a rule module or names a fact state outside the renderer's display map.

## 9. What gets cut (audits, `wc -l`, comments included)

- Server: about 3,200 lines sure (NLA ~1,060; state/owner/transfer tables ~660; Bays implying state + SetState ~465;
  11 strip-type conversions ~440; the rest small), ~500 more with the replicas gone; new machines ~1,000 [estimate].
- Client: about 2,350 lines (per-type menu rules ~1,100, NLA ~450, dot commands ~400, copied alerts ~200, the rest
  small) plus ~600 Block Map copy; ~1,800 lines of parity/rule tests; new ~520.
- Seven handoff controls become one request mechanism; 24 Incirlik Bays become 10 sections.

## 10. Superseded

ADR 0100 (undo per action) by §7; 0101 and 0122 (control) by §5.2 control and H199 (their invariants kept); 0110 hat
offers stay as behaviour; 0146 (VFR strip type) by `rules` + `vfrService` (H174/H175 face and handoff rules kept);
0172 §4 topology by §6.4; 0174 (release) by §5.2 clearance (its answer set and per-end switch kept, its auto-opening
moment kept, H189/H190 kept); every strip-type ADR's state list; ARCH-D7 (hand copies) by H197. The final ADR set is
written with the plan.

## 10b. Carrier and tactical (H204)

Switched off at the switch-over: their strip types (`cv-launch`, `cv-recovery`, `mission`), Bays, facility files
(`efsp-facility-carrier.json`, `efsp-facility-tactical.json`), the ATO ingest and the TOFI paths that run on the old
Board go with the old model. No bridge, no stop-gap facts. They come back as their own machines on the flight record,
**carrier next, then tactical**, reusing §5.3–§5.8. The `separation` fact's TOFI-derived regimes (USING AGENCY, DUE
REGARD) wait for the tactical machine. The research for both is in `STATE-MODEL-RESEARCH.md`.

## 11. Settled after the builder check (the supervisor's calls, for the human to check)

- **What the fresh start throws away:** only flights, their requests, relations, correlations and their history. The
  non-flight parts of `efsp-board.json` (airspace registry and its edits, runway statuses, release switches, carrier
  hull state, the beacon-code cursor) carry over: a one-time reader splits them into their own files at the
  switch-over, and they never share a file with flights again. The old audit log is archived as it is; the new
  history starts empty.
- **Roles stay** as the function of a Position (FAA, NAVAIR or joint doctrine) (`positionRoles`: OPS, CD, GC, LC, AP, PAR, CTR, …; 7210.3 names
  them). Rules that are about a function name the role (the LUAW alert's "LC combined with CD, FD, GC", plan posting
  to CD (H303), runway open/close by LC, alert-pad writes by OPS, PAR calls, the `create` grant); routes stay
  explicit per Position. `ROLES`, `no-position-ids` and the role guard tests stay; the client no longer needs a role
  mirror (it renders field descriptions).
- **When a Position sees a flight:** as today, plus requests. A route's receiver sees a flight when a transfer to it is
  proposed or a request addressed to it opens; so AP sees a departure at its release request (release required) or
  when LC hands it over (automatic), never at clearance. A session with several hats shows each hat's sections, grouped
  by hat.
- **Formation storage:** a formation is one aircraft to ATC (2-1-13), so it is one flight record (the lead's) with the
  members as a value; the formation relation is the membership and its type. Joining ends the members' own records
  with reason JOINED, linked to the lead; a split creates the leaving element's record from the formation's facts.
  A join is written only by a Position that controls every flight joined (H205: no flight leaves its controller as a
  side effect); anyone controlling one of them may split.
  Undoing a join reopens the ended records.
- **Self-coordination:** a request whose target is another hat of the proposer's own session is granted at once and
  written to history as such (ADR 0174's "no extra click", H196). Nobody is asked. That holds too for a request the
  system opens for a controller's entry to a hat of that controller's session: a session holding the tower and the
  release owner gets the release in the item that reaches the runway queue (ADR 0174 §4 (1), SELF; H230). A world event's
  request is asked as usual.

## 11b. Left to the builder

- Exact state names and the token patterns per fact (FAA wording, short).
- Point-out end condition (leaves the receiver's area or handed off) — local rule, no FAA text.
- Which world events the server can see today (SRS check-in, datalink pilot requests, "initial") and which are typed.
- How option diffs are keyed on the wire.
- The order of stages (§12).
- Words added in stage 2 (H246, H248, H253; `local`): `CW <POS>…` (the coordination attestation, trailing),
  `@<ICAO>` (the field on a field kind), `XVS`, `XFLW`, `XPART <AREA> LEFT|RCL` (relation ends), `RQD`, `AUTO` (release
  switch), `OPEN`, `CLSD`, `WORKS`, `INSP` (runway status).

## 12. Stages

Renumbered by the human's rulings for stage 2 (H232, H236: no coexistence, so the cut moved into stage 2).
1. **Machines**: `facts/`, `effects`, `requests`, `relations`, `authority`, `grammar`, pure, with FAA-cited tests.
   **Built** on `sm-s1` (ADR 0177).
2. **Model and cut**: the flight store, history, versions, options, the real lookups, the world feed, plan posting
   and the SOT plan status, the new wire family, the facility file format and the rewritten shipped files; the old
   model removed from crc-sync and crc-desktop, the soak and freeze harnesses with it. **Built** on `sm-s2`
   (ADR 0177); next: `STATE-MODEL-S3-HANDOFF.md`.
3. **Client**: generic strip, command line, sections, request button, on the flight wire. **Built** on `sm-s3`
   (ADR 0178), tried by the human 2026-12-15; next: `STATE-MODEL-S4-HANDOFF.md`.
4. **Alerts and add-ons** moved onto facts (conformance, CA/MCI exemptions, airspace entry, SFA, PAR, metrics, traffic
   counts, alert scramble, time chains, the runway-status extras, stereo routes, SUA places), what the human's 1A
   (H234) cut.
5. **Release readiness**: the soak rebuilt on the new wire (done 2026-12-24, `crc-sync/tools/soak/`; the freeze goldens are
   not, the human), Playwright, full suites, the prod `state/` checks.
6. **Piece 1b** (pickups) on the new model; then v2.6.0.

Each stage gets one review mid-way and one at the end (memory `feedback_small_jobs_two_reviews`).

## 13. Cites corrected during the builds

Stage 1 (read on faa.gov with plain `curl`, 2026-12-06; task reports in the stage-1 ledger):
- Headings: **5-6-1, 5-6-2** (vectoring). 4-2-7 is ALTRV CLEARANCE.
- Go-around: **P/CG GO AROUND** and **3-8-1** (GO AROUND phraseology). AIM 4-3-23 is the option approach.
- Radar service terminated: **7110.65 5-1-9** a, b. Section 5-1 ends at 5-1-9; there is no 5-1-13 (AIM 5-1-13, the
  plan purge, is right).
- Radar contact: **5-3-7** a 1, a 2; contact lost 5-3-7 b. 5-3-1 is only "Application".
- Emergency codes: 7700 **5-2-3**, 7500 **5-2-5** and **10-2-6**, 7600 **5-2-4**. An emergency code displayed is
  **10-2-5 e**; 10-2-5 a is who declares (a 1 pilot, a 2 facility personnel), 10-2-5 b lost radar and comms.
- 4-3-4 lettering: lead text (untowered departures get a release, a hold for release or a release time; departure
  restrictions), **a** departure release, **b** hold for release (b 2 delay information), **c** release times,
  **d** EDCT, **e** call for release, **f** clearance void times (f note: the void does not cancel the clearance or plan).
- VFR climb/descent: **7-1-2 a**, not in Class A (7-1-1). Frequency regained: **10-4-4**. Radar regained by
  re-correlation: `local`.

Stage 2 (read on faa.gov with plain `curl`, 2026-12-07):
- Speed adjustments: the "do not assign" list is **5-7-1 c** (c 1 at or above FL390, c 2 a high-altitude approach,
  **c 3** holding, **c 4** inside the FAF or 5 NM from the threshold, whichever is closer); approach clearances cancel
  speeds, **5-7-1 e** (5-7-1 d is "restate speeds at the approach clearance"). Stage 1 cited "5-7-1 d" for the 5 NM rule.
- LUAW: the departure point not visible **3-9-4 e**, night intersection LUAW by facility directive **3-9-4 f**, an
  intersection not visible **3-9-4 g**.
- Class A: 18,000 ft MSL to and including FL600, **14 CFR 71.33 (a)** (eCFR).
