# Survey for plan 1b: the pickup clearance at an uncontrolled field (DES-V26 §4)

Read-only survey of worktree `sourcedcs-v26-p1` (branch v26-p1, HEAD d4313c9c). Paths are relative to the worktree
root; `S/` = `crc-sync/src/efsp/`, `C/` = `crc-desktop/app/public/js/panels/efsp/`.

Sources read: DES-V26 §3-§4, §8-§9; ADR 0175 (posting by adaptation, wire 11); ADR 0174 (releases on request); CLAUDE.md.

---

## 1. Posting

### Where piece 1 skips pickups
- `S/plan-post/plan-routing.js:23-52` `createPlanRouting({getFacilityIds, getFacilityConfig, positionsWithRole, hasRole})`
  returns `{ routeField(field) }`. `routeField` returns
  `{facilityId, role, pickup, positionId, leadMin, purgeMin} | null`. Its own field (LC present and
  `runwayStatus.airportIcao === field`) tries `[OPS, CD]`, any other field tries `PICKUP = [AP, CTR]` (`:16`), and the
  first Position of the role wins (`:45`). `"*"` itself is never a field (`:38`). It already routes pickups correctly;
  nothing has to change here except, perhaps, the order AP before CTR (already AP first).
- `S/plan-post/plan-post-rule.js:33-34` `postFor(plan, {postedIds, livePosted, handMade, handMadeDropped, routeField, wallNow, missionNow}, leaving)`:
  `if (!route || route.pickup) return null;` **the gate to remove**.
- `S/plan-post/plan-post-rule.js:67` `hasPassed`: `route && !route.pickup ? realDepartureMs(plan) : null`. Remove
  `!route.pickup` too, or pickup plans past their time are never logged.
- `S/plan-post/plan-decide.js:111-115` `reroutes(entry, plan, routeField)`: `!route.pickup` keeps a Strip in place when
  its plan moves to a pickup field. ADR 0175 §8 says "a re-route to a pickup field moves nothing". With pickups posting,
  this should become a normal cancel-and-post pair. **That amends ADR 0175 §8**, and the comments at
  `plan-decide.js:17-18,107-109` need the same change.
- `S/plan-post/plan-apply.js:20` `STATE_OF_ROLE = {OPS: 'PROPOSED', CD: 'PENDING_CLEARANCE'}`. AP and CTR are missing,
  so `post()` (`:42-66`) finds `state` undefined and logs `NO_BAY`. It picks the Bay with
  `bays.getBaysFor(positionId, facilityId).find(b => b.impliesState === state)` and its `rackIds[0]`.
  A pickup needs `{AP, CTR}` mapped to PENDING_CLEARANCE **and a Bay chosen by its pickups marker, not by impliesState**
  (see §2). The post must also mark the Strip as a pickup (see §3).

### What postPlan needs
- `S/board/plan-system.js:288-301` `postPlan({positionId, bayId, rackId, initialState, seed, planRef})` runs
  `CreateStrip` with `system: {planRef}` (`:295`), which skips `canCreateStripType` (`S/board/ops/create-strip.js:41`)
  and `creatorOwnsInitialState` (`:59`). It does still check the Bay exists (`:22`), that `initialState` is a valid
  DEPARTURE state and agrees with the Bay's `impliesState` (`:47-56`).
- **For a pickup:** `initialState: 'PENDING_CLEARANCE'`, a pickups Bay of the AP/CTR Position, and a way to stamp the
  pickup marker. Today `system` carries only `planRef`. Options: `system: {planRef, pickup: true}` with create-strip.js
  writing `strip.pickup = true` next to `planNote` (`:186`); or a plain `op.pickup` that create-strip derives itself
  from the seed's DEP field (the same rule as the hand-made case in §7). The derived form keeps one rule for both paths.
- `S/stores.js:319-322` `STRIP_SHAPE` is strict about persisted shape. A new Strip key (`pickup`) must be added there,
  as `planNote` was. Without it, a restart after the first pickup stops start-up.

### Which Bay it would pick today
None. AP's Bays are `ap-inbound` (INBOUND), `ap-sfa` (INBOUND, view sfa-freqs), `ap-departures` (HANDED_OFF),
`ap-overflight` (holdsStripType OVERFLIGHT) and `ap-coordination`. CTR's are `ctr-enroute` (INBOUND), `ctr-departures`
(HANDED_OFF), `ctr-overflight` and `ctr-ap-coordination`. **Neither has a PENDING_CLEARANCE Bay.**

### Shipped facility files (`crc-sync/config/efsp-facility-*.json`)

| File | Roles | planFields | runwayStatus | Bays |
|---|---|---|---|---|
| center | CTR | `["*"]` | none | ctr-enroute INBOUND, ctr-departures HANDED_OFF, ctr-overflight (OVERFLIGHT, vfr), ctr-ap-coordination |
| incirlik | OPS CD GC LC AP PAR | absent → `["LTAG"]` | LTAG | AP: ap-inbound, ap-sfa, ap-departures, ap-overflight, ap-coordination |
| carrier | CV_* | absent → `[]` (no LC) | none | (no AP or CTR) |
| tactical | TAC_C2 AIC GCI JTAC | absent → `[]` | none | (no AP or CTR) |

Topology: incirlik `departureHandoff {AP: 'CTR'}`, `arrivalFrom {AP: ['CTR']}`; center `arrivalFrom {CTR: ['AP']}`
and **no `departureHandoff`**.

**Consequence:** with the shipped files, **every** pickup goes to CENTER/CTR: every field but LTAG, plus `ZZZZ` and
every ship name (`CVN-72` and the like; DES-V26 §3.2 sends ship plans to the Center "until FACSFAC"). AP gets a pickup
only once an Incirlik `planFields` names a satellite field; §3.1 allows this, but no shipped file does it. Open
question: **does a ship plan become a pickup Strip at CTR, with a void time and the rest?** §3.2 implies yes. A carrier
departure is not an uncontrolled field, so the human should confirm. Recommendation: post it as a pickup and say so in
the ADR.

## 2. Bay views

### Server
- `S/bay-kinds.js:11-20`: `COORDINATION_VIEW='coordination'` and `COMPONENT_VIEWS=['final','sfa-freqs']`, plus
  `isCoordination(bay)` and `isComponentView(bay)`. A component view refuses VFR Strips
  (`S/board/placement.js:263-268`, `S/board/ops/change-flight-rules.js`, `S/board/ops/start-flight-following.js`).
- `S/facility-schema-bays.js:9` `BAY_VIEWS = [...COMPONENT_VIEWS, COORDINATION_VIEW]`, `:11` `ONE_PER_POSITION`,
  `:13` `REMOVED_VIEWS` (`filed-plans`), `:17-33` `validateBayViews`. `S/facility-schema.js:131`
  `BAY_DESCRIPTOR_KEYS = ['bayId','rackIds','impliesState','view','replacesRacks','capacity','holdsStripType','vfr']`,
  and `:505-511` checks impliesState and holdsStripType.
- Bay getters: `S/facility-bays.js:68-73` `bayForImpliedState(positionId, state, facilityId)` takes the Bay whose
  `impliesState` matches, **else the first Bay without a holdsStripType** (a fallback).
- Placement: `S/board/placement.js:394-405` `bayForNewOwner`, `:440-448` `relocateForImpliedState` (moves the Strip only
  when the new state's Bay **really** implies it), `:263-347` `validateBayImpliedTransition` (a drag is an NLA).
  `S/receipt-bay.js:22-24` `holdingBay(bays, stripType, state)` is `holdsStripType` first, then `impliesState`.

### Client
- `C/bay-kinds.js:8-15` handles coordination only.
- `C/bay-views.js:47-49`: `bayHasComponentView(bay)` is **true for any view other than `final` or coordination**, so a
  new `view:'pickups'` would mount a component. It must join that exclusion, or get a component of its own.
- `C/bay-view.js:93-110` mounts the descriptor view. `C/panel/tabs.js` draws the Position tabs.
  `C/panel/create-strip-origins.js:77-83` `_originBay` **leaves out every Bay with a `view`**, so a create origin into
  a pickups Bay needs a `bay: {view: 'pickups'}` match.
- `crc-desktop/tests/bay-descriptor-parity.test.mjs` checks the descriptor field names: a new descriptor key fails it,
  a new `view` value does not.

### What a "pickups" Bay would take: the conflict
§4 says "a new pickups Bay (a Bay view, one per Position)". A Bay with `impliesState: PENDING_CLEARANCE` alone is not
enough, because the pickup lives in this Bay through PENDING_CLEARANCE and CLEARED (and DEPARTED, until the hand-off):
- With `impliesState: PENDING_CLEARANCE`, a CLEARED pickup stays in a Bay that says PENDING_CLEARANCE, which is the
  F-102 contradiction `relocateForImpliedState` exists to stop. A drag of a CLEARED pickup back into it is refused as an
  illegal transition. Dropping a new hand-made Strip in creates it PENDING_CLEARANCE (create-strip.js:47), which is
  what we want.
- **Recommended:** `view: 'pickups'` and **no impliesState**: a Bay that holds pickup Strips whatever their pre-airborne
  state, like `holdsStripType` (ADR 0087) but keyed on the pickup marker. That needs:
  - `bay-kinds.js` `PICKUPS_VIEW` with `isPickups(bay)`. It is **not** a component view.
  - `facility-schema-bays.js` `BAY_VIEWS`, and pickups in `ONE_PER_POSITION`. Optionally a schema rule that only a
    Position of an AP or CTR role may have one.
  - plan-apply's post and the client create-origin find the Bay by its view.
  - `placement.js` `relocateForImpliedState` and `stripTypeBayFor` keep a pickup in its pickups Bay through CLEARED,
    and move it out on DEPARTED/HANDED_OFF (to `ap-departures` or `ctr-departures` by HANDED_OFF). The question is
    whether a DEPARTED pickup stays in pickups or goes to the departures Bay. AP has no DEPARTED Bay, so today it
    would stay where it is.
  - `validateBayImpliedTransition`: a pickups Bay refuses non-pickup Strips, and other implied-state Bays refuse a
    pre-DEPARTED pickup.
  - Shipped config: add `{"bayId":"ap-pickups","rackIds":["main"],"view":"pickups"}` to incirlik AP and
    `ctr-pickups` to center CTR. This touches `state/` copies (strict, but adding a Bay to a shipped file does not
    break an old `state/` copy, which simply lacks it, so plan-apply logs NO_BAY). The RUNBOOK note belongs with the
    ADR 0175 one.

## 3. Strip lifecycle

### Where it lives
- `S/authority/strip-types/departure.js:14-17` `DEPARTURE_STATES`.
- `:37-59` `DEPARTURE_STATE_OWNERS`: PENDING_CLEARANCE and CLEARED belong to `[CD]`, DEPARTED to `[LC]`, HANDED_OFF to
  `[AP, CTR, LC]`.
- `:127-204` `computeDepartureNla(strip, flightData, now, ctx)`:
  - PENDING_CLEARANCE → `{toState:'CLEARED'}`, gated by `isFlightPlanValid`.
  - CLEARED → `_handTo(ctx, GC, READY)`.
  - DEPARTED → `_handOnward(ctx, AP, 'DEPARTURE', HANDED_OFF)`.
  - The family is at `:206-226` (`transfersTo`, `groundStates`, `handoffDirection: 'DEPARTURE'`).
- `S/authority/strip-types/nla-common.js:36-89`: `_receiver`, `_handTo`, `_handOnward`. A Strip whose owner already has
  the role is kept (`ctx.ownerRole`).
- Owners checked: `S/permission.js:180-187` `canActOnState(actingPositionId, stripType, state)` →
  `authority.stateOwners(stripType, state)` (`S/authority/index.js:210-213`). It is called at:
  - `S/board/strip-ops.js:493` `nlaPrecheck`
  - `S/board/placement.js:296`
  - `S/board/ops/set-state.js:21`
  - `S/board/ops/pattern.js:74`
  - `S/board/ops/change-flight-rules.js:47` (a Bay's impliesState, no Strip)
  - `S/facility-rules.js:97` (the rules facade)
  - stateOwners is also read with no Strip by `S/authority/transfers.js:40`, `S/topology-grants.js:73` and
    create-strip.js:61.
- NLA op: `S/board/ops/invoke-nla.js:39` `_applyInvokeNla(ctx, strip, by, toPositionId, toState)`. SetState is at
  `S/board/ops/set-state.js:39-53` (`observedAirborne` bypass `:55-58`).

### How to express "short lifecycle"
- **A new strip type** (`PICKUP`) is the wrong choice. Too many places key on `'DEPARTURE'`:
  - `S/release/release-for.js:41`
  - `S/release/apply.js:75`
  - `S/forwarding-obligations.js:200,205`
  - `S/surveillance-hints.js:35-69`
  - `S/plan-post/plan-inputs.js:76`
  - `S/plan-post/plan-decide.js:32,37`
  - `S/board/plan-system.js:242`
  - `S/board/ops/set-state.js:56`
  - client `scramble.js:34`, `formation-rules.js:19`, `efsp-nla.js:22`
  - every authority-coverage, correlation-classification and surveillance-classification test, which forces each state
    of each strip type to be classified
  - `handoffDirection` / topology, block-map, traffic count
- **Recommended: a flag on the Strip, `strip.pickup: true`**, set at creation (plan post or hand-made) and never
  changed. It belongs on the Strip, not on `planRef` (a hand-made pickup has no planRef) and not on the flight data (a
  replica at CTR after the HANDOFF is no pickup). Then:
  - `computeDepartureNla`: `if (strip.pickup)` gives PENDING_CLEARANCE → CLEARED (state-only, the owner keeps it, and
    the release answer rides along, §4); CLEARED → DEPARTED (state-only, **no runway or release gate**, no tower);
    DEPARTED → `_handOnward(AP)` as today (AP: owner-kept → HANDED_OFF, then a HANDOFF to CTR by `departureHandoff`).
  - **Gap:** at CTR, `_handOnward(AP)` finds no AP receiver and the Center has no `departureHandoff`, so the result is
    `{inhibited: NO_RECEIVER}`. §4 says "a Center keeps it". This needs an explicit pickup rule. Recommendation:
    DEPARTED → HANDED_OFF, owner-kept, which lands in `ctr-departures`, then Drop. Or a rule that DEPARTED is the end
    and Drop is the next action. **Ambiguous; the plan should rule.**
  - Owners: `stateOwners` takes no Strip. Recommended: a family hook, `stateOwnersFor(strip, state)` (or
    `pickupStateOwners: {PENDING_CLEARANCE:[AP,CTR], CLEARED:[AP,CTR], DEPARTED:[AP,CTR]}`), with `canActOnState`
    gaining an optional `strip` argument. Every call site except change-flight-rules.js:47 already has the Strip.
    `authority/transfers.js` and `topology-grants.js` read the plain table, which is right for them. The DES-V26 §9
    home is `authority/strip-types/` (e.g. a `departure-pickup.js` holding the variant table and NLA, required by
    departure.js).
  - `S/plan-ref.js:22` `PLAN_OWNED_STATES = ['PROPOSED','PENDING_CLEARANCE']`: a pickup's PENDING_CLEARANCE is plan-owned
    already, so amend, cancel and purge work unchanged.
- **Client:**
  - The NLA label comes from `C/efsp-nla.js:21-32` `NLA_LABELS.DEPARTURE[state]` through `nlaButtonLabel` (`:124-143`),
    so a pickup CLEARED would read "PBCK / TO GC". It needs a pickup row (e.g. PENDING_CLEARANCE "Clear + release…",
    CLEARED "Departed").
  - The press itself is the server's `strip.nla`, stamped in `S/wire/frames.js:39-43`; the client renders whatever the
    server computes (`C/bay/nla-button.js`, `C/bay/nla-press.js:17-26`).
  - `C/efsp-nla.js:165-175` `DEPARTURE_STATE_OWNERS` is a drift-tested mirror
    (`crc-desktop/tests/client-mirror-parity.test.mjs`, `efsp-nla-client.test.mjs`), and the pickup owner table needs
    its mirror there.

## 4. Clearance and release

### Server model (ADR 0174)
- The answer lives on the flight data: `S/flight-data-store.js:1586`
  `setDepartureRelease(fdId, {departureRelease, releaseTimeUtc, voidTimeUtc, expectDelayMin, answeredBy}, {by})`.
  `DEPARTURE_RELEASE_STATES` (`:50`) is RELEASED, HOLD_FOR_RELEASE and RELEASE_TIME. `voidDeadlineUtc` is derived as
  void + 30 min (`:1612`, `VOID_DEADLINE_MINUTES`). The persisted `assigned` shape is `S/stores.js:344-347`.
- The effective release is `S/release/release-gate.js:86-108` `effectiveRelease({selfHeld, flightData, mode, request, now})`,
  first match: SELF, then ANSWER, then TIME (EDCT/CFR), then the switch (ON_REQ → RELEASE_REQUIRED, else RELEASED/AUTO).
  The takeoff gate is `takeoffRefusal` (`:121-149`), and `isReleased` is at `:111`.
- `S/release/release-for.js:40-51` `releaseFor(facilityId, strip, flightData, now, runwayView)` is used for the wire
  stamp (`strip.release`) and the gate. It covers DEPARTURE in `ON_THE_GROUND` (`:11`).
- `S/release/release-position.js:31-35` `airfieldOf(facilityId)` returns null without an LC and runwayStatus.
  - `towersOfStrip` (`:55-58`): with no LC there are no towers, so `selfHeld` is false.
- The ops are `S/release/apply.js:12` `{RequestRelease, AnswerRelease, SetReleaseMode}`:
  - `S/release/ops/answer-release.js:15-55` needs a request in the release store (`NOT_FOUND`), needs the actor to be a
    release Position, and needs `baseRev`.
  - **It refuses a void time on HOLD** (`:29`). §4 and ADR 0174 §5 read "each with an optional void time"; the code is
    right by the FAA (a hold has no void, the later release carries one). **Keep the code and fix the §4 wording.**
- How a release pairs with a tower field today: the request is opened by LC (auto on ON_REQ, `release-auto-request.js`)
  or by REQ REL. Its record carries `airportIcao` from `airfieldOf` and the release Positions from
  `releasePositionsFrom(towerPos)`, i.e. `receiverFor(AP)` else `departureHandoff`.

### Pitfalls for a pickup
- **The stamp is wrong by default.** At CENTER `airfieldOf` is null, so `modeFor` returns 'AUTO' and an unanswered
  pickup shows RELEASED/AUTO. A pickup with no answer must read "no release" (e.g. `RELEASE_REQUIRED`, source
  `PICKUP`). The pickup case must branch in `releaseFor` before `effectiveRelease`.
- **selfHeld is wrong at a Facility with an LC.** At Incirlik (if AP got a satellite field), `towersOfStrip` returns
  Incirlik's LCs. One controller on LC+AP then makes the pickup `RELEASED SELF`. Skip `selfHeld` for a pickup.
- `groundDepartureOf` (`apply.js:70-79`) would find a pickup Strip, so LC's RequestRelease could open a request on one.
  RequestRelease should refuse a pickup.

### "One action" options
- **(a) Recommended.** InvokeNla on a pickup PENDING_CLEARANCE carries `op.release: {answer: 'RELEASED'|'RELEASE_TIME'|'HOLD',
  releaseTimeUtc?, voidTimeUtc?, expectDelayMin?}`. invoke-nla.js validates it with the same rules as
  answer-release.js:27-29 (extract them into a shared `release/answer-rules.js`) and calls
  `ctx.flightDataStore.setDepartureRelease` in the same Board Mutation; the flight data change rides the board delta.
  It sets `answeredBy` to the pickup controller. There is no release-store request, since the release card's lists are
  for tower/departure pairs. The undo scope (`undo/scopes`) must restore the four `assigned.*` fields.
- **(b)** A new Board op `ReleasePickup` (board/ops/, in `OP_KINDS`, granted to AP and CTR) for the later answers on a
  CLEARED pickup: HOLD → RELEASED on the pilot's call, a new release after void (§4: "needs a new release"). (a) and (b)
  can share one validator. Putting them in the release family instead (`efsp-release-mutation`) means a different ack
  and store, and no atomicity with the state change.
- **Takeoff gate:** a pickup has no takeoff clearance to gate (CLEARED → DEPARTED is radar contact, a fact). Whether
  CLEARED → DEPARTED is inhibited while HOLD or void is **ambiguous**. Recommendation: no inhibit, a warning only. An
  aircraft that departs anyway is in the air, and the observer's `observedAirborne` bypass exists for this reason.

### Client
- `C/release/release-card.js` (133 lines) is request-bound: drafts keyed by flightDataId, the request rev, and it sends
  AnswerRelease through `release-send.js`. Its pieces (RELEASED / REL AT… / HOLD… with delay, HDG, ALT, VOID IF NOT
  OFF BY) are what the pickup press needs.
- Recommendation: a strip-bound popover `C/bay/popovers/pickup-release.js` that reuses the card's form builders (split
  them out of release-card.js) and is opened by the NLA press when the server's `strip.nla` says the press asks for a
  release. `C/bay/nla-press.js:17-21` `nlaPress(status)` currently returns `{pick}` or `{send}`; add `{askRelease}`.
- **The time check** (¶4-3-4 c2, f2) exists nowhere today: grep finds no "time check". It is new text for the prompt
  (`C/release/release-text.js` is the text home).
- `C/release/release-rules.js` and `release-section.js` (the departure's request cards) must not draw pickup Strips.

## 5. Void expiry and overdue

- Obligations are `S/forwarding-obligations.js`:
  - `computeDueObligations(strip, fd, now, ctx)` at `:38`; VOID_TIME_EXPIRED at `:92-107` (`_onTheGround &&
    isVoidExpired`), OVERDUE severity.
  - `computePendingObligations` at `:178-193`; `MET_WHEN` at `:198-202` (VOID met at DEPARTED or later).
  - `_onTheGround` at `:205`.
  - `isVoidExpired` is `departure.js:110-113` (reads `assigned.voidDeadlineUtc`).
  - The monitor ticks every 15 s and after Mutations; clients get it as `efsp-alerts` (ADR 0067).
  - Client labels: `C/control-release-rules.js:11` `OBLIGATION_LABELS`, `C/strip-edge.js:33`,
    `C/strip-indicators.js:76-79`.
- A pickup with a void time **already** gets VOID_TIME_EXPIRED at void + 30 through `setDepartureRelease`.
  - **New: "release + 30 with no void time".** No deadline is derived when `voidTimeUtc` is null. The pickup needs one:
    from `releaseAnsweredAt` (RELEASED) or `releaseTimeUtc` (REL AT). It can be derived in a pickup-specific obligation
    function or stored as a pickup `voidDeadlineUtc`. Recommendation: derive it in forwarding-obligations from the
    answer, without writing `voidDeadlineUtc`, whose meaning is "void + 30".
  - Decide whether this is a new `obligationType` (e.g. `PICKUP_OVERDUE`, citing ¶10-3-1) or VOID_TIME_EXPIRED reused.
    A new type needs `OBLIGATION_LABELS` and metrics (`S/metrics.js:728`).
  - `release-gate.js:101` marks `void` at the void time itself, so the stamp turns void then (the "needs a new release"
    cue); the obligation comes 30 min later.
- **"Field blocked"**: nothing exists today. grep finds no `fieldBlocked`, `blocked`, or AIM 5-2-7 in src or the
  client, so it is wholly new. **Ambiguous** what "shows as blocked to other IFR traffic" means. Recommended reading:
  a derived per-field status, "a pickup at field X is released and not yet DEPARTED, until its void + 30, or release +
  30". It is stamped on every other pickup Strip of the same DEP field (wire, like `release`) and shown as an amber
  mark. A clearance on one of them is a **warning, not a refusal** (AIM 5-2-7: the airspace is protected, and the
  controller decides). Where the field list lives (per Facility, from the Board) and whether the ARRIVAL Strips for that
  field also show it must be ruled.

## 6. Airborne observer

- Detection: `S/airborne.js`:
  - `instantPhase(track, missionData, cfg)` at `:43-53`: AIRBORNE when not on the ground, above `minGroundSpeedKt`,
    and above `minAglFt` inside a 5 km airfield footprint.
  - `debouncedPhase` at `:61-65`.
  - The footprint airfields are `missionData.airports[] {lat, lon, elev, icao}`. `icao` is filled from the SOT's
    `airfields` by `sim/mission-picture.js` (`crc-sync/src/grpc-client.js:590`).
- Monitor: `S/surveillance-hints.js`:
  - `EXPECTS` at `:35-50`; DEPARTURE expects ON_GROUND only from READY to LUAW.
  - `UNEXPECTING` at `:52-66` holds PROPOSED, PENDING_CLEARANCE and **CLEARED**.
  - `ADVANCE_TO` at `:69`.
  - `tick` at `:99-161`: per Strip, the phase of its **correlated** track (`correlationStore.correlatedTrackId`). When
    it contradicts, it emits the hint `AIRBORNE_ADVANCE` (the chip). It never sets a state.
  - Accepting the chip is the controller's SetState `observedAirborne` (`S/board/ops/set-state.js:39-58`), vouched for
    by `airborneEvidence` (`crc-sync/src/app.js:174`).
  - Client: `C/alerts-state.js`, `C/strip-indicators.js`; e2e `crc-desktop/e2e/l19-surveillance-hints.spec.js`.
- **Blocker: correlation.** `S/correlation-reconciler.js:52-55` `INELIGIBLE_STATES` holds PENDING_CLEARANCE and
  CLEARED, so a CLEARED pickup **never correlates**, has no track, and no hint fires.
  - Option A (smaller): a pickup in CLEARED is correlation-eligible (the pilot is on the ramp calling, so spawned) and
    EXPECTS CLEARED → ON_GROUND for pickups. The chip then fires from the existing code path, once the track correlates
    by beacon code or binding. Both lists are keyed by state, not by Strip, so both need a Strip-aware exception. The
    classification tests (`efsp-correlation-reconciler.test.mjs`, `efsp-surveillance-hints.test.mjs`) pin every state.
  - Option B (§4's wording, "a track lifting off near the field"): scan the **uncorrelated** tracks that go AIRBORNE
    within N km of a field with a live CLEARED pickup. The field position comes from
    `missionData.airports.find(a => a.icao === depField)`. The hint goes on the pickup Strip.
  - Risk for both: an uncontrolled field may have **no ICAO in the SOT airfields**, or a DEP that is a name or ZZZZ.
    Then there is no position and no prompt; this must fail silent, never guess.
  - Recommendation: A, plus the field-distance check from B as a filter (prompt only near the DEP field).

## 7. Hand-made rights

- The role table is `S/authority/positions/civil-atc.js:36-58` `CREATE_STRIP_TYPE_PERMISSIONS`:
  - OPS and CD have DEPARTURE.
  - AP has `['ARRIVAL','OVERFLIGHT']`, and so does CTR.
  - The op grant (`PERMISSIONS`, `:11-29`) already gives CreateStrip to AP and CTR.
  - It is composed in `S/authority/index.js` (createsStripTypes, `:28`) and read by `S/permission.js:168-172`
    `canCreateStripType(actingPositionId, stripType)` (role only, no seed), which create-strip.js:41 calls.
- **The new check is field-scoped**, so it cannot live in canCreateStripType alone:
  - Add DEPARTURE to AP and CTR in the role table (so `creatorsOf`, the `capabilitiesFor` snapshot and the client origins
    see it).
  - In `S/board/ops/create-strip.js`, after `:41`, refuse a DEPARTURE by AP or CTR unless the seed's
    `flightData.departureAirport` routes as a pickup to the actor's own Facility:
    `routeField(dep)` gives `{pickup: true, facilityId: facilityOf(actor)}`. `routeField` already counts the catch-all
    for the Center and refuses AP's own tower field (`pickup: false`).
  - Then set `strip.pickup = true` and start it in the pickups Bay as PENDING_CLEARANCE.
  - Expose the routing on the rules facade (`S/facility-rules.js:96`, beside canCreateStripType), e.g.
    `pickupFieldOf(actingPositionId, field)`, built from `createPlanRouting` (as `S/plan-post/plan-wiring.js:21-24`
    builds it). This keeps one rule for posting and creation.
- **Ambiguities:**
  - (a) A hand-made pickup with **no DEP typed**: refuse it (recommended; the client form must then ask for DEP), or
    allow it and judge later?
  - (b) A later SetBlock changing DEP on a pickup to a field that is no longer a pickup field: the recommendation is to
    leave it alone. The pickup marker is set at creation and the controller owns it.
  - (c) VFR → IFR: `C/panel/create-strip-origins.js:65-70` `ifrStripTypesAt` reads the origins table, so AP and CTR
    would be offered "Departure" for ChangeFlightRules (`S/board/ops/change-flight-rules.js`). Decide whether that is
    a pickup (the VFR's DEP field rule) or refused.
  - (d) `ZZZZ`/ship DEP at CTR: routes to the catch-all, so it is allowed.
- CD and OPS are unchanged. The client origin needs a row
  `{role: AP|CTR, bay: {view: 'pickups'}, stripType: undefined, initialState: 'PENDING_CLEARANCE', label: '… · Pickup'}`
  in `C/panel/create-strip-origins.js:32-58`, and `_originBay` (`:77`) must accept a view match.

## 8. Wire and tests

### Wire (ADR 0103)
- `crc-sync/src/wire-protocol.js:7` is `WIRE_PROTOCOL: 11`. The last tag is `crc-desktop-v2.5.0`, protocol 10, so 11
  is unreleased and **no bump** is needed. `npm run wire:record` re-records the fixture
  (`crc-sync/tests/fixtures/wire-surface.json`) and does not bump while the last tag shipped 10.
- Scanned surfaces this touches (`crc-sync/tools/wire-surface.js`):
  - `efspOpKinds()` `:124-128` (the `board/ops` table plus `OP_KINDS`), if a `ReleasePickup` Board op is added.
  - `storeOpKinds()` `:140-155` `'efsp-release-mutation'` = `RELEASE_OP_KINDS`, if the op goes in the release family
    instead.
  - `frameKeys()` `:80`: top-level keys of hub frames and deltas, unchanged unless a new frame (e.g. a field-status
    slice) is added.
- **Not scanned:** keys inside a Strip (`strip.pickup`, a `strip.fieldBlocked` stamp), the `release` stamp's values (a
  new `source: 'PICKUP'`), ack payloads and `nla` contents. These change the wire but not the surface, so they need
  `npm run wire:record -- --bump` only if 11 had shipped. It has not, so a note in the ADR is enough.

### Freeze goldens likely to move (`crc-sync/tests/freeze/golden/`)
- `table-create.json`: cells `CreateStrip DEPARTURE at INCIRLIK/AP`, `CENTER/CTR`.
- `tables-permission-decisions.json` and `tables-permission-data.json`: canCreateStripType AP/CTR; canActOnState, if
  the pickup owners are tabled.
- `table-nla.json`, if the NLA table enumerates a pickup variant.
- `table-mutations/InvokeNla.json`, `SetState.json`, `CreateStrip`.
- `hub-op-matrix/*`.
- `hub-walk-civil.json` and `scenarios.json` (snapshot Bays, if shipped facility files gain pickups Bays).
- `scenario-release.json`, if the release stamp changes for no-LC Facilities.

Per CLAUDE.md: `npm run freeze:update`, check the diff is small, commit it separately.

### Server tests to extend (`crc-sync/tests/`)
- Posting: `efsp-plan-routing`, `efsp-plan-decide`, `efsp-plan-poster`, `efsp-plan-system`, `efsp-plan-post-app`.
- Bays: `efsp-bay-kinds`, `efsp-facility-schema`, `efsp-receipt-bay`, `efsp-role-bay-fallback`,
  `efsp-placement-rack`.
- Lifecycle and rights: `efsp-nla`, `efsp-nla-receivers`, `efsp-permission`, `authority-coverage`,
  `authority-registry`, `efsp-cd-create-strip` (a model for the hand-made pickup), `efsp-departure-handoff`.
- Release: `efsp-release-gate`, `efsp-release-stamp`, `efsp-release-position`, `efsp-release-ops`,
  `efsp-flight-data-release`, `efsp-scenario-release`.
- Obligations and observer: `efsp-forwarding-obligations`, `efsp-surveillance-hints`,
  `efsp-correlation-reconciler`.
- Guards: `wire-protocol`, `no-position-ids` (a new `'pickups'` literal is a view word, not a role, but check its
  per-file list), `efsp-topology-grants`.
- The persisted shape: the test for `S/stores.js` `STRIP_SHAPE`.

### Client tests (`crc-desktop/tests/`)
- `efsp-bay-views`, `bay-descriptor-parity`, `efsp-cd-create-origin`, `efsp-nla-client`, `efsp-nla-button`,
  `client-mirror-parity`, `release-text`, `release-store-client`, `efsp-plan-note`, `module-graph`
  (`fixtures/module-graph-exports.json` moves with new modules).

### Playwright (`crc-desktop/e2e/`)
- `release2.spec.js` (the release card), `create-strip-plan.spec.js`, `l1-nla-clearance-chain.spec.js`,
  `l19-surveillance-hints.spec.js` (the chip), `obligation-retract.spec.js` (VOID_TIME_EXPIRED retract),
  `control-release.spec.js`. Per memory: at most 2 shards, `nice -n 19`.

### FAA paragraphs the code already cites (releases and voids)
- JO 7110.65 **para 4-3-4** generally: `release-gate.js:4`, `departure.js:12-13`.
- **4-3-4 a-c, h**: `answer-release.js:3`, `flight-data-store.js:46-48,1578-1582`.
- **4-3-4 b** (a hold voids the clearance): `departure.js:12`, `flight-data-store.js:686` ("expect N min").
- **4-3-4 d, e** (EDCT, call for release): `release-gate.js:10`, `flight-data-store.js:48`.
- **4-3-4 h** (void + 30 min, "intentions within 30 minutes"): `departure.js:109`, `forwarding-obligations.js:92-97`.
- ADR 0031: the void deadline obligation. ADR 0174 cites ¶4-3-4.

**Conflict:** DES-V26 §4 cites **¶4-3-4 c2, f, f1, f2, f note** for release times and void times. The code cites
**4-3-4 h** for the void + 30 rule and a-c for the answers. One of them follows a different edition's lettering. The
plan should check the current JO 7110.65 (BB) text once, and fix whichever is wrong in one place. ¶10-3-1 (overdue) and
AIM 5-2-7 are not cited anywhere in the code yet.

---

## Conflicts and ambiguities, in one list
1. A "pickups Bay" defined by `impliesState: PENDING_CLEARANCE` contradicts the CLEARED pickups it holds.
   Recommendation: `view: 'pickups'` without impliesState, plus placement rules (§2).
2. A CTR pickup at DEPARTED: the Center has no `departureHandoff`, so today's NLA is inhibited. "A Center keeps it" needs
   a ruling (DEPARTED → HANDED_OFF owner-kept, recommended) (§3).
3. HOLD with a void time: the code refuses it, while §4 and ADR 0174 §5 say "each with an optional void time". Keep
   the code (§4).
4. The release stamp at a no-LC Facility reads RELEASED/AUTO with no answer, and `selfHeld` at an LC Facility would
   self-release a satellite pickup. `releaseFor` needs a pickup branch (§4).
5. A CLEARED pickup is correlation-ineligible and UNEXPECTING, so no lift-off prompt is possible without a change (§6).
6. "Field blocked": nothing exists, and what or where it is shown is unspecified (§5).
7. A hand-made pickup with no DEP; VFR → IFR to DEPARTURE at AP or CTR (§7).
8. Ship plans and ZZZZ become CTR pickups through the catch-all (§1), and with the shipped files **AP never gets a
   pickup**.
9. ADR 0175 §1, §8 and its Consequences say "pickups are routed but not posted" and "a re-route to a pickup field
   moves nothing". Both must be amended (the re-route becomes a normal pair).
10. FAA paragraph letters: §4 uses 4-3-4 c2, f; the code uses 4-3-4 h (§8).
