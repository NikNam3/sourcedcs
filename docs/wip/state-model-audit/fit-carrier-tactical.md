# Fit check: carrier and tactical on the DES-STATE-MODEL core (2026-12-06)

On paper only, as H211 asks ("carrier/tactical fit to be checked on paper before stage 1"). Two scenarios are walked
through the core of `DES-STATE-MODEL.md` (§5.1-§5.9, §6.1, §6.4, §6.4b, §10b) to find where the core's **shape** would
have to change to hold the carrier and tactical machines later. Their content (states, tokens, panels) is not designed
here. Sources: `STATE-MODEL-RESEARCH.md` "## Carrier" and "## Tactical"; today's code (`crc-sync/src/efsp/carrier/`,
`carrier-store.js`, `board/tofi.js`, `tofi-regime-monitor.js`, `ato/`) and ADRs 0025, 0064, 0102, 0113-0115, 0125, 0156;
the shipped `efsp-facility-carrier.json` and `efsp-facility-tactical.json`.

**Verdict.** Most of both walks fit: new facts on the flight record, effects, requests, `when`/`controlAt` on transfer
routes, the four field shapes. Seven things do not, and each is cheaper to settle before stage 1 than after: state
owned by a ship (and already, in ATC, by a runway end and an airspace), positions relative to a moving ship, a
controlling party that is not the control holder (tactical control under 7610.14 8-1-7), who separates being said in
two places, agencies that are never staffed in CRC (LSO, JTAC), relations limited to pairs, and an ATC lateral state
for "operate within an area".

Mechanism names used below: **fact** (§5.2), **effect** (§5.3), **request** (§5.4), **relation** (§5.5), **may**
(§5.6), **shape** (§5.7), **section** (§6.1), **route** / `when` / `controlAt` (§6.4), **SUA** (§6.4b).
"Misfit X" points to the list "Core changes needed now".

## Walk 1: Case III recovery (and the launch)

| # | Step (source) | Core mechanism | Fit |
|---|---|---|---|
| 1 | The ship's recovery is set: Case III, BRC, final bearing (BRC minus angled deck), ramp time / recovery window, marshal radial, first fix DME, Delta; deck CLEAR / FOUL / CLOSED (research "Deck": "a fact of the ship, not of the aircraft"; ADR 0113, 0114) | None. The record is per flight (§5.1); entries, versions, history, undo, `may(hat, flight, entry)` and field descriptions are all keyed by flight | **Misfit A** |
| 2 | Inbound flight nears the ship; handed from Center (or AP) to Marshal "inside 50 nm, after radar contact" (research "Who controls it") | Between Facilities the receiver is the owner of the airspace around the destination (§6.4). The CCA is a 50 nm circle that follows the hull (ADR 0125, H142) and overlaps the Center's area | **Misfit C**: §6.5 does not keep the moving area or its "carrier wins" rule (H144) |
| 3 | The destination is the ship, not an ICAO field | `plan` destination, `clearance` limit (§5.2) | **Misfit A/C**: a destination must be able to name a place that moves |
| 4 | A formation splits for marshal; each aircraft gets its own slot | Formation split creates the leaving element's record (§11) | Fits |
| 5 | Check-in with Marshal; under ZIP LIP or EMCON there is no call (research "Communications posture"; LSO 6.4.3) | frequency `FC`/confirm, control `controlAt: CHECK_IN` (§5.2); routes picked by `when` (code), e.g. an EMCON route with `controlAt: IN_AIRSPACE` | Fits. The NOT CHECKED IN alert must read the ship's comms posture: a ship fact (**Misfit A**) |
| 6 | Marshal instruction: radial, DME, angels, EAT; the flight keeps the Case it was given (ADR 0156; CV NATOPS 6.4.2 item 6, 6.4.4 as cited in `marshal-stack.js`) | A new carrier fact (slot, stack, lane, Case) whose effects write `lateral` HOLDING (fix, EFC = EAT) and `vertical` ASSIGNED (angels). Shapes: slot = choice of free slots, angels = range, EAT = text with a time token | Fits, except the holding fix: a radial/DME from a moving ship is no named fix in reference data (**Misfit B**, folded into A) |
| 7 | One flight per slot, vacancies left open (H28), an insertion ripples up to the first gap | Slot as a value on each flight; "one per slot" is a cross-flight check in `effects`, like LUAW (§5.2 surface); the ripple is one entry with effects on several flights | Fits. Showing a vacancy (a slot with no flight) needs a description of the stack itself (**Misfit A**) |
| 8 | Delta or a ramp-time change moves every holding flight's EAT; each change is "not passed" until Marshal tells the pilot (ADR 0114, 0115; CV NATOPS 6.4.9) | A ship entry whose effect opens one request per holding flight (`from: system`, `to: Marshal`, "pass EAT 32"); grant = passed. One history item, undone as one (§5.3) | Fits once a ship entry can be the cause (**Misfit A**). Requests from `system` already exist (§5.4) |
| 9 | Push at EAT (pilot), Marshal hands to an approach lane (`CV_APP1`/`CV_APP2`, lane fixed at check-in) | Two routes MARSHAL→APP1, MARSHAL→APP2; several candidates → the proposer picks (§5.4); the flight's lane value preselects | Fits. `to` stays one Position |
| 10 | Approach → Final, coordinated handoff (exact points unverified in the research) | Route with `controlAt: { atFix }` or `{ onFinalNm }` | Fits |
| 11 | Final → LSO at paddles contact or 3/4 nm (research); LSO is no CRC Position | Route to LSO with `controlAt: { onFinalNm: 0.75 }`, but H205 needs a deliberate accept and §6.3 raises CONTROL UNCOVERED for an unstaffed holder | **Misfit D** |
| 12 | Groove: foul deck forces a waveoff; pass result trap / bolter / waveoff recorded (research "Deck") | Alert over the ship's deck fact and the flights in the groove; trap = `surface` LANDED (E); bolter = route LSO→FINAL `when: BOLTER`, like `GO_AROUND` | Fits, except the alert reads a ship fact (**Misfit A**; §6.3 alerts are "over facts, relations and the world") |
| 13 | Low state → recovery tanker; "Hawk" tanker after a low-state bolter | MARSA relation flight-flight (2-1-11, 9-2-13); fuel state, bingo, tanker give as carrier values; MINIMUM FUEL stays on `emergency` | Fits |
| 14 | Bingo: divert to a land field (research "Fuel and disposition") | New clearance limit and destination (§5.2 lateral, "divert"); outbound receiver = owner of the next airspace toward the field | Fits (with C for leaving the CCA) |
| 15 | Trap, park; later the jet relaunches, or the player respawns on deck as a new DCS unit | `life` ENDED "landed and parked"; the next sortie is a new record; a respawn loses and remakes bindings without touching facts (§5.9) | Fits |
| L1 | Launch: PARKED → TAXI → ON CAT → launch (NATOPS 8.2; research "Where it is") | `surface` with the ship as a field: movement area and the catapults owned by PriFly in the file's `surface` key; ON CAT ≈ LINE UP AND WAIT with the catapult as the runway-end value; launch = CLEARED FOR TAKEOFF → AIRBORNE (E) | Fits if a field can be a ship (**Misfit A**) |
| L2 | Case III departure: PriFly → Departure after launch, Case profile, 7 nm arc, departure radial | Route PRIFLY→DEP `controlAt: AIRBORNE`; the profile as a named procedure on `lateral` ROUTE | Fits, except the radial is relative to the ship (**Misfit B**) |
| L3 | Departure → CDC / Strike at "Kilo" | Inside CATCC a route; to a tactical Facility, walk 2 step 3 | Fits / see E |

## Walk 2: a tactical mission from an ATO line

| # | Step (source) | Core mechanism | Fit |
|---|---|---|---|
| 1 | ATO ingested (USMTF via atobrief); the mission exists as FRAGGED before any aircraft (research "Tasking") | A flight record created from the ATO line, like plan posting; a `tasking` fact holds the ATO ref, mission number, package, TOT, controlling agency; matching a later hand-made or spawned flight = adoption (H193; today `ato/callsign-fit.js`) | Fits. §5.1's party list gains "a tasking names this Facility": content, not shape |
| 2 | Departure under ATC | ATC facts | Fits |
| 3 | ATC hands the flight to GCI/AWACS. Under 7610.14 8-1-7 an MRU takes **no aircraft-level transfer of control**: ATC keeps the flight, the pilot goes to the tactical frequency (ADR 0102, H97; ADR 0025 "jurisdiction never transfers") | §6.4: every route is a handoff that moves control (H205); §5.6: instructions to the pilot only from the control holder. Neither holds "frequency moves, control stays, a second party directs the flight" | **Misfit E** |
| 4 | Who the tactical receiver is: the using agency of the ATCAA / SUA the flight is tasked into, or the ATO line's controlling agency, not "the owner of the next airspace" (ATC keeps jurisdiction) | §6.4b names a using-agency Position per area; the tasking names the agency | Fits once E makes it a relation, whose `to` comes from SUA or the tasking, not from §6.4's receiver lookup |
| 5 | ATC's own strip while tactical works the flight: "operate within" the ATCAA, block altitude; ATC radar-follows | `vertical` BLOCK fits; `lateral` has no "within an area" state, so conformance (§6.3) fires on every tactical turn | **Misfit G** (an ATC state, needed already for IFR participants in a MOA/ATCAA, H208) |
| 6 | USING AGENCY regime effective at entry into the airspace released to the MRU (8-1-10 c; ADR 0102: picked at entry accept, effective inside); DUE REGARD | `separation` is computed (§5.2) from rules, relations and "later the tactical regimes"; but §5.2 control also says who separates (P/CG TRANSFER OF CONTROL, the 5-9-5 exception) | Fits as a computation; **Misfit H**: who separates is said in two places, tactical would make three |
| 7 | Check-in "as fragged / with exceptions", with final controller, retasked, complete (ATP 3-52.4 II-4; JP 3-30 III-25) | `tasking` fact, transitions C/R/E, shapes choice and text | Fits |
| 8 | What it is doing: CAP, commit, targeted, engaged, push, egress, refuelling, RTB (a graph, research "What it is doing now"); commit by whoever holds commit authority (ATP 3-52.4 V-3) | `activity` fact; the writer is the tactical controlling party, commit by role | Fits once **Misfit F** (part of E) lets a fact name its writer |
| 9 | Control method: positive, procedural ("negative contact, procedural control in effect", ATP 3-52.4 II-13), broadcast | A value on the tactical-control relation | Fits |
| 10 | MARSA with a tanker; the AR track is an ATO airspace | MARSA relation (2-1-11, 9-2-13); the track as airspace participation (§5.5, H208); the tanker is its own record | Fits |
| 11 | Fuel and weapons GREEN / YELLOW / RED; joker, bingo, winchester, playtime (ATP 3-52.4 III-6) | Two small facts (choice) and values; MINIMUM FUEL stays on `emergency` | Fits |
| 12 | A package pushes on one call; escort is a package role (research) | Package id as a tasking value; the push as one entry fanned out to the package's flights | Fits with a value; an N-party relation is cleaner (**Misfit I**) |
| 13 | CAS: final controller hands to the JTAC, check-out back (JP 3-09.3 V-15); the JTAC is usually not on CRC | As step 11 of walk 1 | **Misfit D** |
| 14 | An element splits to a separate task | Formation split (§11) | Fits |
| 15 | Alternate net (CHATTERMARK), comms lost (JP 3-52) | Values on the tactical fact; `frequency` stays one Position | Fits |
| 16 | Return to ATC: the MRU proposes exit, ATC re-establishes separation and accepts (7610.14 8-1-11; today's EXIT handshake) | A request on the tactical-control relation to the ATC Position; `FC <ATC>` moves the frequency back | Fits once E is a relation |
| 17 | The tactical Positions' lists: fragged / checking in, working in the area, returning | Sections Inbound / Transit / Outbound (§6.1), `groupBy` package or mission type | Fits; the labels are display |

## Core changes needed now

**A. Places carry facts too (ship, field, runway end, airspace).** *(§5.1, §5.3, §5.6, §5.7, §5.9, §7, §8, §6.4)*
Misfit: every mechanism is keyed by flight. Deck state, Case, BRC, ramp time, Delta, comms posture and the marshal
stack's own values belong to the ship; carrier entries change them with history, undo, authority and field
descriptions, and their effects reach many flights. ATC already has three such machines the design keeps outside the
model: runway status, the release switch per runway end (§6.2, "`release-gate.js` is the model to copy") and SUA status
(§6.4b). Carrier would add a fourth store with its own history and authority path, the duplication §2's anti-goals
forbid.
Change: two record kinds, **Flight** and **Place**. A place has an id, a kind (field, runway end, ship, airspace),
an optional world binding (a ship's DCS unit, by the §5.9 rule), a position that may move, and its own facts. Entries,
versions, history, undo, `may(hat, subject, entry)`, field descriptions per subject and hat, `effects` and alerts work
over both, and one entry's effects may cross from a place to many flights (one history item). Runway status, the release
switch and SUA status become place facts in stage 1-2; the carrier adds ship facts later without a new mechanism.
**B (part of A).** A fix or course may be given relative to a place (bearing and distance from the ship, evaluated at
the time asked): `atFix` triggers, holding fixes, conformance and the route grammar take it. A `plan` destination and a
clearance limit may name a place, not only an ICAO.

**C. Areas that move, and win.** *(§6.4 "Between Facilities", §6.5)*
Misfit: the receiver between Facilities is the owner of the airspace around the destination; §6.5 hands the areas to the
openAIP round, which knows only static areas. Today a carrier area follows the live hull, is nowhere while the hull is not
found, and is the only area allowed to overlap, winning over every other (ADR 0125, H142, H144). Without that rule every
inbound to the ship has two owners (Center and carrier) and "several owners → the controller picks" fires every time.
Change: in §6.5 state that a jurisdiction area may be anchored to a place (A), and that a moving area wins over static
ones (H144) while static areas never overlap; the openAIP round keeps both rules.

**D. Agencies never staffed in CRC (LSO, JTAC, an outside agency).** *(§6.4 routes, §5.2 control, §6.3 CONTROL
UNCOVERED, H205)*
Misfit: control passes to the LSO at paddles contact or 3/4 nm, and to the JTAC for CAS; neither sits at a CRC screen.
H205 needs the receiver to accept, and an unstaffed holder raises CONTROL UNCOVERED.
Change: a Position may be `external: true` in its Facility file. A route to it moves control at its `controlAt` trigger
with no accept; it is never "uncovered"; while it holds control, events and the neighbouring Position's entries marked
"reported" (as H208's "pilot reported") write its transitions; the route back (`when: BOLTER`, the JTAC check-out) is an
ordinary route. **Needs the human's ruling**: it is an exception to H205's "every transfer is accepted".

**E. A controlling party beside the control holder (tactical control).** *(§5.2 control and frequency, §5.5, §5.6,
§6.4)*
Misfit: under 7610.14 8-1-7 the MRU directs the flight inside the released airspace while ATC keeps control and radar-
follows. The core has one control holder, and §5.6 lets only it (or the "coordinated with" attestation) instruct the
pilot. Today's answer was a second Strip of type MISSION on the same flight data (ADR 0025).
Change, in three small parts:
1. **Tactical control is a relation** (flight, ATC Position, MRU Position): PROPOSED (a request) → AGREED (regime and
   control method) → EFFECTIVE (in the airspace, ADR 0102) → EXIT PROPOSED → ENDED when ATC accepts (8-1-11). Its
   receiver comes from the SUA's using agency or the tasking, not from §6.4's receiver lookup.
2. **F: `may` asks the fact.** Each fact module (and each relation) declares its writer as a rule over the record and its
   relations: the control holder, the surface or runway owner, a relation's party, a role. `may` evaluates that rule
   instead of a central list of entry categories. The tactical facts name "the MRU party of an EFFECTIVE tactical-control
   relation"; commit authority names a role.
3. §5.2 frequency says plainly that `FC <Position>` with no transfer route to it moves the frequency only (control stays),
   and the control invariants accept a holder whose pilot is on a frequency a relation has delegated.

**H. Who separates, in one place.** *(§5.2 control, §5.2 separation)*
Misfit: "separation responsibility moves with control, except 5-9-5" sits in the control fact; the regime sits in the
separation fact. Tactical adds the using agency's responsibility (8-1-10 c) and DUE REGARD: a third place.
Change: the `separation` fact computes both the regime and the responsible party, from control, the route's
`separation: "receiver"`, and the relations (visual separation, MARSA, airspace participation with the area's release,
tactical control). The control fact keeps only who holds control.

**I. Relations with N parties.** *(§5.5, the relation store in §8)*
Misfit: §5.5's relations read as pairs (H203: "flight-flight or flight-Position"). A package (strike, escort, SEAD),
a tanker with several receivers, and the tactical-control relation (flight, ATC, MRU) have more parties.
Change: a relation's parties are a list, each with a role (lead, member, receiver, ATC, MRU) and an optional order. The
pairs of §5.5 are lists of two; the formation's member list (§11) is the same shape.

**G. ATC lateral state "within an area".** *(§5.2 lateral, §6.3 conformance)*
Misfit: an IFR flight cleared to operate inside an ATCAA, MOA or AR track, with a block altitude, has no lateral state, so
conformance would call every turn a deviation. ATC needs it now for SUA participants (H208), and tactical makes it daily.
Change: `lateral` gains IN AREA (area id, the block on `vertical`), entered by an ATC entry, left by a new route or
clearance; conformance checks containment instead of track. The 7110.65 paragraph for "operate within" clearances was not
read for this check *(unverified)*.

## Fits, no change

- **Facts as pure machines, added later** (§5.2, §5.9): carrier (position relative to the ship, marshal, degree of control,
  fuel and disposition) and tactical (tasking, activity, fuel, weapons) facts are small machines on the same record. A
  fact missing on disk starts initial, so no migration; ATC flights carry them in their initial state, shown nowhere.
- **One record per flight** (§5.1, H201): ATC and the tactical Facility see the same flight as two views, which removes
  today's MISSION Strip and replica minting (ADR 0025).
- **Identity** (§5.9): respawn on deck, a jet relaunched after a trap (a new record), unbound fragged missions.
- **Effects** (§5.3): an insertion ripple or a package push is one entry with effects on several flights, one history item.
- **Requests** (§5.4): "pass the new EAT" as `from: system`; `to` always one Position, the Marshal or proposer picks the
  approach lane; the tactical entry and exit as requests on the relation; self-coordination on a combined carrier
  Position.
- **Field shapes** (§5.7): stack slot (choice of free slots, or range), angels (range), EAT, ramp time and a recovery
  window or time list (text with time tokens, checked on commit), states (choice), requests (none). No fifth shape is
  needed; the stack's vacancies are a place description (A).
- **Routes** (§6.4): `when` for Case I / Case III, BOLTER, EMCON (code, as §6.4 says); `controlAt` `onFinalNm`, `atFix`,
  `IN_AIRSPACE`, `AIRBORNE` cover the carrier hand-off points; two routes to two lanes instead of today's `alternate`.
- **Sections** (§6.1): Marshal Inbound grouped by stack, sorted by slot; PriFly Outbound (deck) and Inbound (Case I); DEP
  Outbound; tactical Inbound / Transit / Outbound grouped by package. `groupBy` must accept any fact value as a key
  (content).
- **MARSA, formation, divert** (§5.5, §11, §5.2 lateral): as designed, including the tanker and the bingo divert.
- **Roles** (§11): CV_MARSHAL, CV_PRIFLY, CV_APP, CV_DEP, LSO, TAC_C2, AIC, GCI, JTAC are more names in the role table;
  §11's "FAA function" should read "the Position's function (FAA, NAVAIR or joint doctrine)", a wording fix.
- **Persistence** (§5.9): ship and other place facts persist as flight facts do (per fact, versioned); the hull state
  already carries over at the switch-over (§11).
