# Roles redo, slice 2: server rules by role

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** every server rule in `crc-sync/src/efsp/**` names roles, never Position ids; a rule's receiving Position comes
from configuration (`receiverFor`, the facility files' `receivers`), never from code or "the first one found"; LC owns
DEPARTURE `HANDED_OFF` (DES-ROLES §4.6); a source scan keeps literal Position ids out of `src/efsp/**`.

**Architecture:** the authority tables (`authority/**`) are keyed by role (`[ROLES.GC]`) and name roles as values. The
module-level permission predicates go; `createPermission({ classOf, directory })` returns the Position-facing predicates
(same names, same `(actingPositionId, …)` signatures), each of which looks the role up once. A new
`authority/transfers.js` lists every (from roles → to role) transfer the rules can make, so start-up can check the
facility files' `receivers` against it. `facility-directory.js` gains `receiverFor` and `feedOrder`; a new
`facility-schema-receivers.js` checks the key. Shipped behaviour is unchanged except §4.6: in the shipped files every
role but `CV_APP` has one Position per Facility, and `CV_APP` is resolved by the declared `alternate` rotation.

**Tech Stack:** crc-sync CommonJS on Node, `node --test`; two crc-desktop parity tests and one client table.

**Spec:** `docs/wip/DES-ROLES.md` §4.2, §4.6, §6 slice 2, §8b; ADR 0172 §3 (receivers). Previous slice:
`docs/wip/ROLES-PLAN-S1.md` (`authority/roles.js`, `facility-directory.js`). Reference only, never merged or
cherry-picked: `git show merge/U-ROLE-POSITIONS:<path>` (its `permission.js` `createPermission`, `carrier/handoffs.js`,
`tests/no-position-ids.test.mjs`).

## Global Constraints

- **Branch:** `roles-s2` in worktree `../sourcedcs-roles-s2`, from local `main` with this plan committed. Merged into
  local `main` by the supervisor with `--no-ff`. **Nothing is pushed** (DES-ROLES §5 C, §8b).
- **One commit per task**, ending with the session's attribution line. Golden re-records are their own commit.
- **Tests:** a task runs only the test files it writes or names (`nice -n 19`); the supervisor runs the rest.
- **Roles are written `ROLES.X`** (from `authority/roles.js`) as values and `[ROLES.X]` as keys, everywhere in
  `src/efsp/**`. A bare `'GC'` or `GC:` is a Position id to the scan (Task 7), even where it happens to be a role.
- **No silent pick** (DES-ROLES anti-goals): no `find`, `[0]` or "first with role" to choose a Position. A list of
  candidates is returned whole (validation sets) or refused/picked (`receiverFor`).
- **Position-facing predicates keep their names and argument order**, so `facility-rules.js`, the Board and
  crc-desktop's `tests/helpers/server-config.mjs` (which merges `createPermission(...)` over the module) change little.
- **Client mirrors stay keyed by Position id until slice 4.** Where a parity test compares a role-keyed server table with
  an id-keyed client table, the test expands the server table through the shipped facility files
  (`expandRoles` helper, Task 1); slice 4 deletes the helper when the client goes to roles.
- **Out of this slice** (later slices, do not touch): `DEFAULT_FACILITY_ID` and default `facilityId`s (3); topology,
  `tofiPartners`, the client (4); `facilities.get('CARRIER')`, the ATO import origin (5); Facility kinds other than the one
  in Task 3, labels, button text (6).
- **No backward compatibility:** a `state/efsp-facility-carrier.json` without `receivers` stops start-up (prod has no
  `state/efsp-facility-*.json`, checked read-only 2026-12-02; the supervisor re-checks before the final push, §8).

## Review Focus

1. **Two Positions of one role in a Facility, no `receivers`** (a second GC added to a file). Expected: start-up stops,
   naming the file, the role, the sender Position(s) and `receivers`. Test in Task 2.
2. **A `receivers` list (the controller's pick)**. Expected: the NLA offers the list (`transferChoices`); an InvokeNla
   without `toPositionId` is `RECEIVER_REQUIRED`, one naming a Position outside the list is `NOT_A_RECEIVER`; neither
   is ever resolved to the first. Tests in Task 3.
3. **CV_APP1 and CV_APP2 share role `CV_APP`.** Expected: every carrier table, the lane rotation and the Marshal stack
   behave exactly as today (the freeze carrier scenarios pass unchanged), with the lanes read from the carrier file's
   `receivers.<marshal>.CV_APP.alternate`. Tests in Task 4 and `npm run freeze`.
4. **A rule asked for a role the Facility has none of** (an ARRIVAL INBOUND at a Facility without LC). Expected: the NLA
   says why (`cross-Facility HANDOFF required — use Coordinate` for that case, `no receiving Position present` for the
   rest), never a throw. Test in Task 3.
5. **D21 survives the re-keying.** Expected: every predicate still takes one acting Position; a controller holding LC
   and AP acting as LC gets LC's answer only. `tests/permission*.test.mjs` unchanged in meaning.

---

### Task 1: the authority tables keyed by role; Position-facing permission

**Files:**
- Modify: `crc-sync/src/efsp/authority/index.js` (families register `roles:` instead of `positions:`; the registry's
  checks, composed tables and accessors are by role: `roleFamilyOf(role)`, `registeredRoles()`, `capabilitiesForRole`,
  `creatorsOf` returns roles, `replicaOnReceipt(toRole, …)`, `airspaceRowFor(role, positionId, classOf)`,
  `permissionsFor(classOf)` becomes `opsFor(role, positionId, classOf)` (the D12 strip-back is by the Position's class))
- Modify: `authority/positions/{civil-atc,tactical,carrier,incirlik-military}.js`, `authority/strip-types/*.js`
  (`[ROLES.X]` keys, `ROLES.X` values; carrier `CV_APP1`/`CV_APP2` rows become one `[ROLES.CV_APP]` row; cv-recovery
  `CV_LANES` becomes `[ROLES.CV_APP]`; tactical `handBackTo`/`tofiAnsweredBy` and `tofiCounterparts` name roles;
  `finalReceiver()` and `incirlikPositionsWith` go: their callers ask `positionsWithRole`)
- Modify: `crc-sync/src/efsp/carrier/handoffs.js` (rows' `from`/`to` name roles; `APP_LANES` becomes the role list
  `[ROLES.CV_APP]`; the lane functions are Task 4's)
- Modify: `crc-sync/src/efsp/permission.js` (module exports only the tables and op kinds; every predicate moves into
  `createPermission({ classOf, directory })`, where `directory` is `{ roleOf, facilityOf, positionsWithRole }` from
  `facility-config`)
- Modify: the callers: `facility-rules.js` (every `permission.x` becomes `permissionRules.x`), `index.js` (pass the
  directory; the start-up coverage check at ~line 537 asks `roleFamilyOf(roleOf(p))`), `runway-status-store.js`,
  `carrier-store.js`, `efsp-ws.js` (`readScopeFor`), `stores.js` (airspace `rowOf`), `board/ops/create-strip.js`
  (`stateOwners(...).includes(roleOf(acting))`), `board-store.js` (`replicaOnReceipt` through the role)
- Modify: `crc-sync/tests/helpers/permission.mjs` (`classPermission` passes the directory), tests that call a removed
  module-level predicate (use `classPermission()`), `tests/authority-coverage.test.mjs` (every role of every shipped
  file is registered by a family, RANGE excepted)
- Modify: `crc-desktop/tests/helpers/server-config.mjs` (pass the directory; add `expandRoles(roleTable)`: a copy of a
  `{ role: x }` or `{ … : role[] }` table with each role replaced by the shipped Positions holding it), and the parity
  tests whose deep-equals now meet `CV_APP` (`efsp-carrier-client`, `efsp-nla-client` carrier rows,
  `client-mirror-parity` D-9): compare against `expandRoles(server…)`
- Test: `crc-sync/tests/efsp-rules-by-role.test.mjs`

**Interfaces:**
- Consumes: `ROLES`, `isRole` (slice 1); `facilityConfig.roleOf`, `facilityOf`, `positionsWithRole` (slice 1).
- Produces: `createPermission({ classOf, directory }) → { canMutate, canMutateAction, canCorrelate, canDeclareMarsa,
  canCreateStripType, canActOnState, canActOnRunwayStatus, mayActBesideOwner, tofiCounterparts, handBackTargetsFor,
  tofiAnswerersFor, readScopeFor, canEditCarrierState, canSequenceMarshalStack, canRecordCarrierHandoff,
  canHandOffToFinal, canRecordFinalCall, capabilitiesFor, airspaceRowFor, opsOf }`, all taking Position ids. Returned
  Position lists: `handBackTargetsFor(owner)` = every Position of the owner's Facility with a `handBackTo` role (a
  validation set); `tofiAnswerersFor(owner)` = the receivers of the `tofiAnsweredBy` role (Task 2's `receiverFor`; until
  then `positionsWithRole` in the owner's Facility); `tofiCounterparts(acting)` = every Position with a counterpart role
  in **another** Facility, `{facilityId, positionId}[]` (scaffolding: slice 4's `tofiPartners` replaces it, mark it so in
  a comment).
- `capabilitiesFor` keeps its output shape; `PERMISSIONS` on the result is gone (nothing reads it but tests: give them
  `opsOf(positionId)`).

- [ ] **Step 1: Write the failing test** `efsp-rules-by-role.test.mjs`, on the shipped config
  (`createFacilityConfig({ env })` with a `withPaths` env) and `createPermission({ classOf, directory })`:
  - `canMutate('CV_APP1', k) === canMutate('CV_APP2', k)` for every op kind, and both equal today's row
    (`NON_CREATE_OPS`); `canActOnState('CV_APP2', 'CV_RECOVERY', 'FINAL_APPROACH') === true`;
  - every role-keyed table of the registry has only role keys (`isRole`), and every value list holds only roles
    (walk `STATE_OWNERS_BY_STRIP_TYPE`, `RUNWAY_STATUS_OP_OWNERS`, `CREATE_STRIP_TYPE_PERMISSIONS`,
    `NON_OWNER_BLOCK_WRITES[].positions`, `CARRIER_HANDOFFS[].from/to`, the tactical and carrier capability tables);
  - a **TESTFIELD** facility file in the facility dir (`TF_OPS`, `TF_CD`, `TF_GC`, `TF_LC`, roles OPS/CD/GC/LC,
    `displayOrder: 5`): `canActOnState('TF_CD', 'DEPARTURE', 'PENDING_CLEARANCE') === true`,
    `canCreateStripType('TF_OPS', 'DEPARTURE') === true`, `canActOnRunwayStatus('TF_LC', 'CloseRunway') === true`,
    `canMutate('TF_GC', k) === canMutate('GC', k)` for every op kind;
  - an unknown Position (`'NOPE'`) gets `false` / `[]` / `null` from every predicate, never a throw;
  - D21: no predicate's `length` exceeds its documented arity (one acting Position, never a set).
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement**, registry first, then families, then `permission.js`, then callers. Keep each family's
  existing comments; add one line per file saying its keys are roles (DES-ROLES §4.2).
- [ ] **Step 4: Run** the new test, `tests/authority-coverage.test.mjs` and `tests/permission*.test.mjs`. The supervisor
  then runs both unit suites; fix what fails by moving the test onto `classPermission()` / `expandRoles`, never by
  restoring an id-keyed table.
- [ ] **Step 5: Commit** `refactor(efsp): the authority tables are keyed by role; createPermission answers for a Position`.

### Task 2: `receivers`, `receiverFor` and the transfer table

**Files:**
- Create: `crc-sync/src/efsp/authority/transfers.js`
- Create: `crc-sync/src/efsp/facility-schema-receivers.js`
- Modify: `crc-sync/src/efsp/facility-directory.js` (`receiverFor`, `feedOrder`), `facility-config.js` (call the
  per-file check from `validateFacilityConfig`, the transfer check after the cross-file checks; expose the two lookups),
  `facility-schema.js` (`receivers` is an optional key; per-key comment block: what, why, ADR 0172 §3)
- Modify: `crc-sync/config/efsp-facility-carrier.json` (`"receivers": { "CV_MARSHAL": { "CV_APP": { "alternate":
  ["CV_APP1", "CV_APP2"] } } }`, after `positionRoles`)
- Modify: the strip-type families (a `transfersTo: { <state>: ROLES.X }` key on each: DEPARTURE `PROPOSED → CD`,
  `CLEARED → GC`, `HELD → GC`, `TAXI → LC`, `DEPARTED → AP`; ARRIVAL `INBOUND → LC`, `LANDED → GC`; FINAL
  `ON_FINAL → GC`, `BOLTER_WAVEOFF → AP`; CV_LAUNCH, CV_RECOVERY as their NLAs transfer; none for the rest) and the
  registry's check that each `transfersTo` state is a state and each value a file role
- Test: `crc-sync/tests/efsp-receivers.test.mjs`

**Interfaces:**
- `authority/transfers.js` produces `TRANSFERS: Array<{ from: string[], to: string, via: 'NLA'|'CARRIER'|'FINAL'|
  'TOFI_ANSWER', ordered: boolean }>`, composed from: each strip-type family's `transfersTo` (from = that state's
  owners), `CARRIER_HANDOFFS` rows whose `to` is a list (`ordered: true` for TO_APPROACH only), the final handoff
  (roles with `handsOffToFinal` → roles with `receivesFinal`), and tactical `tofiAnsweredBy` (owner role → answerer).
  Frozen; one test asserts its rows.
- `facility-schema-receivers.js` produces `checkReceivers(candidate) → string | null`: `receivers` optional object;
  each key a Position of the file; each inner key a file role; each value a Position id, a non-empty array of distinct
  ids, or `{ alternate: [≥ 2 distinct ids] }`; every named id is a Position of the file whose role is that inner key.
- `checkTransfers(configs, directory, TRANSFERS) → void` (in `facility-schema-receivers.js`, thrown from `load()` and
  `setFacilityConfig`): for every Facility, every transfer, if `positionsWithRole(f, to).length > 1`, every Position of
  `f` whose role is in `from` has `receivers[p][to]`; `alternate` only where the transfer is `ordered`, and an ordered
  transfer with several receivers **must** use `alternate`, the same list for every sender of the Facility (the push
  order is the ship's). The message names the file, the sender, the role and `receivers` (docs/adr/0172 §3).
- `facility-directory.js` adds:
  - `receiverFor(facilityId, fromPositionId, role) → { positionId } | { choices: string[] } | { alternate: string[] }
    | null`: one Position with the role in the Facility → `{ positionId }`, a `receivers` entry → its shape, none →
    `null`. Never searches another Facility.
  - `feedOrder(facilityId, role) → string[] | null`: the `alternate` list for `role` in the Facility, or null.

- [ ] **Step 1: Write the failing test** `efsp-receivers.test.mjs`:
  - shipped: `receiverFor('INCIRLIK', 'OPS', ROLES.CD)` → `{ positionId: 'CD' }`;
    `receiverFor('CARRIER', 'CV_MARSHAL', ROLES.CV_APP)` → `{ alternate: ['CV_APP1', 'CV_APP2'] }`;
    `receiverFor('CENTER', 'CTR', ROLES.LC)` → `null`; `feedOrder('CARRIER', ROLES.CV_APP)` deep-equals the list;
  - a fixture Facility **TWOGC** (`T2_OPS`, `T2_CD`, `T2_GC1`, `T2_GC2`, `T2_LC`; GC1 and GC2 role GC), facility dir only:
    without `receivers` → start-up throws naming `T2_CD`, `GC` and `receivers`; with `{ T2_CD: { GC: 'T2_GC2' } }` only →
    throws naming `T2_LC` (LANDED → GC is LC's); with both senders named → loads, and `receiverFor('TWOGC', 'T2_CD',
    ROLES.GC)` → `{ positionId: 'T2_GC2' }`; with `{ T2_CD: { GC: ['T2_GC1', 'T2_GC2'] } }` → `{ choices: [...] }`;
  - schema refusals: an unknown sender, an inner key that is not a role, a named id of the wrong role or another file,
    `alternate` of one id, `alternate` on TWOGC's GC (not ordered), a carrier file with two lists that differ;
  - the carrier file without `receivers` → start-up throws (two CV_APP, ordered transfer);
  - `TRANSFERS` deep-equals the expected rows (write them out);
  - no `positionWithRole` anywhere on the directory or the facility config.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.** Document `receivers` in `facility-schema.js`'s comment block.
- [ ] **Step 4: Run it.** Expected: PASS. Supervisor: the crc-sync suite; `npm run freeze` will fail only on the
  facility-defaults hash of the carrier file. Re-record it with `freeze:update` in its own commit, check the diff is that
  one hash.
- [ ] **Step 5: Commit** `feat(efsp): receivers in the facility files, receiverFor, and the start-up transfer check`.

### Task 3: the NLA hands to a resolved receiver

**Files:**
- Modify: `crc-sync/src/efsp/authority/strip-types/nla-common.js` (`_handTo(ctx, role, result)`),
  `departure.js`, `arrival.js`, `final.js`, `cv-launch.js`, `cv-recovery.js` (every `ctx.isStaffed('X')` /
  `transferTo: 'X'` becomes `_handTo(ctx, ROLES.X, …)`; ARRIVAL INBOUND's `ctx.facilityId === 'CENTER'` becomes
  `receiverFor(LC) === null`, the derived Facility property of DES-ROLES §4.3)
- Modify: `crc-sync/src/efsp/nla.js` (`_normalizeCtx` passes `receiverFor(role)`, default `() => null`; module comment)
- Modify: `crc-sync/src/efsp/board/placement.js` (`nlaCtx(target, strip)` binds `receiverFor` to this Facility and the
  Strip's owner; every call site passes the Strip), `facility-rules.js` (`receiverFor: (from, role) =>
  facilityConfig.receiverFor(facilityId, from, role)`), `required-rules.js`
- Modify: `crc-sync/src/efsp/board/ops/invoke-nla.js` (a result with `transferChoices` needs `op.toPositionId` in the
  list: none → `RECEIVER_REQUIRED`, outside → `NOT_A_RECEIVER`, detail naming the choices), `refusal-codes.js` (the two
  codes), `crc-desktop/app/public/js/panels/efsp/panel/refusal.js` (their wording, one line each)
- Create: `crc-sync/tests/helpers/nla-ctx.mjs` (`shippedNlaCtx(facilityId, ownerPositionId, overrides)`: the shipped
  directory's `receiverFor` plus the given staffing); move the hand-built NLA ctxs in crc-sync and crc-desktop tests onto
  it where they now inhibit for want of a receiver
- Test: `crc-sync/tests/efsp-nla-receivers.test.mjs`

**Interfaces:**
- `_handTo(ctx, role, { toState, ...extra })` → `{ toState, transferTo: <id>, ...extra }` when one receiver and it is
  staffed or consolidated; `{ toState, transferTo: null, transferChoices: [ids staffed or consolidated], ...extra }` for
  a list (inhibited when none of them is); `{ inhibited: 'no receiving Position present' }` when none or the one is
  absent. An `alternate` result never reaches `_handTo` (carrier lanes come from `ctx.carrierLaneFor`, Task 4); if it
  does, it inhibits with `alternate receivers are fed by the carrier stack only` (Task 2's check makes it unreachable).
- Output shape of `computeNla` unchanged for every shipped case (`transferTo` is a Position id).

- [ ] **Step 1: Write the failing test** `efsp-nla-receivers.test.mjs`:
  - property: for every strip-type family, every state and both staffing extremes, `computeNla` asks `receiverFor`
    (a spy) only for `family.transfersTo[state]`, or nothing;
  - shipped Incirlik: OPS's PROPOSED departure with CD staffed → `{ toState: 'PENDING_CLEARANCE', transferTo: 'CD' }`,
    CD unstaffed and unconsolidated → inhibited (today's answers);
  - TESTFIELD (Task 1's file): a departure runs PROPOSED → … → DEPARTED by NLA through `TF_CD`, `TF_GC`, `TF_LC`, each
    `transferTo` the TF Position; DEPARTED inhibits (no AP role in TESTFIELD: the cross-Facility step is slice 4);
  - TWOGC with a list: CLEARED gives `transferChoices: ['T2_GC1', 'T2_GC2']`; through a Board, InvokeNla without
    `toPositionId` → `RECEIVER_REQUIRED`, with `'T2_LC'` → `NOT_A_RECEIVER`, with `'T2_GC2'` → owner `T2_GC2`;
  - an ARRIVAL INBOUND held at CENTER → `cross-Facility HANDOFF required — use Coordinate` (unchanged text); held at
    Incirlik with LC staffed → `transferTo: 'LC'`.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it**, `tests/efsp-nla*.test.mjs` and `crc-desktop/tests/efsp-nla-client.test.mjs`. Supervisor: both
  suites, `efsp-refusal-banner.test.mjs` in crc-desktop, `npm run freeze` (must pass unchanged).
- [ ] **Step 5: Commit** `feat(efsp): the NLA hands to the receiver configuration names, with the controller's pick`.

### Task 4: the carrier lanes from configuration

**Files:**
- Modify: `crc-sync/src/efsp/carrier/handoffs.js` (`laneFor(pushOrdinal, { lanes, isStaffed })`: `lanes[ordinal %
  lanes.length]`, else the next staffed lane after it in the list, cyclic, else null; `assignLanes(derived, { lanes,
  isStaffed })`; `validateCarrierHandoff` takes `roleOf` and checks `from`/`to` by role and that the receiver is a
  Position of the sender's Facility)
- Modify: `crc-sync/src/efsp/carrier/marshal-stack.js` (`LANE_IDS` goes: `validateStack`/`normalizeStack` take
  `{ lanes }`), `carrier/index.js` (exports), `carrier-store.js` (constructor `lanes: () => string[]`; `laneFor`'s
  "other lane" is the next staffed in the list; `_giveLane` without `APP_LANES[ordinal % 2]`), `stores.js` (pass
  `lanes: () => facilityConfig.feedOrder(<the carrier Facility id it already reads>, ROLES.CV_APP) || []`),
  `facility-rules.js` (`validateCarrierHandoff` gets `roleOf`), `board/ops/carrier-handoff.js` (`row.to.length === 1 ?
  row.to[0]` becomes `receiverFor(owner, row.to)`; an `alternate` goes to `carrierLaneFor`)
- Modify: `crc-sync/src/efsp/permission.js` `mayActBesideOwner` (the two `'CV_MARSHAL'` literals become
  `roleOf(acting) === ROLES.CV_MARSHAL`, plus the acting and owner Positions in one Facility)
- Modify: `crc-sync/tests/efsp-carrier-handoffs.test.mjs` and the carrier tests that call the lane functions (pass
  `lanes`)
- Test: `crc-sync/tests/efsp-carrier-lanes-config.test.mjs`

- [ ] **Step 1: Write the failing test:** with `lanes: ['A', 'B']`, `laneFor` alternates by ordinal and falls to the
  other when one is unstaffed (today's table, written out); with `['A', 'B', 'C']`, ordinal 4 → `B`, and with `B`
  unstaffed → `C`; a stack entry naming a lane outside `lanes` is refused by `validateStack`; a carrier store built from
  the shipped config feeds `CV_APP1`/`CV_APP2` exactly as before (port two cases from the existing carrier-store test);
  `validateCarrierHandoff('TO_APPROACH', …)` accepts `CV_APP2` and refuses `CV_PRIFLY` and a CV_APP-role Position of
  another Facility (a second carrier fixture file, roles only).
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it** and `tests/efsp-carrier*.test.mjs`. Supervisor: the crc-sync suite and `npm run freeze`
  (the carrier scenarios and Marshal goldens must pass unchanged; a change there is a bug in this task).
- [ ] **Step 5: Commit** `refactor(efsp): the carrier lanes are the carrier file's alternate receivers`.

### Task 5: the combination by role

**Files:**
- Modify: `crc-sync/src/efsp/combination.js` (`LOCAL = ROLES.LC`, `NON_LOCAL` the five roles; `combinationOf` takes
  `roleOf` and picks the held Positions by role: `positions` = every held LC-role Position, then every held non-local
  one, in the Facility's `positions` order; `with` the non-local ones)
- Modify: its callers (pass `facilityConfig.roleOf`)
- Test: extend `crc-sync/tests/efsp-combination*.test.mjs` (find it) with a TESTFIELD case: a controller holding
  `TF_LC` and `TF_GC` gets `{ positions: ['TF_LC', 'TF_GC'], with: ['TF_GC'] }`.
- [ ] **Steps:** failing test, implement, run it and `crc-desktop/tests/client-rule-tables-parity.test.mjs`
  (the strings compared are unchanged), commit `refactor(efsp): the LC combination is found by role`.

### Task 6: LC owns DEPARTURE HANDED_OFF (DES-ROLES §4.6)

**Files:**
- Modify: `crc-sync/src/efsp/authority/strip-types/departure.js` (`HANDED_OFF: [ROLES.AP, ROLES.CTR, ROLES.LC]`, a
  comment: the tower drops its copy after a cross-Facility `departureHandoff`, DES-ROLES §4.6; LC still has no HANDOFF
  grant)
- Modify: `crc-desktop/app/public/js/panels/efsp/efsp-nla.js` (its DEPARTURE `HANDED_OFF` row, same three, as ids)
- Test: a case in `efsp-rules-by-role.test.mjs`: `canActOnState('LC', 'DEPARTURE', 'HANDED_OFF') === true`,
  `canMutate('LC', 'HANDOFF') === false`.
- [ ] **Steps:** failing test, implement, run it and `crc-desktop/tests/efsp-nla-client.test.mjs`, commit
  `feat(efsp): LC may drop a handed-off departure (DES-ROLES §4.6)`. Supervisor: `npm run freeze`; re-record with
  `freeze:update` (expected: the freeze table row `LC DEPARTURE HANDED_OFF`, perhaps a hub walk), check the diff is only
  that, commit the goldens separately (`test(freeze): re-record for LC on DEPARTURE HANDED_OFF`).

### Task 7: the source scan

**Files:**
- Create: `crc-sync/tests/no-position-ids.test.mjs`
- Modify: whatever it finds that this slice owns

**What it scans:** every `.js` under `crc-sync/src/efsp/**`, comments stripped (`//…`, `/* … */`, JSDoc), lines with the
marker `not a Position id` skipped. It fails on:
- a quoted Position id: `'X'`, `"X"` or `` `X` `` where X is any Position id of any shipped facility file (read the
  files, never a list in the test) or any role name (a role written as a string outside `authority/roles.js`);
- an unquoted object key `X:` with X as above (role keys are `[ROLES.X]`);
- a quoted Facility id of a shipped file, or `'RANGES'`, **except** the pending list below.

Allow-list: `authority/roles.js` only. **Pending list** (a map `file → count` in the test, each with the slice that
removes it; the test fails when a file's count grows, and when a listed file is clean, so the list only shrinks):
the Facility ids in `ato/ato-board.js` and its Position id `TAC_C2` (slice 5), `stores.js` / `carrier/**` /
`wire/families/carrier.js` / `par-final.js` / `block-map.js` (5), `airspace/jurisdiction.js` (6), and the
`DEFAULT_FACILITY_ID` sites the scan meets (3). Fill the counts from the first run; every entry outside those slices'
files is fixed here.

- [ ] **Step 1: Write the test**, then run it. Expected: FAIL, listing the leftovers.
- [ ] **Step 2: Fix** each leftover this slice owns (a role string becomes `ROLES.X`; a genuine non-Position string
  that collides gets the marker with a reason). Record the rest in the pending list.
- [ ] **Step 3: Self-check:** temporarily add `const x = 'GC';` and `{ AP: 1 }` to a file under `src/efsp/board/`; the
  test fails naming both lines. Remove them.
- [ ] **Step 4: Commit** `test(efsp): no Position id literal in crc-sync/src/efsp (DES-ROLES §2)`.

### Task 8: the docs

**Files:**
- Modify: `docs/adr/0172-…` (§3: built in slice 2; the `transferChoices` / `RECEIVER_REQUIRED` / `NOT_A_RECEIVER`
  names; `feedOrder` and the "one list per Facility" rule for an ordered feed), `docs/wip/DES-ROLES.md` (§6: slice 2
  done, with this plan's calls below), `CLAUDE.md` (crc-sync EFSP paragraph: rules are keyed by role and
  `createPermission` answers for a Position; `receivers`; `no-position-ids.test.mjs`), `docs/efsp-briefing.md` (one line
  under its config notes), `crc-sync/src/efsp/facility-schema.js` comment for `receivers` if Task 2 left it short
- [ ] **Step 1: Update the docs.** No code.
- [ ] **Step 2: Commit** `docs(efsp): slice 2 of the roles redo (rules by role, receivers)`.

## Calls this plan makes (for DES-ROLES §6)

- `position-store.js` needs no change: its `consolidation` and `handBack` maps are configuration already.
- The module-level permission predicates are removed rather than kept role-taking, so nothing can pass a Position id
  where a role goes; tests use `classPermission()`.
- A drag onto another Position's Bay stays the controller's explicit choice and is not checked against `receivers`
  (receivers decide the NLA's target; ADR 0172 §3 governs "an op naming a Position", the NLA's pick).
- ARRIVAL INBOUND's Facility literal goes here (no LC in the Strip's Facility), because the receiver lookup answers it.
- The client keeps id-keyed mirrors until slice 4; parity tests expand the server's role tables through the shipped
  files (`expandRoles`).

## After the tasks (supervisor)

Run, `nice -n 19`: the crc-sync unit suite, the crc-desktop unit suite, `npm run freeze`, `npm run soak:selfcheck`
(`board-store.js` and `board/**` changed), `npm run wire:record` check (`wire-protocol.test.mjs`; expected unchanged: an op
field and two refusal codes are not in the scanned surface — if it fails, record, never hand-edit). Merge `roles-s2` into
local `main` with `--no-ff`. Do not push. Then write the slice 3 plan.
