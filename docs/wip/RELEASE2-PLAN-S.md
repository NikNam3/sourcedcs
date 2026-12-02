# DES-RELEASE-2, lane S (server): departure releases on request

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the hold for release moves from the gate to the takeoff clearance, the departure controller answers a release
request on a card, and a per-runway switch (AUTO / ON REQ) stands in for the letter of agreement; crc-sync owns every
rule and puts the result on the wire so lane C only draws it.

**Architecture:** a new synced store `release-store.js` (open requests by flight data id, the per-runway switches), three
ops in `release/ops/`, a pure takeoff gate `release-gate.js` read through the NLA context, `release-position.js` (who
releases a Strip, and whether one controller holds both ends), and a post-change hook `release-auto-request.js` that
requests and closes by itself. DEPARTURE loses HELD; CLEARED → READY is ungated; every release check runs on CLEARED FOR
TAKEOFF (into DEPARTED), from LUAW (the NLA) and from RUNWAY_QUEUE (a sibling beside the LUAW NLA). The state PUSHBACK is
renamed READY.

**Tech Stack:** crc-sync CommonJS on Node, `node --test`; crc-desktop mirrors and parity tests only.

**Spec:** `docs/wip/DES-RELEASE-2.md` (and its mockup); JO 7110.65 ¶4-3-4 as the design's §2 reads it; ADR 0172 (roles,
topology), ADR 0110 (the hat), ADR 0106 (store sync), ADR 0103 (wire protocol). New ADR **0174**.

## Global Constraints

- Branch `release2-server`, worktree `../sourcedcs-release2-server`, from `main`. Nothing is merged, pushed or tagged.
- Lane S edits `crc-sync/**`, the docs, and in `crc-desktop/**` only the mirrors and parity tests that name a state,
  a refusal code or a store this lane changes (HELD, PUSHBACK → READY, `CLEARANCE_VOID_TIME`, `cd-held`, the three new
  refusal codes, `STORE_SYNC`). No crc-desktop UI.
- Rules name roles (`ROLES.X`), never a Position or Facility id; several candidates are a list, never `[0]`/`find`/first.
- One commit per task, `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` last. Golden re-records are their own commit.
- Tests with `nice -n 19`; a task runs the test files it touches; both unit suites at the end (parity tests read across).
- One job per file, split before ~300 lines.
- Stored state: HELD and `CLEARANCE_VOID_TIME` leave the sets, `standingReleases` leaves the facility files. No
  migration: a snapshot or `state/` facility copy holding them stops start-up naming the file (RUNBOOK, ADR 0174 §6).

## Decisions this plan takes (the design leaves the mechanism open)

1. **The departure answer has its own fields.** `assigned.departureRelease` holds only a departure answer: `null`
   (none, the new default), `RELEASED`, `HOLD_FOR_RELEASE`, `RELEASE_TIME`. CD's own times stay `assigned.edctTimeUtc`
   (14B) and `assigned.callForReleaseTimeUtc` (14C); a window is active when its time is set (no 14A value needed).
   `EDCT`, `CALL_FOR_RELEASE` and `CLEARANCE_VOID_TIME` leave `DEPARTURE_RELEASE_STATES`. New: `assigned.expectDelayMin`,
   `assigned.releaseAnsweredBy` (`{ facilityId, positionId }`), `assigned.releaseAnsweredAt`. `departureRelease`,
   `releaseTimeUtc`, `voidTimeUtc`, `expectDelayMin` are written only by the release ops (`setDepartureRelease`), not by
   SetBlock: CD cannot forge departure's answer (ADR 0174 §2).
2. **Void deadline** (`voidDeadlineUtc` = void + 30 min) is derived when the answer is RELEASED or RELEASE_TIME with a
   void time. `VOID_TIME_EXPIRED` applies in every ground state; met = airborne (DEPARTED or later).
3. **The order of §3.3 is first match**, as the design writes it (question Q1 asks whether CD's windows should also apply
   under rules 1 and 2).
4. **No release Position present** (none staffed, none consolidated): the flight stays `RELEASE_REQUIRED`, no request is
   opened until one is present (so every open request has a present release Position). Question Q2.
   **Amended by H189 (3c)** (`docs/parallel/decisions.md`): with no release Position present, that airfield's runway
   ends go back to AUTO, open and held requests released standing (`answer.by: null`, audit `SystemReleaseModeAuto`),
   built in `release/release-unstaffed.js`; a returning release controller sets ON_REQ again.
5. **Unresolved runway end** (no rack, no 8A, no active runway): the field's most restrictive switch applies.
6. **ON_REQ → AUTO** answers every OPEN or HOLD request of that runway `RELEASED`, `standing: true`, by the Position that
   set the switch (an audited standing release); the answer stays if the switch goes back.
7. **A line goes** when its Strip leaves the ground (DEPARTED or later), is dropped, or its flight data is gone.
8. **CTO from RUNWAY_QUEUE** is `nla.also: [{ toState: 'DEPARTED' }]` with `alsoLegal: ['DEPARTED']` when not inhibited;
   it is pressed as `InvokeNla { toState: 'DEPARTED' }` (an `also` sibling that is state-only), or dragged into
   `lc-airborne`. SetState to DEPARTED passes the same gate (an observed takeoff bypasses it, as the runway gate).
9. **PUSHBACK → READY**: the state only. Bay id `gc-pushback` stays (layout keys, persisted `bayId`).

## Review Focus

- A hat move (sign-on/off) with an open request: the card closes (rule 1) in the same delivery, not at the next sweep.
- Two `departureHandoff` candidates answering at once: the second gets `STALE_REV`, the record names the first.
- A void time passing while lined up: CTO refused `RELEASE_VOID`, the stamp's `void: true`, REQ REL allowed again.
- A Board snapshot or `state/` facility copy from before: HELD, `cd-held`, `PUSHBACK`, `standingReleases` stop start-up
  with the file named (never a half read).
- An answer from a Position that is not a release Position of that flight: `NOT_RELEASE_POSITION`, audited.

Each has its test in the owning task (S4, S8, S3, S2/S4, S8).

## The wire (fixed; lane C builds against it)

Snapshot key **`releases`** (the last family of the snapshot), `STORE_SYNC` entry
`{ key: 'releases', seqKey: 'releaseSeq', epochKey: 'releaseEpoch', deltaType: 'efsp-release-delta', gapFromDeltas: false }`:

```json
{ "airfields": [{ "facilityId": "INCIRLIK", "airportIcao": "LTAG", "runwayEnds": ["05", "23"],
                  "modes": { "05": "AUTO", "23": "ON_REQ" },
                  "releasePositions": [{ "facilityId": "INCIRLIK", "positionId": "AP" }],
                  "towerPositions": [{ "facilityId": "INCIRLIK", "positionId": "LC" }] }],
  "requests": [ <request> ] }
```

A `<request>` (one per flight data id; OPEN and HOLD are cards, RELEASED and RELEASE_TIME the lines "Released, not yet
airborne"):

```json
{ "flightDataId": "…", "rev": 3, "stripId": "…", "facilityId": "INCIRLIK",
  "requestedBy": { "facilityId": "INCIRLIK", "positionId": "LC" }, "requestedAt": 0, "auto": true,
  "airportIcao": "LTAG", "runwayEnd": "23",
  "releasePositions": [{ "facilityId": "INCIRLIK", "positionId": "AP" }],
  "flight": { "acid": "VIPER11", "aircraftType": "F16", "flightSize": 2, "stereoRouteName": "BLUE1",
              "requestedAltitude": "FL240", "initialAltitude": "050" },
  "state": "OPEN" | "HOLD" | "RELEASED" | "RELEASE_TIME",
  "answer": null | { "departureRelease": "RELEASED", "releaseTimeUtc": null, "voidTimeUtc": 0, "expectDelayMin": null,
                     "heading": "270", "altitude": "050",
                     "by": { "facilityId": "INCIRLIK", "positionId": "AP" }, "at": 0, "standing": false },
  "revoked": false }
```

`initialAltitude` is the stereo route's (`stereo-routes.js`), null without one. `revoked` is true when a change took back
a release the tower had, until it is released again or the flight leaves.

Delta `efsp-release-delta`: `{ version: 1, type, releaseSeq, releaseEpoch, airfields?, requests: { updated: [], gone: [flightDataId] } }`
(`airfields` whole, only when a switch moved).

Mutation `efsp-release-mutation` `{ clientMutationId, actingPositionId, baseRev?, op }`, ack `efsp-release-ack`
`{ ok, reason?, detail?, request?, airfields?, releaseSeq, releaseEpoch }`, gate "Primary somewhere":
- `RequestRelease { flightDataId }`: the owner of the flight's DEPARTURE Strip, role LC, in RUNWAY_QUEUE or LUAW, while the
  flight is not released (or its release is void). Opens or re-opens the request (`auto: false`).
- `AnswerRelease { flightDataId, answer: 'RELEASED'|'RELEASE_TIME'|'HOLD', releaseTimeUtc?, expectDelayMin?, heading?,
  altitude?, voidTimeUtc? }`, `baseRev` the request's rev (first answer wins). `RELEASE_TIME` needs `releaseTimeUtc`;
  `HOLD` takes `expectDelayMin` (integer 0-999, optional). Writes the flight data (and the HDG/ALT clearance Blocks).
- `SetReleaseMode { airportIcao, runwayEnd, mode: 'AUTO'|'ON_REQ' }`: a release Position of that airfield.

Refusal codes (server `refusal-codes.js`, client `panel/refusal.js`): **`RELEASE_REQUIRED`** (CTO with no release, detail
"release required" / "held for release by AP, expect 10 min"), **`RELEASE_VOID`** ("release void, request a new one"),
**`NOT_RELEASE_POSITION`** ("AP is not where LTAG's departures are released").

Every DEPARTURE Strip on the ground (not DEPARTED, HANDED_OFF, DROPPED) carries a derived stamp beside `nla`:

```json
"release": { "state": "RELEASED"|"HOLD_FOR_RELEASE"|"RELEASE_TIME"|"EDCT"|"CALL_FOR_RELEASE"|"RELEASE_REQUIRED",
             "source": "SELF"|"ANSWER"|"TIME"|"AUTO"|"ON_REQ",
             "releaseTimeUtc": null, "voidTimeUtc": null, "expectDelayMin": null,
             "by": null | { "facilityId", "positionId" }, "requested": false, "void": false, "revoked": false }
```

`source: 'SELF'` is the whole-stack case (RELEASE hidden, no switch row, no request). The DEPARTURE states are
`PROPOSED, PENDING_CLEARANCE, CLEARED, READY, TAXI, RUNWAY_QUEUE, LUAW, DEPARTED, HANDED_OFF, DROPPED`; the state owner
of READY is GC; `InvokeNla` takes an optional `toState` naming a state-only `also` sibling. The wire protocol is bumped
(`npm run wire:record -- --bump`).

---

### Task S1: PUSHBACK → READY

**Files:** `crc-sync/src/efsp/authority/strip-types/departure.js`, `alert-scramble.js`, `surveillance-hints.js`,
`correlation-reconciler.js` (comment), `tools/soak/traffic.js`, `config/efsp-facility-incirlik.json` (`gc-pushback`
`impliesState`), crc-sync tests naming it; crc-desktop `efsp-nla.js`, `scramble.js`, `formation-rules.js`,
`runway-status-rules.js`, `pattern-rules.js` (`STATE_DISPLAY_LABELS` loses PUSHBACK) and their tests.

- [ ] grep `PUSHBACK` in both packages (not `CV`/carrier text), rename the departure state to `READY`.
- [ ] Run the touched test files of both packages; PASS. Commit `refactor(efsp): the departure state PUSHBACK is READY`.

### Task S2: the departure answer on the flight data

> Built as one commit with S4 and S5: the null default trips the old CLEARED gate, and the envelope tests walk through
> HELD, so none of the three stands green alone. A snapshot holding a retired `departureRelease` value stops start-up
> (`flight-data-store.js` restore), like a HELD or PUSHBACK Strip (`stores.js`, the state check).

**Files:** Modify `crc-sync/src/efsp/flight-data-store.js` (states, defaults, derivations, `setDepartureRelease`),
`stores.js` (persisted shape), `block-map.js` (comments); Test `crc-sync/tests/efsp-flight-data-store.test.mjs`,
`efsp-flight-data-release.test.mjs` (new).

**Interfaces — Produces:** `FlightDataStore#setDepartureRelease(flightDataId, { departureRelease, releaseTimeUtc = null,
voidTimeUtc = null, expectDelayMin = null, answeredBy = null }, { by }) -> { ok, flightData } | { ok:false, reason,
detail }`; `DEPARTURE_RELEASE_STATES = Set{RELEASED, HOLD_FOR_RELEASE, RELEASE_TIME}` exported.

- [ ] Tests: a new flight data has `departureRelease: null`; `setField('assigned.departureRelease', …)`,
  `'assigned.voidTimeUtc'`, `'assigned.releaseTimeUtc'` are `VALIDATION_ERROR` "written by the release answer";
  `setDepartureRelease` with RELEASED + void T gives `voidDeadlineUtc` T+30 min; HOLD_FOR_RELEASE clears void and time;
  RELEASE_TIME without a time is refused; EDCT window from `edctTimeUtc` alone (±5), CFR from its time (−2/+1); an old
  value `CLEARANCE_VOID_TIME` is refused.
- [ ] Implement; run; PASS. Commit.

### Task S3: the takeoff gate, pure

**Files:** Create `crc-sync/src/efsp/release/release-gate.js`; Test `crc-sync/tests/efsp-release-gate.test.mjs`.

**Interfaces — Produces:**
`effectiveRelease({ selfHeld, flightData, mode, request, now }) -> stamp` (the wire stamp above, `mode` 'AUTO'|'ON_REQ');
`takeoffRefusal(stamp, flightData, now) -> null | { reason: 'RELEASE_REQUIRED'|'RELEASE_VOID'|'NLA_INHIBITED', detail }`
in the order release time, EDCT window, CFR window, void; `RELEASE_ANSWERS`, `MODES`.

- [ ] Tests: the §3.3 order (self beats an answer beats CD's time beats the switch); AUTO released; ON_REQ
  `RELEASE_REQUIRED` with `requested` from the request; HOLD "held for release by AP, expect 10 min"; REL AT before the
  time `NLA_INHIBITED` "release time not reached"; void passed `RELEASE_VOID` and `void: true`; EDCT/CFR windows as today.
- [ ] Implement; PASS; commit.

### Task S4: DEPARTURE without HELD, the gate on CLEARED FOR TAKEOFF

**Files:** Modify `authority/strip-types/departure.js` (states, owners, `transfersTo`, `groundStates`, CLEARED → READY,
the CTO checks through `ctx.releaseFor(strip, flightData, now)`, RUNWAY_QUEUE's `also`/`alsoLegal`), `nla.js`
(`_normalizeCtx`: `releaseFor` defaults to "released, source AUTO"), `nla-common.js`/`strip-ops.js`/`invoke-nla.js`
(an inhibit's `reason`; `InvokeNla.toState` for a state-only sibling), `board/ops/set-state.js` (the gate on DEPARTED),
`forwarding-obligations.js` (void in any ground state), `alert-scramble.js`, `surveillance-hints.js`,
`correlation-reconciler.js`, `stores.js` (snapshot refusal), `refusal-codes.js` (+3), `config/efsp-facility-incirlik.json`
(`cd-held` out), `tools/soak/traffic.js`; crc-desktop mirrors (`efsp-nla.js`, `scramble.js`, `formation-rules.js`,
`runway-status-rules.js`, `strip-template.js` 14A enum, `panel/refusal.js` wordings) and their tests.

- [ ] Tests: `efsp-nla.test.mjs` (CLEARED → READY with any release; LUAW → DEPARTED refused per S3; RUNWAY_QUEUE offers
  `also` DEPARTED; InvokeNla `{toState:'DEPARTED'}` from RUNWAY_QUEUE; SetState DEPARTED refused `RELEASE_REQUIRED`
  unless observed); `efsp-forwarding-obligations.test.mjs` (void in TAXI raises, DEPARTED meets); a snapshot with a
  HELD Strip stops restore.
- [ ] Implement; run touched files both packages; PASS; commit.

### Task S5: the standing-release envelope goes

**Files:** Delete `release-envelope.js` and its test; Modify `facility-rules.js`, `required-rules.js`,
`facility-schema.js` (key out of `REQUIRED_KEYS`; a file still carrying it is refused "standingReleases is no longer
read: the per-runway release switch is the standing release (docs/adr/0174)"), `facility-config.js`, `board/placement.js`,
`nla.js`, the four `config/efsp-facility-*.json`, test fixtures.

- [ ] Test: a facility file with `standingReleases` fails validation with that detail. Implement; PASS; commit.

### Task S6: the release store

**Files:** Create `crc-sync/src/efsp/release/release-store.js` (records, switches, sync, audit, snapshot/restore,
`resetForMission`), `release/release-records.js` (record and wire shapes, if the store passes ~300 lines); Modify
`stores.js` (registry entry `releases`, `ENTRY_SHAPES`, `RESTORE_ORDER`), `mission-reset.js`, `efsp/index.js` (`ctx.releaseStore`);
Test `crc-sync/tests/efsp-release-store.test.mjs`.

**Interfaces — Produces:** `class ReleaseStore extends SyncedStore` with `modeOf(icao, end) -> 'AUTO'|'ON_REQ'`,
`modesOf(icao) -> {end: mode}`, `get(flightDataId)`, `getAll()`, `openRequest(rec, meta)`, `answer(flightDataId, answer, meta)`,
`setMode(icao, end, mode, meta)`, `close(flightDataId, why)`, `markRevoked(flightDataId, bool)`, `snapshot()`,
`restore(data)`, `resetForMission() -> boolean`, `drainChanges() -> { updated, gone, airfields }`.

- [ ] Tests: default AUTO; set/clear a mode; open → answer → close; persist round trip; mission reset back to AUTO, empty.
- [ ] Implement; PASS; commit.

### Task S7: who releases, and the stamp

> Built as one commit with S8 and S6's registry entry: a synced store needs its snapshot key's family, and the stamp
> reads the store. `release/release-for.js` holds `releaseFor`, `runwayEndOf`, `modeFor`; `release/release-wire.js`
> the snapshot slice, the delta and the read-scope filter. The release delta rides a new `release` broadcast slot.

**Files:** Create `release/release-position.js`; Modify `facility-rules.js` (`releaseFor(strip, flightData, now)`),
`board/placement.js` (`nlaCtx.releaseFor`), `wire/frames.js` (`stampStrip` adds `release`), `nla-status-monitor.js`
(the key covers the stamp; `tick` re-stamps it); Test `crc-sync/tests/efsp-release-position.test.mjs`.

**Interfaces — Produces:** `createReleasePositions({ facilityConfig, facilities }) -> { releasePositionsOfStrip(facilityId,
strip) -> [{facilityId, positionId}], releasePositionsOfAirfield(facilityId), towerPositionsOf(facilityId),
presentReleasePositions(list), selfHeld(facilityId, strip) -> boolean, isReleasePositionOf(list, positionId) }`;
`airfieldOf(facilityId) -> { airportIcao, runwayEnds } | null`; `runwayEndOf(facilityId, strip, flightData) -> end|null`.

- [ ] Tests: INCIRLIK → AP; a fixture tower whose `departureHandoff` names two CTRs → both; self-held when one controller
  is Primary at LC and AP, or LC unstaffed with its hat at AP's controller; not self-held across two controllers.
- [ ] Implement; PASS; commit.

### Task S8: the three ops and the wire family

**Files:** Create `release/ops/request-release.js`, `release/ops/answer-release.js`, `release/ops/set-release-mode.js`,
`release/apply.js` (dispatch, audit), `wire/families/release.js`, `frames.js` `releaseDelta`; Modify `families/index.js`,
`read-scope.js` (an OWNED scope sees requests of its flights only), `refusal-codes.js` (`NOT_RELEASE_POSITION`);
Test `crc-sync/tests/efsp-release-ops.test.mjs`, `efsp-release-wire.test.mjs`.

- [ ] Tests: AP answers RELEASED (flight data written, HDG/ALT clearance entries, line state); REL AT, HOLD; a second
  answer on an old rev `STALE_REV`; GC asks → `PERMISSION_DENIED`; CTR answers an INCIRLIK flight → `NOT_RELEASE_POSITION`;
  ON_REQ → AUTO answers OPEN and HOLD requests standing; HOLD after RELEASED sets `revoked`; the snapshot carries
  `releases`; the ack and delta shapes above.
- [ ] Implement; PASS; commit.

### Task S9: the request goes by itself

**Files:** Create `release/release-auto-request.js` (`reconcileReleases(ctx) -> frames[]`); Modify `efsp/index.js`
(`efsp.reconcileReleases`), `app.js` (`onEfspChange` and the 15 s tick also reconcile); Test
`crc-sync/tests/efsp-release-auto-request.test.mjs` (the §3.7 table, one test per row; the property over generated
holdings: no request where one controller holds tower and release Position, every open request has a present release
Position and a requester held by another controller).

- [ ] Implement; PASS; commit.

### Task S10: wire, goldens, walk, soak

- [ ] `npm run wire:record -- --bump`; commit with the fixture.
- [ ] Freeze: the release ops in `opMatrix` (`tests/freeze/freeze-traces.mjs`); `npm run freeze:update`; read the diff
  (HELD/READY, `release` stamps, new op files); commit the goldens alone.
- [ ] Walk: the release ops and the switch in the departure walk; `npm run walk`.
- [ ] `tools/soak/shadow.js` `STORE_SYNC` gains `releases`; `npm run soak:selfcheck`.

### Task S11: ADR 0174 and the docs

- [ ] `docs/adr/0174-departure-releases-on-request.md` (supersedes ADR 0017's envelope and fallback, ADR 0039's HELD
  gate); `docs/parallel/decisions.md` row; `docs/efsp-briefing.md`, `docs/efsp-usage-guide.md` §7, `infra/RUNBOOK.md`
  (the prod state check before the push); `DES-RELEASE-2.md` 0173 → 0174. Commit.
