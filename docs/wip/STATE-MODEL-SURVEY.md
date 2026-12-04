# STATE-MODEL-SURVEY: what a Strip's `state` carries today

Read-only inventory, 2026-12-04, worktree `sourcedcs-v26-p1` at `358194a3`. Paths are relative to the repo root unless
they start with `src/` (`crc-sync/src/`) or `js/` (`crc-desktop/app/public/js/`). Everything here is a fact with a
file:line, except lines marked **[judgement]**. "Hard-coded" means the site spells state names itself. "Table" means it
reads an authority-registry table (`src/efsp/authority/`) or a facility-file key.

Question being weighed: does `state` carry (1) the flight's **phase**, (2) its **control** (which role works it), and (3)
its **display** (which Bay it sits in) at once, and how deep does that go?

---

## 1. Strip types: states, owners, NLA, family flags

Registry: `src/efsp/authority/index.js:80-87` registers 8 families in this order: DEPARTURE, ARRIVAL, OVERFLIGHT, MISSION,
CV_LAUNCH, CV_RECOVERY, FINAL, VFR. `registerStripTypeFamily` (`index.js:39-77`) requires `states` to include DROPPED,
`stateOwners` keyed by known states and naming roles, `transfersTo` naming file roles, `countablePreDropStates`,
`excludedWhenNotCountable`, `handoffDirection`, and the formation keys `splitEligibleStates`/`joinEligibleStates`/
`groundStates` (every ground state must be split-eligible, `index.js:73-75`). Owner rows are also merged in from Position
families' `ownsStates` (`index.js:298-308`; only PAR uses it, `authority/positions/incirlik-military.js:49`).

### 1.1 DEPARTURE (`src/efsp/authority/strip-types/departure.js`)

States `:14-17`. Owners `:37-59`. NLA `computeDepartureNla :127-204`. `transfersTo :213`.

| state | owner roles | NLA (from this state) | transfer / gate |
|---|---|---|---|
| PROPOSED | OPS | -> PENDING_CLEARANCE `:139` | `_handTo(CD)`; inhibited without beacon `:138` |
| PENDING_CLEARANCE | CD | -> CLEARED `:145` | state-only; inhibited if plan incomplete `:144` |
| CLEARED | CD | -> READY `:150` | `_handTo(GC)` |
| READY | GC | -> TAXI `:154` | state-only |
| TAXI | GC | -> RUNWAY_QUEUE `:162` | `_handTo(LC)`; runway inhibit `:160` |
| RUNWAY_QUEUE | LC | -> LUAW, `also` DEPARTED `:176` | runway inhibit; DEPARTED gated by release `:174` |
| LUAW | LC | -> DEPARTED `:188` | runway + release refusal `:183-187` |
| DEPARTED | LC | -> HANDED_OFF `:195` | `_handOnward(AP, 'DEPARTURE')`: AP, else cross-Facility `departureHandoff` |
| HANDED_OFF | AP, CTR, LC `:57` | -> DROPPED `:198` | CTR added for ADR 0022 (`:46-54`), LC for DES-ROLES §4.6 (`:55-56`), both only so the holder can Drop |
| DROPPED | (none) | null | terminal |

Flags `:206-226`: `initialState PROPOSED`; `countablePreDropStates [DEPARTED, HANDED_OFF]` ("it got airborne");
`excludedWhenNotCountable NEVER_DEPARTED`; `coordinationEligibleState`/`tofiEligibleState HANDED_OFF`;
`handoffDirection DEPARTURE`; split/join every live state; `groundStates` PROPOSED..LUAW `:225`.

### 1.2 ARRIVAL (`strip-types/arrival.js`)

States `:19`. Owners `:33-46`. NLA `:49-114`. `transfersTo :123`.

| state | owners | NLA | transfer / gate |
|---|---|---|---|
| INBOUND | AP, CTR `:40` | -> HANDED_TO_TOWER `:64` | `_handTo(LC)`; at a Facility with no LC: inhibited "use Coordinate" `:61-63` |
| HANDED_TO_TOWER | LC | -> FINAL (alsoLegal TRAFFIC_PATTERN), or -> TRAFFIC_PATTERN when Block 9J-ENTRY = PATTERN `:66-78` | runway inhibit (not for pattern) |
| TRAFFIC_PATTERN | LC `:42` (ADR 0126) | -> FINAL `:80-86` | runway inhibit |
| FINAL | LC | -> LANDED (alsoLegal TRAFFIC_PATTERN), or -> TRAFFIC_PATTERN when 9J-OPTION touch-and-go/low approach `:88-99` | never inhibited ("LANDED is an OBSERVATION") `:89-92` |
| LANDED | LC | -> TAXI_IN `:102` | `_handTo(GC)` |
| TAXI_IN | GC | -> DROPPED `:108` | |

Flags `:116-136`: `initialState INBOUND`; countable `[LANDED, TAXI_IN]` ("it got down"); `NEVER_LANDED`;
coordination/TOFI eligible `INBOUND`; `handoffDirection ARRIVAL`; `groundStates [LANDED, TAXI_IN]`. The state name
`FINAL` collides with the strip type `FINAL` (`:15-18`).

### 1.3 OVERFLIGHT (`strip-types/overflight.js`)

States `:153` INBOUND, IN_SECTOR, HANDED_OFF, DROPPED. Owners `:160-165`: AP, CTR for all three live states. NLA
`:176-188`: linear INBOUND -> IN_SECTOR -> HANDED_OFF -> DROPPED, no gate, no transfer. Flags `:190-212`: countable
`[IN_SECTOR, HANDED_OFF]`; `replicaStateOnReceipt { IN_SECTOR: 'INBOUND' }` `:200`; `senderStateOnAccept { HANDOFF:
{ IN_SECTOR: 'HANDED_OFF' } }` `:203`; coordination/TOFI eligible `IN_SECTOR`; `handoffDirection BOTH`; `groundStates []`.
Comment `:150-152`: INBOUND and HANDED_OFF are also ARRIVAL's/DEPARTURE's names, "nothing may compare a bare state
without its strip type".

### 1.4 MISSION (`strip-types/mission.js`)

States `:177` TASKED, AIRBORNE, ON_STATION, OFF_STATION, RTB, DROPPED. Owners `:187-194`: TAC_C2, GCI for every live
state (AIC/JTAC absent on purpose `:183-186`). NLA `:203-213` linear, no gate. Flags `:215-236`: countable `[]`
(`MISSION_LINE`), no coordination/TOFI eligibility, no formation, `handoffDirection null`.

### 1.5 CV_LAUNCH (`strip-types/cv-launch.js`)

States `:11` ON_DECK, CV_AIRBORNE, KILO, DROPPED. Owners `:13-17`: ON_DECK CV_PRIFLY; CV_AIRBORNE, KILO CV_DEP. NLA
`:32-43`: ON_DECK -> DROPPED (+ TO MARSHAL) in Case I; else -> CV_AIRBORNE `_handTo(CV_DEP)` carrierHandoff
LAUNCH_TO_DEPARTURE (+ DROP); CV_AIRBORNE -> KILO; KILO -> DROPPED (+ TO MARSHAL). Flags `:45-68`:
`creatorOwnsInitialState true`; `transfersTo { ON_DECK: CV_DEP }`; countable all three live states; no coordination,
no formation.

### 1.6 CV_RECOVERY (`strip-types/cv-recovery.js`)

States `:89` STACK, COMMENCED, FINAL_APPROACH, DIRTY, BULLSEYE, CV_PATTERN, SIGNAL_CHARLIE, DROPPED. Owners `:91-99`:
STACK, COMMENCED CV_MARSHAL; FINAL_APPROACH, DIRTY, BULLSEYE, CV_PATTERN CV_APP (lanes); SIGNAL_CHARLIE CV_PRIFLY.
NLA `:114-135` depends on the flight's Case (`ctx.carrierCaseOf`): Case I STACK -> SIGNAL_CHARLIE (`_handTo(PRIFLY)`);
II/III STACK -> COMMENCED -> FINAL_APPROACH (transfer to a lane) -> DIRTY -> BULLSEYE -> TRAPPED (to CV_LAUNCH
ON_DECK, `_handTo(PRIFLY)`) or BOLTER (CV_PATTERN). Flags `:137-160`: `creatorOwnsInitialState`; `transfersTo {
STACK, BULLSEYE, CV_PATTERN: CV_PRIFLY }`; countable `[]` (the trap makes it a launch, counted there `:147-149`).

### 1.7 FINAL (PAR) (`strip-types/final.js`)

States `:265` ON_FINAL, BOLTER_WAVEOFF, DROPPED. Owners `:267` `{}` in the family; PAR gets both states from
`incirlik-military.js:49` `ownsStates`. NLA `:280-293`: ON_FINAL -> TAXI_IN `_handTo(GC, gated:false)` alsoLegal
BOLTER_WAVEOFF (TAXI_IN is an ARRIVAL state: the transfer converts the strip type, `src/efsp/par-final.js:43-47`);
BOLTER_WAVEOFF -> INBOUND `_handTo(AP)` (an ARRIVAL state again, `par-final.js:49-52`). Flags `:295-315`.

### 1.8 VFR (`strip-types/vfr.js`)

States `:229` TRACKED, DROPPED. `stateOwners {}`, `ownerWorksEveryState true` `:239`, `anyBay true` `:240`,
`computeNla` returns null `:232`. Countable `[TRACKED]`. No coordination, no formation. Comment `:1-12`: "No clearance
steps, no release, no route: so no lifecycle either"; it moves only by the STARS handoff.

### 1.9 Cross-family tables (composed in `index.js`)

| table | `index.js` | readers (examples) |
|---|---|---|
| `STATES_BY_STRIP_TYPE` | `:151` | `isValidState`, `facility-schema.js:432` (impliesState check), correlation-reconciler parity |
| `STATE_OWNERS_BY_STRIP_TYPE` / `stateOwners()` | `:153`, `:210-213` | `permission.js:180-187` canActOnState, `topology-grants.js:73`, `transfers.js` |
| `REPLICA_STATE_ON_RECEIPT`, `replicaOnReceipt(role,…)` | `:157`, `:235-242` | `board/coordination.js:451`, `receipt-bay.js:31` |
| `SENDER_STATE_ON_ACCEPT` | `:159-164` | `board/coordination.js:498-499` |
| `COUNTABLE_PRE_DROP_STATES`, `EXCLUDED_WHEN_NOT_COUNTABLE` | `:166-167` | `traffic-count.js:126-130` |
| `COORDINATION_ELIGIBLE_STATES`, `TOFI_ELIGIBLE_STATES` | `:186`, `:200` | `board/coordination.js:108`, `board/tofi.js:117`, `topology-grants.js:72` |
| `formationEligibility()` | `:219-222` | `join-formation.js:24-58`, `split-formation.js:27-44` |

Role-keyed rows that **pick a state from the receiving role** (inverse direction, role -> state):
`authority/positions/civil-atc.js:131-133` (LC receives ARRIVAL INBOUND as HANDED_TO_TOWER);
`authority/positions/carrier.js:46-48` (CV_MARSHAL receives ARRIVAL INBOUND as CV_RECOVERY STACK);
`src/efsp/plan-post/plan-apply.js:20` `STATE_OF_ROLE { OPS: PROPOSED, CD: PENDING_CLEARANCE }` (a posted plan's state
is chosen by the role it posts to); client `js/panels/efsp/panel/create-strip-origins.js:33-57` (GCI creates a MISSION
at ON_STATION `:53`, CD a DEPARTURE at PENDING_CLEARANCE `:36`).

### 1.10 In-place strip-type conversions (the strip type also changes with phase/owner)

| conversion | from -> to | defined |
|---|---|---|
| ConvertToArrival (ADR 0023) | DEPARTURE HANDED_OFF -> ARRIVAL INBOUND | `board/ops/convert-to-arrival.js:33,107-108` |
| JoinPattern (ADR 0126) | DEPARTURE DEPARTED -> ARRIVAL TRAFFIC_PATTERN | `board/ops/pattern.js:22` |
| LeavePattern (ADR 0126) | ARRIVAL TRAFFIC_PATTERN/FINAL -> DEPARTURE DEPARTED | `board/ops/pattern.js:23` |
| PAR_HANDOFF (ADR 0117) | ARRIVAL INBOUND -> FINAL ON_FINAL, triggered by the target Bay's implied state | `par-final.js:37-42,72-74`; `facility-rules.js:210` |
| LANDED (ADR 0117) | FINAL ON_FINAL -> ARRIVAL TAXI_IN | `par-final.js:43-47` |
| MISSED_APPROACH | FINAL ON_FINAL/BOLTER_WAVEOFF -> ARRIVAL INBOUND | `par-final.js:49-52` |
| LAUNCH_TO_MARSHAL / DEPARTURE_TO_MARSHAL | CV_LAUNCH -> CV_RECOVERY STACK | `carrier/handoffs.js:45-52` |
| TRAPPED / CASE_I_TRAPPED (ADR 0157) | CV_RECOVERY -> CV_LAUNCH ON_DECK | `carrier/handoffs.js:71-83` |
| Marshal replica (ADR 0101) | ARRIVAL INBOUND -> CV_RECOVERY STACK on receipt | `authority/positions/carrier.js:47` |
| Divert | ARRIVAL INBOUND <-> OVERFLIGHT (INBOUND/IN_SECTOR) | `board/ops/divert.js:21-22,82,127` |
| ChangeFlightRules | VFR <-> DEPARTURE/ARRIVAL/OVERFLIGHT; state picked from the holder's Bays and owner table | `board/ops/change-flight-rules.js:40-50,79,110` |

**[judgement]** Eleven conversions exist because a strip type is also a leg/phase (arrival vs departure, on deck vs
recovering). The strip type is a fourth axis carrying phase, beside the three in the question.

---

## 2. Readers of a Strip's `state`, by the question they ask

Method: `grep '\.state\b'` over `crc-sync/src` (460 lines) and `crc-desktop/app/public/js`, minus non-Strip records
(airspace, correlation, MARSA, runway change, release request, coordination/TOFI link, SOT answers, mission clock,
radio). Plus named state lists (`grep` of `const X = [...state names]`). Counts are sites (lines or tight blocks) by my
classification **[judgement on the bucket, the sites are facts]**. A site can fit two buckets; it is listed once, where
its question is.

### 2.0 Summary

| group | crc-sync sites | client sites | mostly |
|---|---|---|---|
| (a) phase: ground/airborne | ~22 (11 separate lists) | ~6 | hard-coded lists |
| (a') phase: done (`=== 'DROPPED'`) | 83 in 44 files | 48 in 35 files | hard-coded literal |
| (b) ownership / who may act | ~16 | ~8 | table (canActOnState), some hard-coded |
| (c) display / Bay / placement | ~35 | ~10 | facility-file `impliesState` |
| (d) procedure gating | ~40 (incl. 8 `computeNla` switches) | ~15 | mix |
| (e) surveillance / correlation / hints | ~10 | 2 | hard-coded |
| (f) obligations / alerts | ~10 | ~3 | hard-coded |
| (g) traffic count / metrics / audit / archive | ~12 | 0 | table + DROPPED |
| (h) wire / client rendering | ~10 | ~10 | table copies |
| (i) other (plan post, ATO, freq log) | ~12 | ~4 | mix |

### 2.1 (a) Phase: on the ground, airborne, landed

Each line below is a separate encoding of "on the ground / airborne" for the same states:

- `src/efsp/board/strip-ops.js:17` `DEPARTURE_AIRBORNE_STATES [DEPARTED, HANDED_OFF]`, read `:352-362` (takeoff stamp set/cleared on entering/leaving) — hard-coded.
- `src/efsp/release/release-for.js:11` `ON_THE_GROUND` PROPOSED..LUAW, read `:41`; reused `release/release-auto-request.js:59`, `release/apply.js:20` — hard-coded (comment cites `groundStates` but does not read it).
- `src/efsp/board/plan-system.js:18` `GROUND_STATES = DEPARTURE_STATES.slice(0, indexOf('DEPARTED'))`, read `:181` — index on the state order.
- `src/efsp/plan-post/plan-decide.js:37` `BEFORE_DEPARTURE` (same slice), read `:152` — index.
- `src/efsp/forwarding-obligations.js:197-206` `DEPARTED_INDEX`, `_onTheGround` — index.
- `src/efsp/alert-scramble.js:42` `SCRAMBLE_PRE_AIRBORNE.DEPARTURE` PROPOSED..LUAW; `:46-47` `GROUND_STATES` {DEPARTURE READY..LUAW, ARRIVAL LANDED, TAXI_IN}; read `:56,:90` — hard-coded; client mirror `js/panels/efsp/scramble.js:48,71` (drift-tested, `alert-scramble.js:36-38`).
- Family `groundStates` (`departure.js:225`, `arrival.js:135`) — table, read by `join-formation.js:58` (`FORMATION_GROUND_AND_AIRBORNE` warning) and `split-formation.js:44`; client copy `js/panels/efsp/formation-rules.js:18-21,38`.
- `src/efsp/surveillance-hints.js:30-48` `EXPECTS` maps every state to AIRBORNE/ON_GROUND (see (e)).
- `src/efsp/correlation-reconciler.js:52-62` `INELIGIBLE_STATES` (pre-movement), see (e).
- Family `countablePreDropStates` "it got airborne/got down" (`departure.js:214`, `arrival.js:124`), see (g).
- `src/efsp/carrier/strip-types.js:21` ON_DECK -> the ship's Case, else III; client `js/panels/efsp/carrier-state.js:95`.
- Client: `js/panels/efsp/runway-status-rules.js:58` `RUNWAY_STATUS_GEAR_CHECK_STATES` (ARRIVAL airborne states).

(a') DROPPED as "done / not live": 83 sites in 44 crc-sync files (e.g. `archiver.js:88`, `board/board-state.js:43`,
`wire/frames.js:62,68`, `efsp-ws.js:327-328`, `board-store.js:448,484,512-522`, `track-control.js:55`,
`app/radar-picture.js:94`), 48 sites in 35 client files. All hard-coded `'DROPPED'`.

**[judgement]** The phase question has at least 11 independent answers in crc-sync, of which 2 read a family table
and 3 depend on the order of `DEPARTURE_STATES`.

### 2.2 (b) Ownership / who may act

- `src/efsp/permission.js:180-187` `canActOnState(actingPositionId, stripType, state)`: role of the acting Position in `stateOwners(stripType, state)`, or `ownerWorksEveryState` — table. Called from:
  - `board/strip-ops.js:493` `nlaPrecheck` (every InvokeNla and every advisory `nlaStatusFor`, `:590-600`).
  - `board/placement.js:296` `validateBayImpliedTransition` (every drag into a state-implying Bay, own or another Position's).
  - `board/ops/set-state.js:20-25` (controller SetState, ADR 0080).
  - `board/ops/pattern.js:74` (Join/LeavePattern).
  - `board/ops/change-flight-rules.js:47` (picks the IFR state the holder may work).
- `board/ops/create-strip.js:59-63` `creatorOwnsInitialState` -> `stateOwners(stripType, startState)` (carrier).
- `src/efsp/topology-grants.js:72-78` start-up: refuses a topology whose replica would land in a state the receiver's role does not own.
- `permission.js:269,273` hard-coded: CV_MARSHAL may act beside the owner on CV_RECOVERY in FINAL_APPROACH/DIRTY and SIGNAL_CHARLIE.
- `release/ops/request-release.js:10,17` and `release/release-auto-request.js:23,27`: owner is LC **and** state in `ASKING_STATES [RUNWAY_QUEUE, LUAW]` — hard-coded.
- `plan-ref.js:22` `PLAN_OWNED_STATES [PROPOSED, PENDING_CLEARANCE]`, read `plan-decide.js:95,112`, `board/plan-system.js:56` ("a X Strip is the controller's, not its plan's") — state decides whether the plan system or a controller owns the Strip's fields.
- Role -> state rows (1.9): `civil-atc.js:131-133`, `carrier.js:46-48`, `plan-apply.js:20`.
- Client: `js/panels/efsp/efsp-nla.js:165-267` hand copy of every owner table and `canActOnState`; comment `:155-164` says it is "drift-tested only"; `grep` finds no runtime caller of the client `canActOnState`. `HOLDER_WORKS_EVERY_STATE :250`. `carrier-menu-rules.js:36,44,52` (role + state), `release/release-takeoff.js:14,27`, `sfa-state.js:65`.

### 2.3 (c) Display / Bay / placement

- `src/efsp/facility-bays.js:62-73` `bayImpliesState`, `bayForImpliedState` (falls back to the first non-`holdsStripType` Bay `:72`).
- `board/placement.js`: `:207` (SFA follow: back to the Bay implying the state), `:223-232` `transferTargetFor`, `:242-245` `stripTypeBayFor`, `:263-343` `validateBayImpliedTransition`, `:394-406` `bayForNewOwner`, `:441-448` `relocateForImpliedState`, `:367` capacity.
- State **written from the Bay**: `board/ops/move-strip.js:24`, `board/ops/transfer-strip.js:98`, `board/ops/create-strip.js:47-55` (initial state from the Bay).
- Bay **moved from the state**: `board/strip-ops.js:446-447` (`applySetState` -> relocate), `:435-439` (full-Bay refusal of a state change), `:617` (NLA transfer needs a Bay implying the to-state), `board/ops/set-state.js:69,99-101` (`NO_BAY_FOR_STATE` warning when the Bay and state disagree), `board/ops/carrier-handoff.js:95,104`, `board/ops/convert-to-arrival.js:70`, `board/ops/pattern.js:79`, `board/coordination.js:243-244`, `board/tofi.js:302`, `board-store.js:458,489` (consolidation).
- `src/efsp/receipt-bay.js:22-33` `holdingBay(bays, stripType, state)`; `board/rule-rack.js:61-78` `bayByRule` (drop on a Position tab: tries the NLA's to-state, a conversion, then the current state).
- Strip-type conversion **from the Bay**: `par-final.js:72-74` + `facility-rules.js:210` (drag into a Bay implying ON_FINAL makes an ARRIVAL a FINAL).
- `board/ops/change-flight-rules.js:40-50` `_ifrTargetFor`: the new IFR state is the first Bay's `impliesState` the holder may work.
- VFR uses state names as Bay addresses: `board/ops/pattern.js:49` `VFR_PATTERN_BAYS { JoinPattern: 'TRAFFIC_PATTERN', LeavePattern: 'DEPARTED' }` (the VFR Strip's own state stays TRACKED).
- Schema: `facility-schema.js:505-508` (impliesState must be a known state, checked against the union of every strip type's states `:431-433`), `:426-429` `RETIRED_STATES` (HELD, PUSHBACK).
- `final-position.js:15,38`, `surveillance/par-monitor.js:96` (PAR's final Bay + ON_FINAL).
- Client: `js/panels/efsp/bay/dispatch.js:136` (Bay for the state), `panel/create-strip-origins.js:30-81`, `sfa-state.js:82,96`, `bay-views.js:52`, `release/release-rules.js:60-65` (`impliesState === 'HANDED_OFF'`), `efsp-arrivals.js:70-71`, `marshal-board-model.js:63,76`, `efsp-state.js:327`.

### 2.4 (d) Procedure gating

- The eight `computeNla` switches (section 1) — table, the lifecycle itself.
- Runway: `runway-status.js:211-212` `RUNWAY_GATED_STATES` {DEPARTURE RUNWAY_QUEUE, LUAW, DEPARTED; ARRIVAL FINAL}, `:441`; `board/ops/set-state.js:66-73` — hard-coded.
- Release (ADR 0174): `release/release-gate.js` via `departure.js:116-118`; `set-state.js:80-85` (SetState to DEPARTED is a takeoff clearance); `request-release.js:10` — hard-coded names.
- Combined positions: `combination.js:19-28` `LUAW_STATES`, `onRunwayCount` (LUAW, ARRIVAL FINAL); `efsp-ws.js:353-355` `LUAW_WHILE_COMBINED` — hard-coded; client `combination-rules.js:16,56`.
- Coordination/TOFI eligibility: `board/coordination.js:108-109`, `board/tofi.js:117-119` — table; client mirrors `efsp-nla.js:226,236`, read `bay/popovers/coordination.js:42`, `bay/popovers/tofi.js:37`.
- `board/ops/convert-to-arrival.js:33` HANDED_OFF; `board/ops/divert.js:21-22,47,82`; `board/ops/pattern.js:21-24,70`; `board/ops/final-call.js:43` ON_FINAL; `board/ops/carrier-handoff.js:24` (row `states` from `carrier/handoffs.js`); `board/ops/invoke-nla.js:31` (siblings) — hard-coded or own tables.
- Formation: `join-formation.js:24,37`, `split-formation.js:27` — table.
- Client: `divert-rules.js:14,35-38`, `pattern-rules.js:14,47-51`, `runway-status-rules.js:234,268,290`, `efsp-nla.js:304,312` (`TOFI_EXIT_DUE_MISSION_STATES`), `bay/strip-expanded.js:52-53`, `strip-menu.js:94,110`.

### 2.5 (e) Surveillance, correlation, hints

- `src/efsp/surveillance-hints.js:30-48` `EXPECTS` (state -> expected phase), `:51-66` `UNEXPECTING`, `:69` `ADVANCE_TO { DEPARTURE: 'DEPARTED' }`, read `:110-145` (episodes keyed on `stripState`) — hard-coded. Carrier types expect nothing because "airborne" is airfield-relative `:57-61`.
- `src/efsp/correlation-reconciler.js:52-62,140,155` `INELIGIBLE_STATES` (pre-movement) — hard-coded, held to `STATES_BY_STRIP_TYPE` by a test (`:49-51`).
- `board/ops/set-state.js:55-58` observed-airborne bypass (DEPARTURE -> DEPARTED only).
- `src/efsp/index.js:503`, `app/radar-picture.js:94` (live carrier Strips).
- Client: `alerts-state.js:91` (hint matched to `strip.state`), `correlation-state.js:73`.

### 2.6 (f) Obligations and alerts

- `forwarding-obligations.js:197-206,269` (VOID_TIME by state index).
- `alert-scramble.js:42-93` (scramble / alert pad).
- `app/monitors.js:144,245-247` (airspace entry, reports `state`).
- `nla-status-monitor.js:96,115`.
- Client: `scramble.js:48-98,204`.

### 2.7 (g) Traffic count, metrics, audit, archive

- `traffic-count.js:68-69,91,121-130,468,504,509,569,625` (counted iff the pre-drop state is in `COUNTABLE_PRE_DROP_STATES`; scramble latch by `_SCRAMBLE_PRE.DEPARTURE`).
- `archiver.js:88`, `board/persistence.js:49,72,116`, `board/strip-ops.js:280,316-317` (undo restore).

### 2.8 (h) Wire and client rendering

- Server: `wire/frames.js:38-44` (`stampStrip`: whole Strip + `nla`), `:62,68` (DROPPED -> `gone`), `:195`; `efsp-ws.js:327-328,466,533,756`; `wire/families/ato.js:43`, `wire/families/marsa.js:27`; `stores.js:79-80` (snapshot load refuses a state the strip type lacks).
- Client: `efsp-nla.js:21-142` `NLA_LABELS` keyed by state, `:116` `ARRIVAL_PATTERN_NLA_LABELS`, `:122` `TRANSFER_PRESS_VERBS`, `:141` `nlaLabelFor`; `strip-view.js:60,110` (`stateDisplayLabel`); `pattern-rules.js:24`; `bay/popovers/formation.js:136`.

### 2.9 (i) Other

- Plan posting: `plan-post/plan-inputs.js:32,79,107`, `plan-decide.js:95,112,122,216`, `plan-apply.js:20`.
- ATO / missions: `ato/ato-board.js:144,153`, `carrier/ato-bind.js:41`, `board/tofi.js:505`.
- Frequency log: `src/efsp/index.js:157,513`. `facility-rules.js:64,137`. `vfr.js:13`.

### 2.10 Writers of `strip.state` (for scale)

`board/strip-ops.js:446` (applySetState: NLA, sibling, SetState), `:661` (retire), `board/ops/move-strip.js:24`,
`board/ops/transfer-strip.js:98`, `board/ops/carrier-handoff.js:91`, `board/ops/pattern.js:100`,
`board/ops/convert-to-arrival.js:108`, `board/ops/divert.js:127`, `board/ops/change-flight-rules.js:79,110`,
`board/coordination.js:499` (sender on accept), `:451` (replica minted), `nla-handoff.js:41,50,54` (set, then
reverted when the PROPOSE fails), `board/ops/create-strip.js`, `board/ops/split-formation.js:78`,
`board/vfr-transfer.js:63`, undo restore (`board/strip-ops.js:278-317`).

---

## 3. How ownership is decided today

**`ownerPositionId` is the holder; the state -> role table is a second gate on the FROM state.**

- The Board's first gate is ownership: `StripOps#dispatch` requires the acting Position to be the owner (comment
  `board/placement.js:293-295`, `strip-ops.js:485-487`).
- `canActOnState` (`permission.js:180-187`) then checks the acting Position's role against the owners of the Strip's
  **current** state. `departure.js:19-36` says why: ownership "only ever meant which Position currently holds this
  Strip", and nothing stopped OPS walking a Strip through CD's, GC's and LC's work; "This table closes that gap."
- The table never assigns an owner. It is read as a permission at the sites in 2.2.

**State drives owner changes through the NLA.** Owner writes are listed in full: `board/ops/transfer-strip.js:95`,
`board/ops/carrier-handoff.js:92`, `board/ops/vfr-handoff.js:48`, `board-store.js:452,487` (consolidation),
`board/ops/create-strip.js:169`, `board/strip-util.js:116` (replica), `split-formation.js:79`.

- The NLA's transfer is a function of the FROM state: `transfersTo { state: role }` (e.g. `departure.js:213`) and the
  same role spelled again inside `computeNla` (`_handTo(ctx, ROLES.CD, …)` `departure.js:139`, GC `:150`, LC `:162`,
  AP `:195`). `invoke-nla.js:89-102` then routes to `TransferStrip`, which writes owner, Bay and state in one Mutation
  (`transfer-strip.js:94-125`). Start-up composes the transfer rows from `transfersTo` + `stateOwners`
  (`authority/transfers.js:30-36`).
- `_receiver` keeps the Strip when the owner already has the receiving role (`nla-common.js:268-269`): with one
  controller holding CD and GC as separate Positions the transfer still happens; with one Position of both roles it
  does not apply (roles are one per Position).
- Carrier: `carrier/handoffs.js` rows carry `from` roles, `to` roles, `states`, `toStripType`, `toState`; NLA buttons
  name them (`cv-launch.js:37`, `cv-recovery.js:120-126`).
- PAR: dragging into a Bay that implies ON_FINAL converts and transfers (`par-final.js:72-74`, `transfer-strip.js:44-52`).
- Replica on receipt: the receiving **role** picks the replica's state and strip type (`index.js:235-242`).

**Where the two disagree or duplicate (facts):**

1. A drag-transfer into a Bay that implies no state skips every state check: `validateBayImpliedTransition` returns
   `ok` with `impliedState: null` before `canActOnState` (`placement.js:284-285`). Nothing checks that the
   **receiver's** role owns the Strip's state. The receiver then cannot InvokeNla or SetState it (`strip-ops.js:493`,
   `set-state.js:21`). The only receiver-side check is at start-up, for topology replicas (`topology-grants.js:72-78`).
2. Consolidation moves Strips to a Position that may not own their state: `board-store.js:447-470`; the comment at
   `:476-478` says so ("which may not advance them (PENDING_CLEARANCE is not GC's to advance)"). ADR 0110's hat
   offers are the later answer (CLAUDE.md, crc-sync EFSP section).
3. Owner rows added only so a holder can Drop: HANDED_OFF owners CTR and LC (`departure.js:46-57`).
4. Receiving roles are named twice per family (`transfersTo` and the `_handTo` argument). No test was found that
   asserts they agree (`grep transfersTo tests/` hits `efsp-holdings-property`, `efsp-nla-receivers`,
   `efsp-receivers`; I did not read them in full) **[unverified]**.
5. The client keeps a full hand copy of every owner table (`js/panels/efsp/efsp-nla.js:165-267`), held by
   `crc-desktop/tests/client-mirror-parity.test.mjs` and `efsp-nla-client.test.mjs`, with no runtime caller of its
   `canActOnState`.
6. State and role are inverted in four places (role -> state): `civil-atc.js:131-133`, `carrier.js:46-48`,
   `plan-apply.js:20`, client `create-strip-origins.js:33-57`.
7. Plan vs controller ownership of a Strip's fields is also a state test (`plan-ref.js:22`, `plan-system.js:56`).

---

## 4. How Bays relate to state

### 4.1 Mechanisms

| mechanism | where | effect |
|---|---|---|
| `impliesState` (Bay key) | `facility-schema.js:131,505-508` | a bare state name, not qualified by strip type; checked against the union of all types' states |
| drag into an implying Bay = that NLA | `placement.js:247-343` | refused unless it is the NLA's to-state or `alsoLegal`; carrier handoffs and cross-Facility handoffs refused by drag (`:318-332`) |
| state change -> relocate | `placement.js:441-448`, `strip-ops.js:446-447` | moves only if the owner has a Bay whose `impliesState` equals the new state; LUAW has none, so the Strip stays under `lc-runway-queue` (comment `placement.js:422-428`) |
| `bayForImpliedState` | `facility-bays.js:68-73` | first Bay implying the state, else the first Bay that holds no strip type (fallback); callers re-check `impliesState` where the fallback is wrong (`placement.js:425-428`, `board/tofi.js:292`) |
| `bayForNewOwner` | `placement.js:394-406` | strip-type Bay, else Bay implying the state, else first Bay implying none |
| `holdsStripType` | `placement.js:235-245,271-282`; `facility-bays.js:70-78` | the Bay holds one strip type in every state; no relocate, drag never changes state; stops OVERFLIGHT INBOUND being filed under ARRIVAL INBOUND (ADR 0087) |
| `anyBay` (family) | `placement.js:18-22,264-270,395-397,442` | VFR sits in any Bay but a component view; Bays imply nothing for it |
| `vfr: true` (Bay key) | `placement.js:434-436` | the Bay a VFR Strip lands in when nobody chose one |
| `view` | `bay-kinds.js` | `coordination`, `sfa-freqs`, `final`; `sfa-freqs` Bays also imply a state (`ap-sfa=INBOUND`) |
| `capacity` | `placement.js:364-373` | PAR's final Bay; a state change into a full Bay is refused (`strip-ops.js:435-439`) |
| conversion by Bay | `par-final.js:72-74` | a drag into a Bay implying ON_FINAL converts ARRIVAL -> FINAL |
| initial state by Bay | `create-strip.js:47-55` | a new Strip takes the Bay's state; a contradicting `initialState` is refused |

### 4.2 Facility files (`crc-sync/config/efsp-facility-*.json`, e2e `crc-desktop/e2e/fixtures/facilities/efsp-facility-konya.json`)

Bays as `bayId=impliesState`, `[holds X]`, `{view}`, `(vfr)`:

- **incirlik**: OPS `ops-proposed=PROPOSED, ops-runway-status, ops-coordination{coordination}`; CD
  `cd-pending-clearance=PENDING_CLEARANCE, cd-cleared=CLEARED(vfr)`; GC `gc-pushback=READY, gc-taxi-out=TAXI(vfr),
  gc-taxi-in=TAXI_IN`; LC `lc-runway-queue=RUNWAY_QUEUE(vfr), lc-airborne=DEPARTED, lc-arrivals=HANDED_TO_TOWER,
  lc-pattern=TRAFFIC_PATTERN, lc-final=FINAL, lc-landed=LANDED`; AP `ap-inbound=INBOUND, ap-sfa=INBOUND{sfa-freqs},
  ap-departures=HANDED_OFF, ap-overflight[holds OVERFLIGHT](vfr)`; PAR `par-final=ON_FINAL{final},
  par-missed=BOLTER_WAVEOFF`; each ATC Position also has a `-coordination{coordination}` Bay.
- **center**: CTR `ctr-enroute=INBOUND, ctr-departures=HANDED_OFF, ctr-overflight[holds OVERFLIGHT](vfr),
  ctr-ap-coordination{coordination}`.
- **carrier**: CV_MARSHAL `cv-marshal-stack=STACK`; CV_PRIFLY `cv-prifly-launch=ON_DECK,
  cv-prifly-charlie=SIGNAL_CHARLIE, cv-prifly-deck`; CV_APP1/2 `cv-appN-approach=FINAL_APPROACH,
  cv-appN-pattern=CV_PATTERN`; CV_DEP `cv-dep-departures=CV_AIRBORNE`.
- **tactical**: TAC_C2 `tac-c2-tasked=TASKED, tac-c2-airborne=AIRBORNE, tac-c2-on-station=ON_STATION, tac-c2-tanker`;
  AIC `aic-on-station=ON_STATION, aic-committed`; GCI `gci-on-station=ON_STATION, gci-committed`; JTAC `jtac-mission`.
- **konya (e2e)**: Incirlik's set with `KONYA_` ids and two GC Positions (`KONYA_GC1`, `KONYA_GC2`), no GC-less
  variant.

Live states that **no Bay implies** in any file: DEPARTURE LUAW; MISSION OFF_STATION, RTB; CV_LAUNCH KILO;
CV_RECOVERY COMMENCED, DIRTY, BULLSEYE. A Strip reaching one stays in the Bay of its previous state, whose
`impliesState` then differs from the Strip's (`placement.js:422-428`; `set-state.js:99-101` warns `NO_BAY_FOR_STATE`
for a typed SetState). OVERFLIGHT and VFR never use `impliesState` (holdsStripType / anyBay).

Shared names: `INBOUND` is implied by `ap-inbound`, `ap-sfa`, `ctr-enroute` and is both ARRIVAL's and OVERFLIGHT's;
`HANDED_OFF` (`ap-departures`, `ctr-departures`) is DEPARTURE's and OVERFLIGHT's. Only `holdsStripType` keeps an
OVERFLIGHT out of them (`placement.js:236-241`).

---

## 5. Prior patches outside the towered-field flow

Each entry gives what the ADR added to the model, then its rationale, quoted briefly.

- **Center, CTR INBOUND (ADR 0014).**
  - Added: CTR joined `ARRIVAL_STATE_OWNERS.INBOUND`. A CENTER-held INBOUND gets an inhibited NLA, "use Coordinate".
  - Rationale (`docs/adr/0014-…:12`): the Position "needs to be authorized to act on it too … even though 'acting on it' now means proposing a `HANDOFF`".
  - The inhibit is now derived from "no LC in the Facility" (`arrival.js:61`).
- **AP->CTR departure coordination (ADR 0022).**
  - Added: `COORDINATION_ELIGIBLE_STATES`, CTR's Drop-only HANDED_OFF terminus in `ctr-departures`, and a multi-owner HANDED_OFF row.
  - Rationale (`0022-…:34`, a new `CENTER_TRANSFERRED` state was rejected): "`HANDED_OFF` already means exactly the right thing (owned by a Position past the point of active departure-lifecycle work, Drop-only terminus)".
  - ADR 0040 (`:9`): HANDED_OFF "is where a Strip sits for its entire enroute life".
- **Center's states in general.**
  - CTR has no lifecycle of its own. It uses ARRIVAL INBOUND (`ctr-enroute`), DEPARTURE HANDED_OFF (`ctr-departures`), OVERFLIGHT's three live states (`ctr-overflight`) and VFR TRACKED.
  - ADR 0023 (`:10`) quotes guide §12: "En-route `(flight, fix)` strip posting — Structurally different data model… Do not retrofit; design separately."
  - Planned for v2.6, CTR pickups: PENDING_CLEARANCE/CLEARED/DEPARTED, then "owner-kept HANDED_OFF" (`docs/wip/V26-PLAN-1B.md:30-33`). A `strip.pickup` flag picks a separate owner/NLA table, and "Never infer pickup-ness from the Bay" (`V26-PLAN-1B.md:9-11,26`).
- **Pop-up arrival, ConvertToArrival, overflight (ADR 0023).**
  - Added: OVERFLIGHT as a third strip type (then `TRANSITING`, with an implied-state Bay).
  - Added: ConvertToArrival, an in-place DEPARTURE@HANDED_OFF -> ARRIVAL@INBOUND.
  - Rationale (`:41`): a real type gets the tables "for free via `BLOCK_MAPS`/`STATES_BY_ROLE`/`STATE_OWNERS_BY_ROLE`".
  - Rationale (`:60,64`): "deliberately departing from guide §3.6's turnaround rule" so "there is structurally only ever one Strip and one FDR".
- **Overflight four states, `holdsStripType` (ADR 0087).**
  - Added: INBOUND -> IN_SECTOR -> HANDED_OFF, `replicaStateOnReceipt`, `senderStateOnAccept`.
  - Added: the overflight Bays stopped implying a state (`holdsStripType`).
  - Rationale (`:53-55`): "one Bay per Position holds the overflight in every live state, and the state is on the Strip. Because INBOUND and HANDED_OFF are shared names, a Bay that implied a state by name could file an overflight under ARRIVAL's `INBOUND` Bay".
  - This is the first place where display and state were decoupled.
- **Pattern work (ADR 0126).**
  - Added: the ARRIVAL state TRAFFIC_PATTERN (LC), Bay `lc-pattern`, the Blocks 9J-ENTRY/9J-OPTION steering the NLA, `alsoLegal`, and the in-place JoinPattern/LeavePattern.
  - Rationale (`:68-69`): "Why a state and not a Block: the mark has to move the Strip between Bays and steer the NLA, and per-state authority, Bay placement, the runway gate and the RWY chip already hang off the state (one mechanism, not a second)."
  - Rationale (`:89`), JO 7110.65 ¶3-8-2: the aircraft in the option is an arrival until touchdown "and thereafter as a departing aircraft".
  - Alternatives rejected (`:142-145`): a flag "would need `FINAL → HANDED_TO_TOWER` backwards, and the Pattern Rack would be a Bay with no state".
- **VFR (ADR 0146).**
  - Added: strip type VFR, TRACKED/DROPPED, no NLA, `ownerWorksEveryState`, `anyBay`, the Bay flag `vfr`, VfrHandoff, ChangeFlightRules and TerminateRadarService.
  - Rationale (`:46-49`): a flight-rules field "would have kept the VFR on the IFR lifecycle … and needed a VFR exception in each NLA table, transfer rule and Bay check".
  - Rationale (`:63`): a flight-data field "would also have been a second fact beside the strip type".
  - VFR decouples all three axes, ownership and display from state.
- **Carrier (ADRs 0064, 0156, 0157).**
  - 0064 rule (`:319-320`): state names must be globally unique because "`INELIGIBLE_STATES` and `impliesState` are role-blind string sets, so a clash would be silent". Bolter was "a drag to the Bolter Bay" (`:336`). Racks are "pattern legs, not states" (`:338`).
  - 0156 added: CV_LAUNCH and CV_RECOVERY replace MARSHAL/PATTERN/FINAL for the ship, the Case is per flight on the stack entry rather than in the state (`:25-29`), and the handoff to the Marshal converts in place.
  - 0156 rationale (`:12-15`): "three strip types whose states mean different things by Case, a recovery that has to be a new Strip".
  - 0157 added: SIGNAL_CHARLIE, the NLA `also` siblings, and TRAPPED -> CV_LAUNCH ON_DECK.
  - 0157 rationale (`:10-11`): ADR 0156's DROP "records neither the trap nor the bolter, puts a Case I flight in a 'pattern' the human says Case I does not have".
- **SFA / PAR (ADR 0117).**
  - Added: AP->PAR converts ARRIVAL@INBOUND -> FINAL@ON_FINAL. The PAR calls are records, not states. Landed converts to ARRIVAL@TAXI_IN at GC.
  - Rationale (`:111-112`): "the calls are records in either order, not a sequence of Bays, and FINAL's states are shared with the carrier".
  - Rationale (`:113-114`): "the final controller's part ends at touchdown (¶5-12-8 d, ¶5-12-9)".
- **Go-around / missed approach.**
  - LC: FINAL -> TRAFFIC_PATTERN (closed traffic, ADR 0126 `:80`).
  - PAR: BOLTER_WAVEOFF in `par-missed`, or the MISSED_APPROACH conversion back to AP as ARRIVAL INBOUND (ADR 0117 `:83-84`, ADR 0139 `:36-37`).
  - Planned in DES-V26 §5 (`docs/wip/DES-V26.md:138-156`): LC GO AROUND as a HANDOFF that lands the Strip "as an ARRIVAL in INBOUND in the receiver's inbound Bay", or KEEP.
- **Formations (ADR 0099).**
  - Added: per-family `splitEligibleStates`/`joinEligibleStates`/`groundStates`. A split copies the lead's type, state, owner, Bay and Rack (`:74`). A join retires the joiner as DROPPED with `endReason: 'JOINED'`.
  - Rationale (`:158`): "'On the ground' is the Strip state, not the track."
  - Rationale (`:214-216`, JOINED rejected): "it would add a state to every lifecycle and every table keyed by state (NLA, Bays, countability) for an end that behaves exactly like a drop."
- **MARSA (ADR 0051).**
  - Does not touch the strip state. It is its own store, with its own `ACTIVE|ENDED|VOIDED` record state (`0051-…:21-29`).
  - It touches Strips only at the drop (`_retireStrip` ends MARSA, ADR 0080 `:108-110`), and through 0099's audited `marsaReturn` label.
- **Releases (ADR 0174).**
  - Added: HELD removed, PUSHBACK -> READY, and the release as a derived wire attribute beside `nla`.
  - Rationale (`:13-14`): "Under ¶4-3-4 b a hold for release voids the departure clearance, not the push or the taxi."
  - A state was replaced by an attribute here.
- **SetState and new owners (ADR 0080).**
  - Added: SetState is owner-checked for every role. A SetState into a state the owner has no Bay for "adds an ack `warning` and moves nothing" (`:105-106`). `bayForNewOwner`.
  - Rationale, defect B7 (`:28-29`): "AIC could put a line into OFF_STATION, and leave it in a Bay that implied ON_STATION".
- **Consolidation (ADR 0110).**
  - Header: "Proposed … Not built" (`:3`). Later docs treat the hat as live (0117 `:67`, DES-V26 `:56-57`).
  - "No Strip moves when a Position is left … `ownerPositionId` unchanged" (`:18-19`).
  - Rationale, JO 7210.3EE ¶2-2-3 (`:41-44`): "Nothing in the order moves traffic from one position to another".
  - The reassignment problem it answers (`:84-85`): "PENDING_CLEARANCE and CLEARED are CD's alone …: parked". The reassignment code is still in `board-store.js:447-495`.
- **Detected airborne (ADR 0076).**
  - Added: a track-derived contact phase AIRBORNE/ON_GROUND/UNKNOWN, a per-state "expected phase" table, and the takeoff stamp on entering DEPARTED "however it got there".
  - Rationale (`:137-139`): "acceptance is the controller's `SetState`, and a hint cannot be accepted by anyone who could not have done it by hand."
  - **[judgement]** The only phase separate from `state` in the system. It is derived from the track and used only to check `state`.

---

## 6. Persisted and wire footprint of `state`

| surface | fact |
|---|---|
| Persisted Board | `state` is a `STRIP_SHAPE` key (`src/efsp/stores.js:319-322`); start-up refuses a Strip whose state its strip type lacks (`stores.js:79-80`): strict, no migration (precedent: `RETIRED_STATES` for HELD/PUSHBACK, `facility-schema.js:426-429`). Facility files name states in `impliesState` (4 shipped files + Konya fixture). |
| Wire | Strips go out whole (`wire/frames.js:43`, `{...strip, facilityId, nla}`), so `state` and `nla.toState`/`also`/`alsoLegal` are on every strip delta and snapshot; the snapshot also carries every Bay with `impliesState` (`efsp-ws.js` snapshot, `bays.push(...getAllBays)`). Record contents are not scanned by `tools/wire-surface.js` (CLAUDE.md, Wire protocol), so a change needs `npm run wire:record -- --bump`. |
| Freeze goldens | `PROJECTION.strip.core` includes `state` (`tests/freeze/freeze-lib.mjs:80-83`): every Strip record hash covers it. 83 of 117 golden files contain a strip state name (about 29,000 occurrences, `grep -o`). `table-nla.json`, `tables-permission-data.json`, `tables-permission-decisions.json`, `tables-nla-coordination-config.json` freeze the state/owner/NLA tables (`freeze-tables.test.mjs`, `freeze-table.test.mjs` read them). |
| crc-sync unit tests | 107 of 300 `tests/*.test.mjs` name a strip state literal (847 lines). |
| crc-desktop unit tests | 49 of 180 `tests/*.test.*`; parity tests hold the client copies (`client-mirror-parity.test.mjs`, `efsp-nla-client.test.mjs`, `efsp-coordination-client.test.mjs`). |
| Playwright | 43 of 74 `e2e/**/*.spec.*` name a strip state (205 lines); 12 assert a state value directly. |
| Source | crc-sync `src/`: 78 files, 273 lines with a quoted state literal. Client `app/public/js`: 45 files, 94 lines. Soak tools: 4 files. |

**[judgement]** A change to the state model's names or meaning touches every freeze golden (re-record, ADR 0095 rule:
commit separately), about a third of the unit test files, over half the Playwright specs, the persisted Board (a
delete-and-restart under the strict rule), the facility files, and a wire bump. Adding a separate field beside `state`
(phase or display) without renaming states would leave goldens' hashes unchanged only if it is kept out of
`PROJECTION`.

---

## 7. Prior discussion: separating phase / ownership / display, or justifying the coupling

### 7.1 Separation discussed (partial, per case)

No document calls `state` overloaded or conflated, or proposes a separate phase or display field. The searches covered
overload, conflat, flight phase, phase field and status field in docs/adr, docs/wip, the guide, the glossary and
docs/parallel. Separation was done piecemeal:

- **Display from state.**
  - ADR 0087 `:53-55` ("the state is on the Strip", `holdsStripType`); `docs/parallel/decisions.md:202` H75.
  - ADR 0146 `:36-38` (`anyBay`, "a Bay's implied state never applies to it").
  - DES-ROLES `docs/wip/DES-ROLES.md:215` ("A Bay's job is its `view`").
  - ADR 0080 `:105-106`: state and Bay may disagree, with a warning.
- **Ownership from state.**
  - ADR 0146 (`ownerWorksEveryState`).
  - V26-PLAN-1B `:9-11`: the owners depend on a `pickup` flag as well as the state.
- **Control from ownership.**
  - ADR 0101 `:88-90`: "The FAA (JO 7110.65 2-1-14, 2-1-15, 5-4-5, 5-4-6) … separate three things the EFSP currently fuses at ACCEPT: radar identification, communications and control."
  - `docs/parallel/research/vocabulary.md:62`: "'owner' = whoever accepted the handoff, and **control** is the separate FAA concept … Do not merge them."
- **Phase or progress facts kept off the state.**
  - ADR 0076 (a derived contact phase).
  - ADR 0117 `:111-112` (PAR calls as records).
  - ADR 0156 `:25-27` (Case on the stack entry).
  - ADR 0174 `:30-33` (the release as an attribute).
  - ADR 0099 `:214-216` (`endReason`, not a JOINED state).
- **Vocabulary only.** `docs/glossary.md:33`: "strip state (always qualified …)".

### 7.2 Coupling justified

- **The guide (`EFSPImplementationGuide.md`, repo root).**
  - §2, `:103`: "Bay membership expresses operational state."
  - §3.4, `:195`: states "shaped after … the Lincoln Laboratory prototype's Pending PDT / Ready to Taxi / Active …, the FAA WJHTC prototypes' Pending / Outbound / Inbound, and the Raytheon patent's six flight-phase bays".
  - §3.4, `:199-211`: the state table's columns are "State | Meaning | Normally owned by".
  - §3.5 rule 1, `:242`: "Where more than one action is plausible, the Strip has too many states — split it."
  - §3.5 rule 4, `:245`: every NLA reachable by drag and keyboard.
  - §8 validator, `:954`: "Every NLA target state MUST be reachable."
  - §4.4, `:432-435`: "Every Strip has exactly one `ownerPositionId` … Ownership eliminates most conflicts by construction"; `:689`: "In every prior-art system a Strip belongs to one Position and transfer is explicit". Both cite the guide's Annex §15, not the FAA.
  - §4.8.1, `:550`: "On a position relief, Strips do not move at all."
  - §3.9, `:299-301`: JO 7210.3EE ¶10-3-8, "`LUAW` as a typed State **and** the `offset` flag … Do not collapse them."
- **ADR 0010** (origin of the per-state owner table).
  - `:5`: the guide's column was unenforced.
  - `:18`: drag gating is needed, otherwise a controller could "drag the Strip directly into a Bay whose implied state matches".
  - `:24`, the rationale is an analogy: "unlike a real paper strip, which a `CD` controller literally cannot walk across the room and stamp without `OPS` first physically handing it over".
  - `:26`: auto-transfer on NLA was rejected ("would remove the controller's ability to choose *when* and *whether*").
- **Other ADRs.**
  - ADR 0126 `:68-69`: "one mechanism, not a second" (quoted in §5).
  - ADR 0146 `:46-49`: everything keys on type plus state, so a new type beats a field.
  - ADR 0064 `:319-320`: state names must be unique because `impliesState` is role-blind.
- **FAA citations found.**
  - JO 7110.65 ¶3-8-2 (ADR 0126 `:89`): the arrival/departure leg boundary, which supports the strip-type conversion.
  - ¶2-3-4 (`docs/glossary.md:29`): "separate strip layouts for arrivals, departures, overflights".
  - ¶2-3-1 (`docs/parallel/research/vocabulary.md:55`): removing strips from the boards.
  - ¶3-1-4 (`docs/parallel/research/gc-lc-consolidation.md:117-119`): LC/GC exchange information "via verbal means, flight progress strips, other written information, or automation displays".
  - JO 7210.3EE ¶2-2-3 (ADR 0110 `:41-44`): one controller per open position, and nothing moves traffic between positions.
- **Not found.** No JO 7110.65 or 7210.3 citation anywhere says that a strip's state is one position's work, or that strips pass position to position. The "normally owned by" column is the guide's (`[SOURCE-DEFINED]`, `departure.js:19`). ARRIVAL's, OVERFLIGHT's and MISSION's owner tables are marked "ours" (`arrival.js:30-32`, `overflight.js:155-159`, `mission.js:179-186`).

### 7.3 V26 docs

- "Lean panels" in DES-V26 means the runway-status and frequency panels (`docs/wip/DES-V26.md:15-16`, §6 `:158-177`), not Bays.
- V26 adds state/Bay coupling:
  - plans post "as PROPOSED in OPS's PROPOSED Bay" or "as PENDING_CLEARANCE in CD's pending-clearance Bay" (`:50-54`, implemented by `plan-apply.js:20`);
  - placement is "the Bay whose `impliesState` equals it … none → logged and skipped (never the fallback Bay)" (`docs/wip/V26-PLAN-1.md:284`);
  - the go-around lands in "INBOUND in the receiver's inbound Bay" (`DES-V26.md:138-151`).
- DES-V26 `:120-121`: "DEPARTED is the controller's … The airborne observer *prompts* …; it never sets the state."
