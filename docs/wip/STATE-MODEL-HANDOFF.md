# Handoff: the EFSP state model, before piece 1b (2026-12-04)

For a new session. It holds where v2.6.0 stands, why 1b stopped, what the EFSP's Strip state is built on, and a
proposal for a rework, with the reasons, the risks, and the test that decides whether the rework is worth doing at
all. Read this, then the two surveys it points at, before talking to the human.

Worktree `../sourcedcs-v26-p1`, branch `v26-p1`, nothing merged or pushed. Never merge or push without the human
(a push to `main` deploys).

## 1. Where things stand

**Piece 1 (filed plans post themselves, DES-V26 §3): built, reviewed, not merged.**
- Commits `771b9abe..d4313c9c` on `v26-p1` (35 commits), plus docs commits after it.
- What it does: SOT `amend`; web AMEND button; random beacon codes (never a US special code; typed code refused when
  held; NEW CODE by clearing Block 5 on IFR); `planFields` routing, the Center `"*"`; the poster (`crc-sync/src/efsp/plan-post/`)
  posts tower-field plans at OPS, else CD, 45 min before P-time; amend, PLAN CHANGED / CANCELLED (acknowledged by a
  Block edit), re-route pairs, purge, reshift, mission reset; the OPS card queue removed. ADR 0175.
- Every task review clean, then a whole-branch review: 6 Important fixed and re-reviewed. Full suites on `d700c2f4`
  (before the final fix wave): crc-sync 3610/0, crc-desktop 2086/0, sot 255/0, sourcedcs-web 168/0. Freeze 59/59 after
  the fix wave. **Not yet run:** the full suites again on `d4313c9c`, Playwright, `soak:selfcheck`.
- Wire protocol is 11 on the branch (the last release, crc-desktop-v2.5.0, shipped 10). Do not bump again.
- Prod `state/` checked read-only 2026-12-03: no facility copies, no Strip in the removed `ops-filed` Bay.
- With piece 1 alone **only plans from a Facility's own tower field post** (LTAG); every other field, ship plans and
  `ZZZZ` route as pickups and post nothing.

**Piece 1b (pickups, DES-V26 §4): planned, reviewed, on hold.**
- Plan `docs/wip/V26-PLAN-1B.md` (Tasks 1-6), code survey `docs/wip/V26-1B-SURVEY.md`, plan review with an FAA walk
  `docs/wip/V26-PLAN-1B-REVIEW.md` (2 Critical, 12 Important, not addressed: the plan stopped on purpose).
- The human stopped it because the pickup needs special cases everywhere and the system "feels off as a whole"
  (section 2). **The human ruled: v2.6.0 waits for 1b; no rush; a new session works on the rework first.**

**Human rulings for 1b that stand whatever the model (2026-12-04):**
- A Center keeps its departed pickup (it gave the clearance); it must not read "handed off" when nobody received it.
- "Field blocked" (AIM 5-2-7) is deferred to piece 3; 1b keeps only the overdue alarm.
- Z plans (VFR first, then IFR) do not post. A Strip made by hand or converted VFR → IFR **adopts** the callsign's
  filed I/Y/Z plan: linked, its empty fields filled from the plan, nothing typed overwritten, later amends shown. This
  replaces piece 1's "a hand-made Strip uses up the plan" rule (still in the code, `plan-post-rule.js` `consumedByHand`).
  The plan review's C1 applies: adoption by callsign alone takes the wrong sortie's plan; scope it by Facility, field
  and time.
- A plan deleted on the web while its Strip is PROPOSED/PENDING_CLEARANCE is cancelled even mid-edit (accepted).
- No DEP role: departure control is a function of the approach control facility (RAPCON); AP covers it.
- Process: small jobs get one review in the middle and one at the end, few test runs (memory
  `feedback_small_jobs_two_reviews`).

**Every ruling the controller made during piece 1** is in `docs/wip/V26-P1-LEDGER.md` (a copy of the git-ignored
ledger), each with what it costs if wrong. The five the human never saw explicitly: only shared codes (xx00, 1200,
1202, 1255, 1277, 4000) may be typed twice; NewCode refused on VFR Strips; a re-route is a cancel+post pair marked
`PLAN_REROUTED`; posted = every planRef'd Strip of the current mission session except rerouted; no-DOF plans take the
next occurrence of `depTime` from filing − 30 min.

**Open small items (not blocking):** listed at the end of the ledger copy ("minor (deferred)" lines), e.g. the PLAN
CHANGED hover text, the web past-time warning wording, the late-amend re-dating.

## 2. The diagnosis

Facts are from `docs/wip/STATE-MODEL-SURVEY.md` (file:line for all of it). The judgement is mine and marked.

### What a Strip's `state` carries today

One list of states per strip type (DEPARTURE: PROPOSED → PENDING_CLEARANCE → CLEARED → READY → TAXI → RUNWAY_QUEUE →
LUAW → DEPARTED → HANDED_OFF) carries four things at once:

1. **The flight's progress** (cleared, taxiing, airborne, landed, done).
2. **Who may act on it**: `DEPARTURE_STATE_OWNERS` and its siblings map each state to roles. `ownerPositionId` is the
   holder and the first gate; the state → role table is a second gate (`canActOnState`, `permission.js:180-187`, 6 call
   sites). It also names the **receiving** role of every next action (`transfersTo`, and again inside each
   `computeNla`).
3. **Where it is shown**: a Bay's `impliesState` sets the state on a drop and pulls the Strip on a state change
   (`placement.js`, `create-strip.js:47-55`); fallbacks pick "the first Bay implying nothing" when none fits.
4. **Which rules apply**: release (`airfieldOf` needs an LC), correlation eligibility, surveillance hints, obligations,
   runway gating, scramble, traffic count, all keyed by state, each with its own list.

Survey numbers: "on the ground / airborne" is answered by **11 separate lists** in crc-sync (2 read a family table,
3 depend on the order of `DEPARTURE_STATES`); "done" is a literal `'DROPPED'` at **83 server and 48 client sites**;
the strip type is a fifth carrier of phase (**11 in-place type conversions**: ConvertToArrival, patterns, PAR,
carrier, divert, ChangeFlightRules).

### Why it was built this way (and it was not careless)

- The EFSP guide's founding rule: "Bay membership expresses operational state" (§2), each state "normally owned by" a
  role (§3.4), every next action reachable by a drag (§3.5 rule 4), "where more than one action is plausible, the
  Strip has too many states" (§3.5 rule 1). It follows the prototype strip bays (Lincoln Lab, WJHTC, Raytheon).
- ADR 0010 added the per-state owner gate because OPS could otherwise walk a Strip through CD's, GC's and LC's work.
- ADR 0126 chose a state over a flag for pattern work: "one mechanism, not a second".
- For one towered field (Incirlik) this is coherent and works well: ownership prevents conflicts, drags are next
  actions, the Bays read like the tower's flow.

### Where it breaks

Every case outside "one towered field, its ground and tower flow" needed its own patch (survey §5):
- **Center** has no lifecycle of its own. It borrows ARRIVAL INBOUND (`ctr-enroute`), DEPARTURE HANDED_OFF
  (`ctr-departures`, a "Drop-only terminus" added so CTR could hold it at all, ADR 0022), OVERFLIGHT and VFR. The guide
  itself deferred it: "En-route (flight, fix) strip posting — structurally different data model… do not retrofit;
  design separately" (quoted in ADR 0023).
- **Overflights** (ADR 0087): the first Bay that stopped implying a state (`holdsStripType`), because INBOUND and
  HANDED_OFF are shared names and a Bay implying a bare name filed overflights under arrivals.
- **VFR** (ADR 0146): a strip type of its own with every axis switched off (`ownerWorksEveryState`, `anyBay`).
- **Carrier** (ADRs 0064, 0156, 0157): own strip types; state names had to become globally unique because
  `impliesState` and `INELIGIBLE_STATES` are role-blind string sets.
- **Releases** (ADR 0174): HELD removed; the release became an attribute, not a state.
- **Consolidation**: Strips moved to a Position whose role may not advance them; the code says so
  (`board-store.js:476-478`, "PENDING_CLEARANCE is not GC's to advance").
- **States with no Bay** (LUAW, OFF_STATION, RTB, KILO, COMMENCED, DIRTY, BULLSEYE): the Strip stays in a Bay that
  implies another state, by design, with a warning.
- **Pickups (1b)**: the Center or AP does CD's step, there are no ground steps, the release has no tower, the Center
  keeps the departure. The plan needed a flag, a second owner table, a release branch, Bay-fallback exceptions and a
  correlation exception; its review found the Bay fallbacks and a state-based SetState refusal fighting it anyway.

**[judgement] The structural mistake is narrow.** Not the state lists themselves: as a record of a flight's
procedural progress they are sound and FAA-shaped. The mistake is that the same list also answers *who does the next
step* and *which Bay shows it*. Both of those really depend on **the Facility and the field the flight is at**, not on
the state alone: CD clears at a towered field, the Center clears at an uncontrolled one; a Center shows an airborne
departure among its en-route traffic, a tower shows it as "departed". The FAA keeps these apart: duties belong to
positions by facility adaptation (JO 7210.3), each facility posts its own strips in its own bay layout, and the
progress is marked on the strip (JO 7110.65 ch. 2 §3). ADR 0101 already found the same split one level up: "radar
identification, communications and control" are separate in the FAA and fused in the EFSP. No FAA text ties a strip
state to one position's work; the "normally owned by" column is the guide's own (survey §7.2).

## 3. Proposal

Keep the state names and the lifecycles. Change who answers the other three questions. Four stages, each worth
having on its own, each able to stop the rework if it does not pay.

### Stage 0: one answer to "where is this flight" (hygiene, no behaviour change)
- Each strip-type family declares its phases once: `phaseOf(strip) -> 'PRE_DEPARTURE' | 'GROUND' | 'AIRBORNE' |
  'LANDED' | 'DONE'` (names to be settled) and `isLive(strip)`, server and client (one shared table, parity-tested).
- Replace the 11 ground/airborne lists and the 131 `'DROPPED'` literals with them.
- **Check:** every freeze golden identical (state values do not change, nothing new enters `PROJECTION`); the suites
  green. Mechanical, many files, low risk.
- Worth it even if nothing else follows: it removes the order-dependence and the drift between lists.

### Stage 1: Bays select, they do not dictate
- A Bay declares what it **holds**: a filter on strip type, phase, flight rules, and (stage 2) the flow profile, e.g.
  `ctr-enroute` holds "IFR, airborne, any strip type". `impliesState` keeps one meaning: "dropping here performs this
  next step", allowed only where it is the next step (today's drag rule).
- Placement picks the owner's first Bay whose filter matches; no "first Bay implying nothing" fallbacks. A Strip that
  matches no Bay of its owner is a start-up error in the facility check (adaptation must cover what its Positions can
  hold), never a silent fallback.
- `holdsStripType`, `anyBay`, `vfr: true` and the pickups-view idea become filters.
- **Check:** Incirlik and Center layouts unchanged in behaviour; goldens identical except the snapshot's Bay
  descriptors (one re-record, reviewed); facility files migrated in the same commit (strict `state/`: a copy with the
  old keys stops start-up with a reason; check prod first).

### Stage 2: duties come from adaptation, not from the state table
- A **flow profile** per flight at a Facility says which steps exist and which role performs each: `TOWERED`
  (today's tables, unchanged), `PICKUP` (clearance + release by AP/CTR, no ground steps, departed by the clearing
  Position), later others (en-route, carrier stays as it is). The profile is derived from the flight's field and the
  Facility's adaptation (`routeField`: own tower field → TOWERED, other received field → PICKUP), stored on the Strip
  at creation.
- `canActOnState` becomes `mayPerform(position, strip, step)`: the acting Position holds the duty for that step in the
  Strip's profile, **counting the hats it holds** (fixes the consolidation gap). The receiving role of a next action
  comes from the same table, once (today it is named twice).
- **Check (the gate for this stage):** a property test that, for every (strip type, state, role) of today's tables,
  `TOWERED`'s answer equals today's `canActOnState` and `transfersTo`. Goldens identical for Incirlik. If the test
  cannot be made to pass without per-case code, stop here.

### Stage 3: 1b on the new model
- A pickup is profile `PICKUP` (no flag, no second owner table); its Bay is a filter; the Center keeps its departed
  pickup because CTR holds the "departed → kept" duty and `ctr-enroute`'s filter shows it. The release branch,
  overdue alarm, lift-off prompt and adoption stay as planned, with the review's findings folded in. Expect 1b to
  shrink to about half its plan.

### Not in this rework
- A real en-route model for the Center (strips per fix, the guide's "structurally different data model"). Stage 1-2
  make the Center honest within today's model; a per-fix model belongs with the openAIP round (Center areas per FIR).
- The carrier and VFR keep their own strip types; stage 0-1 cover them, stage 2 does not need to.
- Renaming states.

### Cost, honestly
- Stage 0: wide but mechanical (78 server and 45 client files name states; most sites are DROPPED checks).
- Stage 1: placement, facility schema, 4 shipped facility files + the Konya fixture, the client Bay code, Playwright
  specs that drag. Medium.
- Stage 2: the permission core and the NLA tables, server and client mirror. Medium to large, and the riskiest: it is
  the safety that stops a Position doing another's work. The equivalence test is what makes it safe.
- Stage 3: smaller than 1b today.
- Keeping state values unchanged is the main cost lever: freeze goldens, the persisted Board and the wire stay as they
  are, so the goldens prove "nothing changed" for every stage that should change nothing.

## 4. Is it worth doing? Decide this first, with the human

The rework only makes sense if more Facility kinds and flows are coming that the towered-field model cannot hold. Walk
these on paper with the proposed model **before any code**, against the FAA text, and count the special cases each
needs under today's model and under the proposal:

1. A pickup at an uncontrolled field (Center, and AP at a satellite field).
2. A Center departure handed over from Incirlik, and a Center pickup after departure.
3. A VFR aircraft picking up IFR in the air (JO 7110.65 ¶4-2-8), with and without a filed Z plan.
4. Consolidation: one controller on CD+GC+LC, and the hat moving.
5. A second towered field (Konya) and a towered field with no OPS.
6. Dynamic air traffic (memory `project_dynamic_air_traffic`: AI near the field, synthetic off-map).
7. The go-around hand-back (DES-V26 §5), which lands an LC Strip at AP or the Center.

**Questions for the human** (ask in plain text, lettered, with a recommendation; never the dialog):
- How often will the squadron actually fly from uncontrolled fields or ships into the Center, and how many more
  Facility kinds are planned before v4 (Konya, openAIP Centers, dynamic traffic)? If pickups stay rare and the
  roadmap stays towered, the patch path (1b as planned, review findings fixed) is cheaper and the rework is not worth it.
- Is stage 0 wanted on its own (cheap hygiene) even if the rest is not?
- Should piece 1 ship first (tower fields only) while the rework runs? The human chose "v2.6.0 waits for 1b"; the
  rework makes that wait longer, so re-ask.

**Stop rule:** if the paper walk shows the flow profiles need per-case code for more than one of the seven cases,
or stage 2's equivalence test cannot hold, the proposal does not pay: fix 1b on today's model instead.

## 5. How to work

- Brainstorm with the human first (superpowers:brainstorming), then a design doc `docs/wip/DES-STATE-MODEL.md`, a
  builder check and an FAA walk, then one plan per stage. Mockups, not ASCII, for anything visible.
- Every subagent on Opus 5.5, at most 4 at once, file-disjoint lanes; implementers run only the touched test files with
  `nice -n 19`; one review mid-plan and one at the end for small plans; the supervisor runs full suites, freeze,
  `soak:selfcheck` and Playwright (2 shards) once before a release.
- Stay on branch `v26-p1` (or branch from it) so piece 1 is the base; never merge or push without the human.
- Prod is read-only (`ssh sdcs-prod`, `/opt/sourcedcs`); never print or edit `.env`.
- Argue back with the FAA text when a ruling looks wrong (memory `feedback_argue_against_me`).
