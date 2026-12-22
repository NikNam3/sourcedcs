# Recap audit, lane "record": what is bad today, and what the human has ruled

Read in `/home/nklx/dev/personal/sourcedcs-v26-p1` (branch v26-p1, `ba0b1292`): `docs/efsp-briefing.md` (§1, §3O-§4),
`docs/parallel/decisions.md` (H1-H192), both live-test files, `docs/efsp-ui-findings.md`, `docs/parallel/v3-backlog.md`,
`docs/wip/{STATE-MODEL-HANDOFF,STATE-MODEL-SURVEY,DES-V26,DES-RELEASE-2,V26-PLAN-1B-REVIEW,V26-P1-LEDGER}.md`, ADRs
0009-0175 (decision sections), memory notes `project_atc_strip_design`, `project_filed_plan_rework`. "Design" = the brief's
fact-machine design. "Guess" marks a reading I did not verify in code.

Where the rulings live: `decisions.md` H1-H192 ends 2026-12-03. **The 2026-12-04 rulings (Center keeps its pickup,
adoption, Z plans, no DEP role, field-blocked deferred) and the 2026-12-05 rulings (rework GO, the strip design) are in no
H-row**: only in `V26-P1-LEDGER.md` (end), `STATE-MODEL-HANDOFF.md` §1 and memory. Give them H-numbers before the design doc.

---

## BROKEN TODAY

| # | What | Source | Design fixes? |
|---|---|---|---|
| B1 | `state` carries four jobs (progress, who acts, which Bay, which rules); 11 separate ground/airborne lists, `'DROPPED'` literal at 83 server + 48 client sites, 11 in-place strip-type conversions | HANDOFF §2, SURVEY §2 | **Yes** if the surface/air fact is the one answer and "live/done" is one predicate. Strip-type conversions are not addressed (see M4) |
| B2 | Center has no lifecycle; borrows ARRIVAL INBOUND, DEPARTURE HANDED_OFF (drop-only terminus), OVERFLIGHT | SURVEY §5, ADR 0022/0023 | **Partly**: facts make the Center honest (radar ID / control, not "handed off"); the en-route per-fix model is still deferred (guide §12, ADR 0023) |
| B3 | Pickups (1b) needed a flag, second owner table, release branch, Bay-fallback exceptions, correlation exception; plan stopped | HANDOFF §1-2, 1B-REVIEW | **Yes in principle** (no tower = no surface steps; release by the clearing Position). Only if duties-by-adaptation is in the design (M1) |
| B4 | Bay fallbacks "first Bay implying nothing" file Strips in the wrong Bay (`placement.js:394-405`, `facility-bays.js:68-73`) | 1B-REVIEW I2 | **No, design silent on Bays** (M2). Handoff stage 1 ("Bays select") would |
| B5 | `CreateStrip` without `initialState` lands PROPOSED (`create-strip.js:155`); a client may send any state or drop into a Bay that implies the wrong one | 1B-REVIEW I3 | **Partly**: typed entries remove drag-implies-state, but creation rules (who may create what where) are not in the design |
| B6 | A void time typed at or before now is read as the next day (`normalizeTypedTime`); `release/ops/answer-release.js` has no void ≤ now or void ≤ release-time check (checked) | 1B-REVIEW I10 | **No** unless the release machine validates times. Add to the release fact |
| B7 | AIRBORNE chip's SetState to DEPARTED is refused while the runway is suspended: an observed fact gated like a clearance | briefing l.1158 (H19) | **Yes**: surface/air fact separate from the runway clearance |
| B8 | Server 400 ms NLA latch skips transfer-shaped NLAs; only the client guards a double tap | briefing §6 | **Yes** (NLA dropped) |
| B9 | States with no Bay (LUAW, OFF_STATION, RTB, KILO, COMMENCED…) sit in a Bay implying another state, with a warning | HANDOFF §2 | **Yes** for ATC (Bays stop implying); carrier/tactical later |
| B10 | Consolidation: a controller holding a hat may act only on states its own role owns (`board-store.js:476-478` comment, `reassignPositionStrips` still used by TACTICAL hand-back) | HANDOFF §2, stage 2 | **Partly**: needs "duties counted over all hats held" in the design (M1) |
| B11 | Hand-made Strip "uses up" the plan (`plan-post-rule.js` `consumedByHand`, ledger I6) instead of adopting it; human ruled adoption (2026-12-04) | LEDGER end | **No**: adoption not in the design (M16) |
| B12 | Ledger deferred minors: refused setField values re-amend every tick; type-only amend re-derives wake then amends back; refused re-route cancel gives no CHANGED note; late amend (>30 min after P-time) re-dates to tomorrow; `plan-note.js` hover still says "after cleared"; web past-time warning wording; `handMadeDropped` dated at WALL offset | LEDGER | **No** (plan-post code, not strip model). Carry as a list |
| B13 | `board-store.js` 571 lines (god file) | LEDGER Task 4 | **Yes** if facts become modules (goal 3) |
| B14 | Strip too tall, ~1 of 6 visible in a Bay | ui-findings F-003 (open design question) | **Yes** (reflowing strip, route on its own line) |
| B15 | Warning field has no state: a warning raised before its panel opened is dropped; 6 s auto-clear, no dismiss | briefing §4 row "Still open from the architecture check" | **Partly** ("alert lands on the field of the fact it checks" gives it a place; persistence not stated) |
| B16 | Time chains: typed TAXI does not follow a later P-time change (W3); an estimate cannot be accepted as actual (W5); TAXI/TAKEOFF on no face (W2) | briefing l.830 | **Partly** (time chains kept; W3/W5 not addressed) |
| B17 | MTR/plain flight-data amendment overwrites, no history (H25); MTR designator change leaves old exit fix | briefing §4 | **Partly** (struck-through history kept; must cover every flight-data field, not only ALT/HDG) |
| B18 | Client derives runway-change acknowledgers / inspection authority from the permission table when the record lacks them (`runway-status-rules.js` ~l.339, 398): a rule living in the client, right only for Incirlik | briefing §4 row | **No** (runway status is kept, not redesigned). Goal-4 item |
| B19 | Hat offers for a read-scoped session count Strips the session cannot see | briefing §4 (CONSOL-C) | No (kept as is) |
| B20 | A pending Mutation on a Strip the reset removed shows two refusals | briefing §4 | No |
| B21 | A Strip moved by `TransferStrip` without `rackId` is on the Board but unrendered | briefing §4 | Probably yes (no racks-by-state); guess |
| B22 | T22 "1 of 10 transfers failed", unexplained | briefing §4 | No (metrics) |
| B23 | With a degraded track the cross-Facility DEPARTED handoff carries no note: handed verbally, Strip dropped | ADR 0172 §4 known limit | **Yes** (5A dropped; see C9) |
| B24 | DES-V26 §1: an IFR go-around at the tower goes nowhere (FINAL→TRAFFIC_PATTERN only) | DES-V26 §5 | **Partly**: "missed" is in the pattern fact; the hand-back rules (M10) are not |
| B25 | The receiving controller cannot be told which Position handed the arrival in (not recorded) | DES-V26 §5 | No, unless the radar-ID fact keeps its history |
| B26 | "Feels off as a whole" (human, 2026-12-04): every case outside one towered field needs a patch (overflight `holdsStripType`, VFR `anyBay`/`ownerWorksEveryState`, carrier unique state names, release-as-attribute) | HANDOFF §2 | **Yes, that is the design's purpose** |

Stale, not broken: ui-findings F-005 (no withdraw) is fixed (`board/coordination.js:81` CANCEL); briefing l.1037 / §4 row
"conformance reason reads `a.assigned`" is fixed (`strip-alerts.js:65` reads `a.block`). F-004 (JWT) is auth: out of
scope (memory).

---

## CONFLICT

### The five the task names

**C1. "No DEP role, AP covers departure" (human 2026-12-04, HANDOFF §1; `authority/roles.js` closed vocabulary, ADR 0172 §2)
vs the design's release owner "DEP".** The memory note `project_atc_strip_design` still says "the radar position that takes
the departure (DEP)". The brief already reads it as "whichever Position has that function": that is compatible **only if**
it is defined exactly as ADR 0174 §2: the release Position is where the Strip goes after DEPARTED, `receiverFor(DEPARTED →
AP)` in the Facility, else the topology's `departureHandoff` (another Facility, e.g. CTR at a field with no AP); several
candidates all see the request, the first answer settles it and names who gave it; never a literal, never the first found.
For a pickup the clearing Position (AP or CTR) is its own release Position (DES-V26 §4, review I-minor). No new role.

**C2. ADR 0174 §3 per-runway-end switch (ruling B a, "set per runway") vs the design's "DEP holds one switch".** 0174:
`<ICAO>/<end>`, AUTO default and after reset, ON_REQ; set only by a release Position of that field; an unresolved end
takes the field's most restrictive switch; ON_REQ → AUTO answers open requests RELEASED standing. Also H189 (3c): when the
last release Position of a field leaves, its ends go back to AUTO (audited, `SystemReleaseModeAuto`); H190: not for 15 s
after start-up. "One switch" contradicts B a unless it means "one switch per runway end". Must keep H189/H190.

**C3. ADR 0174 / DES-RELEASE-2 vs the design's release flow.**
- *Where the request opens:* 0174 §5 / DES-RELEASE-2 §3.4: by itself when LC holds the queued or lined-up Strip; LC may
  ask early by hand. Design: at CAF (CD's clearance) on the radar position's strip. Up to 45 min earlier (plans post 45
  min ahead); the radar side would release flights not yet ready. FAA ¶4-3-4: the tower requests when the aircraft is
  ready; a release time/void time only makes sense then. Recommend: CAF carries HFR, the request still opens at the
  runway (or on the tower's ask).
- *Where the gate sits:* 0174 §1: every release check runs on CLEARED FOR TAKEOFF; push, taxi and line-up are free.
  The design must keep that (it is ¶4-3-4 b as the human ruled 2026-12-02).
- *"A hold the tower put on itself, the tower may lift":* DES-RELEASE-2 §8.1 (human 2026-12-02): "no hand-set gate
  hold" ("a click that gates nothing"). The 2026-12-05 design brings one back. Needs an explicit superseding ruling;
  today the only tower-side hold is CD's EDCT / call-for-release time (rule 3, TIME), which the design drops (C6).
- *"A release request on the radar position's strip":* DES-RELEASE-2 §8.2 (human): `14A` comes off AP's and CTR's
  faces, "the release lives on the cards, and the Strip reaches them airborne". The radar Position has no Strip before
  DEPARTED today (cross-Facility: it is on another Board). The design must say on which Board/replica the request lives.
- *SELF rule:* 0174 §4 rule 1 and the human's condition ("a controller who holds the whole stack makes no extra click",
  DES-RELEASE-2 §3.7): one controller holding the tower Position and a release Position (consolidation counts) =
  released, no request, no card. Must keep.
- *Answers:* design says "REL or a void time". 0174 §5 has RELEASED, **REL AT hhmm** (¶4-3-4 c), **HOLD with expect N
  min**, each with optional HDG, ALT (to the clearance cells) and void; first answer wins (rev, `STALE_REV`); a HOLD after
  a release marks the request `revoked`. H191: a plain release reads `RELL` in 14A on LC's Strip (`RELL 1432` with void).
  Design's typed codes must keep or supersede H191.
- *Void:* `VOID_TIME_EXPIRED` at void + 30 applies in any ground state (0174 §6, ¶10-3-1, AIM 5-2-7). Design lists "void
  passed on the ground"; keep the +30 overdue too. DES-V26 §4's "void expiry does not cancel the clearance" contradicts
  AIM 5-2-7 (review I9): fix the wording.

**C4. ADR 0172 N Facilities.** The design names functions, not ids: consistent. It must keep: rules name roles, a receiving
Position comes from `receiverFor` / `receivers` (list = controller's pick, `alternate` = rotation) / topology
(`departureHandoff`, `arrivalFrom`, `tofiPartners`, cross-Facility `consolidation`); `NOT_IN_TOPOLOGY`; no default
Facility (`no-default-facility.test.mjs`); `FACILITY_MISMATCH`; client keeps no static Facility table; cross-Facility cover
never auto-accepts (0172 §4, vs ADR 0162's at-once accept within one Facility); 0172 amendment: LC receives the Center's
ARRIVAL at a field with no AP. **0172 §4's receipt check is built on Bays** (`receives` = "a Bay that holds the type or
implies the state its replica is minted at", `receipt-bay.js`, `topology-grants.js`): the design drops Bay-implies-state
without saying what answers "can this Position take this strip type" (M2).

**C5. The adoption rule for hand-made strips (human 2026-12-04, LEDGER end, HANDOFF §1).** A Strip made by hand or
converted VFR→IFR adopts the callsign's filed I/Y/Z plan while in its window: linked, empty fields filled, nothing typed
overwritten, later amends/cancel shown as notes; a Strip dropped before the plan came due links nothing. Replaces
`consumedByHand`. Review C1 (accepted as applying): scope by Facility, field and time (callsign reuse per sortie takes the
wrong plan); two plans on one callsign / two live Strips (formation split) adopt none; I5: an adopted Strip is never
cancelled or purged, only noted; I6: the fill writes plan provenance, not CONTROLLER_ENTERED; I7: keep `consumedByHand`'s
check as fallback when adoption did not happen. **The design does not mention adoption** (plan posting only).

**C6. The Center keeps its departed pickup (human 2026-12-04):** it gave the clearance; DEPARTED to its en-route Bay, dropped
by the controller; it must not read "handed off" when nobody received it. The design is compatible (radar ID / control
stay with CTR, no handoff pending), but says nothing about where the Strip is shown (M2). Also from 1b rulings: Z plans do
not post (like V); a plan deleted while PROPOSED/PENDING_CLEARANCE is cancelled even mid-edit; field blocked (AIM 5-2-7)
deferred to piece 3, only the overdue alarm in 1b; pickup clearance + release is one action by default, HOLD available
(DES-V26 §2, human a); DEPARTED is the controller's, the lift-off only prompts (DES-V26 §4; guide §10.3; ADR 0047/0076).

### Other standing rulings the design contradicts

**C7. Drop EDCT and the call-for-release window** vs ADR 0174 ("Everything else in both [0017, 0039] stands (EDCT and
call-for-release windows…)", rule 3 TIME), H189 (2) (which settles precedence with them), ADR 0175 §6 / DES-V26 §3.3 (purge
"2 h after P-time **or EDCT**", AIM 5-1-13), review minor ("a Center may give an EDCT with the release"). Dropping needs a
new ADR superseding those clauses, and the purge rule loses its EDCT branch.

**C8. Drop the paper gestures except colours** vs **H110** ("keep the 2-input ways" of HIGHLIGHT *and OFFSET*, beside the
1-input ones) and guide §3.9 / JO 7210.3 ¶10-3-8 (the `offset` flag as LC's free-form position-awareness aid, "Do not
collapse" with LUAW). Flipped / removeIndicator / attention have no ruling. Ask before dropping OFFSET.

**C9. Drop track degradation 5A** vs ADR 0019 (guide §4.6 rule 5 "MUST"), ADR 0047 (refused automation, field stays
controller-set) and ADR 0172 §4 (the DEPARTED press runs the PROPOSE's degradation check). No human ruling keeps it:
supersede by ADR.

**C10. Drop AIT** vs ADR 0101 §6, **settled H100 DR-9 (a)** (AIT keeps control and comms at accept; JO 7110.65 ¶2-1-15 b).
Drop TRAFFIC as its own kind vs ADR 0101 §6 / 0172 §4 (POINT_OUT, TRAFFIC, OPERATIONAL_REQUEST stay free): no human ruling,
ADR only.

**C11. Drop the forwarding obligations made moot** (advance forwarding, ETA revision, amendment inside 30 min, data-only
verification) vs ADR 0021/0067 (guide §4.6.1, "implement each as a countdown…") and WP8 compliance metrics (`metrics.js`
~l.728 counts obligation types). No human ruling keeps them. But the same monitor (`forwarding-obligations.js`) also carries
kept alerts: `VOID_TIME_EXPIRED`, `NOT_CHECKED_IN`, `IN_AIRSPACE_NOT_CHECKED_IN`, `CONTROL_UNCOVERED`, `CONTROL_REPAIRED`,
`UNACTIVATED_AIRSPACE_ENTRY` (H161 V2-Q2, badge rule H155(4)/ADR 0134). Cut only the four.

**C12. "Undo of the last entry"** vs ADR 0100 (H95, H100 Q-U1 b): undo is per *action* (named, not per Strip, not "last"),
for every one-click move, 10 s on the wall clock, restoring the before-images of a declared scope; **later changes by
another controller are voided and that controller told by a panel message only (H100 Q-U2 b)**; `SetBlock`/`SetFlag` are
*not* undoable ("corrected by editing"), nor answers to another party (TOFI ACCEPT, ControlRelease, airspace approval,
transits, ADR 0144 §3), nor CreateStrip. If typed entries replace SetBlock and become undoable, that reverses 0100 §1:
say so.

**C13. "Return to field / divert become a destination change in the route"** vs H114 / ADR 0111: Divert is AP/CTR only,
**no divert for departures** ("an emergency is not a divert; a departure that turns back is told to call Center"); a divert
is a new destination *and a new clearance* (¶4-2-1, ¶4-2-5); the destination decides the strip's form (field we run →
ARRIVAL for it; untowered/no Facility → CTR keeps it as OVERFLIGHT until radar service terminated, H114). A departure's
return is today `ConvertToArrival` (ADR 0023, AP/CTR). A bare destination edit must not bypass these.

**C14. VFR as a "flight rules" fact** vs ADR 0146 §2 (VFR is its own strip type *because* a field kept VFR on the IFR
lifecycle; "a second fact beside the strip type"), H136 VQ2 ("no flight-rules field", later softened by H174/H175 to "a
minimal VFR strip everywhere, marked VFR, only what applies"). The design can win on the argument (facts, not lifecycles),
but must keep H174's content: minimal face (callsign, type, code, ALT/HDG/SPD, runway, remarks, frequency), no release, no
IFR handoff, **STARS automated handoff (initiate, accept, then the frequency change), never a release** (H175, ADR 0146),
cross-Facility VFR handoff (ADR 0162, which superseded H178 "b"), RST drops it (H136 VQ6), NewCode refused on VFR (0175 §7).

**C15. Pending transitions as "one mechanism" incl. handoff** vs H150 REL-Q1 b / ADR 0101 §7: transfers *inside* one
Facility (AP→LC, AP→PAR, GC→LC) stay plain transfers, no Released switch, no check-in, control moves with ownership. The
only intra-Facility PROPOSE is the go-around hand-back (DES-V26 §5, human). ADR 0162: a handoff to a Position the sender
also holds is accepted at once. If the design turns every intra-Facility move into offer/accept, it adds clicks the human
ruled out ("no extra click", 0174) and reverses H150.

**C16. A button on the strip for the pending transition** vs memory `feedback_strip_layout_clean` (2026-12-03: "never add a
button to a Strip's face"; new actions go into a field gesture or the ⋯ menu). The 2026-12-05 design session accepted a
pending-transition button; record it as superseding.

**C17. Plan posting = system-made Strips** vs H187 ("a Strip is made by the controller who gave the IFR clearance, never by
the system"), which is about AI/synthetic traffic. Not a contradiction today (ADR 0175 is later and about filed plans), but
the design's keep list should say H187 holds for dynamic traffic.

---

## MISSING (decided features the design's fact and keep lists do not mention)

- **M1. Duties: who performs which step, at which Facility and field.** ADR 0010 (per-state owner gate, the safety that
  stops OPS walking a Strip through CD/GC/LC), ADR 0132/0172 (by role), HANDOFF stage 2 (flow profile TOWERED / PICKUP,
  `mayPerform`, counting every hat held). The design's facts say what is true, not who may change each fact. The pending-
  transition rule ("only this position may make") presupposes it. Also creation rights (`CREATE_STRIP_TYPE_PERMISSIONS`:
  CD may create DEPARTURE, H164 FT-Q2; AP/CTR only pickups at pickup fields, DES-V26 §4), OPS's beside-owner write of 14E
  (H56, `NON_OWNER_BLOCK_WRITES`), and OPS's role in a posted plan (edits / assigns code / hands to CD, DES-V26 §3.1).
- **M2. Bays, racks, placement.** Facility-file Bays per Position, `view` (ADR 0172 §5), Pattern Rack and the drag into
  `lc-pattern` as the mark's other gesture (H150, ADR 0126 §3), runway racks, `capacity: 1` on the PAR final (live-test
  T5), one overflight Bay per Position with the state on the Strip (H75), the pickups Bay, the Center's en-route Bay for the
  kept pickup. And what replaces `receives`/`replicaOnReceipt` in the topology check (C4). Strip ownership itself
  (`ownerPositionId`) is not in the fact list.
- **M3. Flight data vs per-Facility Strip.** Which facts are per flight (shared across Facilities: clearance ALT/HDG/SPD
  ADR 0058, beacon code, correlation ADR 0045, MARSA ADR 0051, release answer 0174 §5, planRef 0175) and which per Facility
  replica (coordination, obligations ADR 0067, ownership; ADR 0013 / D13).
- **M4. Strip types and in-place conversions**: ConvertToArrival (0023), JoinPattern/LeavePattern and the arrival→departure
  boundary at touchdown in the option (¶3-8-2, 0126), AP→PAR FINAL and back on Landed/Missed (0117, 0139), ChangeFlightRules
  (0146), Divert (0111). Does the design keep DEPARTURE/ARRIVAL/OVERFLIGHT/FINAL/VFR as layouts (¶2-3-4 separate layouts)?
- **M5. Speed assignment** (9A-SPEED; ADR 0140, 0146, 0164, formation split 0099). H100 DR-11 b: speed is not a control
  axis, needs no release, no attestation, no conformance. The vertical/lateral facts omit it.
- **M6. Control details**: the control-axis attestation "coordinated with <Position>" before control moves (ADR 0101 §5,
  H100 DR-1 b/DR-10 a, still in `board/ops/set-block.js:65-68`); the control invariant "nobody without comms and control"
  and its retire/repair safety nets (H100 DR-6, 0101, 0122 §3); Request release only on a not-released handoff, GRANT /
  REFUSE, **no WITHDRAW** (H141 U-RQ2 c, H142, 0122 §5); the receiver never takes control by hand (H142); control settles
  by the jurisdiction areas (0125, H142-H145: carrier wins, no overlap, Class G nobody's); unanswered-handoff alert.
- **M7. Release answer content** (C3): REL AT, HOLD + expect N min, HDG/ALT to clearance cells, first-wins rev, revoked,
  time validation (B6), early-departure warning before REL AT (review I11).
- **M8. Plan posting internals** (ADR 0175): planRef link, pinning by Block 1/3/3A/3B/filed/P-time edits, PLAN CHANGED /
  CANCELLED note acknowledged by a Block edit (I2), re-route pair, purge (2 h, edit grace, never hand-made), real-UTC P-time
  converted at one place (`plan-time.js`), WALL-clock rule I3, mission reset re-post. Plus adoption (C5).
- **M9. Beacon code rules** (0175 §7): random over assignable codes, no US special codes, 60-min hold, `CODE_IN_USE` except
  shared codes (xx00, 1200, 1202, 1255, 1277, 4000), NEW CODE by clearing Block 5 on IFR. Correlation by code or binding
  only, never callsign (H165, ADR 0142).
- **M10. Go-around hand-back** (DES-V26 §5, human Q11 b / 3): LC's GO AROUND on an IFR ARRIVAL in FINAL; one press,
  preselected receiver (who handed it in, else `missedApproachTo`, else `arrivalFrom` sender), free to change or KEEP;
  **no REJECT**; MA count; PAR keeps its own missed approach, back to AP (H137).
- **M11. PAR final**: once PAR holds the flight, no conformance alerts, only the glidepath (H164 FT-Q8, ADR 0139); PAR calls
  are records (0117); PAR values set by whoever holds PAR (H153, H156); SFA rotation of the pool (H128, 0117).
- **M12. Alerts' rules already ruled**: CA only at Positions with track control of either aircraft, MCI only at the tracked
  aircraft's (H176, 0147); CA suppress per pair (H173, 0145); MCI only for uncorrelated altitude-reporting targets, base
  altitude per Facility, per-Position inhibit in config only (H136 VQ7/8, H140 LT-MQ2 a); no CA within a formation/MARSA
  group (0118, T16); conformance: blocks (0091), `<X`/`>X` limits (0163), turn-scaled heading grace (H163), tanker block,
  no heading check on a final; airspace entry by type, approval by using agency or the Position relaying (H136 VQ4/5,
  0119, 0144), badge amber only inside an unactivated block (H155 (4), 0134), COORD mark (0136), Transit complete with no
  undo (0144). MARSA: voids before rendezvous only under TANKER_ACCEPTED (H141 U-RQ6, 0124); rendezvous is a controller
  action (0051); void notice dismissal (T14).
- **M13. Military items on ATC strips**: alert/scramble 14E, OPS writes it (H56, ADR 0070); hung ordnance advisory, never an
  inhibit (0069); HOOK/RWY chips (0068); 3G on MISSION (H55). Not in the fact list.
- **M14. Formation split/join specifics** (H89-H91, H100 Q-SJ1-5, 0099): typed callsign never defaulted, assignment needed
  airborne (also on MARSA return), any ATC Position, any IFR Strip; the split part shows no "split" field (T19).
- **M15. Consolidation behaviours**: GC not consolidated at LC, GC kept on the offer list, an NLA/transfer into an unstaffed
  Position with a hat-taker is delivered there with a warning, without one inhibited (H111, H113, ADR 0105, 0110 §5);
  combination warnings non-blocking (GCLC-1/2).
- **M16. Adoption** (C5) and **pickups** (C6, DES-V26 §4: short lifecycle, AP/CTR create only at pickup fields, overdue
  alarm, VFR→IFR in the air as a non-pickup departure, review I4).
- **M17. Face and display rulings**: no phraseology anywhere (H172); left-edge markers name themselves in a tooltip (H168);
  a click never moves a Strip, the drop follows the Strip (H167); select does not ring the track, "Show on map" in ⋯ (H129);
  COMMS/CTRL grey (U3); RMKS on every type, long remarks cut at a word with a text-box editor (U2, H139); remarks on the
  data block of the owner's flights only (0165); stereo picker shows only the name, sets no remarks (U4); P/S, OPT, HOOK off
  LC's departure face (H164 FT-Q3); 14A off AP/CTR faces (DES-RELEASE-2 §8.2); FAA block names (T8); wake entry (T7).
- **M18. Clocks and units**: every controller-read time on the injected mission clock (H11, 0079), durations on the wall
  clock (0096), plan times real UTC converted only in `plan-time.js` (0175 §2); headings stored true, shown magnetic, never a
  manual correction (H15, H69, H171); FL vs altitude by the theater's transition altitude from the SOT.
- **M19. Center en-route model** (guide §12 / ADR 0023: "structurally different… design separately"): the design should
  say it stays deferred (HANDOFF §3 "not in this rework").

---

## CUT (from the record only; the code lane will size it)

- NLA: server `computeNla` per family (`authority/strip-types/*`), `board/ops/invoke-nla.js`, the 400 ms latch, client
  `panels/efsp/efsp-nla.js` + `nla-also.js` (client rule mirrors total ~1,900 lines in `efsp-nla.js`,
  `bay/authority-mirror.js` and the 12 `*-rules.js` files), freeze goldens `table-nla.json`, `tables-nla-coordination-config.json`.
- The four forwarding obligations in `forwarding-obligations.js` (ADR 0021) and their metrics counters.
- 5A (`identity.trackDegradationFlag`, ADR 0019) and its PROPOSE note check; AIT and TRAFFIC primitives (if C10 is ruled).
- `reassignPositionStrips` / `returnConsolidatedStrips` (`board-store.js:447-495`) are ATC-dead since ADR 0110; only
  TACTICAL's handBack uses them.
- `holdsStripType`, `anyBay`, `ownerWorksEveryState`, Bay fallbacks (if Bays become filters).

---

## GOAL RISK (fixed counts, defaults, single fields, rules in UI, I/O in machines)

- **One tower field per Facility**: `runwayStatus.airportIcao` (singular), `facility-rules.js:183` `fieldAirport`,
  `app/active-runway.js:26`, field state "one record per Facility" (ADR 0061), release `airfieldOf` needs an LC, `planFields`
  default = that one field (0175 §1). The human named this as the reason for the rework (memory, 2026-12-05).
- **One release switch** in the design (C2) vs per runway end.
- **Exactly one `"*"` catch-all** per deployment (0175 §1), shipped CENTER: a count of one by rule (defensible: no plan may
  vanish), but the openAIP round should replace it.
- **One `fallbackFacility` for every theater** (ADR 0172 §5, briefing §3Q known limit); scope letters may repeat across
  Facilities.
- **`missedApproachTo` one value per LC** (DES-V26 §5): fine as a preselect if the picker stays.
- **Rules in the client**: `runway-status-rules.js` derives acknowledgers/inspection authority when the record lacks them
  (B18); `transit-rules.js` picks "decider first" for Transit complete; `label-assign-rules.js` decides who may assign from
  the label (server also checks: guess); `combination-rules.js` `hatRows`. Mirrors are parity-tested, but goal 4 wants the
  server to send the answer, not the client to recompute it.
- **I/O and ambient state in rules**: the facility "rules bag" closures (ARCH-S 2b, not done); `getFacilityConfig`
  deep-clones on every call; bare `Date.now()` outside `src/efsp` (briefing §4); release-unstaffed and hat offers read live
  staffing; plan posting reads the SOT. Machines need injected clock, staffing, topology and plan answer.
- **Singular "the" in the design text**: "the radar position's strip", "the tower", "DEP holds one switch" read as one
  each. With several release Positions (0174 §2), several towers (Konya), and cross-Facility release (CTR for a no-AP
  field) each must be a list/lookup.
- **Undo window 10 s** and **purge 120 / lead 45 min** are per-ruling constants or per facility file: fine.

---

## Stale docs (one line each)

- `docs/parallel/decisions.md`: no H-rows for the 2026-12-04 1b rulings or the 2026-12-05 state-model/strip rulings.
- `docs/parallel/decisions.md` H178 ("no cross-Facility VFR handoff") is superseded by ADR 0162 with no note.
- `docs/efsp-briefing.md` §1: integration branch `efsp-wp5-correlation`, ADRs "0001-0144", U-ROLE-POSITIONS "held", wire protocol "2": all out of date (roles redo merged, ADRs to 0175, protocol 11 on v26-p1).
- `docs/efsp-briefing.md` §1 code map and §6: `refdata/theaters.json` as the theater table (now the SOT `theaters`, ADR 0170).
- `docs/efsp-briefing.md` §4 first paragraph: "Role-based Positions are held… `DEFAULT_FACILITY_ID` is still the default" (gone, ADR 0172 §6); row 127 literal-id list partly done.
- `docs/efsp-briefing.md` l.1037 and §4 row on `a.assigned` in the conformance reason: fixed in `strip-alerts.js:65`.
- `docs/efsp-briefing.md` §4 row "`atcOnlySession()` … needs roles": roles exist now (check).
- `docs/adr/0110` status still "Proposed… Not built" although built (accepted via S-ARCH-25, H111, H113).
- `docs/glossary.md` l.22: "The departure state `HELD` … stay": HELD removed (ADR 0174).
- `docs/efsp-ui-findings.md` F-005 "no withdraw": CANCEL exists (`board/coordination.js:81`).
- `docs/parallel/live-test-2026-10-13.md` U16 answer ("VFR gets an ordinary OVERFLIGHT Strip"): superseded by ADR 0146.
- `docs/wip/DES-V26.md` §4: "void expiry does not cancel the clearance" contradicts AIM 5-2-7 (review I9).
- `docs/wip/DES-V26.md` §3.3: "one Strip per plan… a CD-made Strip wins" superseded by the adoption ruling.
- `docs/wip/DES-V26.md` §4: pickups Bay, owner tables and SetState paths are written on the old model (1b on hold).
- `docs/wip/STATE-MODEL-HANDOFF.md` §4 "decide first": decided GO 2026-12-05; its flow-profile proposal is superseded by the fact-machine design.
- `docs/wip/V26-PLAN-1B.md`: plans on the old model; on hold.
- memory `project_atc_strip_design`: says "DEP"; should say "the release Position (ADR 0174 §2), no DEP role".
- `docs/adr/0172` §5 lists `filed-plans` as a Bay view: removed by ADR 0175 (an ADR is never edited; 0175 records it).
