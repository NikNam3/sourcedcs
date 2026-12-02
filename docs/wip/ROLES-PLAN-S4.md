# Roles redo, slice 4: topology

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** who hands to whom across Facilities is facility-file configuration (`departureHandoff`, `arrivalFrom`,
`tofiPartners`, cross-Facility `consolidation`), checked at start-up, enforced by the server (a HANDOFF outside it is
refused) and sent to the client, which takes its whole Facility directory from the wire and keys its rule mirrors by
role.

**Architecture:** two lanes, file-disjoint, joined only by the wire shape fixed below. **Lane S** (crc-sync): a new
`topology.js` reads the four keys from the loaded configs and answers "where may this Position hand this Strip";
`facility-schema-topology.js` checks them; coordination, TOFI, the DEPARTED NLA and the hat offers ask `topology.js`;
the snapshot carries `facilityTopology`. **Lane C** (crc-desktop): `facility-topology.js` becomes a leaf store filled
from that frame (no static table), `roles.js` mirrors the vocabulary, every id-keyed mirror is keyed by role, and the
coordination, TOFI and `transferChoices` targets come from the topology, with a picker when there are several.

**Tech Stack:** crc-sync CommonJS on Node, crc-desktop ES modules, `node --test`.

**Spec:** `docs/wip/DES-ROLES.md` §4.2, §4.2a, §4.7, §6 slice 4, §7; ADR 0172 §4; ADR 0132 §5; ADR 0110 (the hat).
Previous slice: `docs/wip/ROLES-PLAN-S3.md`. **The human's rulings 2026-12-02:** (1a) the topology keys are
per-Position maps; (2a) the client takes Facilities, Positions, roles and topology from the wire only, no seed.

## Global Constraints

- **Branches:** `roles-s4-server` (lane S, worktree `../sourcedcs-roles-s4-server`) and `roles-s4-client` (lane C,
  `../sourcedcs-roles-s4-client`), both from local `main` with this plan committed, **after the `taxi-route` lane has merged**
  (session sourcedcs-57; it appends `9A-TAXI` to `strip-fields.js`'s GC rows, which C2 re-keys). The PUSHBACK rename
  goes after this slice, in DES-RELEASE-2's server lane. Merged by the supervisor, S first, with
  `--no-ff`. **Nothing is pushed** (DES-ROLES §5 C, §8b).
- **Lane S edits only `crc-sync/**`, lane C only `crc-desktop/**` plus `crc-sync/tests/no-position-ids.test.mjs`** (C5).
  Lane S does not touch that test; the supervisor fixes a literal it reports after the merge.
- **One commit per task**, attribution line at the end. Golden re-records are their own commit (supervisor).
- **Tests:** a task runs only the test files it writes or names (`nice -n 19`). Lanes run no full suite, no freeze,
  no Playwright (the supervisor does, after both merges).
- **No silent pick:** several candidates are a choice (server: `RECEIVER_REQUIRED` / `NOT_A_RECEIVER` from
  `receiver-pick.js`; client: a picker). Never `[0]`, `find`, "first".
- **No literal Position or Facility id** in new `src/efsp/**` or `panels/efsp/**` code; rules name `ROLES.X`.
- **Carrier lanes and Facility literals are not this slice:** `CV_APP1`/`CV_APP2` in `carrier-menu-rules.js`,
  `'CARRIER'`/`'TACTICAL'`/`'INCIRLIK'`/`'CENTER'` literals (slices 5, 6). They stay on the scan's pending list.
- **Wire:** run `npm run wire:record -- --bump` once, in S6 (the snapshot's new key and the positions entry's `role` are
  not scanned, ADR 0103). Lane C does not record.

### The topology keys (ruling 1a; one shape for both lanes)

All values are Position ids of **another** Facility, except `consolidation`, which may name either.

| key (facility file) | shape | meaning | shipped |
|---|---|---|---|
| `departureHandoff` | `{ <ownPositionId>: id \| id[] }` | where a departure leaving this Position for another Facility goes | INCIRLIK `{ "AP": "CTR" }` |
| `arrivalFrom` | `{ <ownPositionId>: id[] }` | who may hand an arrival to this Position | INCIRLIK `{ "AP": ["CTR"] }`; CENTER `{ "CTR": ["AP"] }`; CARRIER `{ "CV_MARSHAL": ["CTR", "AP"] }` |
| `tofiPartners` | `{ <ownPositionId>: id[] }` | the TOFI counterparts of this Position | CENTER `{ "CTR": ["TAC_C2", "GCI"] }`; TACTICAL `{ "TAC_C2": ["CTR"], "GCI": ["CTR"] }` |
| `consolidation` | `{ <ownPositionId>: id[] }` (existing) | who is offered the hat; may now name another Facility's Position | unchanged |

Directions by strip type (a strip-type family key `handoffDirection`, rules not config): DEPARTURE `'DEPARTURE'`,
ARRIVAL `'ARRIVAL'`, OVERFLIGHT `'BOTH'`; every other family `null` (not coordinated). Targets of a HANDOFF by
`actingPositionId` on a Strip of type T:
- `'DEPARTURE'`: `departureHandoff[acting]` (as a list);
- `'ARRIVAL'`: every Position P of any Facility with `arrivalFrom[P]` containing `acting`, in Facility display order
  then file order;
- `'BOTH'`: the union, departure targets first, no duplicates.

Behaviour (DES-ROLES §4.2a, accepted): a handoff goes to whose airspace the aircraft enters next, either way (FAA
7110.65 ¶5-4-5), so CENTER's `arrivalFrom` names AP and AP may hand an ARRIVAL back to CTR. CTR's ARRIVAL has two
targets (AP, CV_MARSHAL) and AP's two (CTR, CV_MARSHAL), so the client shows the picker for both.

### The wire (fixed; lane C builds against it)

- Every `positions` entry (snapshot, board delta, positions ack) gains `role: string` (RANGES entries `'RANGE'`).
- The snapshot gains `facilityTopology`, an array in display order, RANGES last with `displayOrder: null`:

```json
{ "facilityId": "INCIRLIK", "displayOrder": 1,
  "positions": [{ "positionId": "OPS", "role": "OPS" }, …],
  "departureHandoff": { "AP": ["CTR"] }, "arrivalFrom": { "AP": ["CTR"] }, "tofiPartners": {},
  "consolidation": { "CD": ["GC", "LC", "AP"], … }, "receivers": {} }
```
  `departureHandoff` values are always lists on the wire. RANGES' entry: its derived Positions, the other maps `{}`.
- Refusal code **`NOT_IN_TOPOLOGY`** (server `refusal-codes.js`, client `panel/refusal.js`), detail
  `<to> is not where <acting> hands a <stripType>` ("an" before a vowel, final review).
- `transferChoices` (existing, ids) also carries the cross-Facility choices of S4; the op's `toPositionId` picks.

## Review Focus

1. **A facility file whose `arrivalFrom` or `departureHandoff` names a Position of its own Facility, an unknown id, or
   a RANGE Position.** Expected: start-up stops naming the file, key and id. Test in S1.
2. **Two airfields both list `arrivalFrom: { X_AP: ["CTR"] }` and CTR holds an ARRIVAL.** Expected: the server answers
   both as allowed targets; the client shows a picker with both, nothing preselected. Tests in S2 and C3.
3. **The first snapshot has not arrived** (connecting, or a reconnect with the old directory cleared). Expected: the
   acting-as list shows "connecting" and no checkbox; nothing throws on an empty directory; the radio page still draws.
   Test in C1.
4. **A HANDOFF a controller sends to a Position they also hold (ADR 0162 self-coordination)** outside the topology.
   Expected: still `NOT_IN_TOPOLOGY`; holding both ends does not widen the topology. Test in S2 (since ¶5-4-5, AP's
   ARRIVAL to a fixture AP it also holds; AP to CTR is in the topology).
5. **CTR takes a cross-Facility hat, then a second controller signs on at that Position.** Expected: the offer goes
   away on the next positions frame, CTR's Strips stay where they were, and no Strip changes Facility. Test in S5.

---

## Lane S (crc-sync)

### Task S1: topology keys, their start-up checks, `topology.js`

**Files:**
- Create: `crc-sync/src/efsp/facility-schema-topology.js` (cross-file checks, like `facility-schema-receivers.js`)
- Create: `crc-sync/src/efsp/topology.js`
- Create: `crc-sync/tests/helpers/fixture-facilities.mjs` (move the inline TESTFIELD writer out of
  `efsp-rules-by-role.test.mjs`; `writeFacility(dir, config)`, `testfield(overrides)`, `generatedFacilities(n)`)
- Modify: `crc-sync/src/efsp/facility-schema.js` (the three new keys allowed, shape only; `consolidation` targets no
  longer checked against own Positions here, moved to the cross-file check)
- Modify: `crc-sync/src/efsp/facility-config.js` (call `checkTopology(configs, directory)` beside `checkTransfers` in
  `load` and `setFacilityConfig`; expose `topology` rebuilt in `_rebuildDirectory`)
- Modify: `crc-sync/config/efsp-facility-{incirlik,carrier,center,tactical}.json` (the shipped values in the table)
- Test: `crc-sync/tests/efsp-topology.test.mjs`

**Interfaces:**
- Produces, on `facilityConfig.topology` (rebuilt with the directory):
  - `handoffTargetsFor(actingPositionId, direction) -> {facilityId, positionId}[]` (`direction` `'DEPARTURE'|'ARRIVAL'|'BOTH'`)
  - `tofiPartnersOf(positionId) -> {facilityId, positionId}[]`
  - `hatCandidatesOf(positionId) -> string[]` (its `consolidation` list, ids of any Facility)
  - `wireTopology() -> object[]` (the snapshot's `facilityTopology`, S6)
- `checkTopology(configs, directory) -> string|null` (the first failure, `<file>: <key>.<from> names <id>, …`).

- [ ] **Step 1: Write the failing tests** in `efsp-topology.test.mjs`:
  - shipped: `handoffTargetsFor('AP','DEPARTURE')` → `[{facilityId:'CENTER',positionId:'CTR'}]`;
    `handoffTargetsFor('CTR','ARRIVAL')` → `[INCIRLIK/AP, CARRIER/CV_MARSHAL]`; `handoffTargetsFor('AP','ARRIVAL')` →
    `[CARRIER/CV_MARSHAL]`; `handoffTargetsFor('AP','BOTH')` → `[CENTER/CTR, CARRIER/CV_MARSHAL]`;
    `handoffTargetsFor('LC','DEPARTURE')` → `[]`; `tofiPartnersOf('CTR')` → `[TACTICAL/TAC_C2, TACTICAL/GCI]`.
  - refusals, each a fixture dir through `createFacilityConfig({ env: { CRCSYNC_EFSP_FACILITY_DIR } }).load()`,
    `assert.throws(…, /efsp-facility-testfield\.json: arrivalFrom\.TF_LC names TF_GC, a Position of the same Facility/)`;
    the same shape for an unknown id (`names NOPE, which no Facility has`), a RANGE id (`a range Position`), a key that
    is not the file's Position, `departureHandoff` naming two lists' duplicate, and `tofiPartners` pairing two roles
    `TOFI_COUNTERPARTS` does not pair (`CTR and AIC are not TOFI counterparts`).
  - `consolidation: { TF_LC: ['CTR'] }` loads (a cross-Facility hat); `{ TF_LC: ['TF_LC'] }` still fails (`names itself`).
  - N ≥ 10 generated Facilities, each `departureHandoff: { G<n>_LC: 'CTR' }`: loads; every `G<n>_LC` targets CTR.
- [ ] **Step 2: Run; expect FAIL** — `cd crc-sync && nice -n 19 node --test tests/efsp-topology.test.mjs`
- [ ] **Step 3: Implement** as in Files. A `departureHandoff` string is stored as a one-item list.
- [ ] **Step 4: Run** it plus `efsp-facility-schema*`, `efsp-facility-config*`, `efsp-facility-discovery*`,
  `efsp-receivers*`, `efsp-rules-by-role*`; PASS.
- [ ] **Step 5: Commit** `feat(efsp): the topology keys in the facility files, checked at start-up (DES-ROLES §4.2, ADR 0172 §4)`

### Task S2: a HANDOFF goes where the topology says, or `NOT_IN_TOPOLOGY`

**Files:**
- Modify: `crc-sync/src/efsp/authority/strip-types/{departure,arrival,overflight}.js` (`handoffDirection`), the other
  strip types `handoffDirection: null`; `authority/index.js` (validate the key; accessor `handoffDirectionOf(stripType)`)
- Modify: `crc-sync/src/efsp/facility-rules.js`, `required-rules.js` (`handoffTargets(actingPositionId, stripType)`)
- Modify: `crc-sync/src/efsp/board/coordination.js` (PROPOSE of a `HANDOFF`, before `canTakeCoordination`: the target
  must be in `handoffTargets`, else `NOT_IN_TOPOLOGY`; POINT_OUT, TRAFFIC, OPERATIONAL_REQUEST, AIT unchecked)
- Modify: `crc-sync/src/efsp/refusal-codes.js` (`NOT_IN_TOPOLOGY`)
- Test: `crc-sync/tests/efsp-handoff-topology.test.mjs`

**Interfaces:**
- Consumes: S1's `topology.handoffTargetsFor`.
- Produces: rules method `handoffTargets(actingPositionId, stripType) -> {facilityId, positionId}[]` ([] when the strip
  type has no direction).

- [ ] **Step 1: Write the failing tests** (through `handleMessage`, the `efsp-ws-coordination.test.mjs` harness):
  - AP's DEPARTURE in HANDED_OFF → HANDOFF to CENTER/CTR: ok (today's flow).
  - AP's ARRIVAL in INBOUND → HANDOFF to CENTER/CTR: ok (CENTER's `arrivalFrom`, ¶5-4-5; amended 2026-12-02);
    to a fixture AP no `arrivalFrom` names it for: `NOT_IN_TOPOLOGY`, unaudited.
  - the same with the controller also Primary at CTR (Review Focus 4): ok.
  - AP's ARRIVAL → POINT_OUT to CTR: ok (free).
  - CTR's ARRIVAL → HANDOFF to CARRIER/CV_MARSHAL and to INCIRLIK/AP: both ok.
  - two fixture airfields both `arrivalFrom: { X_AP: ['CTR'] }`: CTR → either is ok; to a third AP with none: refused.
- [ ] **Step 2: Run; expect FAIL** — `nice -n 19 node --test tests/efsp-handoff-topology.test.mjs`
- [ ] **Step 3: Implement** as in Files.
- [ ] **Step 4: Run** it plus `efsp-ws-coordination*`, `efsp-coordination*`, `efsp-carrier-handoff*`,
  `efsp-self-coordination*`, `control-release-invariant*`, `efsp-refusal*`; PASS.
- [ ] **Step 5: Commit** `feat(efsp): a HANDOFF outside the topology is NOT_IN_TOPOLOGY (DES-ROLES §4.2a)`

### Task S3: TOFI counterparts from `tofiPartners`

**Files:**
- Modify: `crc-sync/src/efsp/permission.js` (`tofiCounterparts` returns `topology.tofiPartnersOf(acting)`; the role
  search and its scaffolding comment go; `TOFI_COUNTERPARTS` stays the rule S1's check reads)
- Modify: `crc-sync/src/efsp/authority/index.js:324-336` comment (rule says which roles pair, config says whom)
- Test: `crc-sync/tests/efsp-tofi.test.mjs` (add cases)

- [ ] **Step 1: Write the failing test**: a fixture TACTICAL2 Facility with `TAC2_C2` (role TAC_C2) and **no**
  `tofiPartners`: CTR's TOFI to TAC2_C2 is `VALIDATION_ERROR` `/not a valid TOFI counterpart/` (the role search would
  have allowed it); shipped CTR → TACTICAL/GCI still ok.
- [ ] **Step 2: Run; expect FAIL** — `nice -n 19 node --test tests/efsp-tofi.test.mjs`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `tofi-regime*`, `efsp-scenario-tactical*`, `efsp-permission*`; PASS.
- [ ] **Step 5: Commit** `feat(efsp): TOFI counterparts are the facility file's tofiPartners (DES-ROLES §4.2, lesson 3)`

### Task S4: a departure straight to another Facility (TESTFIELD → CTR)

**Files:**
- Modify: `crc-sync/src/efsp/authority/strip-types/nla-common.js` and `departure.js` (DEPARTED: when the Facility has no
  receiver for the transfer role and `handoffTargets(owner, 'DEPARTURE')` is not empty, the result is
  `{ toState: 'HANDED_OFF', handoffTo: [{facilityId, positionId}] }`, or `transferChoices: [ids]` with several; no
  target and no receiver stays inhibited)
- Modify: `crc-sync/src/efsp/board/ops/invoke-nla.js` (`_proposeTopologyHandoff`: in the one Mutation, set HANDED_OFF
  and run the HANDOFF PROPOSE as the owner, skipping the coordination grant (LC holds none, §4.6); a refused PROPOSE
  restores the Strip and returns its refusal; the pick goes through `receiver-pick.js`)
- Modify: `crc-sync/src/efsp/nla.js` (ctx gains `handoffTargets`), `board/placement.js` `nlaCtx` (binds it)
- Test: `crc-sync/tests/efsp-departure-handoff.test.mjs`

- [ ] **Step 1: Write the failing tests** (fixture TESTFIELD `TF_OPS TF_CD TF_GC TF_LC`, `departureHandoff:
  { TF_LC: 'CTR' }`, all staffed):
  - a DEPARTURE runs OPS → CD → GC → LC by NLA presses; LC's DEPARTED press → TF_LC's Strip `HANDED_OFF`, CTR's Board
    has a proposed HANDOFF replica; CTR ACCEPT → control at CTR; TF_LC's Drop press drops its copy (§4.6).
  - CTR unstaffed and nobody consolidated: the press is refused `NO_RECEIVING_POSITION`, TF_LC's Strip still DEPARTED.
  - `departureHandoff: { TF_LC: ['CTR', 'CTR2'] }` (a second Center fixture): the status has
    `transferChoices: ['CTR', 'CTR2']`; a press without `toPositionId` is `RECEIVER_REQUIRED`; with `'CTR2'` it lands
    on CTR2's Board.
  - shipped INCIRLIK: LC's DEPARTED still transfers to AP in-Facility (unchanged).
  - the same walk on each of 10 generated Facilities (§7).
- [ ] **Step 2: Run; expect FAIL** — `nice -n 19 node --test tests/efsp-departure-handoff.test.mjs`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `efsp-nla*`, `efsp-nla-receivers*`, `efsp-rules-by-role*`, `efsp-invoke-nla*`,
  `efsp-scenario-incirlik-l18*`; PASS.
- [ ] **Step 5: Commit** `feat(efsp): a departure handed straight to another Facility by its DEPARTED NLA (DES-ROLES §4.6, §7)`

### Task S5: the hat across Facilities

**Files:**
- Modify: `crc-sync/src/efsp/position-store.js` (constructor option `staffedElsewhere: (positionId) => boolean`,
  default `() => false`; `isStaffed`/`consolidatedAt`/`hatTakerOf` ask it for an id not in this store)
- Modify: the store builder (`stores.js` or `app/` where `PositionStore` is built: pass a lookup over every
  Facility's store through `facilityConfig.facilityOf`)
- Modify: `crc-sync/src/efsp/combination.js` (`hatOffersFor(positionStores, positionId, stripsOf)`: walks every
  Facility's unstaffed Positions whose hat-taker is `positionId`; each offer gains `facilityId`)
- Modify: `crc-sync/src/efsp/efsp-ws.js` (`positionsWire`, `offersSignature` call the new signature)
- Test: `crc-sync/tests/efsp-consol-cross-facility.test.mjs`

- [ ] **Step 1: Write the failing tests** (fixture TESTAPP `TA_LC`, `TA_AP`, `consolidation: { TA_AP: ['CTR'] }`,
  `arrivalFrom: { TA_AP: ['CTR'] }`):
  - TA_AP unstaffed owning a live Strip, CTR staffed: CTR's positions entry has
    `hatOffers: [{ positionId: 'TA_AP', facilityId: 'TESTAPP', count: 1, … }]`.
  - CTR's controller sends `efsp-set-positions { facilityId: 'TESTAPP', signedOn: ['TA_AP'] }`: ok; the offer is gone;
    the Strip's `ownerPositionId` is still `TA_AP` on TESTAPP's Board.
  - Review Focus 5: a second controller signs on at TA_AP instead; CTR's offer is gone on the next frame; no Strip
    changes Board.
  - CTR's HANDOFF of an ARRIVAL to unstaffed TA_AP with CTR on offer: delivered at TA_AP with the
    `UNSTAFFED_RECEIVER` warning (ADR 0110 §5).
  - shipped config: every existing hat offer unchanged (`efsp-consol-hat.test.mjs` still passes).
- [ ] **Step 2: Run; expect FAIL** — `nice -n 19 node --test tests/efsp-consol-cross-facility.test.mjs`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `efsp-consol*`, `efsp-position-store*`, `efsp-gclc-combination*`, `efsp-ws*`; PASS.
- [ ] **Step 5: Commit** `feat(efsp): consolidation may offer another Facility's Position the hat (ADR 0132 §5)`

### Task S6: the topology and roles on the wire; freeze tables by role

**Files:**
- Modify: `crc-sync/src/efsp/efsp-ws.js` (`positionsWire` adds `role`; `_fullSnapshotMessage` adds
  `facilityTopology: facilityConfig.topology.wireTopology()`; the stale comments on `facilities[0]` and
  `nonOwnerBlockWrites` "the client keeps ids until slice 4" go)
- Modify: `crc-sync/tests/freeze/freeze-tables.test.mjs`, `freeze-traces.mjs` (no `expandRoles`: the table goldens
  record the role-keyed tables); delete `crc-sync/tests/helpers/expand-roles.mjs` once lane C has stopped using its
  crc-desktop copy (the supervisor deletes it at the C merge if C still needs it until then)
- Modify: `crc-sync/src/wire-protocol.js`, the wire record (`npm run wire:record -- --bump`)
- Test: `crc-sync/tests/efsp-wire-topology.test.mjs`

- [ ] **Step 1: Write the failing tests**: the snapshot's `facilityTopology` deep-equals the table above for the shipped
  files (INCIRLIK, CENTER, TACTICAL, CARRIER, RANGES, in that order; RANGES `displayOrder: null`); every `positions`
  entry has the role `facilityConfig.roleOf` gives; a facility file added to the directory appears in
  `facilityTopology` after `load({ reload: true })` with no other change.
- [ ] **Step 2: Run; expect FAIL** — `nice -n 19 node --test tests/efsp-wire-topology.test.mjs`
- [ ] **Step 3: Implement**, then `npm run wire:record -- --bump`.
- [ ] **Step 4: Run** it plus `wire-protocol*`, `efsp-ws*`; PASS. (The supervisor runs `freeze` and re-records.)
- [ ] **Step 5: Commit** `feat(efsp): the topology and every Position's role on the wire (ADR 0172 §4); wire recorded`

## Lane C (crc-desktop)

Lane C builds against the wire shape above with hand-made snapshot fixtures; it never needs lane S's code to pass its
tests. A test helper `crc-desktop/tests/helpers/topology-fixture.mjs` gives the shipped `facilityTopology` as JSON
(copied from the table; after both merges the supervisor makes it read the server's `wireTopology()`).

### Task C1: the Facility directory comes from the wire (ruling 2a)

**Files:**
- Create: `crc-desktop/app/public/js/panels/efsp/roles.js` (the vocabulary: `ROLES`, `isRole`; a leaf)
- Modify: `crc-desktop/app/public/js/panels/efsp/facility-topology.js` (leaf store: `setFacilityTopology(list)`,
  `facilityIds()` in display order without RANGES, `allFacilityIds()`, `positionsOf(f)`, `facilityOfPosition(id)` (null
  for an unknown id, no RANGES guess), `roleOf(id)`, `positionsWithRole(f, role)`, `handoffTargetsFor(id, direction)`,
  `tofiPartnersOf(id)`, `hasTopology()`; `FACILITY_POSITIONS` and `shippedFacilityIds` go)
- Modify: `crc-desktop/app/public/js/panels/efsp/efsp-state.js` (snapshot → `setFacilityTopology`), `signed-on-state.js`
  (no initial table: `_byFacility` filled as Facilities appear), the importers of the old names (`radar-panel.js`,
  `radio/radio-inputs.js`, `airspace-capabilities.js`, `airspace-draft.js`, `airspace-editor.js`,
  `airspace-validate.js`, `flight-following.js`, `panel/undo-slot.js`, `panel/create-strip.js`, `ato-import.js`,
  `strip-fields.js`, `carrier-final-distance.js`), the acting-as list (`connecting` while `!hasTopology()`)
- Modify: `crc-desktop/tests/facility-topology-parity.test.mjs` (now: `roles.js` equals crc-sync's
  `authority/roles.js`; the fixture equals what the server's config would send, by reading the shipped files)
- Modify: `crc-desktop/tests/fixtures/module-graph-exports.json` (regenerate as `module-graph.test.mjs` says)
- Test: `crc-desktop/tests/facility-topology-store.test.mjs`

**Interfaces:**
- Produces (lane C's later tasks use them): the functions above; `handoffTargetsFor(positionId, direction) ->
  {facilityId, positionId}[]` with the server's ordering rule; `roleOf(positionId) -> string|null`.

- [ ] **Step 1: Write the failing tests**: before `setFacilityTopology`, `facilityIds()` is `[]`,
  `facilityOfPosition('AP')` is `null`, `roleOf('AP')` is `null`, nothing throws; after the shipped fixture,
  `facilityIds()` is `['INCIRLIK','CENTER','TACTICAL','CARRIER']`, `roleOf('CV_APP2')` is `'CV_APP'`,
  `handoffTargetsFor('CTR','ARRIVAL')` is `[INCIRLIK/AP, CARRIER/CV_MARSHAL]`; a fixture with an added `KONYA` (display
  order 5) shows it after CARRIER with no code change; Review Focus 3: the acting-as list model with no topology is
  `{ state: 'connecting', positions: [] }`, and `radio-inputs` builds its list without throwing.
- [ ] **Step 2: Run; expect FAIL** — `cd crc-desktop && nice -n 19 node --test tests/facility-topology-store.test.mjs`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `facility-topology-parity`, `module-graph`, `no-window-globals`, `radar-panel*`,
  `airspace-*`, `radio-*`; PASS.
- [ ] **Step 5: Commit** `feat(crc-desktop): the Facility directory comes from the snapshot, no static table (DES-ROLES §4.7)`

### Task C2: the rule mirrors are keyed by role

**Files:**
- Modify (the tables keep their content, keyed and valued by `ROLES.X`; every lookup goes through `roleOf(positionId)`):
  `panels/efsp/efsp-nla.js` (the `*_STATE_OWNERS`, `CARRIER_HANDOFFS`), `runway-status-rules.js`,
  `panel/create-strip.js` (`CREATE_STRIP_ORIGINS`), `combination-rules.js`, `formation-rules.js`, `divert-rules.js`,
  `pattern-rules.js`, `sfa-state.js`, `strip-fields.js` (`COMPACT_BLOCKS_BY_POSITION`, `FACE_ROW_STARTS_BY_POSITION`,
  `MTR_BLOCKS_BY_POSITION`, `ORDNANCE_WHEN_SET`), `airspace-capabilities.js`, `bay/authority-mirror.js`
  (`HAND_BACK_TO`, `TOFI_ANSWERED_BY`, `AIRSPACE_ENTRY_POSITIONS`, `CONVERT_TO_ARRIVAL_POSITIONS`), and the rest of
  the files the scan in C5 lists. A table renamed `*_POSITIONS` → `*_ROLES` where the name says Position. Both GC rows of
  `COMPACT_BLOCKS_BY_POSITION` end in `'9A-TAXI'` (taxi-route, `ba2af322`): keep it.
- Modify: `crc-desktop/tests/client-rule-tables-parity.test.mjs`, `efsp-nla-client.test.mjs`,
  `efsp-carrier-client.test.mjs`, `tests/helpers/server-config.mjs` (compare role table to role table; no
  `expandRoles`)
- Test: `crc-desktop/tests/client-rules-by-role.test.mjs`

- [ ] **Step 1: Write the failing test**: with a fixture topology adding `KONYA` (`KONYA_LC` role LC, `KONYA_GC` GC,
  `KONYA_AP` AP), each mirror answers for the KONYA Position what it answers for the shipped one of the same role:
  `canActOnState(DEPARTURE, 'TAXI', 'KONYA_GC') === canActOnState(DEPARTURE, 'TAXI', 'GC')`, the create-strip origins
  of `KONYA_AP` equal AP's, `isCombinedAtLocal` for KONYA_LC + KONYA_GC is true, the divert, formation and runway-status
  answers likewise (one `assert.equal` per table, by its exported reader).
- [ ] **Step 2: Run; expect FAIL** — `nice -n 19 node --test tests/client-rules-by-role.test.mjs`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus the three parity tests above, `efsp-*-client*`, `strip-fields*`, `runway-status*`,
  `combination*`, `module-graph`; PASS.
- [ ] **Step 5: Commit** `refactor(crc-desktop): the rule mirrors are keyed by role (DES-ROLES §4.2)`

### Task C3: coordination and TOFI targets from the topology, with a picker

**Files:**
- Modify: `crc-desktop/app/public/js/panels/efsp/bay/authority-mirror.js` (`COORDINATION_TARGETS`,
  `CARRIER_HANDOFF_TARGET`, `canHandOffToCarrier`, `TOFI_COUNTERPARTS` go; `coordinationTargetsFor(strip, primitive)`:
  HANDOFF → `handoffTargetsFor(owner, HANDOFF_DIRECTION[strip.stripType])`, the other primitives → the `'BOTH'` targets;
  `tofiTargetsFor(strip)` → `tofiPartnersOf(owner)`)
- Modify: `crc-desktop/app/public/js/panels/efsp/efsp-nla.js` (`HANDOFF_DIRECTION`, mirror of the server's
  `handoffDirection`), `bay/popovers/coordination.js` (one target: send; several: a select with no preselection, the
  send button disabled until one is chosen), `strip-menu.js`, `bay/popovers/tofi.js` (read the new functions)
- Modify: `crc-desktop/app/public/js/panels/efsp/panel/refusal.js` (`NOT_IN_TOPOLOGY` text: `Not a handoff this
  Position makes`)
- Modify: `crc-desktop/tests/efsp-coordination-client.test.mjs` (`HANDOFF_DIRECTION` parity with the server's families)
- Test: `crc-desktop/tests/efsp-coordination-targets.test.mjs`

- [ ] **Step 1: Write the failing tests**: shipped fixture: AP's DEPARTURE HANDED_OFF → `[CENTER/CTR]`; CTR's ARRIVAL
  INBOUND → `[INCIRLIK/AP, CARRIER/CV_MARSHAL]`; AP's ARRIVAL → `[CENTER/CTR, CARRIER/CV_MARSHAL]` (amended 2026-12-02, ¶5-4-5); Review Focus 2: two airfields'
  APs both naming CTR → both, in display order, and the popover model has `selected: null` and the send disabled; one
  target → `selected` is it; `tofiTargetsFor` of a CTR-held Strip → `[TACTICAL/TAC_C2, TACTICAL/GCI]`.
- [ ] **Step 2: Run; expect FAIL** — `nice -n 19 node --test tests/efsp-coordination-targets.test.mjs`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `efsp-coordination-client*`, `efsp-tofi*`, `efsp-carrier-client*`, `module-graph`; PASS.
- [ ] **Step 5: Commit** `feat(crc-desktop): coordination and TOFI targets from the topology, a picker for several (DES-ROLES §4.2a)`

### Task C4: the `transferChoices` picker

**Files:**
- Modify: the NLA button path (`panels/efsp/` file that sends `InvokeNla`; find it from `sendEfspMutation` callers with
  `kind: 'InvokeNla'`) and a popover beside `bay/popovers/` (`receiver-pick.js`): a status with `transferChoices`
  opens a list of them on press, with the Position labels; choosing one sends `InvokeNla` with `toPositionId`; Escape
  sends nothing. No preselection, never the first.
- Test: `crc-desktop/tests/efsp-transfer-choices.test.mjs`

- [ ] **Step 1: Write the failing test**: a status `{ transferChoices: ['TF_GC1', 'TF_GC2'] }`: the press model is
  `{ pick: ['TF_GC1','TF_GC2'] }` and no op is sent; choosing `'TF_GC2'` builds `InvokeNla` with
  `toPositionId: 'TF_GC2'`; a status without `transferChoices` sends at once as today.
- [ ] **Step 2: Run; expect FAIL** — `nice -n 19 node --test tests/efsp-transfer-choices.test.mjs`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `efsp-nla-client*`, `module-graph`, `no-window-globals`; PASS.
- [ ] **Step 5: Commit** `feat(crc-desktop): the controller picks the receiver when a transfer has several (ADR 0172 §3)`

### Task C5: the id scan covers `panels/efsp/**`; docs

**Files:**
- Modify: `crc-sync/tests/no-position-ids.test.mjs` (also walks `crc-desktop/app/public/js/panels/efsp/**/*.js`;
  allow-list `panels/efsp/roles.js`; same line marker; a pending list with counts for what slices 5 and 6 remove, which
  also fails when a pending file is clean)
- Modify: `docs/wip/DES-ROLES.md` §6 (slice 4 done, its calls: per-Position maps (1a), the wire-only directory (2a),
  `handoffDirection` per strip type with OVERFLIGHT both ways, AP's ARRIVAL back to CTR allowed by ¶5-4-5), ADR 0172 §4 (the
  same, and the shape table), `CLAUDE.md` (crc-desktop bullet: the directory comes from the snapshot; crc-sync bullet:
  `departureHandoff`/`arrivalFrom`/`tofiPartners`, `NOT_IN_TOPOLOGY`), `infra/RUNBOOK.md` (adding an airfield: the
  topology keys, no client release; the slice-1 deferred notes: removing a file removes the Facility, server-only
  Facilities use `displayOrder` ≥ 100)

- [ ] **Step 1: Run the extended scan; expect FAIL** listing every remaining client literal.
- [ ] **Step 2: Clear** every listed line that is not carrier-lane or Facility-literal work; put those on the pending list.
- [ ] **Step 3: Run** `cd crc-sync && nice -n 19 node --test tests/no-position-ids.test.mjs tests/no-default-facility.test.mjs`; PASS.
- [ ] **Step 4: Edit** the four docs.
- [ ] **Step 5: Commit** `test(efsp): the id scan covers the client's panels/efsp; docs for slice 4`

## Supervisor, after both merges

Run both unit suites, `npm run freeze` (re-record with `freeze:update`, own commit: the table goldens move to role
keys, the snapshot goldens gain `facilityTopology` and `role`), point C's `topology-fixture.mjs` at the server's
`wireTopology()`, delete `expand-roles.mjs` if still present, and run the e2e specs that read
`COORDINATION_TARGETS`/`TOFI_COUNTERPARTS` through `window.crc` (grep `crc-desktop/e2e`).
