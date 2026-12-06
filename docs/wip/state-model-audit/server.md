# Server audit (crc-sync EFSP), state-model recap, 2026-12-05

Worktree `sourcedcs-v26-p1` at `ba0b1292`. Paths are relative to `crc-sync/src/` unless they say otherwise.
Builds on `docs/wip/STATE-MODEL-SURVEY.md` (the "survey") and does not repeat its file:line lists. Line counts come
from `wc -l`. "code" counts below leave out comment lines, and these files are 30-55 % comments. Lines marked
**[guess]** are guesses.

Scale: `efsp/` has 223 files and 39,667 lines. `app/` plus `surveillance/` have 2,703 lines. 107 of 303 crc-sync test
files name `computeNla`, `InvokeNla`, `impliesState` or `nlaStatusFor`.

---

## INVENTORY

Fact names are the design's: FR flight rules, PLAN plan+route, CLR clearance+release, VERT vertical, LAT lateral,
SFC surface/air, PAT pattern+approach, RID radar identification, FREQ frequency, CTL control, VFRS VFR service,
SEP separation, EMER emergency, PEND pending transitions. "not-fact" means it is in the design's "not facts of one
strip" list. "later" means Carrier or Tactical.

### Strip record (`stores.js` STRIP_SHAPE)

| feature | where | fact | keep/drop/missing |
|---|---|---|---|
| `stripType` (8 families) | `authority/index.js:80-87` | FR (IFR/VFR) plus SFC/PAT phase; the 11 conversions are gone | DROP as phase carrier. A kind may remain for the layout only **[guess]** |
| `state` (the lifecycle lists) | `authority/strip-types/*.js` | split over SFC, CLR, PAT, RID, CTL | DROP |
| `state === 'DROPPED'`, `endReason`, `joinedInto` | 83 server sites (survey) | none | **MISSING**: the end of a strip (drop, joined, RST-drop, mission reset, archive) has no home in the design |
| `ownerPositionId` (holder, first gate of every op) | `board/strip-ops.js` dispatch | CTL? RID? | **MISSING**: the design does not say who may write which fact, or whose list a strip is in |
| `bayId` / `rackId` / `orderKey` | `board/placement.js` | not-fact (manual order) | KEEP the order. Bays as **display** are **MISSING** from the design (see MISSING 3) |
| `annotations[blockId]` (append-only cells) | `board/ops/set-block.js:205`, `undo/append-only.js` | not-fact (remarks, history) | DROP the zoo and fold it into remarks plus struck-through history |
| `flags.highlight`, `flags.attention` | `board/ops/set-flag.js:3` | not-fact (colours) | KEEP |
| `flags.offset`, `flags.flipped`, `flags.removeIndicator` | same; `strip-ops.js:663` | paper gestures | DROP |
| `coordination` (one slot: primitive, state, peer*, refs, comms, control, released, releaseRequest, repair, lastForwardedEtaUtc, lastStandByAt) | `board/coordination.js`, `board/handoff-control.js` | RID + FREQ + CTL + PEND | KEEP the content. DROP the single slot and `lastForwardedEtaUtc` |
| `tofiCoordination` | `board/tofi.js` (624) | SEP / later | later (Tactical), but it shares SEP with ATC |
| `airspaceEntry` | `board/ops/approve-airspace-entry.js` | not-fact / alert | KEEP (airspace entry approval) |
| `carrierHandoff` | `board/ops/carrier-handoff.js` | later | later |
| `sfaTransfer`, `finalCalls` | `par-final.js`, `board/ops/final-call.js` | RID (PAR handoff), PAT (PAR calls) | KEEP |
| `previousLeg`, `diverts` | `convert-to-arrival.js`, `divert.js` | PLAN (destination change) | DROP; they become history |
| `vfrHandoff` | `board/ops/vfr-handoff.js` | PEND + RID | KEEP as a pending transition |
| `consolidatedFrom` | `board-store.js:447-495` | not-fact (hat) | later (it is only used for TACTICAL hand-back now) |
| `planNote` | `plan-ref.js` | PLAN | KEEP |

### Flight data (`flight-data-store.js`, 1,863 lines)

| feature | where | fact | keep/drop/missing |
|---|---|---|---|
| identity: callsign, flightSize, aircraftType, wake, equipment and suffix, tail, unit, homeStation | `WRITABLE_PATHS :129` | values | KEEP |
| identity.beaconAssigned / beaconObserved, code allocator, NewCode, AssignCode | `code-allocator.js`, `us-special-codes.js` | values (beacon codes) | KEEP |
| identity.degradation (TRANSPONDER_FAILED, MODE_C_FAILED) | `:54` | none | **MISSING** (equipment failure: no fact holds it). Guess: 7110.65 ¶5-2-? transponder/Mode C inoperative |
| identity.trackDegradationFlag (5A) + soft interlock | `:67`, `handoff-offer.js` | none | DROP (26 lines, 6 files) |
| identity.modeOne / modeTwo (no setter) | `:115` | later | DROP or later (dead fields) |
| filed.* (route, altitudes, airports, runway, P-time, ETA, arrivalFix, FRC, remarks, stereoRouteName) | `:129` | PLAN | KEEP |
| assigned.clearedRoute / clearedAltitude | `:142` | PLAN / VERT | KEEP |
| clearance.altitude / heading | `setClearance :1637`, ADR 0058 | VERT / LAT | KEEP |
| clearance.speed (9A-SPEED) | same | none | **MISSING**: speed assignment (7110.65 ch. 5 §7) has no fact |
| assigned.departureRelease, releaseTimeUtc, voidTimeUtc, voidDeadlineUtc, expectDelayMin, releaseAnsweredBy | `setDepartureRelease :1586` | CLR | KEEP |
| assigned.edctTimeUtc, callForReleaseTimeUtc and their derived windows | `:41-43,151-156`; `release/release-gate.js` WINDOWS | none | DROP (48 lines in 8 files) |
| assigned.atisCode | | value | KEEP |
| assigned.datalinkClearanceIndicator (4B, required!) | `:55` | none | DROP **[guess: no CPDLC in DCS]** (8 lines) |
| assigned.movementAreaEntryTimeUtc, taxiTimeUtc (Blocks 16/17, never filled) | `:160-161` | none | DROP (11 lines) |
| assigned.takeoffTimeUtc, timeInputs.takeoffStampedUtc | `strip-ops.js:17,352-362` | SFC (AIRBORNE stamp) | KEEP |
| assigned.landingRunway, filed.departureRunway | | SFC values | KEEP. The runway currently comes from the Rack first: see BROKEN 6 |
| assigned.patternEntry / patternOption (9J) | ADR 0126 | PAT | KEEP |
| assigned.delayInfo | | CLR value | KEEP |
| comms.workingFrequencyMhz plus transitions | `setWorkingFrequency :1502` | FREQ | KEEP |
| airspace.owner (24A CONTROLLING/USING_AGENCY) | `setAirspaceOwner :1168` | SEP? | **MISSING** or later (military airspace ownership) |
| tofi.ifrActive ('IFR' block) | `:757`, `block-map.js:214` | FR | DROP. It duplicates the strip type (BROKEN 8) |
| tofi.radarService (ACTIVE/TERMINATED) | `:1225` | VFRS / RID | KEEP as a fact. Today it duplicates the TerminateRadarService op |
| tofi.separationRegime (ATC, MARSA, USING_AGENCY, DUE_REGARD, SEE_AND_AVOID), pending, regimeEffective | `:77`, `tofi-regime-monitor.js` | SEP | KEEP ATC/MARSA/VFR. **MISSING**: DUE_REGARD and USING_AGENCY have no place in the design's SEP |
| military.ordnanceState (3G), hookRequired (3F), alertStatus (14E) | `:82-83,273` | none | **MISSING** or later (hung ordnance, arresting gear, alert/scramble) |
| military.mtr.* (9G/9H) | ADR 0062 | PLAN? | **MISSING** (MTR entry/exit has no place) **[guess: route]** |
| military.altrvRef, arInfo, fuelState, releaseAuthority, scl; mission.* | `stores.js` FLIGHT_DATA_SECTIONS | later | later (ATO, Tactical) |
| carrier.* | `setCarrier :1340` | later | later |
| planRef (noted/acked versions, rerouted, pinned) | `plan-ref.js`, `plan-post/` | PLAN | KEEP |
| provenance per path | everywhere | not-fact (history) | KEEP |
| 9A-FUEL annotation (minimum fuel, *required* on ARRIVAL) | `block-map.js:285,714` | EMER? | **MISSING**: minimum fuel is no emergency (AIM 5-5-15 **[guess, check]**), so it needs a place |

### Board ops (`board/ops/index.js`, 28 modules)

| op | where (lines) | fact | keep/drop/missing |
|---|---|---|---|
| CreateStrip | `create-strip.js` 220 | all | KEEP. DROP "initial state from the Bay" (`:47-55`) |
| MoveStrip | `move-strip.js` 39 | not-fact (order) | KEEP the order. DROP the state write (`:24`) |
| SetBlock | `set-block.js` 228 | every fact, through one grammar | KEEP as the command line's back end |
| TransferStrip | `transfer-strip.js` 181 | RID/CTL/PEND | KEEP the content. Intra-tower transfer (CD to GC to LC) is **MISSING** from the design (MISSING 5) |
| SetFlag | `set-flag.js` 16 | colours | KEEP highlight/attention. DROP offset/flipped/removeIndicator |
| SetState | `set-state.js` 120 | none | DROP (typed state; the facts' own transitions replace it) |
| InvokeNla | `invoke-nla.js` 157 | PEND | DROP |
| Undo | `undo.js` 282, `undo/` 485 | not-fact | KEEP |
| DropStrip | `drop-strip.js` 26 | end of strip | KEEP (see MISSING 2) |
| HANDOFF | `coordination.js` | RID + PEND | KEEP |
| POINT_OUT | same | PEND | KEEP |
| TRAFFIC | same | none | DROP |
| OPERATIONAL_REQUEST (+ STAND BY) | same, `board/coordination.js:386` | PEND | KEEP as a pending transition. STAND BY is **MISSING** from grant/UN |
| AIT (+ `aitAuthorized`, controlModel AT_ACCEPT) | same, `primitives.js` | none | DROP |
| ControlRelease (released switch, releaseRequest) | `control-release.js`, `handoff-control.js:286` | CTL | KEEP (ADR 0122). Rename it away from "release" |
| TOFI | `tofi.js` 44 + `board/tofi.js` 624 | SEP / later | later |
| ConvertToArrival | 158 | PLAN (return to field) | DROP; it becomes a destination change |
| JoinPattern / LeavePattern | `pattern.js` 123 | PAT | KEEP as PAT transitions. DROP the strip-type conversion |
| Divert | `divert.js` 157 | PLAN | KEEP as a destination change. DROP ARRIVAL/OVERFLIGHT conversion |
| ApproveAirspaceEntry / ClearAirspaceEntry | 87 + 32 | alert / not-fact | KEEP |
| CarrierHandoff | 144 | later | later |
| FinalCall | 97 | PAT (PAR calls) | KEEP |
| SplitFormation / JoinFormation | 121 + 108 | not-fact (formation) | KEEP. DROP the state-eligibility tables |
| StartFlightFollowing / CancelFlightFollowing | 105 + 23 | VFRS | KEEP |
| TerminateRadarService | 47 (it drops the strip) | VFRS + RID | KEEP as a VFRS transition. Ending the strip is separate |
| VfrHandoff | 187 + `vfr-transfer.js` 102 | RID + PEND | KEEP. It merges with HANDOFF (BROKEN 9) |
| AssignCode / NewCode | 20 + 46 | values | KEEP |
| ChangeFlightRules | 141 | FR | KEEP as an FR transition. DROP the strip-type conversion |

### Other stores, ops and wire families

| feature | where | fact | keep/drop/missing |
|---|---|---|---|
| Departure release: RequestRelease, AnswerRelease, SetReleaseMode; auto request; unstaffed revert; SELF source | `release/` (~1,000 lines) | CLR + PEND | KEEP. The design differs: see CONFLICT 1-2 |
| Runway status machine, runway change, inspection, PAR approach, active runway | `runway-status*.js` (471 + 827) | not-fact (runway status) | KEEP. It is already a separate machine |
| Alert pad, hot cargo pad, scramble | `runway-status-store.js`, `alert-scramble.js` 136 | none | **MISSING** or later (military) |
| Airspace store: bookings, activation, transits (ADR 0128), jurisdiction | `airspace-store.js` 1,168, `airspace/` | not-fact | KEEP |
| Correlation store and reconciler | 606 + 416 | not-fact | KEEP. DROP INELIGIBLE_STATES (it becomes an SFC read) |
| MARSA | `marsa-store.js` 748 | SEP relation | KEEP |
| Frequency store, SFA pool, service frequencies | `service-frequencies.js`, `sfa*.js` | FREQ + adaptation | KEEP |
| Plan posting | `plan-post/` (~770) | PLAN | KEEP |
| Stereo routes | `stereo-routes.js` 240 | PLAN | KEEP |
| ATO ingest/board | `ato/` (~2,450) | later | later |
| Carrier | `carrier/`, `carrier-store.js` (~3,500) | later | later |
| Position store, hat offers, read scope, receiver pick, self-held, combination | `position-store.js`, `read-scope.js`, `receiver-pick.js`, `self-held.js`, `combination.js` | not-fact | KEEP |
| Audit, mutation log, archive, mission reset, metrics, traffic count | `board/audit.js`, `mutation-log.js`, `archiver.js`, `mission-reset.js`, `metrics.js` 1,057, `traffic-count.js` 762 | not-fact | KEEP. Traffic count and metrics re-key from state to SFC |
| Time chains | `time-chains.js` 107 | not-fact / alert | KEEP |

### Monitors and alerts

| feature | where | fact | keep/drop/missing |
|---|---|---|---|
| NLA inhibit clock | `nla-status-monitor.js` 141 | none | DROP |
| Forwarding obligations: ADVANCE_FORWARDING, ETA_REVISION, AMENDMENT_INSIDE_30MIN, DATA_ONLY_VERIFICATION | `forwarding-obligations.js:44-90,180-210` | none | DROP |
| Obligations kept: VOID_TIME_EXPIRED, UNACTIVATED_AIRSPACE_ENTRY, CONTROL_UNCOVERED, CONTROL_REPAIRED, NOT_CHECKED_IN, IN_AIRSPACE_NOT_CHECKED_IN | same file | alerts on CLR, CTL, FREQ | KEEP (they read one or two facts) |
| Conformance (HDG, ALT, glidepath) | `conformance.js` 439 | alert on VERT/LAT/PAT | KEEP |
| Conflict alert (with suppress), MCI | `../conflict-alert.js` 411, `ws-hub.js` | alert | KEEP |
| Airspace entry alert | `airspace-entry-alert.js` 347 | alert | KEEP |
| Surveillance hints: AIRBORNE?, STALE | `surveillance-hints.js` 164 | alert on SFC | KEEP. DROP the EXPECTS state table and read SFC instead |
| LUAW while combined | `combination.js`, `efsp-ws.js:353` | alert on SFC + staffing | KEEP |
| Track control (whose scope a conflict alert shows on) | `track-control.js` 62 | RID/CTL | KEEP. It reads the AIT/TRAFFIC rows today |
| TOFI regime monitor, regime locator | 120 + 35 | SEP / later | later |
| Handoff guards (empty seam) | `handoff-guards.js` 27 | none | DROP (dead: "Empty today", its own header) |
| PAR monitor | `surveillance/par-monitor.js` 242 | PAT | KEEP. Today it selects by Bay (BROKEN 6) |

### Server side of dot commands

The server has no dot-command parser. The client's `.drop` and typed-state commands reach the server as DropStrip and
SetState (`strip-ops.js:639`, `drop-strip.js:7`). The command line keeps DropStrip. SetState goes away.

---

## MISSING

1. **Speed assignment.** The design's VERT and LAT have no speed (9A-SPEED, `clearance.speed`, ADR 0099 §3). It is in
   7110.65 ch. 5 §7.
2. **End of a strip.** Drop, `endReason` (JOINED, RADAR_SERVICE_TERMINATED, mission reset) and archive retention.
   "Done" is the most read property in the code (83 server sites). The design needs one answer, for example a
   `live` property owned by no fact, or the end of SFC/VFRS.
3. **Display: who sees a strip, and where.** The design never mentions Bays.
   - Today a strip's Bay and Rack also decide facts: the SFA Rack *is* the frequency (`strip-ops.js:377`), the runway
     Rack *is* the runway (`runway-status.js:191`), the coordination Bay makes a strip a replica (`strip-ops.js:474`,
     `board/coordination.js:120-124`), and a Bay with `capacity` gates the PAR final.
   - The design needs a rule such as "Bays are filters over facts, set by adaptation" (the handoff's stage 1).
4. **Who may write which fact (the edit gate).**
   - Today there are four gates: holder (`ownerPositionId`), per-role op grants (D21, `authority/positions/*.js`),
     the per-state owner table, and the control-axis interlock while a handoff is open (`block-map.js:700`
     `controlAxisFor`, `handoff-control.js:376` `checkControlAxis`).
   - The design only says this for pending transitions ("only this position may make").
   - Required: a rule like "CTL's holder writes VERT, LAT and CLR; adaptation grants per role". The 7110.65 rule that
     changes during a pending handoff need the receiver's approval (research, Control) belongs there too.
5. **Intra-Facility passing with no radar handoff** (CD to GC to LC, LC to GC after landing). Today this is
   TransferStrip through the NLA. The design's RID handoff does not cover tower positions. Guess: CTL plus FREQ ("contact
   tower"), but it needs to be said. 7110.65 ¶3-1-4 is coordination through strips.
6. **Facts per flight or per Facility strip.**
   - Today flight data is shared, and each Facility has its own Strip and a replica minted on PROPOSE. The two are kept
     in step by hand (`handoff-control.js:162` `receiveHandoffRecord`).
   - The design must say which facts live on the flight (PLAN, CLR, VERT, LAT, FREQ, CTL, RID holder) and which on a
     Facility's view (PAT at a field, manual order, colours, remarks).
7. **STAND BY as an answer to a pending transition** (`board/coordination.js:386`, OPERATIONAL_REQUEST). 7110.65
   ¶7-8-4's "standby" also counts as comms established (research).
8. **Lost communications / NORDO.** The research's FREQ has LOST. Neither today's code nor the design holds it (7600
   is only a reserved code, `code-allocator.js:36`).
9. **Minimum fuel** (9A-FUEL, a required ARRIVAL block, `block-map.js:285`). It is not an emergency, so EMER does not
   cover it.
10. **Equipment degradation** (`identity.degradation`: transponder or Mode C failed). This is separate from the 5A
    flag, which is dropped.
11. **Separation regimes DUE_REGARD and USING_AGENCY** (`flight-data-store.js:77`), and the airspace owner (24A). The
    design's SEP lists ATC, MARSA and VFR only. They could wait for Tactical, but SEP must be able to hold them.
12. **Military fields with no fact**: ordnance (3G, hung ordnance advisory), hook (3F, the arresting-gear check
    against the runway), alert/scramble status with the alert and hot-cargo pads, and MTR entry/exit (9G/9H). Mark each
    "later" or fold it into PLAN or remarks.
13. **Who owns a strip's fields: the plan or the controller.** Today that is a state test (`plan-ref.js:22`
    PLAN_OWNED_STATES, `plan-system.js:56`). The plan fact needs a state for it (for example "posted, not yet cleared").
14. **The tower's own hold, and who holds it.** The design adds both. Today they do not exist: since ADR 0174 a hold
    is only the release Position's HOLD_FOR_RELEASE answer, recorded in `releaseAnsweredBy`. This is new code.
15. **Holding, approach clearance, DCT trimming the route.** The design adds all three. Today the server has no HOLD,
    no approach-clearance record and no route trim (the clearance is only altitude, heading and speed). This is new code.

## CONFLICT

1. **The release switch.**
   - The design has one switch, automatic or required.
   - Today the switch is per runway end, keyed `<ICAO>/<end>` (`release/release-store.js` header, ADR 0174,
     DES-RELEASE-2 §3.2). `release-unstaffed.js` also reverts every ON_REQ end to AUTO when no release Position is left
     (H189).
   - Which ruling stands needs a decision.
2. **When the release is asked.**
   - In the design, under "required", CAF stamps HFR and raises the request.
   - Today the request opens by itself when the flight is queued or in LUAW at LC (`release-auto-request.js`), and CAF
     writes no hold.
   - The design moves the moment from the runway to the clearance. FAA check is the FAA lane's job.
3. **Who answers the release.** The design gives it to "the departure radar function". Today it is the LC's AP
   receiver, else the topology's `departureHandoff` (`release-position.js:41-50`), which agrees. But
   `plan-routing.js:45` picks "its first OPS/CD/AP/CTR" (`const [positionId] = positionsWithRole(...)`). That breaks
   the standing "never the first" rule (ADR 0172 §3), and it does so today.
4. **TerminateRadarService drops the strip** (`terminate-radar-service.js:16`). Under the design RST is a VFRS
   transition, and a strip that ends is a separate matter (MISSING 2).

## BROKEN TODAY

Each item says whether the fact-machine design fixes it.

1. **The phase is answered 11 times, and "done" 131 times** (survey 2.1). **Fixed** by SFC plus one end property.
2. **Receiving roles are named twice**: `transfersTo` and `_handTo(ROLES.X)` in each `computeNla`. **Fixed**: the
   NLA tables go.
3. **The drag skips the receiver check** (`placement.js:284`). The receiver then cannot act on the strip. **Fixed**
   once Bays imply nothing.
4. **Owner rows exist only so the holder can drop** (DEPARTURE HANDED_OFF: CTR, LC; `departure.js:46-57`). **Fixed.**
5. **One coordination slot per strip** (`board/coordination.js:111`: "already has an open coordination link").
   - A point-out cannot run beside an open handoff, and a release request is a second, separate mechanism.
   - Coordination can only start from one state per strip type (`:107`).
   - **Fixed** if pending transitions are a list keyed by fact, not one slot.
6. **Display decides facts on the server.**
   - The Rack decides the runway (`runway-status.js:191` RACK beats FLIGHT_DATA).
   - The SFA Rack writes the frequency (`strip-ops.js:377`).
   - The coordination Bay decides replica-ness (`board/coordination.js:120`).
   - The PAR monitor samples by `bayId` (`surveillance/par-monitor.js:96`), and the final Position comes from `view:
     'final'` (`final-position.js`).
   - **Fixed only if** the design states that the runway, frequency and approach are facts and Bays only filter. It
     does not say so yet.
7. **Two strips per flight kept in step by hand** (replica plus `receiveHandoffRecord`, peer-gone and repair paths,
   `assertControlInvariant`, `CONTROL_REPAIRED`). **Not fixed** unless MISSING 6 is answered with "facts on the flight".
   Then most of `board/coordination.js` (527) and part of `handoff-control.js` (558) shrink **[guess: about 500 lines]**.
8. **Flight rules are written twice**: strip type VFR/IFR and the typed `tofi.ifrActive` ('IFR' block). Radar service
   is also written twice: `tofi.radarService` and the TerminateRadarService op. **Fixed** by FR and VFRS.
9. **Two handoff mechanisms**: VFR uses `vfrHandoff` and `vfr-transfer.js`, IFR uses the coordination replica.
   **Fixed** by one RID machine plus PEND.
10. **The strip type is a phase carrier**: 11 in-place conversions, and the state-name collisions (INBOUND,
    HANDED_OFF, FINAL) that forced `holdsStripType` and the globally unique carrier names. **Fixed** for ATC. The
    carrier conversions stay until later.
11. **Hand-kept parity copies on the server side of a client mirror.**
    - Kept: `block-map.js` (418 of its 736 lines are comments; mirrored by `strip-template.js`), the owner tables (in
      `js/panels/efsp/efsp-nla.js`, no run-time caller), `alert-scramble.js`, `vfr.js`, the formation `groundStates`,
      combination, divert, pattern and runway-status rules.
    - About 35 parity or mirror tests are in `crc-desktop/tests`.
    - **Partly fixed**: the NLA and owner copies go. The rest stay unless the client stops deciding rules (goal 4).
      Better: the server sends each fact's legal transitions, as it does `nla` today, and the client reads them.
12. **The consolidation reassignment code is mostly dead.** `reassignPositionStrips` / `returnConsolidatedStrips`
    (`board-store.js:447-495`) are now reached only for TACTICAL hand-back (`efsp-ws.js:461-473`). Survey §3 item 2 is
    stale. Not part of the design; tidy it with Tactical.
13. **`handoff-guards.js` is an empty seam** (it says so itself), and `dataOnly` is set only by a test fixture
    (`forwarding-obligations.js:32-37`). **Fixed** by cutting them.
14. **The control-release name clashes with the departure release** (`ControlRelease`, `coordination.released`,
    `releaseRequest` versus `release/`). Not a design issue. Rename it when CTL is built.

## CUT

The numbers are rough. They are whole files or the named part, and comments are included.

| what | files / part | lines |
|---|---|---|
| NLA and its inhibit clock | `nla.js` 133, `nla-also.js` 47, `nla-handoff.js` 79, `nla-status-monitor.js` 141, `authority/strip-types/nla-common.js` 94, `board/ops/invoke-nla.js` 157, `board/rule-rack.js` 99, the NLA part of `strip-ops.js` (`:478-635`, ~155), `computeNla` in departure (78), arrival (66), overflight (13) | ~1,060 |
| State lists, owners, transfers and eligibility for ATC | rest of `departure.js`/`arrival.js`/`overflight.js`/`vfr.js` (~330), `authority/transfers.js` 59, the state part of `topology-grants.js` (~40), the state tables in `authority/index.js` (~200 of 384), `canActOnState` (~30) | ~660 |
| Bays implying state | `placement.js` implies/fallback/relocate/bayForNewOwner/stripType/anyBay (~205 of 451), `facility-bays.js` (~30), `receipt-bay.js` (~40), `facility-schema.js` impliesState/RETIRED_STATES (~30), create/move/transfer state writes (~40), `set-state.js` 120 | ~465 |
| Strip-type conversions | `convert-to-arrival.js` 158, the conversion parts of `pattern.js` (~70), `par-final.js` (~50), `divert.js` (~60), `change-flight-rules.js` (~90), `facility-rules.js` conversionFor (~15) | ~440 |
| Scattered per-state lists | survey 2.1/2.4/2.5: `release-for`, `plan-system`, `plan-decide`, `strip-ops` airborne, `alert-scramble`, `runway-status` gated states, `combination`, `surveillance-hints` EXPECTS, correlation INELIGIBLE, traffic-count countable, `plan-ref` | ~150, replaced by fact reads |
| Annotation zoo and paper gestures | annotation blocks in `block-map.js`, the annotation branch of `set-block.js`, offset/flipped/removeIndicator | ~120 code, plus a shrinking `block-map.js` **[guess: 736 to ~250]** |
| EDCT and call for release | `flight-data-store.js` constants, derived fields and setField branches; `release-gate.js` WINDOWS | ~70 |
| 5A, 4B, Blocks 16/17 | `trackDegradationFlag` and its interlock, datalink indicator, unpopulated times | ~50 |
| TRAFFIC, AIT, the STAND BY branch moving to PEND | `primitives.js` rows, `op-kinds.js`, AIT branches in `board/coordination.js` and `handoff-control.js` (AT_ACCEPT), `track-control.js` | ~60 |
| Dropped forwarding obligations | the four types plus their pending/met tables in `forwarding-obligations.js`, `dataOnly`, `lastForwardedEtaUtc` | ~130 |
| Dead seams | `handoff-guards.js` 27 | ~30 |
| **Total, fairly sure** | | **~3,200 lines** (about 8 % of `efsp/`) |
| If facts live on the flight (MISSING 6) | replica sync in `board/coordination.js` / `handoff-control.js`, receipt Bays | **+ ~500 [guess]** |

New code needed: one small module per fact plus the PEND list. Guess: 14 machines of 40-100 lines each, about 1,000
lines. The net is about 2,000 to 2,700 lines fewer.

Tests: 107 of 303 crc-sync test files touch NLA, impliesState or SetState. Every freeze golden that holds `state` is
re-recorded (survey §6). The four `tables-*` / `table-nla` goldens go.

## GOAL RISK

**Goal 2: counts, defaults, literals, one field.**
- **One tower field per Facility.** `runwayStatus.airportIcao` is a single value. `release-position.js:31`
  `airfieldOf(facilityId)`, `plan-routing.js:43` "own field" and `facility-rules.js:183` `fieldAirport` all return one
  field. A RAPCON with satellite tower fields, or a Facility with two towers, cannot be adapted.
- **First-found pick.** `plan-routing.js:45` takes the first Position with the role (CONFLICT 3).
- **A Facility default by another name.** `airspace/fallback-facility.js`: one named Facility owns all uncovered
  airspace. The openAIP round is meant to remove it.
- **Single-value configuration.** One SFA jurisdiction per Facility (`facility-schema.js:211`). One coordination Bay
  per Position.
- **Fixed sets.**
  - Eight strip-type families are registered in a fixed order (`authority/index.js:80-87`). Under the design FR has two
    values plus SVFR (research), and the families go.
  - Fixed state sets: `PATTERN_ENTRIES`, `SEPARATION_REGIMES`, `RADAR_SERVICE_STATES` (`flight-data-store.js:59-83`).
    They are fine as fact values.
- **Role literals.**
  - Rules name roles (`ROLES.LC` 38 times, `ROLES.AP` 20, `ROLES.GC` 15, `ROLES.OPS` 15, `ROLES.CD` 12, `ROLES.CTR`
    14), which the goals allow.
  - But `civil-atc.js` (34) and `departure.js` (16) hard-wire the tower flow (OPS to CD to GC to LC to AP). The design's
    pending-transition targets must come from adaptation (`receiverFor`), not from a role literal in a machine.
- No literal Position or Facility ids were found (the `no-position-ids` and `no-default-facility` tests guard this).

**Goal 3: I/O tangled with rules.**
- Rule modules do no file I/O. `fs` appears only in config loaders, `index.js`, `metrics.js`, `traffic-count.js` and
  `mutation-log.js`, and no rule module uses timers.
- But the rules live inside stores and Board classes that write and audit:
  - `flight-data-store.js` validates, derives (void deadline, EDCT windows, wake) and stores in one class.
  - `handoff-control.js` takes `audit` and `mutationLog`.
  - The release rules are split well: `release-gate.js` is pure, and the store "decides nothing". It is the model for
    the fact machines.
  - `runway-status.js` (pure) plus `runway-status-store.js` is the other good model.
- Staffing rules sit in the wire handler: `efsp-ws.js` `staffingChanged` (hat offers, LUAW-on-runway warnings,
  hand-back).
- `createEfsp` in `efsp/index.js:105-480` is a 375-line composition function.

**Goal 4: rules in the UI, or display deciding rules.**
- On the server, Bays and Racks decide facts (BROKEN 6).
- On the client, the copies above are rule copies and stay until the server sends the legal transitions.

**God files (over ~300 lines).** "code" excludes comments.

| file | lines | note |
|---|---|---|
| `efsp/flight-data-store.js` | 1,863 (code 1,144) | validation, derivations, beacon, TOFI, military, carrier, ATO, release, formation: split per fact |
| `efsp/airspace-store.js` | 1,168 | |
| `efsp/metrics.js` | 1,057 | |
| `efsp/runway-status-store.js` | 827 | |
| `efsp/carrier/marshal-stack.js` | 795 | later |
| `efsp/efsp-ws.js` | 793 (code 523) | wire plus staffing rules |
| `efsp/traffic-count.js` | 762 | |
| `efsp/marsa-store.js` | 748 | |
| `efsp/block-map.js` | 736 (code 318) | mostly comments; per-type copies |
| `efsp/carrier-store.js` | 733 | later |
| `efsp/board/strip-ops.js` | 728 | dispatch, NLA, retire |
| `efsp/index.js` | 712 | `createEfsp` is 375 lines |
| `efsp/ato/ato-sets.js` | 628 | later |
| `efsp/board/tofi.js` | 624 | later |
| `efsp/correlation-store.js` | 606 | |
| `efsp/board-store.js` | 571 | |
| `efsp/board/handoff-control.js` | 558 | |
| `efsp/ato/ato-board.js` | 552 | later |
| `efsp/board/coordination.js` | 527 | |
| `efsp/facility-schema.js` | 521 | |
| `efsp/ato/ato-mapping.js` | 487 | later |
| `efsp/runway-status.js` | 471 | |
| `efsp/board/placement.js` | 451 | |
| `efsp/stores.js` | 448 | |
| `efsp/conformance.js` | 439 | |
| `efsp/airspace-schema.js` | 420 | |
| `efsp/correlation-reconciler.js` | 416 | |
| `efsp/undo/undo-history.js` | 397 | |
| `efsp/authority/index.js` | 384 | |
| `app/monitors.js` | 370 | |
| `efsp/forwarding-obligations.js` | 352 | |
| `efsp/airspace-entry-alert.js` | 347 | |
| `efsp/permission.js` | 336 | |
| `efsp/airspace/jurisdiction.js` | 304 | |
| `ws-hub.js` | 916 | |
| `grpc-client.js` | 885 | |
| `conflict-alert.js` | 411 | |
| `app.js` | 321 | |
| `coverage.js` | 311 | |

That is 34 files in `efsp/`, `app/` and `surveillance/` together with 6,631 lines over the line, plus five at the top
of `src/`.
