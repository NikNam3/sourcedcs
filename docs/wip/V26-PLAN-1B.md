# V26 piece 1b: pickups at uncontrolled fields, Z plans, plan adoption — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a filed plan from a field without a tower posts as a **pickup** DEPARTURE at the Facility's AP, else CTR (the
Center catch-all included), with a short lifecycle and the clearance and release given in one action; Z plans stop
posting; a hand-made or VFR→IFR Strip adopts the callsign's filed plan.

**Architecture:** no new strip type: a pickup is a DEPARTURE with `strip.pickup: true`, set at creation and never
changed. Its owners and next actions live in a new `authority/strip-types/departure-pickup.js`, read through a
Strip-aware owner lookup. A Bay view `pickups` holds pickups before DEPARTED. The release answer rides on InvokeNla (the
clearance) and on a new Board op `ReleasePickup` (later answers), both through one validator shared with AnswerRelease.
Adoption replaces piece 1's "a hand-made Strip uses up the plan" rule in `plan-post/`.

**Tech Stack:** CommonJS crc-sync, ES-module crc-desktop renderer, `node --test`.

**Spec:** `docs/wip/DES-V26.md` §4, ADR 0175, ADR 0174; the code survey `.superpowers/sdd/V26-PLAN-1/survey-1b.md`
(file:line for every touchpoint, read it). Rulings since the spec (human, 2026-12-04): **a Center keeps its departed
pickup** (it gave the clearance); **"field blocked" is deferred to piece 3** (1b keeps only the overdue alarm); **Z
plans do not post**; **a hand-made or VFR→IFR Strip adopts the filed plan** (replaces the "uses up" rule); review
cadence: **one review after Task 4, one at the end**, implementers run only the touched test files.

## Global Constraints

- A pickup is `stripType: 'DEPARTURE'` with `strip.pickup === true`; the flag joins `STRIP_SHAPE` (`efsp/stores.js`)
  or start-up stops. Never infer pickup-ness from the Bay or the Facility at run time.
- Routing stays `routeField` (`plan-post/plan-routing.js`): own tower field → OPS, else CD; any other received field
  (the `"*"` catch-all, `ZZZZ` and ship names included) → AP, else CTR, as a pickup. One rule for posting and for
  hand-made creation: the rules facade exposes `pickupFieldOf(actingPositionId, field) -> boolean` built from it.
- Pickup lifecycle: PENDING_CLEARANCE → CLEARED → DEPARTED, then at AP the usual HANDED_OFF and HANDOFF to the Center
  (`departureHandoff`); at CTR **owner-kept HANDED_OFF** into `ctr-departures` (the Center works it as its own traffic,
  dropped by the controller). No READY, TAXI, RUNWAY_QUEUE, LUAW, no runway gate, no takeoff gate.
- Owners of a pickup's PENDING_CLEARANCE, CLEARED and DEPARTED: AP and CTR. CD's and OPS's rights are unchanged.
- Release answers (ADR 0174): `RELEASED`, `RELEASE_TIME` (`REL AT hhmm`), `HOLD_FOR_RELEASE` (expect N min). A void
  time only with RELEASED or RELEASE_TIME, **never with HOLD** (the code is right; DES-V26 §4's wording is fixed). A
  clock-time release or void time shows a **time check** in the prompt (JO 7110.65 ¶4-3-4).
- An unanswered pickup's release stamp is `RELEASE_REQUIRED`, source `PICKUP`; a pickup is never `selfHeld`; LC's
  RequestRelease refuses a pickup.
- Overdue: void + 30 min (existing `VOID_TIME_EXPIRED`), or, with no void time, release + 30 min (release time for REL
  AT, the answer time for RELEASED) as new `PICKUP_OVERDUE`; both met at DEPARTED. Cite ¶4-3-4 and ¶10-3-1 by
  paragraph, not sub-letter (the lettering in DES-V26 §4 and the code disagree; nobody could read the current text).
- DEPARTED is the controller's; the lift-off near the DEP field only *prompts* (`AIRBORNE_ADVANCE` hint), never sets
  it. No field position (no ICAO match in `missionData.airports`): no prompt, silently.
- Hand-made: AP and CTR may create a DEPARTURE only when its DEP field is a pickup field of their Facility; it is
  always a pickup. No DEP typed: refused, `VALIDATION_ERROR`, "a pickup needs its departure field".
- Adoption: a live DEPARTURE, ARRIVAL or OVERFLIGHT Strip **without** a `planRef`, whose callsign matches an I/Y/Z plan
  from the plan's `submittedAt` until its purge time, adopts the plan: `planRef` set (pinned), the plan fills only the
  flight-data paths the Strip has empty (`plan-fields.js` paths), nothing the controller typed is overwritten, audit
  reason `PLAN_ADOPTED`. An adopted plan counts as posted (no second Strip). Z plans are adopted, never posted.
- No Position id, role string or Facility id literal in `src/**` or `app/public/js/**`; `ROLES.X` only.
- Wire: protocol 11 is unreleased: `npm run wire:record` (no `--bump`) after a new op kind; freeze goldens moved by
  this plan are re-recorded with `npm run freeze:update` and committed separately.
- `nice -n 19` on every test run. One job per file, split before ~300 lines.

## Review Focus

1. A pickup restored from a snapshot after a restart keeps `pickup`, its Bay and its release answer (Task 1 test).
2. A plan amended from a tower field to a pickup field (and back) moves as one cancel+post pair, never two Strips (Task 1).
3. An unanswered pickup can still be marked DEPARTED (an aircraft that left is in the air), with a warning, not a
   refusal (Task 2).
4. A pickup at a Facility that also has an LC is never self-released and never offered to LC's release card (Task 3).
5. Adoption never overwrites a typed field, and an adopted Strip later amended on the web shows PLAN CHANGED (Task 5).

---

### Task 1: Pickups post, the pickups Bay, the flag

**Files:**
- Modify: `crc-sync/src/efsp/plan-post/plan-post-rule.js` (drop the `route.pickup` gates at `postFor` and `hasPassed`;
  Z plans never post), `plan-post/plan-decide.js` (`reroutes`: a pickup target is a normal pair), `plan-post/plan-apply.js`
  (`STATE_OF_ROLE` AP/CTR → PENDING_CLEARANCE; a pickup picks the Position's `view: 'pickups'` Bay, its first Rack;
  sends `pickup: true`), `board/plan-system.js` + `board/ops/create-strip.js` (`system.pickup` writes `strip.pickup`),
  `efsp/stores.js` (`STRIP_SHAPE.pickup`), `bay-kinds.js` (`PICKUPS_VIEW`, `isPickups`), `facility-schema-bays.js`
  (`BAY_VIEWS`, `ONE_PER_POSITION`; a pickups Bay only at a Position whose role is AP or CTR), `board/placement.js`
  (a pickup stays in its pickups Bay through PENDING_CLEARANCE and CLEARED; a pickups Bay refuses non-pickups; other
  implied-state Bays refuse a pre-DEPARTED pickup), `config/efsp-facility-incirlik.json` (AP `ap-pickups`),
  `config/efsp-facility-center.json` (CTR `ctr-pickups`)
- Test: `crc-sync/tests/efsp-pickup-post.test.mjs` (new), extend `efsp-plan-decide`, `efsp-plan-poster`, `efsp-bay-kinds`

- [ ] **Step 1: Failing tests.** A plan from `LTXX` (no Facility's tower) posts at CENTER/CTR as PENDING_CLEARANCE in
  `ctr-pickups` with `pickup: true`; a ship plan (`CVN-72`) and `ZZZZ` likewise; with an Incirlik file naming
  `planFields: ["LTAG","LTXS"]`, `LTXS` posts at AP in `ap-pickups`; a Z plan from LTAG posts nothing; an LTAG plan
  amended to LTXX is cancelled (`PLAN_REROUTED`) at INCIRLIK and posted at CENTER in one run; a restart restores the
  pickup with `pickup: true` in `ctr-pickups`; a facility file with a pickups Bay at a CD Position stops start-up;
  dragging a CLEARED pickup into `ctr-departures` is refused, a non-pickup into `ctr-pickups` is refused.
- [ ] **Step 2: Run** `cd crc-sync && nice -n 19 node --test tests/efsp-pickup-post.test.mjs tests/efsp-plan-decide.test.mjs tests/efsp-plan-poster.test.mjs tests/efsp-bay-kinds.test.mjs` → FAIL.
- [ ] **Step 3: Implement** per Files. The ADR 0175 §1/§8 text is Task 6's.
- [ ] **Step 4: Run** the Step 2 files plus `tests/no-position-ids.test.mjs` → PASS.
- [ ] **Step 5: Commit** `feat(efsp): pickups post at AP/CTR in a pickups Bay (DES-V26 §4)`.

### Task 2: The short lifecycle

**Files:**
- Create: `crc-sync/src/efsp/authority/strip-types/departure-pickup.js` (`PICKUP_STATE_OWNERS`
  `{PENDING_CLEARANCE:[AP,CTR], CLEARED:[AP,CTR], DEPARTED:[AP,CTR]}`, `computePickupNla(strip, fd, now, ctx)`)
- Modify: `authority/strip-types/departure.js` (`computeDepartureNla` delegates when `strip.pickup`), `authority/index.js`
  (`stateOwnersFor(strip, state)`), `permission.js` (`canActOnState(actingPositionId, stripType, state, strip?)`; pass the
  Strip at the call sites the survey lists: strip-ops `nlaPrecheck`, placement, set-state, pattern, facility-rules)
- Test: `crc-sync/tests/efsp-pickup-lifecycle.test.mjs` (new)

**Interfaces:** Produces `computePickupNla` results: PENDING_CLEARANCE → `{toState:'CLEARED', asksRelease:true}` (owner
keeps it); CLEARED → `{toState:'DEPARTED'}` with `warning: 'NOT_RELEASED'` when the release is HOLD, unanswered or past
its void time; DEPARTED at an AP owner → `_handOnward` as today; DEPARTED at a CTR owner → `{toState:'HANDED_OFF'}`
owner-kept.

- [ ] **Step 1: Failing tests.** CTR clears a pickup (CLEARED, still CTR's); CTR marks it DEPARTED with no release
  (allowed, `NOT_RELEASED` warning in the ack); DEPARTED at CTR → HANDED_OFF in `ctr-departures`, owner CTR; at AP
  (LTXS) DEPARTED → HANDED_OFF then the HANDOFF offer to CTR; CD cannot act on a pickup; GC/LC get no READY/TAXI step;
  a non-pickup DEPARTURE's owners and NLA are unchanged (pin one case per state).
- [ ] **Step 2: Run** `nice -n 19 node --test tests/efsp-pickup-lifecycle.test.mjs tests/efsp-nla.test.mjs tests/efsp-permission.test.mjs tests/authority-coverage.test.mjs` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** Step 2 → PASS.
- [ ] **Step 5: Commit** `feat(efsp): the pickup's short lifecycle; a Center keeps its departed pickup`.

### Task 3: Clearance and release in one action; overdue

**Files:**
- Create: `crc-sync/src/efsp/release/answer-rules.js` (`validateReleaseAnswer({answer, releaseTimeUtc, voidTimeUtc, expectDelayMin}) -> {ok} | {ok:false, detail}`,
  the rules now in `release/ops/answer-release.js:27-29`), `board/ops/release-pickup.js` (`ReleasePickup`: a later
  answer on a CLEARED pickup, held by its owner)
- Modify: `release/ops/answer-release.js` (uses answer-rules), `board/ops/invoke-nla.js` (a pickup PENDING_CLEARANCE
  press carries `op.release`, validated, then `flightDataStore.setDepartureRelease(..., answeredBy)` in the same Mutation;
  missing `op.release` → `VALIDATION_ERROR` "a pickup clearance carries its release"), `release/release-for.js` (pickup
  branch before `effectiveRelease`: unanswered = `RELEASE_REQUIRED`/`PICKUP`, never selfHeld), `release/ops/request-release.js`
  or `release/apply.js` (refuse a pickup), `forwarding-obligations.js` (`PICKUP_OVERDUE`, derived, never written to
  `voidDeadlineUtc`), `board/ops/index.js` + `OP_KINDS` (ReleasePickup), `authority/positions/civil-atc.js` (grant to AP, CTR)
- Test: `crc-sync/tests/efsp-pickup-release.test.mjs` (new), extend `efsp-release-ops`, `efsp-forwarding-obligations`

- [ ] **Step 1: Failing tests.** Clear with `RELEASED` + void 1430 → CLEARED, stamp RELEASED; clear with `HOLD` +
  void → refused, nothing changed; clear with no `op.release` → refused; a later `ReleasePickup RELEASED` on a HOLD
  pickup → RELEASED; an unanswered pickup's stamp is `RELEASE_REQUIRED`/`PICKUP`; at an Incirlik pickup with one
  controller on LC+AP the stamp is not SELF; LC's RequestRelease on a pickup is refused; RELEASED at 1400 with no void,
  not DEPARTED at 1430 → `PICKUP_OVERDUE`; DEPARTED meets it; void 1430 → `VOID_TIME_EXPIRED` at 1500 as today; undo
  of the clearance restores the four `assigned.*` release fields.
- [ ] **Step 2: Run** `nice -n 19 node --test tests/efsp-pickup-release.test.mjs tests/efsp-release-ops.test.mjs tests/efsp-forwarding-obligations.test.mjs tests/efsp-release-stamp.test.mjs` → FAIL.
- [ ] **Step 3: Implement**; then `npm run wire:record` (new op kind, no bump).
- [ ] **Step 4: Run** Step 2 plus `tests/wire-protocol.test.mjs` → PASS.
- [ ] **Step 5: Commit** `feat(efsp): pickup clearance carries its release; ReleasePickup; PICKUP_OVERDUE`.

### Task 4: The lift-off prompt

**Files:**
- Modify: `crc-sync/src/efsp/correlation-reconciler.js` (a CLEARED pickup is correlation-eligible),
  `surveillance-hints.js` (a CLEARED pickup expects ON_GROUND; an AIRBORNE contradiction within 5 km of its DEP field
  gives `AIRBORNE_ADVANCE`; the field from `missionData.airports.find(a => a.icao === depField)`; none → no hint)
- Test: extend `crc-sync/tests/efsp-surveillance-hints.test.mjs`, `efsp-correlation-reconciler.test.mjs`

- [ ] **Step 1: Failing tests.** A CLEARED pickup correlated to a track that lifts off 2 km from LTXX gets the hint;
  10 km away, none; a DEP with no airport entry, none and no log; the state never changes by itself; a non-pickup
  CLEARED DEPARTURE stays ineligible.
- [ ] **Step 2: Run** the two files → FAIL. **Step 3: Implement. Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(efsp): prompt a pickup's departure on lift-off near its field`.

**Mid-plan review here** (Tasks 1-4 together, one reviewer), then freeze: `npm run freeze`, `freeze:update` if goldens
moved, commit goldens separately.

### Task 5: Hand-made pickups and plan adoption

**Files:**
- Modify: `authority/positions/civil-atc.js` (AP, CTR create DEPARTURE), `facility-rules.js` (`pickupFieldOf`),
  `board/ops/create-strip.js` (AP/CTR DEPARTURE only with a pickup DEP field; set `pickup`, PENDING_CLEARANCE in the
  pickups Bay; no DEP → refused), `board/ops/change-flight-rules.js` (VFR → DEPARTURE at AP/CTR only for a Strip not
  yet airborne whose DEP is a pickup field; it becomes a pickup), `plan-post/plan-post-rule.js` + `plan-inputs.js` +
  `plan-decide.js` (remove `consumedByHand`/`handMadeDropped`; add the `adopt` action per Global Constraints),
  `plan-post/plan-apply.js` + `board/plan-system.js` (`adoptPlan(stripId, planRef, fill)`: writes only empty paths,
  audit `PLAN_ADOPTED`)
- Test: `crc-sync/tests/efsp-plan-adopt.test.mjs` (new), `efsp-pickup-create.test.mjs` (new)

- [ ] **Step 1: Failing tests.** CTR creates a DEPARTURE from `LTXX` → pickup in `ctr-pickups`; from LTAG → refused;
  with no DEP → refused; AP at Incirlik from LTAG → refused, from LTXS → pickup; a hand-made LTAG DEPARTURE at CD with
  VIPER11 and an I plan VIPER11 → adopted (route filled where empty, the typed altitude kept, no second Strip); a Z plan
  VIPER21 and a VFR Strip VIPER21 converted to ARRIVAL → adopted; the adopted plan amended on the web → PLAN CHANGED on
  that Strip; a hand-made Strip dropped before the plan was filed → the plan posts normally; an adopted Strip later
  dropped → no re-post.
- [ ] **Step 2: Run** the two new files plus `tests/efsp-plan-decide.test.mjs tests/efsp-plan-poster.test.mjs tests/efsp-cd-create-strip.test.mjs` → FAIL.
- [ ] **Step 3: Implement. Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(efsp): hand-made pickups; a Strip adopts its filed plan`.

### Task 6: The client, the docs

**Files:**
- Modify (client, `crc-desktop/app/public/js/panels/efsp/`): `bay-views.js` (`pickups` is not a component view),
  `bay-kinds.js`, `panel/create-strip-origins.js` (AP/CTR "· Pickup" origin into `{view:'pickups'}`; DEP required),
  `efsp-nla.js` (pickup labels: PENDING_CLEARANCE "CLR + REL", CLEARED "DEPARTED", the pickup owner mirror),
  `bay/nla-press.js` (`{askRelease}`), new `bay/popovers/pickup-release.js` (RELEASED / REL AT / HOLD with expect,
  optional VOID IF NOT OFF BY, the time check line; form builders split out of `release/release-card.js`),
  `release/release-text.js` (time check text), `release/release-rules.js` (no pickups on the release card),
  `control-release-rules.js` (`PICKUP_OVERDUE` label "OVERDUE"), `strip-menu.js` (VFR → IFR Departure only where
  Task 5 allows)
- Modify (docs): new `docs/adr/0176-pickups-at-uncontrolled-fields.md`; ADR 0175 §1, §8, Consequences; DES-V26 §4
  (HOLD carries no void; Center keeps; field blocked deferred; Z plans; adoption); `docs/efsp-usage-guide.md` §4;
  `crc-desktop/build-assets/release-notes.md` Unreleased (plans from every field; pickups; Z; adoption); `infra/RUNBOOK.md`
  (a `state/` copy of incirlik/center lacks the pickups Bay: pickups log NO_BAY until it is deleted or updated)
- Test: `crc-desktop/tests/efsp-pickup-client.test.mjs` (new), `client-mirror-parity`, `module-graph` (re-record)

- [ ] **Step 1: Failing tests.** The pickups Bay renders Strips, no component; the CLR + REL press opens the release
  popover and sends InvokeNla with `release`; REL AT shows the time check; HOLD hides VOID; the owner mirror matches the
  server's; a CLEARED pickup's NLA reads DEPARTED.
- [ ] **Step 2: Run** `cd crc-desktop && nice -n 19 node --test tests/efsp-pickup-client.test.mjs tests/client-mirror-parity.test.mjs tests/module-graph.test.mjs tests/no-window-globals.test.mjs` → FAIL.
- [ ] **Step 3: Implement; write the docs.** Step 4: Run → PASS.
- [ ] **Step 5: Commit** client and docs separately.

### Task 7 (separable, cut if the human says later): a DEP role for land Facilities

**Files:** `authority/roles.js` (`ROLES.DEP`), `authority/positions/civil-atc.js` (DEP: AP's departure grants),
`authority/strip-types/departure.js` (DEPARTED's onward receiver: DEP when the Facility has one, else AP),
`plan-routing.js` (pickups: DEP is not a pickup receiver; AP, else CTR, unchanged), `topology.js`/schema
(`departureHandoff` may name DEP), crc-desktop `panels/efsp/roles.js` mirror.
- [ ] **Step 1: Failing tests.** An Incirlik copy with a DEP Position: LC's DEPARTED → HANDED_OFF offered to DEP, not
  AP; DEP hands to CTR by `departureHandoff`; without DEP, unchanged. **Steps 2-5** as above; commit
  `feat(efsp): an optional DEP role at land Facilities`.

**Final review** (whole branch since piece 1's head `d4313c9c`), then the supervisor runs the full suites, freeze,
`soak:selfcheck` and Playwright (2 shards) once before the release.
