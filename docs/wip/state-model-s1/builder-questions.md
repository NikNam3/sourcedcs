# Builder questions, ANSWERED (supervisor, 2026-12-06) — binding on every task

**Ruling: every "Recommended:" below is the binding answer**, with these notes:
- Q1: Task 1 already takes `newFlight({ …, init: { [fact]: args } })` (per-fact args, explicit). Keep that shape;
  `rules` and surface's `airborne` missing → throw naming the fact; control with no holder → `NONE`. `readRecord` part
  of Q1 stands (a missing fact whose `initial` needs args → `{ error }`).
- Q2, Q3, Q5, Q22 (placeKind `runway`) and a shared strict-args helper are added to the kit by the Task 1 amendment
  (commit after 32b8bd6c on sm-s1); lanes use them, never re-write them. Shapes in common.md are amended by Q23
  (`Request.relation`, relation Inputs carry `subjectId`, parties `placeId?`) and Q22.
- Q21 ANSWERED by the human (2026-12-06, H214): `FC X` (or `MON X`) along a route to Position X is **only the offer**;
  the controller tells the pilot "contact" after X accepts. So the frequency fact does not change at the entry: the
  entry opens the handoff request (carrying the frequency mode and `at`), and X's grant applies, as one item, control
  `agree` and frequency `send` (SENT to X; MONITOR → ON_FREQUENCY). X's UN changes nothing but the request (REFUSED).
  `FC` with no route to X (advisory, a frequency-only change, H212) and `FC` to an outside agency (row 15) apply the
  frequency at once as before. Builders: Task 7 keeps `frequency.send` as a plain transition; Task 13 row 13 and Task 14
  turn a controller's `send` along a route into the request instead of applying it (row 17 / check-in unchanged).
- Q27: Task 13 may edit `crc-sync/tests/efsp-roles.test.mjs`, `crc-desktop/app/public/js/panels/efsp/roles.js` and
  whatever parity test pins it, one line each, for `LOCAL_ASSIST`.
- Where an answer names a later task (12, 13, 14, 16), that task's builder applies it; a lane only builds the parts in
  its own task's files.

---

# STATE-MODEL-PLAN-S1: builder questions, draft (questioning agent, 2026-12-06)

Read against the plan, common.md (R1–R9), DES-STATE-MODEL, H193–H213 and `state-model-audit/faa.md`. FAA texts
re-read 2026-12-06 with plain `curl` from faa.gov `atpubs/atc_html` (7110.65 ch. 4-3, 4-5, 4-6, 5-1, 5-3, 5-4, 7-1,
7-3, 10-4). Grouped by the task that has to act first; a question that touches later tasks says so. Settled by
R1–R9 and not asked again: `emptyWorld`, the grammar router, the registries, request id order, `{ by: 'party' }`.

Token-collision scan (all first-token patterns of Tasks 2–7 and 10, anchored): **no collision** (`H`/`HO`/`HS`/`HOLD`,
`L`/`LA`/`LND`/`LUAW`, `CL`/`CLR`/`CLC`/`CLB`/`CR`/`CRZ`, `RC`/`RP`/`RX`/`RH`/`RON`/`RTE`/`RTERM`/`RST`/`ROS`/`RNS`,
`MA`/`MARSA`/`MAYDAY`/`MT`/`MON`/`MINFUEL`/`M\d{2}`, `PA`/`PAN`/`PAT`/`PART`, `#\d`, `\d{3}`, `V\d{4}`/`VA`/`VS`/`VFRC`
all distinct). Second-word overlaps are handled in Q5 and Q19. Grammar strings like `'PA'` are not Position ids
(`no-position-ids` matches a whole quoted string only), but `'LSO'`-style outside names must stay in tests.

---

## Task 1 (being built now; these touch its shapes)

**Q1 (Task 1) — How does `newFlight` give `surface` its required `airborne` and `control` its `holder`, and what does
`readRecord` do for a missing fact whose `initial` needs an argument?**
Why it bites: the plan's `newFlight({ id, callsign, aircraft, beacon, rules, planRef })` passes only `{ rules }`, but
Task 6's `surface.initial({ airborne })` is "required arg" and Task 7's `control.initial({ holder })` needs one; Task 16
scenarios set `"control": "CD", "surface": "PARKED"`. DES §5.9 says a fact missing on disk "starts in its initial
state", which throws for those two.
Recommended: `newFlight({ …, init })` hands the same `init` object (`{ rules, airborne, holder }`) to every fact's
`initial(init)`; `rules` and `airborne` missing → throw naming the fact; `holder` absent → control `NONE` (that is the
defined meaning of "nobody holds it", H213, not a default Position). `readRecord`: a missing fact whose `initial`
throws without args → `{ error: '<fact>: missing on disk, its initial needs <arg>' }`; facts added later must have an
argument-free `initial` (note it in `defineFact`'s doc comment). — DES §5.9, H211, ADR 0172 §6
Needs the human: no

**Q2 (Task 1, used by 7, 10, 12, 14) — Where does a transition get the hat and the input's source?**
Why it bites: `Ctx` has `now, nextId, lookups, world` (+ `subjectId` from Task 14), but radarId `identify` sets
`identifiedBy = hat`, control `take` sets `holder = hat`, airspaceParticipation `authorise` must know whether the hat is
the using agency (Q27), and Q14 needs world-only from-states. None of them can be written from `(fact, args, ctx)`.
Recommended: Task 14 sets `ctx.hat` (the acting hat, `null` for world/effect) and `ctx.source` beside `ctx.subjectId`;
table tests pass them in the row's `ctx`. Task 1's `fixtureCtx` defaults both to `null`/`'controller'` only if the
supervisor wants (tests may always pass them explicitly). — DES §5.6 (the hat is checked per entry)
Needs the human: no

**Q3 (Task 1) — What does `fixtureLookups` answer for the members the plan does not fix?**
Why it bites: Tasks 3, 6, 13 and 16 resolve runway tokens with `fieldsOf(hat)` (AP's approach clearance, LC's `L 05`,
GC's `HS 05`), check fixes with `isFix` (Task 3's `TARSU UA1 KEMER MANAZ`), staffing (`staffed`) and `planTarget`; the
plan leaves them open, and lanes will each invent one.
Recommended: `fieldsOf(p)` → `['LTAG']` for every Incirlik Position (OPS CD GC LC AP PAR), `[]` otherwise;
`isFix` true for a fixed set `TARSU KEMER MANAZ` plus any `over.fixes`; `staffed` true for the six; `planTarget` →
`null` (clearance issuer = control holder unless a test overrides); `inAirspace` → false; `fieldOf('LTAG/05'|'LTAG/23')`
→ `'LTAG'`, else null; `luawRules` → `{ nightIntersections: [], notVisible: [] }`. Add the lookups Q24 and Q13 need
(`runwayEnds`, `positionsWithRole`, `departureField`) to the interface now, so lanes do not edit Task 1's files.
— plan Task 1 (fixture = DES §6.4 example)
Needs the human: no

**Q4 (all fact tasks 2–10) — Three conventions every lane must share: same-state re-entry, unknown arg keys, and
refusals that read the track when `track()` is null.**
Why it bites: tables say "any → X" and "same state"; lanes will differ on whether `end` from NORMAL or `terminate`
from TERMINATED is a no-op, a new version or BAD_TRANSITION, whether `{ alt, foo }` is BAD_ARGS, and whether
SPEED_INSIDE_5NM / FREQ_CHANGE_RESTRICTED / OTP_CLASS_A / SVFR_OUTSIDE_SURFACE_AREA refuse when there is no track
(hand-made flights, tests). Task 13's effects also emit `speedRestated` (row 2), which a strict lane would refuse.
Recommended: (a) "any" includes the target state; a kind **with** args re-entering its state is a new instruction (new
version); an **argument-free** kind into the state it is already in is BAD_TRANSITION (effects guard against it, Q31).
(b) Unknown arg keys are BAD_ARGS (strict, like ADR 0095 persisted shapes); Task 2/3 add the optional boolean
`speedRestated` to `climbVia`, `descendVia` and `approach` args. (c) A track-based refusal fires only when the track
proves the condition; `track() === null` → no refusal (same rule as Task 7's "no track → trigger false": unknown never
acts). — DES §2 anti-goals (no guess), plan Task 7 `triggerMet`
Needs the human: no

**Q5 (Tasks 2, 3, 5, 7) — How is a typed `hhmm` turned into mission ms, and how are `@<alt>`, `@<hhmm>`, `@<FIX>`
told apart?**
Why it bites: EFC, `REL@hhmm`, `V hhmm`, `FC … @hhmm`, `HO … @hhmm` all need a full time; `ctx.now` is in-game Zulu
**epoch ms** (ADR 0079 "`MissionClock.now()` is in-game Zulu, in epoch milliseconds"), and the purity guard forbids
`Date`. An EFC `0010` typed at 2350 is tomorrow. `@120` vs `@1200` vs `@TARSU` must not be guessed.
Recommended: `hhmm` resolves to the instant nearest `ctx.now` within [now − 12 h, now + 12 h) (UTC), computed with
plain arithmetic (`dayStart = now − now % 86400000`), in one helper `src/flight/grammar/time.js` that **Task 1
adds now** (lanes A, B and C all need it in parallel; written three times it would diverge). `@\d{3}` = altitude in hundreds → `{ atAltFt: n*100 }`; `@\d{4}` = time; anything else = fix, `isFix` or UNKNOWN_FIX.
— ADR 0079 "Entering times"
Needs the human: no

## Task 2 (`vertical`, `speed`)

**Q6 (Task 2) — vfrClimb's cite and refusals.**
Why it bites: the plan marks it for checking and lists only OTP_NOT_IFR.
Recommended: cite **7-1-2 a** ("You may clear aircraft to maintain 'VFR conditions' if … the pilot of an aircraft on an
IFR flight plan requests a VFR climb/descent"; phraseology CLIMB/DESCEND VFR, BETWEEN/ABOVE/BELOW). Refusals:
OTP_NOT_IFR and **OTP_CLASS_A** too (7-1-1: "Do not … issue VFR or 'VFR-on-top' clearances in Class A airspace").
Keep `{ alt }` (the altitude limit) as the plan says. — 7110.65 7-1-1, 7-1-2 a (read 2026-12-06)
Needs the human: no

**Q7 (Task 2) — What does a new altitude clear: crossings, pilot's discretion, expected altitude, speed?**
Why it bites: `restrict` adds to `values.crossings`; nothing says when they go. Lanes will either keep stale
crossing restrictions on the strip or drop the expected altitude the lost-comms rule uses.
Recommended: every altitude-assigning kind (`maintain`, `block`, `cruise`, `climbVia`, `descendVia`, `otp`,
`vfrClimb`, `pd`) resets `crossings` to `[]` ("'maintain (altitude)' alone cancels previously issued altitude
restrictions … unless they are restated", 4-5-7 note); a new altitude after `pd` is the "amended altitude" that ends
PD (4-5-7, the PD note); `expectAlt` stays until replaced or cleared (91.185 via 4-3-2 e 3); **speed is untouched**
("Speed restrictions remain in effect unless the controller explicitly cancels", same note). — 7110.65 4-5-7
Needs the human: no

## Task 3 (`lateral`)

**Q8 (Task 3, 13) — Effect row 1 cancels the SID with "effect kind `route` keeping route", but `route` is any → ROUTE,
so it would undo the vector just made; and what altitude does row 1 give when CLIMB_VIA has no top altitude?**
Why it bites: `FH090` → VECTORED, then the effect's `route` puts lateral back to ROUTE. Row 1's `maintain { alt:
vertical.values.alt }` gives `alt: null` after a bare `CVIA`.
Recommended: Task 3 adds a world-writer kind `cancelSid` (same state, `sid: null`, cite 4-3-2 c 1 (a)); row 1 uses it.
4-3-2 c 1 (a): a vector off a SID "cancels the DP … IFR aircraft must be assigned an altitude": `heading` and
`runwayHeading` take an optional `alt`; row 1's maintain uses `args.alt ?? vertical.values.alt`; when both are null and
vertical is CLIMB_VIA with a SID set, the `heading` transition itself refuses BAD_ARGS, detail `assign an altitude
(4-3-2 c 1 a)`. Grammar: `FH090 [<alt>]`, `TL090 [<alt>]`, `RH [<alt>]`. — 7110.65 4-3-2 c 1 (a) (read 2026-12-06)
Needs the human: no

**Q9 (Task 3) — HOLD_NEEDS_EFC without `efc` contradicts 4-6-1.**
Why it bites: 4-6-1 c: "EFC. Do not specify this item if no delay is expected" ("CLEARED TO (fix), NO DELAY
EXPECTED"); a hold with no delay would be refused.
Recommended: `hold` args take exactly one of `efc` or `noDelay: true`; neither → HOLD_NEEDS_EFC. Grammar: `H <FIX> …
(EFC<hhmm>|NDE)` (`NDE` local). — 7110.65 4-6-1 b, c (read 2026-12-06)
Needs the human: no

## Task 4 (`rules`, `plan`, `vfrService`, `emergency`)

**Q10 (Task 4, 1) — `planRef` lives twice: on the Flight and in the plan fact's `file { planRef }`. Which one is true?**
Why it bites: adoption (H193) links a plan later; a record field has no `Change` ref type, so it cannot be versioned
or undone, and two copies drift.
Recommended: the plan fact's `values.planRef` is the truth (versioned, undoable); `Flight.planRef` is only what
`newFlight` was given and stage 2 drops or derives it. `file` from NONE sets it; adoption in piece 1b is a `file`.
— DES §2 anti-goals (one place), §5.9
Needs the human: no

## Task 5 (`clearance`)

**Q11 (Task 5) — The from-states disagree with DES: VOID PASSED, the untowered release words, and limits.**
Why it bites: DES §5.2: VOID PASSED "a new release lifts it", but `released` is only from CLEARED/HOLD_FOR_RELEASE.
`clear` with `release: 'REL'` or `'HFR'` (untowered, 4-3-4 a) lands in CLEARED, so the RELEASE_GRANTED trigger never
fires. `limit` is refused on HOLD_FOR_RELEASE and VOID_PASSED.
Recommended: `released` from CLEARED / HOLD_FOR_RELEASE / VOID_PASSED; `clear` with `release: 'REL'` or `releaseAt` →
RELEASED, with `'HFR'` → HOLD_FOR_RELEASE, else CLEARED; `limit` from any state but NONE. `voidPassed` refuses
(BAD_TRANSITION) when surface is not a ground state or `track.airborne` is true. — 7110.65 4-3-4 a, f note; DES §5.2
clearance
Needs the human: no

**Q12 (Task 5, 9, 13, 14, 16) — How does the release owner answer the release request with REL / REL@ / void time /
HOLD n, without the answer voiding its own request?**
Why it bites: answers are grant/withdraw/standBy/unable with `args`; but typing `REL V1210` is a direct `released` write
(writer `releaseOwner`), which bumps clearance and **VOIDs** the request (step 8) instead of closing it GRANTED.
`HOLD 10` (holdRelease) bumps the version too, so the request VOIDs and the owner loses the button while the release
is still pending. Walk 2 needs "AP grant `REL` with `V1210`", but the scenario's `answer` step has no args. Row 12
with switch REQUIRED and `releaseOwner(E) === null` has nobody to ask.
Recommended: (a) Task 14: a controller entry whose `(subject, fact, kind)` equals an OPEN/STANDING_BY request addressed
to the hat **is** that request's grant, args merged (one item; the request closes GRANTED). (b) `HOLD n` = a `standBy`
answer carrying `{ expectedDelay }`, which applies clearance `holdRelease` and re-bases the request's `basedOnVersion`
to the new version (the one case a request survives its fact moving; cite 2-1-18 "stand by", 4-3-4 b "expect (time)
departure delay"). (c) The clearance grammar accepts `REL [V<hhmm>]`, `REL@<hhmm> [V<hhmm>]`, `CAF [REL|REL@hhmm|HFR]
[V<hhmm>]`. (d) Scenario `answer` steps take an optional `"args"`. (e) REQUIRED with owner null: `holdForRelease`
applies, no request opens (nobody to ask); stage 2's H189 revert lifts it; a test pins it. — 4-3-4 b–d, 2-1-18, H189,
H202
Needs the human: no

**Q13 (Tasks 5, 6, 12, 13) — Which field? RELEASE_NOT_STATED, effect row 7 and the surface/pattern writer all need
a field the flight may not name.**
Why it bites: (1) `clear` checks `towered(field)` but the clearance has no field and a parked flight has
`surface.runwayEnd === null`. (2) Row 7 "landing at an untowered field". (3) Task 12's movementAreaOwner/runwayOwner
use `fieldOf(args.runwayEnd ?? surface.runwayEnd)`: `TX` on a PARKED flight has neither, so **nobody may taxi it**;
pattern kinds (`#1`, `PAT DOWNWIND`) on an inbound VFR flight likewise.
Recommended: writer field = `fieldOf(args.runwayEnd)` → `args.field` → `fieldOf(surface.runwayEnd)`; the surface and
pattern grammars put `field` in args when no runway token is typed, by Task 6's own rule (the hat's single
`fieldsOf`, two → CHOOSE, none → refusal NOT_WRITER). Clearance: new lookup `departureField(flightId) → fieldId|null`
(stage 2: the plan's departure or the field the track sits on); null → treat as untowered (require REL/HFR/release time:
4-3-4 a "must", the conservative reading). Row 7: `fieldOf(lateral.approach.runwayEnd) ?? clearance.destination`;
null → no effect. — 7110.65 4-3-4 a, 4-8-8; ADR 0172 §6
Needs the human: no

## Task 6 (`surface`, `pattern`)

**Q14 (Task 6) — A world event that skips the FAA sequence: airborne without takeoff clearance, landed without
landing clearance.**
Why it bites: DCS pilots do both. `airborne` is only from CLEARED_FOR_TAKEOFF/LANDED and `landed` only from
CLEARED_TO_LAND, so the track's event is BAD_TRANSITION and the record says PARKED while the aircraft flies.
Recommended: with `ctx.source === 'world'` (Q2), `airborne` from any ground state and `landed` from AIRBORNE too (the
record follows the world; the "departed without clearance" alert is stage 4). A controller keeps the table's from-states.
Same rule for `park` and `holdShort` world events. — DES §5.2 surface ("AIRBORNE E (track)", "LANDED E/C")
Needs the human: no

**Q15 (Task 6, 13, 16) — Nothing leaves CLEARED_TO_LAND without a landing: go-around, missed approach, a flown low
approach; and `GA` on an arrival whose pattern is NONE.**
Why it bites: the flight stays CLEARED_TO_LAND on E, so every later `LUAW E` is LUAW_CONFLICT for good. `goAround` is
"any but NONE", so walk 10's IFR arrival (pattern NONE) cannot go around.
Recommended: surface `airborne` also from CLEARED_TO_LAND (cite AIM 4-3-23; 3-10-10 for LOW_APPROACH); Task 13 adds
rows: pattern `goAround` and lateral `missed` while surface CLEARED_TO_LAND → surface `airborne`; `goAround` allowed
from NONE. While here: `taxi` also from LUAW ("taxi off the runway", 3-9-4 USAF/USN line), and `R` is BAD_ARGS on any
landing type but LA (3-10-10). — AIM 4-3-23, 7110.65 3-9-4, 3-10-10
Needs the human: no

## Task 7 (`radarId`, `frequency`, `control`, `triggerMet`)

**Q16 (Task 7, also 4) — The three cites to confirm, plus one that does not exist.**
Why it bites: R6 asks for them; a wrong cite fails review.
Recommended: radarId `identify` → **5-3-7 a, b** ("Inform an aircraft of radar contact when: initial radar
identification … is established; subsequent to loss of radar contact or terminating radar service, radar
identification is reestablished"; 5-3-1 is only the precondition for radar service). `lost` → 5-3-7 ("Inform an
aircraft when radar contact is lost"). World `regained` → `local` (automation re-correlation; 5-3-7 b wants
re-identification, which is the controller's `RC`). frequency `regained` → **10-4-4** (re-establish communications "by
all appropriate means"; the transition is ours to record it). **5-1-13 does not exist in 7110.65BB** (5-1 ends at
5-1-9): radarId and vfrService `terminate` cite **5-1-9** (a phrase, b automatic). — 7110.65 5-3-1, 5-3-7, 5-1-9,
10-4-4 (read 2026-12-06)
Needs the human: no

**Q17 (Task 7) — `triggerMet` for a route without `controlAt`, `atAltFt` without an agreement altitude, `onFinalNm`
without an approach.**
Why it bites: walk 1 (`FC GC` + grant, "moves at the accept: no controlAt") agrees with `trigger: null`, which the
`triggerMet` list does not cover. `agree`'s `altFt?` arg is filled by nobody (the grant's args come from the request).
An SFA/overhead arrival has no cleared approach, so `onFinalNm` never fires.
Recommended: `trigger === null` → true (DES §6.4 "Routes without `controlAt` move control at the accept"). `agree` sets
`altAtAgree = args.altFt ?? track(subject)?.altFt ?? null`; with `altAtAgree` null, `atAltFt` is met only within 300 ft.
`onFinalNm` runway end = `lateral.approach.runwayEnd ?? surface.runwayEnd`; neither → false. — DES §6.4, H199, 2-1-15
Needs the human: no

**Q18 (Task 7, 13, 16) — Route choice: who picks among several routes, how `when` is given, and what `offer`/`HO` does
with no route or an outside agency.**
Why it bites: Incirlik has two LC→AP routes (outbound AIRBORNE+release, inbound `when: GO_AROUND`) and two AP→LC
(CHECK_IN, `when: SFA`). Row 13 says "pick by `when` given in args", but no grammar produces `when`; a plain `FC AP`
from LC is then CHOOSE, breaking walk 1, or first-match. `HO CTR` has no stage-1 route; `HO LSO` (walk 7) fails
`isPosition` → UNKNOWN_POSITION before row 15 ever sees it. An SFA route's frequency `stays`, so its entry is `HO`, not
`FC`.
Recommended: one pure helper `src/flight/route-pick.js` (Task 7 writes it; control `offer` and effect rows 13–15 use
it): candidates = `routes(holder)` to that Position/agency; `args.when` given → those with that `when`; else, when the
flight's facts imply one (`GO_AROUND` ⇔ pattern GO_AROUND; a code table, DES §6.4 "new ones are code") → those; else
those with no `when`; 0 → `offer` refuses NO_ROUTE (FC: frequency only, H212); >1 → CHOOSE with candidates. `FC`/`HO`
take an optional trailing `SFA` or `GA` word → `when`. The Position word passes when `isPosition(w)` **or** a route
from the hat has `outside === w` (→ `{ outside: w }`); else UNKNOWN_POSITION. — DES §6.4, H205, H212, H213
Needs the human: no

**Q19 (Task 7, 12, 13) — After the receiver accepts, the holder must still send the frequency: is that "a change needing
the receiver's approval"? And which entries does RECEIVER_APPROVAL_NEEDED cover?**
Why it bites: `HO AP` → AP accepts → TRANSFER_AGREED; LC then types `FC AP` (writer ctl) and gets
RECEIVER_APPROVAL_NEEDED by AP, and row 13 opens a second handoff request. 5-4-5 ("Prior to transferring communications", item 5): "To the extent possible, transfer
communications when the handoff has been accepted." 5-4-5 b limits the approval rule to "flight path, altitude, speed,
or data block information"; 5-4-7 a 2 adds the same after an **approved point-out**, which Task 12 does not check. Row
17 also only confirms the frequency in TRANSFER_AGREED: on a route without `controlAt` control moves at accept, and
`frequency` stays SENT to GC for good.
Recommended: Task 12 applies RECEIVER_APPROVAL_NEEDED only to `vertical`, `lateral`, `speed` and `clearance` kinds by
the holder (5-4-5 b), during TRANSFER_AGREED **and** while an APPROVED pointOut names a receiver (`attest` must name
that receiver; 5-4-7 a 2); `FC`/`MON` to the agreed receiver needs no approval and opens no new request (rows 13/14 skip
when control is already TRANSFER_AGREED to that Position). Row 17's condition becomes "a controller entry by
`frequency.values.position` while frequency is SENT", whatever the control state. — 7110.65 5-4-5 b and its "prior to transferring
communications" item 5, 5-4-7 a 2 (read 2026-12-06), H205
Needs the human: no

**Q20 (Task 13) — Row 16 hands radar identification over at `move`; 5-4-5 says at acceptance.**
Why it bites: 5-4-5 (the subparagraph after "advise … if radar monitoring is required"): "Consider the target being transferred as identified on the receiving controller's display when
the receiving controller … accepts the automated handoff." With AIRBORNE/onFinalNm triggers the gap is minutes.
Recommended: row 16 fires on control `agree` to a Position (receiving.position), not on `move`; cite 5-4-5 (target identified at acceptance).
— 7110.65 5-4-5
Needs the human: no

**Q21 (Task 9, 13) — The receiver answers UN to an offer made by `FC X`: the frequency fact already says SENT to X.**
Why it bites: H205 makes `FC GC` both "contact ground" and the offer, so the pilot may already be switching when the
receiver refuses; the plan's `unable` only closes the request, leaving frequency SENT to a Position that refused the
flight and control with the sender. Whether the system should roll the frequency back, keep it, or hold the "contact"
until the accept is a behaviour choice the FAA text does not make (5-4-5 says transfer comms "when the handoff has been accepted", which
H205 deliberately compressed).
Recommended: keep it simple and honest: `unable` leaves frequency SENT as typed (the pilot was told); the strip shows
the refusal (stage 2), and the sender recovers with `FC <self>` or another `FC`. No automatic roll-back (it would
claim the pilot did something the system cannot see). — H205, 5-4-5, 2-1-18
Needs the human: yes (what `FC X` + UN means for the frequency, and whether the "contact" is said before the accept)

## Task 8 (place facts)

**Q22 (Task 8, 1, 12) — `runwayStatus` on a `field` place holds one status per field, but status belongs to a physical
runway; the cite is wrong; and who writes a place fact?**
Why it bites: today's `runway-status.js`: "one record per PHYSICAL runway … Status belongs to the pavement — runway
works close it in both directions"; a field with two runways cannot carry two `runwayStatus` facts. The plan's "ADR
0119" is the airspace-entry ADR. Task 12's evaluators read `surface`/`args.runwayEnd`, which a place does not have, and
SUA activation follows the SOT booking schedule (DES §6.4b), not only a person.
Recommended: add `placeKind: 'runway'` (one physical runway, `values.ends: ['LTAG/05','LTAG/23']`) and put
`runwayStatus` there; initial OPEN; kind `set { status }` checked against today's `LEGAL_TRANSITIONS` (BAD_TRANSITION
otherwise); cites `local (ADR 0061, ADR 0068; EFSP guide §9.7 rules 1–2)`. Task 12 place evaluators: `runwayOwner` →
`runwayOwner(fieldOf(values.ends[0]))`, `releaseOwner` → `releaseOwner(place.id)`, `usingAgency` →
`place.values.usingAgency`. suaStatus `pend`/`activate`/`deactivate` writers `[usingAgency, world]` (the booking is the
schedule); `release { to }` BAD_ARGS unless `to === values.controllingAgency` (73.15). — DES §5.10, §6.4b, 14 CFR 73.15,
H208
Needs the human: no

## Tasks 9 and 10 (requests, relations)

**Q23 (Task 9, 10, 12, 14) — The shapes cannot carry a relation request or a relation's subject.**
Why it bites: point-out PROPOSED and airspace participation REQUESTED are "a request to the receiver", but `Request`
has only `fact`, and its grant builds a fact Input. The relation `Input` has no `subjectId`, so step 2 (SUBJECT_ENDED)
and the grammar's "this strip's flight" are lost. No kind creates a relation. An airspace party is a place, but parties
hold only `flightId`/`positionId`.
Recommended: `Request` gains optional `relation: { kind, id }` (instead of `fact`); `answerRequest` then builds a
relation Input and `voidIfMoved` reads `relation.version`. Relation Inputs carry `subjectId` (the strip's flight = the
first flight party; Task 14 checks every flight party for ENDED). Creation kinds, each giving `initial`: pointOut
`propose { to }` (writer ctl, opens the request to `to`), marsa `record`, formation `join`, visualSep `apply`, follow
`issue`, airspaceParticipation `request { area }` (writer ctl, opens the request to the area's using agency); no
`relationId` → create. Parties gain `placeId?` (`{ role: 'area', placeId }`). — DES §5.4, §5.5, H203, H208, H212
Needs the human: no

**Q24 (Task 10, 13) — Callsign and area words in the relation grammar, and what a split rebuilds.**
Why it bites: `MARSA <CALLSIGN>`, `FORM <CALLSIGN…>`, `FLW <CALLSIGN>`, `PART <AREA>`, `IN <AREA>` (Task 3) need a
flight or place id; there is no lookup and no refusal code for an unknown callsign. Row 20 creates "the leaving
element's record from the lead's facts", but the members' own callsign/aircraft/beacon/bindings were on records ended
at the join.
Recommended: resolve a callsign over ACTIVE flights in `ctx.world` (exact, upper case): none → UNKNOWN_SUBJECT with
`detail: <callsign>`; several → CHOOSE with their ids. An area word over places with `placeKind: 'airspace'`: none →
UNKNOWN_SUBJECT. The flight typed on is the lead. `join` stores each member's `{ flightId, callsign, aircraft, beacon,
bindings }` in the relation's values; `split { members }` with a subset keeps JOINED (members minus the leavers, new
version), all members → SPLIT; row 20 makes a new record (`ctx.nextId('f')`) per leaving element from the stored
identity and the lead's facts at version 0, control with the lead's holder. — DES §11 formation storage, 2-1-13, H207
Needs the human: no

**Q25 (Task 10, 12) — Who may authorise airspace participation: the plan's "ctl with `by: PILOT_REPORTED`" is
narrower than DES and 9-3-1, and a writer rule cannot read args.**
Why it bites: DES §6.4b: with nobody staffing the using agency, the control holder records "pilot reported" **or
"using agency by phone"**; 9-3-1 lists pilot-informed, using-agency-informed and released-to-controlling-agency. A
`WriterRule` has no condition on args.
Recommended: writers `[usingAgency, ctl]`; the `authorise` transition (with `ctx.hat`, Q2) refuses NOT_WRITER when the
hat is not the using agency and `args.by` is not `PILOT_REPORTED` or `USING_AGENCY` (by phone), or `JOINT_USE` without
`area.values.jointUse` or `suaStatus.releasedTo === area.values.controllingAgency`. — 7110.65 9-3-1, 14 CFR 73.15,
H208, DES §6.4b
Needs the human: no

## Task 12 (authority)

**Q26 (Task 12) — Does OFFERED_ACCEPT_FIRST block the offered Position's answers to other requests?**
Why it bites: release REQUIRED: LC's `FC AP` opens the handoff to AP and HS opened the release request to AP; read
literally ("the input is not an answer to **it**"), AP's grant of the release is refused until it accepts the handoff.
Recommended: step 2 applies to fact and relation inputs only; every answer input is exempt. — H205 (the rule is about
entries on an offered strip), DES §5.4
Needs the human: no

## Task 13 (effects, runway checks, sun)

**Q27 (Task 13) — Adding `LOCAL_ASSIST` to `roles.js` breaks two tests outside the allowed files, and "staffed" needs
Positions by role; "the same runway" needs both ends.**
Why it bites: `crc-sync/tests/efsp-roles.test.mjs` pins `ROLE_NAMES` (`EXPECTED`), and
`crc-desktop/tests/facility-topology-parity.test.mjs` pins the client mirror `app/public/js/panels/efsp/roles.js`
equal to the server's; both fail. SECOND_LUAW needs "a Position with role LOCAL_ASSIST is staffed", but `Lookups`
has `staffed(id)` and no way to list Positions by role. 3-9-4 / 3-10-5 say "the same runway": LUAW on 05 while a flight
is cleared to land on 23 is the same pavement, and `checkRunway` compares only end E.
Recommended: allow Task 13 to edit those two tests' expectations and the client mirror (one line each). Add
`positionsWithRole(role) → string[]` (filter by `fieldsOf(p).includes(field)`) and `runwayEnds(end) → string[]` (both
ends of its pavement; fixture `LTAG/05` ↔ `LTAG/23`) to `Lookups`; every check runs over all ends of E's runway.
— 7110.65 3-9-4, 3-10-5, 7210.3 10-3-8; ADR 0172 (positionsWithRole)
Needs the human: no

**Q28 (Task 13, 14) — A derived effect input that refuses: drop it, or refuse the whole entry? And one missing
5-1-9 row.**
Why it bites: rows 2, 3 and 16 guard ("when ASSIGNED", "when ACTIVE/AWAITING_CANCEL", "when IDENTIFIED"), others do not (row 4's vfrService
`terminate` from NONE is a no-op, BAD_TRANSITION by Q4); one lane drops refusals silently, another fails a landing.
Recommended: each row emits only when the target transition is legal from the current state (`when` guard in
`rows.js`); if a derived input still refuses, the engine refuses the whole entry with `detail: 'effect <row #>:
<code>'` (a bug signal, never silent). Add the row 5-1-9 b 1: rules `vfr` reason `cancel` → radarId `terminate` unless
vfrService is CLASS_B or CLASS_C. — 7110.65 5-1-9 b (read 2026-12-06), DES §5.3
Needs the human: no

## Tasks 14 and 16 (engine, scenarios)

**Q29 (Task 14, 16) — Triggers and clock events with no entry: who moves control at `onFinalNm`, `atTime`,
`IN_AIRSPACE`, and who passes the void time?**
Why it bites: step 7 runs only inside `apply`; walk 4 (3 NM final), walk 7 (0.7 NM) and walk 2 ("clock past void")
change only the track or the clock, so nothing calls `triggerMet` and control never moves.
Recommended: Task 14 exports `recheck(world, subjectIds, ctx) → { world, item } | null`: steps 7–9 alone, one item
with `source: 'world'`, `cause: { kind: 'trigger' }`. `runScenario` calls it for every flight after a `track` update
or a step whose `at` moves the clock; stage 2's 1 Hz clock calls the same. `voidPassed` is an explicit world event step
in walk 2 (stage 2's clock emits it). — DES §5.2 control (triggers re-checked on every change), H199
Needs the human: no

**Q30 (Task 16) — The scenario format cannot express what four walks need.**
Why it bites: walk 2 needs switch REQUIRED, walk 5 night and no LOCAL_ASSIST, walk 7 an extra `outside: 'LSO'` route,
walk 6 a stale `basedOnVersion` (`enter` always uses the current one); JSON cannot hold `Lookups` functions. Walk 8:
"LC's later entry on `vertical`" is NOT_WRITER while AP holds control.
Recommended: a top-level `"fixture"` object of data overrides (`releaseSwitch: { "LTAG/05": "REQUIRED" }`,
`daylight: "NIGHT"`, `staffed: { "<id>": false }`, `extraRoutes: [...]`, `fixes: [...]`, `towered: {…}`); a step may
carry `"basedOnVersion": n`; `"date": "YYYY-MM-DD"` sets the day (`now`/`at` are Zulu on it; default 1970-01-01 is
fine since daylight is faked). Walk 8 hands control AP → LC (`FC LC`, grant, `CI`) before LC's `120`. — H211 (one
format for tests, freeze, soak)
Needs the human: no

## Task 15 (router)

**Q31 (Task 15) — DES §5.4's `UN` (refuse) is in no grammar.**
Why it bites: the uniqueness table will not list it, and stage 3's command line needs it.
Recommended: the router reads `^UN$` as `{ answer: 'unable', requestId: oldestFor(world, subjectId, hat).id }` (none →
REQUEST_CLOSED); `SB` (stand by, local) the same with `standBy`. Space (grant) stays the client's key. Include both in
the uniqueness table. — DES §5.4, 2-1-18
Needs the human: no
