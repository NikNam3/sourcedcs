# SSOT phase 5, step 2: frequencies in the SOT

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** every published station frequency (airfield, ship, Center, SFA pool, ATIS) lives in one SOT domain,
`frequencies.all`, keyed `<owner>/<service>`, one value each; crc-sync keeps no frequency of its own and crc-desktop's
frequency management talks only to the SOT through crc-sync.

**Architecture:**
- **SOT:** a record domain on `record-ops.ts`, which gains a sender list, an `expect` precondition and a stamp hook
  (the SOT writes `setAt` in mission Zulu and `setBy` from the actor). Senders `crc-sync` and `admin`.
- **crc-sync:** follows the topic (`collection-follower.js`); one module turns each answer into the frequency
  overlay `facility-config.js` already serves, so the PositionStore, sfa.js and the Bays keep their reads. The
  frequency wire family sends each controller op to the SOT and acks when the SOT answers (the skeleton gains an
  asynchronous path). `frequency-table.js` and `state/efsp-frequencies.json` go.
- **crc-desktop:** the FREQUENCIES panel, the radio derivation and the APRT ATIS inputs read the new row shape.

**Tech Stack:** as step 1 (sot TypeScript on Node type stripping, crc-sync CommonJS, crc-desktop ES modules).

**Spec:** `docs/wip/DES-SSOT-P05-FREQ.md` (approved 2026-12-01). Also read ADR 0131, 0138, 0158 §5, 0170, and step 1's
plan `docs/wip/SSOT-PLAN-P05.md` for the record-domain pattern (`sot/src/domains/theaters/`).

## Global Constraints

- **Branch:** `ssot-p05-freq` in worktree `../sourcedcs-ssot-p05-freq`, based on local `main` (`06ff8ccf` or later).
  Nothing is pushed (handoff push order). One commit per task, ending with the session's attribution line.
- **Tests:** `nice -n 19`, only the files the task names. Full suites, `soak:selfcheck`, freeze and Playwright (2
  lanes) run once, in Task 10. A task that edits crc-sync or crc-desktop runs both suites' named files (parity tests
  read across).
- **Key:** `<owner>/<service>`. Owner `^[A-Z0-9-]{2,12}$`, service `^[A-Z0-9-]{1,12}$`. Record from a sender is
  `{ mhz }` only; stored `{ mhz, setAt, setBy, setAtClock? }`.
- **Channel rule** (ADR 0131 §4, verbatim): 30 to 400 MHz; in 118 to 137 MHz a 25 kHz channel or an 8.33 kHz channel
  name (within each 25 kHz block the names end .x00, .x05, .x10, .x15; .x20 is not one); elsewhere the 25 kHz grid.
- **SFA rules** (crc-sync only): UHF 225 to 399.975 MHz, unique within the pool, `FREQUENCY_IN_USE` on a change or
  removal under a live flight, only a SPARE is removed.
- **No copy anywhere:** no state file, no facility-file value, no localStorage. The last answer in memory only.
- **No literal service or Position id in a rule.** What a Position works is `positionServices`.
- **No god files** (about 300 lines). `facility-config.js` is already 482: the new code goes in new files.
- **Wire:** run `cd crc-sync && npm run wire:record` after each wire change; `WIRE_PROTOCOL` stays 9 (unreleased).
- **Refusals reaching the client:** `VALIDATION_ERROR` (with the SOT's `detail` or error text), `FACILITY_MISMATCH`,
  `FREQUENCY_IN_USE`, `NOT_FOUND`, new **`SOT_UNAVAILABLE`**.

## Review Focus

1. **A controller edits while the SOT is unreachable.** Expected: `SOT_UNAVAILABLE`, the row unchanged, the panel
   keeps the last values marked OLD. Test in Task 6.
2. **Two controllers ADD the same key at once.** Expected: one succeeds, the other gets `VALIDATION_ERROR` "Frequency
   already exists"; no overwrite. Tests in Task 1 (SOT) and Task 6 (crc-sync maps the 409).
3. **An admin `send.ts` change removes or retunes an SFA frequency a flight is on.** Expected: no refusal, the Strip
   stays on its Rack with its cleared working frequency, one warning naming the Rack and flights, the Rack shows the
   new value or none. Test in Task 5.
4. **The SOT answers after crc-sync is up (or never).** Expected: before it, Positions have no frequencies and the
   panel shows FREQUENCIES UNAVAILABLE; when it arrives the positions frames and every client's rows fill in with no
   reconnect. Test in Task 4.
5. **A record the facility files do not know** (`LTAF/TWR`, or `LTAG/SFA-9` beyond `uses`). Expected: `LTAF/TWR` in the
   OTHER group read-only; `LTAG/SFA-9` a SPARE Rack `freq-9`. Test in Task 4.

---

### Task 1: record-ops: senders, `expect`, stamp

**Files:**
- Modify: `sot/src/domains/record-ops.ts`, `sot/src/domains/registry.ts`, `sot/src/changes.ts`
- Test: `sot/tests/record-ops.test.ts`, `sot/tests/changes.test.ts`

**Interfaces:**
- Produces:
  - `ItemDef.apply(tx: Db, value: unknown, ctx: ApplyContext): Promise<ApplyOutcome>`,
    `export type ApplyContext = { actor: Actor }` (registry.ts). `submitChange` passes `{ actor: args.actor }`; the
    SOT's own `recordChange` callers pass `{ actor }` likewise. Existing domains ignore the third argument.
  - `RecordOp` put gains `expect?: 'absent' | 'present'`; `parseRecordOp` accepts it (any other value: 400
    `expect must be 'absent' or 'present'`).
  - `RecordItemSpec<R>` gains `senders?: ReadonlySet<string>` (default `ADMIN_ONLY`), `exists: string` (409 text
    when `expect: 'absent'` finds the key) and `stamp?(record: R, ctx: ApplyContext): R` (applied after the rules,
    before the write). With `expect: 'present'` and no key: 404 `notFound`.

- [ ] **Step 1: Write the failing tests** in `record-ops.test.ts`: `put with expect absent refuses an existing key
  with 409 <exists>`; `put with expect present refuses a missing key with 404 <notFound>`; `put without expect still
  upserts`; `an unknown expect is a 400`; `stamp sees the actor and its result is stored`; `senders defaults to
  admin and takes a list`. In `changes.test.ts`: `apply receives the sending actor`.
- [ ] **Step 2: Run** `cd sot && nice -n 19 node --test tests/record-ops.test.ts tests/changes.test.ts`: FAIL.
- [ ] **Step 3: Implement.** The topic row lock in `recordChange` already serialises every change to one topic, so
  `table.has` inside the transaction is race-free; say so in a comment.
- [ ] **Step 4: Run** the two files plus `tests/theaters.test.ts tests/airfields.test.ts tests/units.test.ts
  tests/weapons.test.ts`: PASS. `npm run typecheck && npm run lint && npm run format:check`: clean.
- [ ] **Step 5: Commit** `feat(sot): record-ops takes senders, an expect precondition and a stamp`.

### Task 2: the `frequencies` domain

**Files:**
- Create: `sot/src/domains/frequencies/{domain,validate,channel}.ts`, `sot/migrations/frequencies/0001_frequencies.sql`
- Modify: `sot/src/domains/served.ts` (signature `servedRegistry(sim, now, zuluNow: () => number | null)`),
  `sot/src/start.ts` (passes the sim clock's `zuluNow`)
- Test: `sot/tests/frequencies.test.ts`, `sot/tests/frequency-channel-parity.test.ts`

**Interfaces:**
- Consumes: Task 1's `createRecordItem` options.
- Produces:
  - `FREQUENCIES_DOMAIN = 'frequencies'`, item `all`; `createFrequenciesDomain({ zuluNow, now }): Domain`, senders
    `{'crc-sync','admin'}`, `notFound: 'Frequency not found'`, `exists: 'Frequency already exists'`.
  - `channelProblem(mhz: number): string | null` (channel.ts), the Global Constraints rule.
  - Stored record `{ mhz, setAt: string (ISO), setBy: string | null, setAtClock?: 'WALL' }`: `setAt` from
    `zuluNow()` when it is a number, else `now()` with `setAtClock: 'WALL'`; `setBy` is `actor.name ?? actor.sub`.
  - Migration: schema `sot_frequencies`, table `frequencies (key text primary key, record jsonb not null)`.

- [ ] **Step 1: Write the failing tests:** `a key that is not <owner>/<service> is a 400`; `a record with a key other
  than mhz is a 400` (sender may not set `setAt`); `mhz 251 passes, 251.01 fails, 118.005 passes, 118.020 fails, 29.9
  and 400.1 fail`; `setAt is the sim zulu when the clock has one`; `setAt is wall time with setAtClock WALL
  otherwise`; `setBy is the actor's name`; `app crc-sync may send, app sourcedcs-web gets 403`; `read is OK sorted by
  key`. Parity: `channel.ts and crc-desktop frequency-state.js agree` over the values 30, 118.000, 118.005, 118.010,
  118.015, 118.020, 121.5, 136.975, 137.0, 225.0, 251.0, 251.01, 399.975, 400.0, 400.1 (import
  `../../crc-desktop/app/public/js/panels/efsp/frequency-state.js`, compare null-ness of both answers).
- [ ] **Step 2: Run** `cd sot && nice -n 19 node --test tests/frequencies.test.ts tests/frequency-channel-parity.test.ts`:
  FAIL.
- [ ] **Step 3: Implement**, registering the domain last in `servedRegistry`.
- [ ] **Step 4: Run** both files and `tests/migrate.test.ts tests/domain-routes.test.ts tests/p05-e2e.test.ts`: PASS;
  typecheck, lint, format clean.
- [ ] **Step 5: Commit** `feat(sot): frequencies domain, keyed by owner and service`.

### Task 3: the one-shot import

**Files:**
- Create: `sot/tools/import-frequencies.ts`, `sot/tests/fixtures/frequencies/{efsp-frequencies,apt-config}.json`
  (prod's shape, the values in the spec's §7 table)
- Test: `sot/tests/import-frequencies.test.ts`

**Interfaces:**
- Consumes: `SOT_URL`, `SOT_KEY_ADMIN`, `SOT_ACTOR_NAME` as `import-reference.ts` does (reuse its HTTP helper; move
  it into `sot/tools/admin-client.ts` if it is not already shared).
- Produces: `node tools/import-frequencies.ts --efsp <file> --apt <file> --facility <incirlik facility file>
  [--resume]`. A mapping constant `PROD_ROWS` in the tool: `INCIRLIK/GC/GND → LTAG/GND`, `INCIRLIK/LC/TWR → LTAG/TWR`,
  `INCIRLIK/AP/RAPCON → LTAG/RAPCON`, `INCIRLIK/PAR/PAR → LTAG/PAR`, `INCIRLIK/CD/CD → LTAG/CD`,
  `INCIRLIK/OPS/OPS → LTAG/OPS`, `CENTER/CTR/LTFA → LTAA/CTR`, `CARRIER/CV_MARSHAL/MRSHL → CVN-72/MRSHL`,
  `CARRIER/CV_PRIFLY/PFLY → CVN-72/PFLY`, `CARRIER/CV_APP1/APP1 → CVN-72/APP1`, `CARRIER/CV_APP2/APP2 → CVN-72/APP2`,
  `CARRIER/CV_DEP/DEP → CVN-72/DEP`; SFA Rack `freq-<n>` → `LTAG/SFA-<n>` (value from the state file's override, else
  the facility file's shipped `mhz`); apt-config `LTAG.freq → LTAG/ATIS`, `LTAG.vhfFreq → LTAG/ATIS-VHF` (each ICAO
  key, not only LTAG). A row in the files that the mapping does not name stops the tool before any put, naming it.

- [ ] **Step 1: Write the failing tests** (against a harness SOT as `import-reference.test.ts` does): `imports the 19
  records of the fixture`; `refuses when the item holds a record`; `--resume finishes and refuses a differing record`;
  `an unmapped row stops before any put`.
- [ ] **Step 2: Run** `cd sot && nice -n 19 node --test tests/import-frequencies.test.ts`: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it again: PASS; typecheck, lint, format clean.
- [ ] **Step 5: Commit** `feat(sot): one-shot import of prod's frequencies`.

### Task 4: crc-sync reads the frequencies from the SOT

**Files:**
- Create: `crc-sync/src/efsp/service-frequencies.js` (follower, rows, overlay), `crc-sync/src/efsp/frequency-config.js`
  (reads and checks `frequencyOwners`, `positionServices`, the SFA `servicePrefix`/`uses`)
- Modify: `crc-sync/src/efsp/facility-config.js` (`getPositionFrequencies`, `getSingleFrequencyApproach`,
  `setFrequencyOverlay` take the new overlay; `getShipped*` frequency functions go), the four
  `crc-sync/config/efsp-facility-*.json`, `crc-sync/src/efsp/index.js`, `crc-sync/src/efsp/efsp-ws.js`
  (`frequencyFrames`)
- Delete: `crc-sync/src/efsp/frequency-table.js` and its tests (their SFA cases move to Task 5)
- Test: `crc-sync/tests/service-frequencies.test.mjs`, `crc-sync/tests/frequency-config.test.mjs`

**Interfaces:**
- Consumes: `followCollection({ sot, domain: 'frequencies', item: 'all', onAnswer })`.
- Produces:
  - Facility file keys: `frequencyOwners: string[]` (Incirlik `["LTAG"]`, CARRIER `["CVN-72"]`, CENTER `["LTAA"]`,
    TACTICAL `[]`); `positionServices: { <Position>: string[] }` (Incirlik `GC: ["LTAG/GND"]`, `LC: ["LTAG/TWR"]`,
    `AP: ["LTAG/RAPCON"]`, `PAR: ["LTAG/PAR"]`, `CD: ["LTAG/CD"]`, `OPS: ["LTAG/OPS"]`; CENTER `CTR: ["LTAA/CTR"]`;
    CARRIER `CV_MARSHAL: ["CVN-72/MRSHL"]`, `CV_PRIFLY: ["CVN-72/PFLY"]`, `CV_APP1: ["CVN-72/APP1"]`,
    `CV_APP2: ["CVN-72/APP2"]`, `CV_DEP: ["CVN-72/DEP"]`); Incirlik `singleFrequencyApproach.pool` becomes
    `{ servicePrefix: "LTAG/SFA-", uses: { "1": "INITIAL_CONTACT", "2": "ROTATION", "3": "ROTATION", "4": "ROTATION",
    "5": "SPARE" } }`. `positionFrequencies` goes.
  - Start-up checks (`frequency-config.js`, each naming the file): a `positionServices` key whose owner is not in
    `frequencyOwners`; an owner in two Facilities; a `servicePrefix` whose owner is not the Facility's; a leftover
    `positionFrequencies` key; `state/efsp-frequencies.json` present (`state file efsp-frequencies.json is no longer
    read: frequencies live in the SOT (docs/adr/0171); delete it after the import`).
  - `createServiceFrequencies({ sot, facilityConfig, onChange: (facilityIds: (string|null)[]) => void })` →
    `{ rowsFor(facilityId: string|null): Row[], getAll(): Row[], state(): 'OK'|'OLD'|'NONE', recordOf(key): object|null,
    stop() }`.
  - `Row = { facilityId: string|null, kind: 'SERVICE'|'SFA', key, owner, service, mhz, setAt, setBy, setAtClock?,
    positions: string[], rackId?, use?, state: 'OK'|'OLD' }`, ordered by Facility file order, then `positionServices`
    order, then key; unclaimed owners have `facilityId: null` (OTHER); a service no Position names has `positions: []`.
  - The overlay `facility-config.js` serves: `getPositionFrequencies(facilityId)` → `{ <Position>: [{ label: service,
    mhz }] }` from `positionServices` and the answer (a key with no record is left out); `getSingleFrequencyApproach`
    → `{ ...config, pool: [{ rackId: 'freq-<n>', mhz, use, key }] }` for every record under the prefix (a number not in
    `uses` is SPARE), plus each `uses` number with no record as `mhz: null`.
  - `onChange` names the Facilities whose rows differ from the last answer (state change counts); `index.js` turns it
    into one `efsp-frequency-delta` per Facility through `WsHub#deliverEfsp`, and the PositionStore's positions frames
    are re-sent (as today's table change does).

- [ ] **Step 1: Write the failing tests:** `rows group by Facility in positionServices order`; `an owner no Facility
  lists is OTHER, facilityId null`; `LTAG/SFA-9 is a SPARE Rack freq-9`; `a uses number with no record is a Rack with
  mhz null`; `no answer: state NONE, no rows, getPositionFrequencies {}`; `an OLD answer marks every row OLD`; `a late
  answer calls onChange with every Facility that gained rows`; the five start-up checks, one test each.
- [ ] **Step 2: Run** `cd crc-sync && nice -n 19 node --test tests/service-frequencies.test.mjs
  tests/frequency-config.test.mjs`: FAIL.
- [ ] **Step 3: Implement**; the facility files' `_comment`s name ADR 0171.
- [ ] **Step 4: Run** both files and `tests/facility-config*.test.mjs tests/sfa*.test.mjs tests/position-store*.test.mjs`
  and the crc-desktop facility-topology parity test: PASS.
- [ ] **Step 5: Commit** `feat(crc-sync): frequencies come from the SOT; frequency-table.js and its state file go`.

### Task 5: the SFA rules

**Files:**
- Create: `crc-sync/src/efsp/sfa-frequencies.js`
- Test: `crc-sync/tests/sfa-frequencies.test.mjs`

**Interfaces:**
- Consumes: `getSingleFrequencyApproach(facilityId)` (Task 4), the `inUse(facilityId, mhz)` callback `index.js` already
  builds for the table.
- Produces: `sfaProblem({ facilityId, op, pool, inUse }): { reason, detail } | null` for `SetFrequency { key, mhz }`,
  `RemoveFrequency { key }` and `AddFrequency { sfa: true, mhz }` on an SFA key; `nextSfaKey(pool, servicePrefix):
  string` (lowest free number above the highest `uses` number); `isSfaKey(facilityId, key): boolean`;
  `watchHandChanges({ before, after, inUse, log })`: when a record a live flight's frequency was on changes or goes
  without a crc-sync op, `log.warn('SFA frequency changed under a flight', { rackId, key, flights })`.

- [ ] **Step 1: Write the failing tests:** `a non-UHF SFA frequency is VALIDATION_ERROR`; `a frequency already in the
  pool is VALIDATION_ERROR`; `a change under a live flight is FREQUENCY_IN_USE`; `removing an INITIAL_CONTACT or
  ROTATION service is VALIDATION_ERROR`; `removing a SPARE with nobody on it passes`; `nextSfaKey after SFA-1..5 is
  SFA-6`; `a hand change under a flight warns once and refuses nothing` (Review Focus 3).
- [ ] **Step 2: Run** `cd crc-sync && nice -n 19 node --test tests/sfa-frequencies.test.mjs`: FAIL.
- [ ] **Step 3: Implement**; `watchHandChanges` is called from `service-frequencies.js`'s answer handling.
- [ ] **Step 4: Run** it and `tests/sfa*.test.mjs`: PASS.
- [ ] **Step 5: Commit** `feat(crc-sync): SFA frequency rules before the SOT`.

### Task 6: the wire family sends to the SOT

**Files:**
- Modify: `crc-sync/src/efsp/wire/skeleton.js`, `crc-sync/src/efsp/wire/families/frequency.js`,
  `crc-sync/src/efsp/wire/frames.js`, `crc-sync/src/efsp/refusal-codes.js`, `crc-sync/src/ws-hub.js` (the EFSP
  dispatch), `crc-sync/src/efsp/metrics.js` (the tap)
- Test: `crc-sync/tests/frequency-wire.test.mjs` (replaces the table's wire tests), `crc-sync/tests/skeleton*.test.mjs`

**Interfaces:**
- Consumes: Tasks 4 and 5; `sot.send(domain, item, body, actor)` from `src/sot.js`'s client.
- Produces:
  - Skeleton: a family may define `applyAsync(ctx, session, msg) → Promise<result>` instead of `apply`. `run` then
    returns `{ ack: null, broadcasts: [], later: Promise<{ ack, broadcasts }> }`; the replay cache is written when it
    settles; a replay of a pending `clientMutationId` waits for the same promise. `ws-hub.js` sends `later`'s ack and
    calls `_deliver` when it settles (the socket may have closed: drop the ack, still deliver); the metrics tap runs
    `_post` on the settled result.
  - Ops: `SetFrequency { key, mhz }` → send `{ op: 'put', key, record: { mhz }, expect: 'present' }`;
    `AddFrequency { key, mhz }` → `expect: 'absent'`; `AddFrequency { sfa: true, mhz }` → key `nextSfaKey`,
    `expect: 'absent'`; `RemoveFrequency { key }` → `{ op: 'delete', key }`. `ResetFrequency` and the
    `positionId`/`label`/`rackId` forms are refused `VALIDATION_ERROR` `unknown frequency op`.
  - Order: gate (Primary at the acting Position) → owner in the acting Facility's `frequencyOwners` else
    `FACILITY_MISMATCH` → `sfaProblem` → send. Actor `{ sub: controllerId, name: controllerId }`.
  - SOT answer → ack: 200 → `ok: true`, no row; 400 → `VALIDATION_ERROR` with `detail`; 404 → `NOT_FOUND`; 409 →
    `VALIDATION_ERROR` with the error text; `{ ok: false }` with no status (unreachable) → `SOT_UNAVAILABLE`.
    Broadcasts: none (the delta follows the re-read, Task 4).
  - `frames.frequencyDelta(serviceFrequencies, facilityId)` → `{ type: 'efsp-frequency-delta', facilityId,
    state, frequencies: rowsFor(facilityId) }`; the snapshot's `frequencies` is `getAll()` plus `frequencyState`.
  - `REFUSAL_CODES` gains `SOT_UNAVAILABLE`.

- [ ] **Step 1: Write the failing tests:** `Set sends put with expect present and acks ok when the SOT answers`;
  `Add on an existing key acks VALIDATION_ERROR Frequency already exists` (Review Focus 2); `an owner outside the
  Facility is FACILITY_MISMATCH and sends nothing`; `an unreachable SOT is SOT_UNAVAILABLE` (Review Focus 1); `SFA add
  sends LTAG/SFA-6`; `ResetFrequency is VALIDATION_ERROR`; `a replayed clientMutationId while pending gets the same
  ack and sends once`; skeleton: `an applyAsync family returns later`.
- [ ] **Step 2: Run** `cd crc-sync && nice -n 19 node --test tests/frequency-wire.test.mjs tests/skeleton*.test.mjs`:
  FAIL.
- [ ] **Step 3: Implement**; then `npm run wire:record`.
- [ ] **Step 4: Run** both files, `tests/wire-protocol.test.mjs`, `tests/refusal-codes*.test.mjs`,
  `tests/metrics*.test.mjs`: PASS.
- [ ] **Step 5: Commit** `feat(crc-sync): frequency ops are SOT changes; acks follow the SOT's answer`.

### Task 7: ATIS frequencies

**Files:**
- Create: `crc-sync/src/atis-frequencies.js`
- Modify: `crc-sync/src/apt-config.js` (drops `freq`, `vhfFreq`; a stored one is ignored with one warning),
  `crc-sync/src/ws-hub.js` (new message, `_aptConfigMsg`), `crc-sync/src/atis-transmit.js` (frequencies from the
  records)
- Test: `crc-sync/tests/atis-frequencies.test.mjs`, `crc-sync/tests/apt-config*.test.mjs`

**Interfaces:**
- Produces:
  - Message `aptAtisFrequencySet { icao, band: 'UHF'|'VHF', mhz: number|null, requestId }` from any connected session
    (today's `aptConfigSet` gate). Key `<icao>/ATIS` (UHF) or `<icao>/ATIS-VHF`. `mhz` number → put (no `expect`);
    `null` → delete (a 404 counts as done). VHF must be in the VHF band (`radio/bands.js`), else refused before the
    SOT. Reply `apt-atis-frequency-ack { requestId, ok, reason?, detail? }` (a server frame, kebab-case like the other
    acks) to the sender, reasons as Task 6.
  - `_aptConfigMsg()` gains `atis: { <ICAO>: { uhf: number|null, vhf: number|null } }` and `atisState:
    'OK'|'OLD'|'NONE'`, built from every `*/ATIS` and `*/ATIS-VHF` record; it is re-broadcast on each frequencies
    answer that changes them.
  - `atis-transmit.js` takes the airport's frequencies from those records, never from the request.

- [ ] **Step 1: Write the failing tests:** `UHF set puts LTAG/ATIS`; `null deletes, a missing key is fine`; `a
  non-VHF VHF value is refused and nothing is sent`; `aptConfig carries atis from the answer`; `an apt-config file
  with freq loads, ignores it and warns once`; `the ATIS loop transmits on the records' frequencies`.
- [ ] **Step 2: Run** `cd crc-sync && nice -n 19 node --test tests/atis-frequencies.test.mjs tests/apt-config*.test.mjs
  tests/atis*.test.mjs`: FAIL.
- [ ] **Step 3: Implement**; then `npm run wire:record`.
- [ ] **Step 4: Run** the same files and `tests/wire-protocol.test.mjs`: PASS.
- [ ] **Step 5: Commit** `feat(crc-sync): ATIS frequencies are SOT records`.

### Task 8: crc-desktop

**Files:**
- Modify: `crc-desktop/app/public/js/panels/efsp/frequency-panel.js`, `frequency-state.js`, `efsp-state.js`
  (`applyEfspFrequencyDelta`), `radio/radio-set.js`, `radio/frequency-picks.js`, `radio/radio-only-feed.js`,
  `panels/aprt-panel.js`, `panels/aprt-atis-freqs.js`, the refusal wording table
- Test: the matching `crc-desktop/tests/*.test.mjs` (frequency-panel, frequency-state, radio-set, frequency-picks,
  aprt-atis-freqs)

**Interfaces:**
- Consumes: Task 4's `Row`, Task 6's ops and delta, Task 7's messages.
- Produces:
  - `positionRowsOf(rows, { facilityId, positionId })` keeps its signature: rows with `facilityId` equal and
    `positions` including `positionId`, in row order. Radio label `<positionId> <service>` unless they are equal.
  - Panel: groups Facility (file order), then owner, then OTHER last (read-only). A row: service, MHz, its Positions
    (an SFA row: Rack and use), the grey SET note `<setBy> <setAt Zulu>` (`setAtClock: 'WALL'` shows the time with a
    grey `WALL`). No RESET. REMOVE on every row of an own Facility, on an SFA row only when `use` is SPARE. ADD line:
    owner (the Facility's `frequencyOwners`) + service, or SFA where the Facility has a pool; then the MHz.
  - State: `OLD` → values greyed and one grey **OLD** per Facility; `NONE` → one grey line **FREQUENCIES
    UNAVAILABLE**, no ADD. Refusal text for `SOT_UNAVAILABLE`: `Frequencies unavailable: not sent.`
  - APRT: the two ATIS inputs show `atis[icao]` and send `aptAtisFrequencySet`; empty VHF sends `null`.
  - No frequency in localStorage (`settings.aprtAtisFreq` is removed and its old key deleted on load).

- [ ] **Step 1: Write the failing tests:** `positionRowsOf finds a row by positions`; `the panel shows OTHER read-only
  and last`; `no RESET; SFA REMOVE only on SPARE`; `NONE shows FREQUENCIES UNAVAILABLE and no ADD`; `OLD greys the
  values`; `the ATIS inputs send aptAtisFrequencySet with null for empty VHF`; `the old aprtAtisFreq key is removed`.
- [ ] **Step 2: Run** `cd crc-desktop && nice -n 19 node --test` on those files: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** those files, `tests/module-graph.test.mjs`, `tests/no-window-globals.test.mjs` and the parity
  tests touching `frequency-state.js`: PASS.
- [ ] **Step 5: Commit** `feat(crc-desktop): frequency panel, radios and ATIS read the SOT's rows`.

### Task 9: harness, docs, cleanup

**Files:**
- Modify: `crc-desktop/e2e/helpers/sync-supervisor.js` (after the refdata import, run
  `sot/tools/import-frequencies.ts` on the Task 3 fixtures with the shipped Incirlik facility file), the e2e specs
  that drive the FREQUENCIES panel or ATIS inputs (RESET steps go, row selectors follow `key`)
- Create: `docs/adr/0171-station-frequencies-live-in-the-sot.md` (supersedes ADR 0131 §1, §2, §6's row shape and RESET,
  ADR 0138 §2; amends ADR 0158 §5's storage)
- Modify: `docs/wip/DES-SSOT.md` (§8 status), `docs/wip/DES-ROLES.md` §8a (this step landed first; Facility files
  carry `frequencyOwners`/`positionServices`), `infra/RUNBOOK.md` ("Moving the frequencies": copy the two state files
  out, run the import in the sot container, check `frequencies/all`, delete `state/efsp-frequencies.json`, then the
  release), `CLAUDE.md` (sot line: `frequencies.all`, senders; crc-sync strict-state list: the file now stops
  start-up while present), `docs/wip/SSOT-HANDOFF.md`
- Delete: `docs/atobrief/default_freq` (already gone: phase 1 deleted it, `19e85a4f`)

- [ ] **Step 1:** Make the harness and spec changes; run the frequency and APRT specs alone (sharded, 2 lanes): PASS.
- [ ] **Step 2:** Write the docs; `grep -rn "efsp-frequencies.json\|ResetFrequency\|positionFrequencies" --include=*.md
  --include=*.js --include=*.json .` outside `docs/adr/0131*`, `0138*` and git history returns only intended mentions.
- [ ] **Step 3: Commit** `docs(ssot): ADR 0171, runbook and harness for frequencies in the SOT`.

### Task 10: verification and rehearsal

- [ ] **Step 1:** Full unit suites: sot (with `SOT_TEST_PG_URL` against `postgres:17-alpine`), sot-client,
  crc-sync, crc-desktop, sourcedcs-web, atobrief, infra; sot typecheck, lint, format. All PASS.
- [ ] **Step 2:** `cd crc-sync && npm run soak:selfcheck` PASS; `npm run freeze`, re-record with `freeze:update` only
  where the frequency rows changed, committed separately.
- [ ] **Step 3:** Playwright full, 2 lanes: record the result and any load-sensitive failure re-run alone.
- [ ] **Step 4: Rehearsal:** copy prod's `state/efsp-frequencies.json` and `state/apt-config.json` (read only, `ssh
  sdcs-prod`); import into a harness SOT; check `frequencies/all` holds the spec's table with the day's values; boot
  the new crc-sync on a copy of prod's `state/` with the file deleted: it starts and serves the rows; with the file
  present it stops naming it.
- [ ] **Step 5:** Update `docs/wip/SSOT-HANDOFF.md` with the results and the push-order steps this adds (after step
  1's import: copy, import frequencies, delete the file, then the release). Commit.
