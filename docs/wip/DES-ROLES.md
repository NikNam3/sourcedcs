# DES-ROLES: role-based Positions, redone on main (ADR 0132, H160)

Design, 2026-11-29. Replaces the held lane U-ROLE-POSITIONS (branch `merge/U-ROLE-POSITIONS`, `43ae06e3`, S-ARCH-85),
which is **reference only, never merged or cherry-picked**. Binding inputs: ADR 0132 (the design), H156 (tests as
properties, 50+ facilities), H160 (design for N, no literal ids, no first/default instance), the old lane's note
(`git show merge/U-ROLE-POSITIONS:docs/wip/U-ROLE-POSITIONS.md`).

## 1. Why

Adding an airfield, a second Center or any new Facility must be a config file, never a code change. Today it is not
(ADR 0132 "Context" still holds on main, 2026-11-29):

| | crc-sync `src/` | crc-desktop `app/public/js/` |
|---|---|---|
| `DEFAULT_FACILITY_ID` | 33 lines | 7 lines |
| quoted Position ids in code | 106 lines, 20 files | 115 lines, 26 files |
| quoted Facility ids (`INCIRLIK`, `CENTER`, `TACTICAL`, `CARRIER`) | 26 lines | 16 lines |

`facility-config.js` still lists the four files (`FACILITY_CONFIG_FILES`, `SHIPPED_FACILITY_IDS`), and the strip-type
rules name ids (`departure.js`: `ctx.isStaffed('CD')`, `transferTo: 'GC'`; `arrival.js`: `facilityId === 'CENTER'`,
`transferTo: 'LC'`; `cv-launch.js`: `transferTo: 'CV_DEP'`; …).

It is the base for the next plans, in this order: FACSFAC (a new role), a filed-plan Bay with IFR clearances for
CD/CTR/FACSFAC, later AI traffic (off-map neighbouring Facilities). Konya, Akrotiri and Nicosia Center become config.

## 2. Goals, non-goals, anti-goals

**Goals**
- Every Position has a role in its facility file; every rule (server and client mirror) names roles.
- Facility files are discovered; any number of Facilities, any number of Positions per role in one Facility.
- Who hands to whom is configuration, never code, and never "the first one found".
- No default Facility anywhere.
- Any number of carrier and tactical Facilities work (H160; the human's ruling 2026-11-29, 2a): no code assumes one.
- Shipped behaviour unchanged, except §4.6 and the handoff refusal in §4.2a.

**Non-goals (later plans)**: FACSFAC; the DEP role; the filed-plan Bay and clearances from it; tower-less fields'
departure release; shipping Konya/Akrotiri/Nicosia files; AI traffic.

**Anti-goals** (a failure even if tests pass)
- A rule that silently picks one of several Positions (`find`, `[0]`, "first with role").
- A literal Position or Facility id in a rule, a state table or a client mirror.
- Proof by two instances only.
- One long-lived branch that drifts from main (what killed the last attempt).

## 3. Lessons from the last attempt (what not to repeat)

1. One big branch, held for weeks; 645 commits landed on main meanwhile and new literal ids came in behind it.
2. `positionWithRole(facility, role)` assumed one Position per role and threw otherwise; callers depended on "the X".
3. Silent first picks: the client coordination target was "the first Position with the counterpart role in another
   Facility"; TOFI counterparts were a role search across all Facilities.
4. Facility literals left in place (`par-final.js`, `block-map.js`, `carrier/ato-bind.js`, `ato/ato-board.js`,
   `wire/families/carrier.js`, `airspace/jurisdiction.js` FALLBACK `CENTER`, client `strip-fields.js`,
   `carrier-final-distance.js`).
5. The source scan missed unquoted keys and Facility ids.
6. Proven with two Facilities.
7. Text stuck on the old topology ("Hand Off to AP"); Facility order hard-coded, then file-name order (golden churn).
8. Tests cut for v2 (H158). That reason is gone: this plan restores H156's tests.

## 4. Decisions

### 4.1 Identity and roles (ADR 0132 §1, §2, unchanged)
Position ids stay globally unique; start-up refuses a duplicate across files (naming both). Incirlik, Center,
Tactical and Carrier ids do not change, so Board snapshots, the Mutation log and goldens keep their ids. Each facility
file gains `positionRoles` (required for every Position, closed vocabulary in `authority/roles.js`, client mirror
`panels/efsp/roles.js`): `OPS CD GC LC AP PAR CTR TAC_C2 AIC GCI JTAC CV_MARSHAL CV_PRIFLY CV_APP CV_DEP RANGE`
(`CV_DEP` is new since ADR 0132; RANGE derived). Class (ADR 0025) stays separate.

### 4.2 The split: rules say what a role may do, config says who hands to whom
- A rule (state owners, permissions, NLA, combination, carrier handoffs) is evaluated for the **one acting Position**:
  `roleOf(acting)`, `facilityOf(acting)`.
- An NLA or handoff names the **receiving role** (`transferTo: ROLES.GC`). The receiving **Position** is resolved by
  `receiverFor(facilityId, fromPositionId, role)`:
  - exactly one Position with that role in the Strip's Facility → that Position (unique by config, not a default);
  - several → the facility file must name it in `receivers` (`{ <fromPositionId>: { <role>: <positionId> | [ids] } }`);
    a list means the controller picks (the client offers the choice; the server refuses an op naming a Position not
    in the list). Start-up refuses a facility file where a role that some rule transfers to has several Positions and
    no `receivers` entry for a Position that can transfer to it (strict, ADR 0095).
- "Is the receiver staffed" checks (`ctx.isStaffed('CD')`) take the resolved receiver, plus consolidation.
- Cross-Facility topology is config as Position ids (ADR 0132 §5): `departureHandoff`, `arrivalFrom`, cross-Facility
  `consolidation`, and new `tofiPartners` (replaces the TOFI role search, lesson 3). It is **sent to the client** in the
  snapshot so the client's coordination target comes from it; several candidates → a picker, never the first.
- `positionWithRole` (singular) does not exist. `positionsWithRole(facilityId, role)` returns a list.

### 4.2a Cross-Facility handoffs follow the topology (the human's ruling 2026-11-29, 1a)
- The coordination target for a HANDOFF is chosen from the topology only: for an arrival, every approach (or tower)
  Position whose `arrivalFrom` names the acting Position; for a departure, `departureHandoff`. One candidate resolves
  directly, several give the picker (no narrowing by destination, no airport key in the facility file).
- **The server refuses a HANDOFF to a Position the topology does not list** for that direction (a new refusal code in
  `REFUSAL_CODES`, mirrored on the client). This is new behaviour: coordination was free before. POINT_OUT, TRAFFIC
  and OPERATIONAL_REQUEST stay free (they move no control).
- A handoff goes to whose airspace the aircraft enters next, either way, per pair of Facilities (FAA 7110.65 ¶5-4-5, the
  human's ruling 2026-12-02): CENTER's `arrivalFrom` names AP, so AP may hand an ARRIVAL back to CTR (a divert, a
  return to hold at a Center fix).

### 4.3 Facility kinds instead of Facility literals
Code that asks "is this the carrier/tactical/center Facility" asks a property instead: derived from the roles it
holds (`hasRole(facilityId, ROLES.CV_MARSHAL)`), or a facility-file key where no role answers it. The airspace
jurisdiction fallback (`CENTER`) becomes a key in the airspace config naming the fallback Facility. Builder decides per
site which of the two; no Facility id literal survives in `src/efsp/**` or `panels/efsp/**`.
*Superseded in part (2026-12-08, ADR 0177 stage 2, H266): the fallback Facility is gone. Outside every jurisdiction
area is nobody's (Class G); `fallbackFacility` in `efsp-airspaces.json` stops start-up, and the Center's airspace is
the drawn area SYRIA-CENTER.*

### 4.3a N carrier and N tactical Facilities (the human's ruling 2026-11-29, 2a)
The code under the literals assumes one instance; it becomes per Facility:
- **Carrier state** (`stores.js` `facilities.get('CARRIER')`, carrier-store, marshal stack, Case, ship state): one state
  per carrier Facility, keyed by Facility id.
- **Hull binding**: each hull in `efsp-carriers.json` names its carrier Facility (a new key; strict, unknown or
  duplicate Facility stops start-up). "One hull in v1" goes.
- **Carrier wire family** (`facilityOf: () => 'CARRIER'`): the Facility of the acting Position; carrier frames carry
  their Facility id (wire change, `wire:record`).
- **PAR final / block map** (`par-final.js`, `block-map.js`, client `strip-fields.js`, `carrier-final-distance.js`):
  "afloat" is a Facility property (§4.3), not the id `CARRIER`.
- **ATO import** (`ato/ato-board.js` origin `{TACTICAL, TAC_C2, tac-c2-tasked}`, `carrier/ato-bind.js`): the imported
  missions go to the importing controller's acting Position (a TAC_C2-role Position) and its Facility's tasked Bay;
  carrier missions bind to the carrier Facility whose hull the ATO names. A controller holding TAC_C2 in two tactical
  Facilities picks (§4.2's rule: never the first).
- Client carrier panels (Marshal, PriFly, carrier map) show which carrier they are for and offer the others held, like
  the one-Facility panels in §4.7.

### 4.4 No default Facility (ADR 0132 §4)
`DEFAULT_FACILITY_ID` and every default `facilityId` parameter go, server and client. A message's Facility is its
acting Position's; a mismatch is `FACILITY_MISMATCH` (already in `refusal-codes.js` from U-FREQ-ROWS: reuse it).
`set-positions` names its Facility explicitly (the old lane's "its first Position's Facility" was a default; refuse
instead).

### 4.5 Discovery and order
crc-sync reads every `config/efsp-facility-*.json` and its `state/` override (ADR 0048); the id is the file's `facility`
key, unique. `CRCSYNC_EFSP_FACILITY_DIR` replaces the per-file env vars (update the e2e harness and soak host). Display
order comes from a facility-file key (`displayOrder`, number, unique), not from code or file names; the shipped files
get the current order, so goldens only change where the snapshot gains keys.

### 4.6 The one behaviour change
LC joins DEPARTURE `HANDED_OFF`'s owners so the tower can drop its copy after a cross-Facility `departureHandoff`
(needed for a field whose departures go straight to CTR). LC still gets no HANDOFF PROPOSE. As the old lane did.
Amended 2026-12-03 (the human's ruling, ROLES-S6-S7-QUESTIONS proof lane item 2): LC RECEIVES a HANDOFF (ACCEPT,
REJECT, CHECKED_IN, ControlRelease REQUEST; `civil-atc.js` COORDINATION_ACTIONS), so a field without approach control
takes the Center's arrival when its file names CTR in the tower's `arrivalFrom` (the letter of agreement). The replica
lands at HANDED_TO_TOWER (`replicaOnReceipt`).

### 4.7 Client
Mirrors keyed by role; labels add the Facility only when one controller holds a role in two Facilities
(`KONYA LC`); one-Facility panels (runway status, PAR, frequencies, SFA bay) show which Facility and offer the others
held. The DEPARTED button text names the resolved receiver, not "AP". The positions frame carries `role` and the
snapshot carries the topology: `npm run wire:record` (bump if the scan misses it, ADR 0103).

### 4.8 ADR
Slice 1 writes **ADR 0172** amending 0132 (0168–0171 went to the SSOT work) with §4.2 (receivers, the singular lookup removed, `tofiPartners`, topology
on the wire), §4.3, §4.5's `displayOrder` and §4.4's `set-positions` rule. 0132 gets a pointer.

## 5. Approaches considered

- **A. Rebase or cherry-pick the old branch.** About 45 conflicting source/test files against main, and lessons 2–5
  are built into it. Rejected.
- **B. Fresh redo in one lane, one merge.** Simpler to steer, but the shape that failed: a large diff away from main
  for weeks.
- **C. Fresh redo in slices, each merged into the local main (chosen by the human).** Each slice keeps main green and
  cannot drift. Cost: scaffolding between slices (ids equal roles until slice 4). Per the test-scope rule, a slice runs
  only its relevant test files (plus `freeze` when it re-records goldens). **Slices are merged locally, not pushed**: a
  push to main deploys crc-sync. One push at the end, after the full gates.

## 6. Slices

**Slice 1 is done** (branch `roles-s1`, 2026-12-02, ADR 0172). Its calls: the client `roles.js` moved to slice 4; a file
only in the facility directory adds a Facility; a Facility's id is its file's `facility` key, so removing a file removes
the Facility; the freeze golden hashing each facility file was re-recorded once (the two keys).

**Slice 2 is done** (branch `roles-s2`, 2026-12-02, plan `docs/wip/ROLES-PLAN-S2.md`). Its calls: the module-level
permission predicates are gone (`createPermission` answers for a Position); a Position with the receiving role is not a
sender; `position-store.js` needed no change; the ARRIVAL INBOUND `CENTER` literal went here (no LC receiver); a drag
to another Position's Bay is not checked against `receivers`; the client keeps id-keyed mirrors and the parity tests
expand the server's role tables (`expandRoles`) until slice 4; the client does not yet offer `transferChoices` (slice 4).
The freeze mutation goldens moved wholesale for §4.6 (one shared cmid counter); the real change is the one LC cell.

**Slice 3 is done** (branch `roles-s3`, 2026-12-02, plan `docs/wip/ROLES-PLAN-S3.md`). Its calls: the Facility follows
the acting Position (`wire/message-facility.js`), so `facilityId` on a mutation stays optional and a different one is
`FACILITY_MISMATCH`; an id of no Facility in `set-positions` is still dropped (only another Facility's Position refuses
it); `efsp-resync` without a Facility is a full snapshot. The facility-config getters throw on a missing Facility. The
client's metrics traffic view with no single acting Facility shows "pick a Facility" and keeps its picker.

**Slice 4 is done** (branches `roles-s4-server` and `roles-s4-client`, 2026-12-02, plan `docs/wip/ROLES-PLAN-S4.md`,
ADR 0172 §4). Its calls: the topology keys are per-Position maps in the facility files (`departureHandoff`,
`arrivalFrom`, `tofiPartners`, ruling 1a); the client's Facility directory is the snapshot's `facilityTopology` only,
with no static table (2a); each strip-type family names a `handoffDirection`, and OVERFLIGHT goes both ways; AP may hand
an ARRIVAL back to CTR (CENTER's `arrivalFrom`, FAA 7110.65 ¶5-4-5: the handoff goes to whose airspace comes next). A target is offered for a strip type only if that Position can take
one: a Bay that holds the type or implies its state, after its role's receipt mapping (`receipt-bay.js`); the snapshot's
`facilityTopology` positions carry it as `receives`, and the client filters by it. So an OVERFLIGHT is not offered to
CV_MARSHAL. Several receivers give the picker: a Facility select, shown only
when they span more than one Facility and with nothing preselected, then the Position (`bay/target-picker.js`, also for
`transferChoices`). Listing the destination Facility first and marking an unstaffed receiver wait for cross-Facility
staffing on the client. A field with no AP hands its departures to `departureHandoff`'s Position at DEPARTED; with no
receiver present the press is inhibited. `consolidation` may name another Facility's Position; the hat offer carries
its `facilityId`, and the client signs on with it; an offer without one is refused locally. Wire protocol 10. The id scan covers the
client's `panels/efsp/**`; the carrier panels (slice 5) and `RANGES` (slice 6) stay on its pending list.

**Slice 5 is done** (branch `roles-s5`, 2026-12-03, plan `docs/wip/ROLES-PLAN-S5.md`). Its calls: the carrier records
stay keyed by hull, and each hull names its carrier Facility (`efsp-carriers.json` `facility`, required; one hull per
carrier Facility, checked at start-up in `carrier/hull-binding.js`), so a hull id and a carrier Facility id are one to one
and the persisted records and goldens keep `hullId`. A carrier Facility is one a hull names; "afloat" is that property
(`rules.isAfloat`, `par-final.js`'s `{ afloat }`). A call that names no hull is answered only when there is exactly one
(unique by configuration, as `receiverFor`); with two it is NOT_FOUND "name the hull". The hull view carries its
`facilityId`. The carrier wire family acts for the acting Position's own hull; a named hull of another carrier is
`FACILITY_MISMATCH`, a Position of a Facility with no hull stays `NOT_HOLDING_POSITION`. A hull's lanes are its Facility's
`receivers` feed order; their radio buttons are facility-file data (`approachButtons`, carried on the `facilityTopology`
entry). An ATO import lands at the acting TAC_C2's own Facility, in its one Bay implying TASKED (`ato/ato-origin.js`;
another role is PERMISSION_DENIED, so an ATO from OPS no longer answers NOT_HOLDING_POSITION); a launch binds only to a
line naming its own hull or none. The client reads a Strip's own carrier (`carrierOfStrip`); the carrier panels read
`carrier-focus.js` (the carrier the controller acts at, else a grey pick, never the first) and its lanes from
`carrier-lanes.js`. A controller holding two TAC_C2 is offered no import (the existing rule, no silent pick). Wire
protocol stays 10 (record contents re-recorded with `--bump`). Proof: `tests/efsp-two-carriers.test.mjs` (CARRIER2 on
CVN-73 and TACTICAL2, by files only) and `crc-desktop/tests/carrier-per-facility-client.test.mjs`. The id scan's pending
list holds only slice 6's `RANGES` and `CENTER` sites. RUNBOOK: "Adding a carrier, or a second tactical Facility".

**Slice 6 is done** (branches `roles-s6-server` and `roles-s6-client`, 2026-12-03, plan `docs/wip/ROLES-PLAN-S6.md`). Its
calls: the jurisdiction fallback is one top-level `fallbackFacility` in `efsp-airspaces.json` (`"CENTER"` shipped, `null`
allowed, required; not per theater), owned by that Facility's `CTR`-role Positions (`authority/fallback-owners.js`, a
role list: no class predicate gives `[CTR]`); the snapshot carries it at its top level, and the jurisdiction section
names it ("nobody's" for null). A Bay's job is its `view`: `filed-plans` (Incirlik `ops-filed`) and `coordination`
(every `*-coordination` Bay), at most one of each per Position; no placement fallback or receipt settles a Strip in a
`filed-plans` Bay, and CreateStrip, a VFR move, ChangeFlightRules and StartFlightFollowing keep today's answers there
(`bay-kinds.js` `isComponentView`, both sides). Bay ids are unique across files and none ends `-search` or `-with`; a
placement naming a Rack its Bay lacks is refused. The topology entries carry `derived` (RANGES), which the client reads
instead of the id. An inhibited NLA status names `transferTargets`, so the grey button reads "Hand Off to AP"; with
several or none it reads "Hand Off…". No client code picks a Position silently: dot commands, undo and frequency edits
go through `acting-pick.js` (the clicked tab, else the only held Position, else a refusal; undo of an action naming no
Position is refused), airspace create/use/transit offer nothing with two candidates, PAR with several finals says "pick
a final", and the filed-plan card acts as its own Bay's Position. Scope letters may repeat across Facilities, the
filed-plan queue is unfiltered and runway status and frequencies show every Facility (known limits, Q1, Q5, Q6). The id
scan's pending list is empty, pinned so, and it knows every shipped Bay id. Wire protocol stays 10. The client's
stand-ins `withDerived` and `coordination-bays.mjs` are gone (tests read the server's own topology and `getAllBays`).
RUNBOOK: "Ids in a new file", "The jurisdiction fallback", "Racks".

**Slice 7's proof is done; its release is not** (branch `roles-s7`, 2026-12-03, plan `docs/wip/ROLES-PLAN-S7.md`; the
gates, prod's `state/` check and the push, R1-R4, are the supervisor's and still open). Each §7 bullet has its test:

| §7 bullet | covered by |
|---|---|
| TESTFIELD by a file only | `efsp-departure-handoff.test.mjs`, `efsp-nla-receivers.test.mjs` |
| two Positions of one role, `receivers`, the picker | `efsp-receivers.test.mjs`, `efsp-nla-receivers.test.mjs`; client `efsp-transfer-choices`, `target-picker`; in the UI `two-towers.spec.js` (KONYA_CD's CLEARED asks which GC, nothing preselected) |
| N ≥ 10 generated files | `efsp-fifty-facilities.test.mjs` (50 files, seeded `displayOrder` and names, a departure on the first, middle and last) |
| properties over generated holdings (H156) | `efsp-holdings-property.test.mjs` (fast-check; Board scope, NLA status, topology only, holding, every role pair, each case counted > 0; mutation-checked) |
| two carrier and two tactical Facilities | `efsp-two-carriers.test.mjs`, `efsp-two-carriers-delivery.test.mjs` (delivery through `WsHub#deliverEfsp`, ADR 0080's read scope) |
| HANDOFF outside the topology refused | `efsp-handoff-topology.test.mjs`; the topology never offers a target the rules refuse: `efsp-topology-grants.test.mjs` |
| the ADR 0132 holding walk, a server test per row | `efsp-holding-walk.test.mjs` |
| the two-tower rows as a Playwright spec | `crc-desktop/e2e/two-towers.spec.js` (KONYA_LC + LC, + AP, + CTR), run with `E2E_FACILITY_FIXTURES=e2e/fixtures/facilities` |
| the scans | `no-position-ids.test.mjs` over all of `crc-sync/src` and `crc-desktop/app/public/js` (pending list empty, Bay ids, a reasoned list of scheme words), `no-default-facility.test.mjs` |
| walk at depth 4 | R1 (the supervisor's) |

Its calls: ADR 0162's auto-accept wins over ADR 0132's "LC + CTR needs both presses" (pinned; ADR 0132's table is
stale there). The tower as a HANDOFF receiver (the proof lane's todo) is fixed by the supervisor's default (a):
start-up refuses a file whose `departureHandoff` or `arrivalFrom` would offer a Strip to a Position that can hold the
replica but takes no HANDOFF (`topology-grants.js`); `tofiPartners` and `consolidation` offer no HANDOFF and are not
checked; whether LC takes arrivals straight from CTR at a field without approach control (option b) is the human's:
ruled yes on 2026-12-03 and built (§4.6's amendment). `topology-grants.js` stays, and also refuses a target whose role
does not work the state the replica lands in (a tower holding an OVERFLIGHT at INBOUND).
Board deltas still reach every ALL-scope session (ADR 0080); only an OWNED session is filtered. The Playwright harness
owns its whole state directory (`CRCSYNC_STATE_DIR`, the facility directory inside it); `E2E_FACILITY_FIXTURES` adds
facility files at the first boot and after every reset. The property runs are `CRCSYNC_PROPERTY_RUNS` (default 50, 200
at release), replayed with `CRCSYNC_PROPERTY_SEED` and `CRCSYNC_PROPERTY_PATH` from a failure's message.

1. **Config and vocabulary.** Discovery, `CRCSYNC_EFSP_FACILITY_DIR`, `positionRoles`, `displayOrder`, `roles.js`
   (server; the client mirror moves to slice 4, where it is first imported), `roleOf`/`facilityOf`/`positionsWithRole`,
   start-up checks. ADR 0172. No rule changes. Plan: `docs/wip/ROLES-PLAN-S1.md`.
2. **Server rules by role.** `authority/**`, `permission.js`, `combination.js`, `position-store.js`, `nla.js`, carrier
   handoffs; `receiverFor` and `receivers`; §4.6. The source scan test for `crc-sync/src/efsp/**` (quoted ids,
   unquoted keys that are Position ids, Facility ids; allow-list = the roles files; line marker "not a Position id").
3. **No default Facility.** Server and client; `FACILITY_MISMATCH`; explicit `set-positions` Facility.
4. **Topology.** `departureHandoff`, `arrivalFrom`, `tofiPartners`, cross-Facility consolidation; on the wire;
   client mirrors by role; coordination target from topology plus picker; scan extended to `panels/efsp/**`.
5. **N carriers and N tactical Facilities** (§4.3a): carrier state, hull binding, carrier wire family, ATO import
   target, client carrier panels.
6. **Facility kinds and the rest of H160.** §4.3, button text, labels and one-Facility panels (§4.7), display order.
7. **Proof** (§7), then the full gates and the single push (§8).

Slices 1–4 touch the same files and run in order. Slice 5 follows 4 (it uses the topology and the Facility on the wire). Slice 6's client part may run beside slice 4's server part if the
plan finds them file-disjoint.

## 7. Proof

- `TESTFIELD` fixture (`TF_OPS`, `TF_CD`, `TF_GC`, `TF_LC`; `departureHandoff: 'CTR'`) added by a file only: a departure
  runs OPS → CD → GC → LC → CTR.
- A fixture Facility with **two Positions of one role** (two GC) and `receivers`; the client picker case.
- **N ≥ 10 generated facility files** (H160): start-up, discovery, order and a departure on each.
- **Property tests over generated holdings** (H156): any set of held Positions across generated Facilities; every op
  acts for the acting Position's Facility only, never resolves a receiver outside topology, and refuses mismatches.
- **Two carrier Facilities** (two hulls) and **two tactical Facilities** as fixtures: two Marshal stacks, two Cases,
  an ATO import into each, no frame or op of one reaching the other.
- The handoff refusal (§4.2a): a HANDOFF outside the topology is refused; with two approaches allowed, the picker.
- The ADR 0132 holding walk, each row a server test; the two-tower rows as a Playwright spec.
- Source scan (slice 2/4) and a scan for `DEFAULT_FACILITY_ID`.
- crc-sync walk at depth 4 once at the end.

## 8. Release

Before the push: the full crc-sync and crc-desktop suites, `freeze`, `walk` (depth 4), `soak:selfcheck`, sharded
Playwright (≤ 2 lanes, `nice -n 19`). **Check prod's `state/` first** (read only, `ssh sdcs-prod`): a
`state/efsp-facility-*.json` override without `positionRoles`/`displayOrder` stops start-up (no backward compatibility,
P1). If one exists, the fix to prod's state is agreed with the human before the push. Boot the new crc-sync against a
copy of prod's `state/`. A wire change means the deploy gate holds crc-sync until the next crc-desktop release
(`infra/RUNBOOK.md`); plan the crc-desktop tag with the push.

## 8a. Relation to the SSOT work (`docs/wip/DES-SSOT.md`, `docs/wip/SSOT-HANDOFF.md`)

- **Ownership does not conflict.** DES-SSOT §8a: "Facilities and Positions stay crc-sync config." This plan keeps them
  there.
- **Push order is no longer a constraint.** SSOT phases 0–5 step 2 were pushed and deployed on 2026-12-02
  (crc-desktop-v2.4.0); local `main` equals `origin/main` when this plan starts.
- **Phase 3 (sim time) may run at the same time.** It touches `mission-clock.js`, `mission-session.js`, the
  composition root and the wire; this plan touches `src/efsp/**`, `facility-config.js` and the wire. Expected
  overlap: `app.js` wiring, `wire-protocol.js` and the recorded wire surface (resolve by re-running
  `npm run wire:record`, never by hand). (Phase 3 has landed; this bullet is history.)
  One crc-desktop release can carry both wire changes.
- **Later SSOT phases edit the facility files.** D3/D4 (runway facts by ICAO and runway end: `runwayStatus`,
  `parApproaches` in `efsp-facility-incirlik.json`) and phase 5 (a Position names the published frequency service it
  works; `frequency-table.js`, `wire/families/frequency.js`, both of which this plan's slice 3 touches for
  `DEFAULT_FACILITY_ID` / `_facilityOfPosition`). This plan lands first; those phases build on `facilityOf` and the
  discovered files. This plan does not move any runway or frequency data.
- **Phase 5 step 2 has landed (frequencies in the SOT, ADR 0171).** `frequency-table.js` is gone; frequencies are
  the SOT's `frequencies.all` (`<owner>/<service>`), and the facility files hold only `frequencyOwners`,
  `positionServices` and the SFA pool's `servicePrefix`/`uses`. The roles redo builds on those keys: a Position's
  frequency is its `positionServices` entry, and REMOVE is refused on any service a Position works.
- **The filed-plan Bay (a later plan) builds on SSOT phase 4** (flight plans in the SOT, read from its stream), not
  on a new sourcedcs-web list endpoint.

## 8b. Settled after the builder check (designer's calls; the human's two rulings are §4.2a and §4.3a)

- **Carrier lane alternation stays automatic.** A role with several receivers may be resolved by a declared rule
  instead of a pick: `receivers` takes `{ "alternate": [ids…] }` (ordered list, push ordinal modulo its length), which
  satisfies the start-up check. CV_MARSHAL → CV_APP uses it with `["CV_APP1", "CV_APP2"]`; `APP_LANES`, the `% 2`
  and the ids in `marshal-stack.js` / `cv-recovery.js` go. Shipped behaviour unchanged.
- **No push of `main` during the slices.** A hotfix that must ship goes from a branch off `origin/main`
  (cherry-picked back afterwards), never from local `main`. So a slice may leave start-up checks and the wire
  half-done between merges; only the end state must be deployable.
- **Labels stay as today** (Position letters / ids). The Facility is added only when two held Positions would show the
  same label. `CV_APP1` and `CV_APP2` keep their own labels.
- **`departureHandoff` may be a list** (several Centers): one entry resolves directly, several give the picker.
- **RANGES sorts last** in the display order (it has no file to carry `displayOrder`).

## 9. Left to the builder

- Per site in §4.3: derived from roles or a facility-file key.
- The exact `receivers` shape if a flatter one is enough, provided several receivers are never resolved silently.
- How the scaffolding between slices looks.
- Which old-branch code is worth copying (the old commit order worked: server roles, then client mirrors, then goldens).
- Goldens: re-record with `freeze:update`, commit separately, never hand-merge.
