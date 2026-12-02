# Roles redo, slice 3: no default Facility

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** no code, server or client, falls back to a Facility a message or call did not name: `DEFAULT_FACILITY_ID`
and every default `facilityId` go; a message's Facility is its acting Position's, a different named one is
`FACILITY_MISMATCH`; `efsp-set-positions` must name its Facility.

**Architecture:** one helper, `wire/message-facility.js`, answers "which Facility is this message for" from
`facilityOf(msg.actingPositionId)` and refuses a missing or contradicting one; `_handleMutation`, the runway-status
family and the metrics tap use it. `efsp-resync` and `efsp-set-positions` carry no acting Position, so they must name
the Facility. `facility-config.js`'s getters take a required `facilityId` and throw on a missing or unknown one. The
client drops its `DEFAULT_FACILITY_ID` and `getEfspFacility()` (the snapshot's `facilities[0]`).

**Tech Stack:** crc-sync CommonJS on Node, crc-desktop ES modules, `node --test`.

**Spec:** `docs/wip/DES-ROLES.md` §4.4, §6 slice 3, §7 ("a scan for `DEFAULT_FACILITY_ID`"); ADR 0172 (the
`set-positions` rule). Previous slice: `docs/wip/ROLES-PLAN-S2.md` (`facility-directory.js` `facilityOf`,
`refusal-codes.js`).

## Global Constraints

- **Branch:** `roles-s3` in worktree `../sourcedcs-roles-s3`, from local `main` with this plan committed. Merged into
  local `main` by the supervisor with `--no-ff`. **Nothing is pushed** (DES-ROLES §5 C, §8b).
- **One commit per task**, ending with the session's attribution line. Golden re-records are their own commit.
- **Tests:** a task runs only the test files it writes or names (`nice -n 19`); the supervisor runs the rest. A lane
  touching either side runs both unit suites' relevant parity tests (`facility-topology-parity`, `module-graph`).
- **No silent pick:** where no Facility is named and none follows from the acting Position, refuse (server) or show
  nothing chosen (client view). Never `[0]`, never "the first held".
- **`FACILITY_MISMATCH` exists** (`refusal-codes.js`, client `panel/refusal.js`): reuse it, add no code.
- **Wire:** the acks gain no keys and no message type changes. Run `crc-sync/tests/wire-protocol.test.mjs`; if it fails,
  `npm run wire:record` and say so in the commit.
- **Out of this slice:** `carrier.js`'s `facilityOf: () => 'CARRIER'` and `carrier-checkin.js`'s `'CARRIER'` /
  `'CV_MARSHAL'` (slice 5); topology and the client role mirrors (4); labels and one-Facility panels (6).

## Review Focus

1. **A client reconnects declaring a RANGE Position whose range was since deleted** (no Facility knows the id).
   Expected: `set-positions` still signs on the rest, as today (the unknown id is dropped, `positionStore` filters it);
   only an id that belongs to *another* Facility is refused. Test in Task 2.
2. **A mutation with no `facilityId` from an acting Position of CENTER** (old clients, tests). Expected: routed to
   CENTER's Board, never INCIRLIK's. Test in Task 2.
3. **`actingPositionId` names no Position of any Facility.** Expected: `VALIDATION_ERROR`, `unknown Position <id>`,
   unaudited, no throw. Test in Task 2.
4. **The MARSA flight-data delta** (theater-wide flight data on a Board delta). Expected: stamped with the acting
   Position's Facility's Board (its seq unchanged), so a client holding only CENTER still applies it. Test in Task 2.
5. **The metrics traffic view with two Facilities held and none picked.** Expected: no Facility chosen, the line
   `pick a Facility`; one held → that one. Test in Task 3.

---

### Task 1: facility-config takes a Facility, always

**Files:**
- Modify: `crc-sync/src/efsp/facility-config.js` (drop `DEFAULT_FACILITY_ID` const, export and the header comment's
  default rule; every getter at lines 218–466 loses its `= DEFAULT_FACILITY_ID`; one private
  `_configOf(facilityId)` replaces the bare `_configs().get(facilityId)` reads and throws
  `Error('facility-config: unknown Facility: ' + facilityId)` for a missing or unknown id)
- Modify: every caller the throw surfaces (none found by grep in `src/`; `facility-rules.js` binds its `facilityId`)
- Modify: `crc-sync/tests/no-position-ids.test.mjs` (remove the `facility-config.js` pending entry for the literal)
- Test: `crc-sync/tests/efsp-facility-config.test.mjs` (replace the `DEFAULT_FACILITY_ID is INCIRLIK` test)
- Create: `crc-sync/tests/no-default-facility.test.mjs`

**Interfaces:**
- Produces: `getFacilityConfig(facilityId)`, `getPositionSet(facilityId)`, … same names, `facilityId` required.
  `DEFAULT_FACILITY_ID` no longer exported.

- [ ] **Step 1: Write the failing tests**
  - `efsp-facility-config.test.mjs`: `test('a getter with no Facility throws, naming it', …)`:
    `assert.throws(() => fc.getPositionSet(), /unknown Facility: undefined/)`, the same for `getBay('x')` and
    `getFacilityConfig('NOPE')` (`/unknown Facility: NOPE/`); `assert.equal('DEFAULT_FACILITY_ID' in module, false)`.
  - `no-default-facility.test.mjs`: walks `crc-sync/src/**/*.js` and `crc-desktop/app/public/js/**/*.js`; fails on
    any line matching `/DEFAULT_FACILITY_ID|defaultFacilityId/`, listing `file:line`. Pending list: the client files
    Task 3 clears (`metrics-panel.js`, `facility-topology.js`, `efsp-ws.js`) and the server files Task 2 clears
    (`efsp-ws.js`, `metrics.js`, `wire/families/marsa.js`, `wire/families/runway-status.js`), each with the count; the
    test also fails when a pending file is clean (so the list only shrinks).
- [ ] **Step 2: Run both; expect FAIL** — `cd crc-sync && nice -n 19 node --test tests/efsp-facility-config.test.mjs tests/no-default-facility.test.mjs`
- [ ] **Step 3: Implement** as in Files. The server users of `facilityConfig.DEFAULT_FACILITY_ID` stay until Task 2;
  they read `undefined` meanwhile, so the task leaves them compiling but Task 2 must follow before a merge.
- [ ] **Step 4: Run** the two tests plus `efsp-facility-config*`, `efsp-facility-discovery*`, `no-position-ids`; PASS.
- [ ] **Step 5: Commit** `refactor(efsp): facility-config getters take a Facility, no default (DES-ROLES §4.4)`

### Task 2: a message's Facility is its acting Position's

**Files:**
- Create: `crc-sync/src/efsp/wire/message-facility.js`
- Modify: `crc-sync/src/efsp/efsp-ws.js` (header comment lines 18–25: the new rule; `_handleMutation`,
  `_resyncAnswer`, `_handleSetPositions`)
- Modify: `crc-sync/src/efsp/wire/families/runway-status.js` (its `facilityOf` uses the helper; a refusal from it is
  returned before the gate)
- Modify: `crc-sync/src/efsp/wire/skeleton.js` (gate `primary-at-facility`: when `family.facilityOf` returns a
  refusal, answer it, unaudited)
- Modify: `crc-sync/src/efsp/wire/families/marsa.js:113-121` (the flight-data delta on the acting Position's Board)
- Modify: `crc-sync/src/efsp/metrics.js:832,905` (the tap reads the Board of `facilityOfMessage`; on a refusal, no
  pre-state)
- Modify: `crc-sync/tests/efsp-ws.test.mjs:72-73`, `tests/efsp-ws-coordination.test.mjs:60-61`,
  `tests/efsp-runway-status.test.mjs:649` (the fakes lose their default; give the ctx a `facilityConfig.facilityOf`)
- Test: `crc-sync/tests/efsp-message-facility.test.mjs` (create)

**Interfaces:**
- Consumes: `ctx.facilityConfig.facilityOf(positionId) -> string|null` (slice 1).
- Produces: `facilityOfMessage(ctx, msg) -> { facilityId } | { refusal: { reason, detail } }` in
  `wire/message-facility.js`. Rules, in order: `facilityOf(msg.actingPositionId)` null → `VALIDATION_ERROR`,
  `unknown Position <id>`; `msg.facilityId` given and different → `FACILITY_MISMATCH`,
  `<acting> is a Position of <home>, not <msg.facilityId>`; else `{ facilityId: home }`.

- [ ] **Step 1: Write the failing tests** in `efsp-message-facility.test.mjs`, against the shipped config through
  `handleMessage` (the harness `efsp-ws.test.mjs` uses):
  - `facilityOfMessage` unit cases: CTR with no `facilityId` → `CENTER`; CTR with `facilityId: 'INCIRLIK'` →
    `FACILITY_MISMATCH`; `'NOPE'` → `VALIDATION_ERROR` / `/unknown Position NOPE/`.
  - an `efsp-mutation` CreateStrip from CTR (Primary there) with no `facilityId` lands on CENTER's Board
    (`ctx.boardStoreFor('CENTER').getAll().length === 1`, INCIRLIK's 0).
  - the same with `facilityId: 'INCIRLIK'` → ack `ok: false`, `reason: 'FACILITY_MISMATCH'`, `unaudited: true`.
  - an `efsp-runway-status-mutation` from LC with `facilityId: 'CENTER'` → `FACILITY_MISMATCH`.
  - `efsp-set-positions` with no `facilityId` → ack `reason: 'VALIDATION_ERROR'`, `/names its Facility/`, nothing
    signed on.
  - `efsp-set-positions` `{ facilityId: 'INCIRLIK', signedOn: ['GC', 'CTR'] }` → `reason: 'FACILITY_MISMATCH'`,
    detail names `CTR`, nothing signed on (GC not signed on either: a refusal is whole).
  - `efsp-set-positions` `{ facilityId: 'INCIRLIK', signedOn: ['GC', 'RANGE_GONE'] }` → ok, `signedOn: ['GC']`
    (Review Focus 1: an id of no Facility is still dropped).
  - `efsp-resync` with no `facilityId` → a full `efsp-snapshot` reply (today's unknown-Board path), never INCIRLIK's
    delta.
  - a MARSA declare from CTR whose result carries flight data → the primary frame is an `efsp-board-delta` with
    `facilityId: 'CENTER'` and `boardSeq === ctx.boardStoreFor('CENTER').currentSeq`.
- [ ] **Step 2: Run; expect FAIL** — `cd crc-sync && nice -n 19 node --test tests/efsp-message-facility.test.mjs`
- [ ] **Step 3: Implement** `facilityOfMessage` and the call sites in Files. `_handleMutation`: a refusal is the
  existing ack shape (`efsp-mutation-ack`, `ok: false`, `unaudited: true`). `_handleSetPositions`: no
  `facilityId` → `detail: 'efsp-set-positions names its Facility'`; a signed-on id with
  `facilityOf(id)` set and `!== facilityId` → `FACILITY_MISMATCH` before `setSignedOnPositions`. Remove the
  Task 1 pending entries for the server files.
- [ ] **Step 4: Run** the new test plus `efsp-ws*.test.mjs`, `efsp-runway-status*.test.mjs`, `efsp-marsa*.test.mjs`,
  `efsp-metrics*.test.mjs`, `no-default-facility`, `wire-protocol`; PASS (record the wire only if it fails, see
  Global Constraints).
- [ ] **Step 5: Commit** `feat(efsp): a message's Facility is its acting Position's; FACILITY_MISMATCH (DES-ROLES §4.4)`

### Task 3: the client names its Facility

**Files:**
- Modify: `crc-desktop/app/public/js/panels/efsp/facility-topology.js:22-23` (drop `DEFAULT_FACILITY_ID`; the
  `shippedFacilityIds` comment loses "default first")
- Modify: `crc-desktop/app/public/js/panels/efsp/efsp-ws.js` (`sendEfspCreateStrip(actingPositionId, createOp,
  facilityId, { onAck })` with no default, throwing `Error('sendEfspCreateStrip: no Facility')` on a falsy one;
  `sendEfspMutation`'s comment at line 105; line 354's fallback goes)
- Modify: `crc-desktop/app/public/js/panels/efsp/efsp-state.js` (`efspFacility`, `getEfspFacility` and line 78 go;
  `_boardFacilityOf(msg)` is `msg.facilityId || null`)
- Modify: `crc-desktop/app/public/js/panels/efsp/efsp-messages.js:85` (`msg.facilityId` only; no id, no note)
- Modify: `crc-desktop/app/public/js/panels/metrics-panel.js:349,630` (`renderTrafficModel(body, facilityId)`: an id
  not in the body → `{ ok: false, error: 'pick a Facility' }`; `_defaultTrafficFacility()` returns the one Facility
  with acting Positions, else `null`)
- Modify: `crc-desktop/tests/facility-topology-parity.test.mjs:24-28` (delete the default test),
  `crc-desktop/tests/fixtures/module-graph-exports.json` (regenerate the way `module-graph.test.mjs` says)
- Modify: `crc-sync/tests/no-default-facility.test.mjs` (pending list empty; delete the list)
- Test: `crc-desktop/tests/metrics-panel.test.mjs`; create `crc-desktop/tests/efsp-ws-create-strip.test.mjs`


**Interfaces:**
- Consumes: nothing new; every board delta and ack already carries `facilityId` after Task 2.
- Produces: `getEfspFacility` no longer exported (grep confirms only the two users above).

- [ ] **Step 1: Write the failing tests**
  - `renderTrafficModel({ facilities: { CENTER: {…}, INCIRLIK: {…} } }, null)` → `{ ok: false, error: 'pick a Facility' }`;
    with `'CENTER'` → CENTER's totals.
  - `sendEfspCreateStrip('GC', op, undefined)` throws `/no Facility/`.
- [ ] **Step 2: Run; expect FAIL** — `cd crc-desktop && nice -n 19 node --test tests/<those files>`
- [ ] **Step 3: Implement** as in Files.
- [ ] **Step 4: Run** those tests plus `facility-topology-parity`, `module-graph`, `no-window-globals`, and
  `crc-sync/tests/no-default-facility.test.mjs`; PASS.
- [ ] **Step 5: Commit** `refactor(crc-desktop): no default Facility on the client (DES-ROLES §4.4)`

### Task 4: docs

**Files:**
- Modify: `docs/wip/DES-ROLES.md` §6 (slice 3 done, its calls: the Facility follows the acting Position, so
  `facilityId` on a mutation stays optional; an id of no Facility in `set-positions` is still dropped; resync without a
  Facility is a full snapshot)
- Modify: `docs/adr/0172-roles-in-the-facility-files-receivers-and-topology-on-the-wire.md` (the same three calls, one paragraph), `docs/adr/0013-facility-config-multi-facility.md` (pointer: the default
  Facility is gone, ADR 0172)
- Modify: `CLAUDE.md` crc-sync bullet (`DEFAULT_FACILITY_ID` "is being removed" → "is gone")

- [ ] **Step 1: Edit** the four files.
- [ ] **Step 2: Commit** `docs(efsp): slice 3 of the roles redo (no default Facility)`

The supervisor then runs the crc-sync and crc-desktop unit suites and `npm run freeze` (a golden that moves is
re-recorded with `freeze:update` in its own commit), and merges.
