# State model, stage 2: the new server model, and the old one cut — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put a store, persistence, the real lookups, the field descriptions, the new facility file format and a new
`/feed` wire family around stage 1's pure machines, make crc-sync the second sender of the SOT's plan status, and
remove the old EFSP model (server and client) in the same stage.

**Architecture:** `src/flight/` stays pure and gains create/end, visibility, sections, options and cross-Facility
receivers. A new impure layer, `src/flight-runtime/`, holds the one flight store (world in memory, history,
persistence), the lookups over the live picture, the world feed (track bindings, track events, the 1 Hz recheck),
plan posting and the SOT status outbox, and the wire. `src/facility/` replaces the old facility loader. Tasks 1–13 are
additive: the old model keeps running and its tests keep passing. Task 14 switches `createApp` over; Tasks 15–17
delete the old model.

**Tech Stack:** Node ≥ 22 CommonJS in `crc-sync/src` (`'use strict'`, `module.exports`), ES-module tests
(`node:test`, `node:assert/strict`, `createRequire`); the SOT in TypeScript (Node type stripping, Express 5, PGlite in
tests); crc-desktop ES modules. No new dependency.

**Spec:** `docs/wip/DES-STATE-MODEL.md` (approved 2026-12-06; read it whole, cited here as "DES §x"), ADR 0177 (stage 1
as built), `docs/wip/STATE-MODEL-S2-HANDOFF.md` (what stage 1 left), ADR 0175 (plan posting, whose behaviour Task 11
keeps), ADR 0169 (the SOT's plan item, amended by Task 4). Rulings H193–H231 in `docs/parallel/decisions.md`.

**Branch:** worktree `/home/nklx/dev/personal/sourcedcs-sm2`, branch `sm-s2`, from `sm-s1` (41342962). Commit per
task; never push, never merge. Run `npm ci` in `crc-sync/`, `sot/`, `sot-client/`, `crc-desktop/` and
`crc-desktop/app/` once before the first test run.

## The human's rulings for this stage (2026-12-07)

- **No coexistence.** Stage 2 builds the new model and removes the old one at once. The facility files keep the name
  `efsp-facility-<name>.json` and change format (DES §3); an old-format copy in the state dir stops start-up.
- **SOT plan status: per-operation senders** in the SOT core. `flight-plans.dd1801` keeps `file`, `amend`, `delete` for
  sourcedcs-web and gains `status` for crc-sync only.
- **1A.** Stage 2 rebuilds only what the machines need as input, plus the plan loop: track binding (correlation),
  world events from tracks, sign-on and hats, the release revert rules (H189, H190), archiving at a mission reset, and
  plan posting. **Deleted now, rebuilt on facts in stage 4:** conformance, the airspace-entry alert, the CA/MCI
  exemptions (MARSA, formation, carrier group), SFA, PAR final, metrics, traffic counts, alert scramble, time chains,
  and the old runway-status store's extras (active runway and runway change, pads, inspection, PAR values; the ATIS
  active runway is gone until then). Carrier and tactical are off (H204).
- **2A.** crc-desktop's old EFSP strip UI, its tests and the EFSP Playwright specs are deleted in stage 2; stage 3
  builds the client fresh.
- **3A.** The old soak driver and the freeze goldens are deleted; both are rebuilt on the new wire before v2.6.0. The
  old stage 5 becomes "release readiness" (soak, freeze from the scenario format, Playwright, full suites).
- Still open for the human (ask again at the end of the stage): **H218** and **H229**.

## Supervisor rulings this plan makes (record as H232 on in Task 18)

- **S1 Facility file format** (DES §6.4 completed; Task 3 has the schema). Area ownership stays in `efsp-airspaces.json`
  only: DES §6.4's `airspace` key is dropped (it would state the owners twice, DES §2 anti-goal). Fields are per
  Facility under `fields`, each with `towered`, `surface` owners and runway ends (threshold, true heading, LUAW rules,
  `departurePointVisible`); DES §6.4's top-level `surface` moves into the field. The keys kept modules read keep their
  names (`positions`, `positionRoles`, `positionClasses`, `positionLetters`, `positionRadars`,
  `airportSurfacePositions`, `consolidation`, `frequencyOwners`, `positionServices`, `singleFrequencyApproach.pool`,
  `modeCIntruder`, `planFields`, `planPostLeadMin`, `planPurgeMin`). `create` names the Positions that may make a
  flight.
- **S2 Receivers between Facilities** (DES §6.4 "owner of the next airspace"): the sender's flight is projected along
  its track course in 1 NM steps up to 60 NM (`local`); the owners of the first jurisdiction area outside the
  sender's own areas that holds a step point are the candidates. No track, or no area: nobody (shown "no receiver").
  Several: CHOOSE. The route's `frequency` and `released` come from the sender's `outbound` half, its `controlAt`
  from the receiver's `inbound` half (2-1-15 c).
- **S3 A flight made by hand or posted** starts with control HELD by the making hat or the posting target (`local`:
  the Position the strip is made at or posted to works it; ADR 0175 behaviour kept). ADR 0101's invariant is about
  control moving, not the first holder.
- **S4 Identity:** `planRef` is `dd1801/<SOT plan id>` (a string, `facts/plan.js`). Flight ids `f<n>`, relations
  `rel<n>`, requests `r<n>`, items `h<n>`, one counter, persisted, never reused (a mission reset keeps counting).
- **S5 Bindings** are record fields, written by the store outside history (DES §5.9: "made, lost and made again
  without touching the facts"); automatic by beacon code, by hand with `flight-bind`.
- **S6 Mission reset:** flights, relations, requests, items, views, bindings and the outbox's sent entries go; every
  record of the ended session is archived; place facts go back to their initial state (as the release store does
  today); the id counter keeps counting.
- **S7 Undo picks** the hat's newest item on that subject whose source is `controller`, which is not an undo and
  which no later item undid (DES §7; the engine checks supersession).
- **S8 A split's leaving element gets plan NONE** (2-1-13: a formation is one flight and its plan is the lead's
  callsign's; the element gets its own clearance).
- **S9 `attest` is a list** of Positions (final review 2 #7): each approval the entry needs must be in it.
- **S10 Speed on final** (5-7-1): refused inside the FAF or 5 NM from the threshold, whichever is closer
  (`track.fafNm(end)`), and in a holding pattern (`SPEED_IN_HOLDING`). FL390 without pilot consent stays deferred.
- **S11 A runway entry's field is the field of the runway it names** (handoff finding 1): it decides the writer for
  every runway kind; `luaw` and `takeoff` on another field's runway than the one the flight is on are BAD_ARGS; `land`
  and `continue` may name another field's runway (a divert is cleared by that field's tower).
- **S12 The release backstop** (handoff finding 2): an effect row on a `releaseSwitch` change to REQUIRED opens the
  release request for every CLEARED flight already in that end's runway queue.

## Global Constraints

- **Pure stays pure.** Everything under `crc-sync/src/flight/**` keeps stage 1's rules (no `fs`, `Date`, timers,
  `process`; `tests/flight-purity.test.mjs`). I/O lives in `src/flight-runtime/**` and `src/facility/files.js`,
  `src/facility/load.js` only.
- **No literal Position id, role string, Facility id or Bay id** in `crc-sync/src/**` or `crc-desktop/app/public/js/**`
  (`tests/no-position-ids.test.mjs`); rules name `ROLES.X`. **No default** Facility, Position, field or runway
  (`tests/no-default-facility.test.mjs`); a missing answer is null or a refusal. **No first match** where a controller
  picks: CHOOSE.
- **Config is built by factories** from the injected `env`, never at require time (`tests/no-require-time-config.test.mjs`;
  add every new module that reads config to its list).
- **Mission time** for every flight time (`ctx.now = clock.now()`, ADR 0079); wall time only for the SOT's real-time
  plan fields (ADR 0175 §2) and `persistedWallAt`.
- **Strict start-up** (ADR 0095): an unknown key, a newer persist version or a bad shape in any file this stage reads
  stops start-up with the file and the reason. No migration of old files: the fresh start of H201.
- One job per file, split before ~300 lines; list every new file in the task's Files block.
- Every new refusal code goes into `src/flight/refusal.js` `REFUSALS`; a test row for a transition carries its cite.
- **Lanes run no gates** (memory): an implementer runs only the test files it writes or changes. Test command:
  `cd crc-sync && nice -n 19 node --import ./tests/helpers/isolate-state.mjs --test tests/<file>.test.mjs`; the SOT:
  `cd sot && nice -n 19 node --test tests/<file>.test.ts`; crc-desktop: `cd crc-desktop && nice -n 19 node --test
  tests/<file>`. The supervisor runs the wide suites.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A restart over a world file it cannot read** (a fact persist version newer than the code, an unknown key on a
   request, a relation of an unknown kind, an `efsp-board.json` still in the state dir): start-up stops naming the
   file and the reason; nothing is written over it. Test: Task 9 `strict read names the file` and Task 14
   `old board refused`.
2. **Two sessions writing the same fact at once:** the second is refused `STALE_FACT` with the current version, and
   both sessions get the one delta. Test: Task 12 `second writer is stale, both get the delta`.
3. **A hat signs off while a request to it is open:** the request stays, the covering Position's session sees it and
   its options (the strip's button) within one recheck; the signed-off session's options vanish. Test: Task 12
   `request follows the cover`.
4. **The SOT down or refusing while plans activate and close:** entries never wait; the outbox keeps the sends across
   a restart and sends them once the SOT answers; a 409 or 404 is dropped and logged, never retried. Test: Task 11
   `outbox survives restart` and `outbox drops a refusal`.
5. **A mission reset with open requests and bound tracks:** everything per-mission is gone and archived, every
   session gets a fresh snapshot, place facts are initial, and the next id is above every archived one. Test: Task 9
   `mission reset` and Task 12 `snapshot after reset`.

---

## Shared shapes added in this stage (later tasks use them as written)

```js
// Engine inputs added by Task 2 (beside stage 1's Input shapes)
CreateInput = { source: 'controller', hat, sessionHats, create: { callsign, rules: 'IFR'|'VFR'|'SVFR',
                aircraft?: { type, wake, equipment, military }, beacon?: string|null } }
            | { source: 'world', create: { callsign, rules, aircraft?, beacon?, planRef, holder, plan: 'FILED' } }
EndInput    = { source: 'controller'|'world', hat?, sessionHats?, end: { subjectId, reason: 'DROPPED'|'PLAN_GONE'
                |'NO_PARTY' } }
// Field description, one per fact per hat (DES §5.7; Task 6)
Description = { fact, writable: boolean, shape: 'none'|'choice'|'range'|'text', range?: [lo, hi], choices?: string[],
                tokens: string[], reason?: string, version: number }
RequestCue  = { requestId, fact, kind, from, shape: 'none' }        // a request addressed to the hat (DES §5.7)
Options     = { [fact]: Description, requests: RequestCue[] }      // per subject per hat
// Section of a flight at a Position (DES §6.1; Task 5)
Section     = { section: 'outbound'|'inbound'|'transit', group: string|null, sortKey: string, dimmed: boolean }
// Lookups additions (Task 7, Task 8): routes takes the flight; the track view gains fafNm and onRunway
Lookups.routes(fromPositionId, flightId?) → Route[]   // a flight adds the cross-Facility candidates (S2)
Track.fafNm(runwayEnd) → number|null;  Track.onRunway() → runwayEnd|null;  Track.groundSpeedKt: number;
Track.code: string|null;  Track.courseDeg: number|null;  Track.lat, Track.lon
// The store's public face (Task 9)
FlightStore = { world(), seq, epoch, items(subjectId?),
  apply(input) → { ok: true, item } | { ok: false, refusal },          // controller, world, pilot
  undo(hat, sessionHats, subjectId) → same,  recheck(subjectIds?) → item|null,
  bind(flightId, { track?: string|null }) → boolean,  view(facilityId, flightId, marks) → boolean,
  resetForMission(missionId) → void,  onChange(fn: ({ items, bindings, views }) => void) → unsubscribe }
```

---

### Task 1: Stage-1 leftovers in the pure machines

**Files:**
- Modify: `crc-sync/src/flight/writer-rules.js` (`writerField`), `crc-sync/src/flight/facts/surface.js` (`luaw`,
  `takeoff`, `land`, `continue`), `crc-sync/src/flight/facts/speed.js`, `crc-sync/src/flight/effects/rows-clearance.js`,
  `crc-sync/src/flight/effects/rows-relations.js`, `crc-sync/src/flight/effects/split-record.js`,
  `crc-sync/src/flight/writer-control.js` (attest), `crc-sync/src/flight/grammar/surface.js`,
  `crc-sync/src/flight/grammar/pattern.js`, `crc-sync/src/flight/grammar/relations.js`, `crc-sync/src/flight/refusal.js`,
  `crc-sync/tests/helpers/flight-lookups.mjs` (`luawRules` gains `departurePointVisible`, track gains `fafNm`)
- Test: `crc-sync/tests/flight-s2-leftovers.test.mjs`; adjust the stage-1 tests whose expectations S9/S11 change

**Interfaces:**
- Consumes: stage 1 as built (ADR 0177 layout).
- Produces: `luawRules(end)` → `{ nightIntersections, notVisible, departurePointVisible: boolean }`; `Input.attest:
  string[]`; refusal `SPEED_IN_HOLDING`; grammar accepts a leading field word `@<ICAO>` on `TX`, `PRK`, `PAT`, `GA`,
  `FLW` (args `field`); end words for visual separation, follow and participation (the builder names them, short,
  FAA wording, DES §11b) that map to each relation's `end` kind.

- [ ] **Step 1: Write the failing tests** (`flight-s2-leftovers.test.mjs`), one `test` each, cites in the names:

```js
test('S11: the named runway decides the writer for every runway kind', () => {
  // a two-field fixture: fixtureLookups with LTAG (LC) and LTAN (PAR_TWR, a second tower Position added via `roles`)
  // flight on LTAG/23: PAR_TWR `LUAW LTAN/05` → BAD_ARGS (another field's runway than the one it is on)
  // flight on LTAG/23: LC `CTO LTAN/05` → BAD_ARGS; flight airborne inbound: PAR_TWR `CTL LTAN/05` → applies,
  // LC `CTL LTAN/05` → NOT_WRITER by PAR_TWR
});
test('S12: switch to REQUIRED opens the release for a cleared flight already in the queue (4-3-4 b; H202)', () => {
  // flight CLEARED, surface HOLDING_SHORT LTAG/23, switch AUTO→ fact releaseSwitch on place LTAG/23 `set REQUIRED`
  // by AP → the item holds clearance HOLD_FOR_RELEASE and one OPEN request { fact: 'clearance', to: 'AP' }
});
test('S10: speed inside the FAF or 5 NM, whichever is closer, and in holding (5-7-1)', () => {
  // track.finalNm 6, fafNm 7 → applies; finalNm 4.5, fafNm 4 → applies (FAF closer, not yet inside);
  // finalNm 3.9, fafNm 4 → SPEED_INSIDE_5NM; lateral HOLDING → SPEED_IN_HOLDING
});
test('S9: attest lists every approval the entry needs (5-4-5 b, 5-4-7 a 2)', () => {
  // TRANSFER_AGREED to AP and an APPROVED point-out to PAR: attest ['AP'] → RECEIVER_APPROVAL_NEEDED by PAR;
  // attest ['AP','PAR'] → applies
});
test('S8: a split leaves the element with plan NONE (2-1-13)', () => { /* lead plan ACTIVE; element plan NONE */ });
test('CHOOSE is answerable: a leading @field picks the field', () => {
  // hat working LTAG and LTAN, flight without runwayEnd: `TX A B` → CHOOSE candidates ['@LTAG','@LTAN'];
  // `TX @LTAN A B` → applies with field LTAN
});
test('relations end by typed word (DES §5.5)', () => { /* visualSep APPLIED → ENDED; follow; participation */ });
test('follow ends when either flight lands (3-8-1)', () => { /* effect row on surface LANDED */ });
test('LUAW from a full-length point the tower cannot see is refused (3-9-4)', () => {
  // luawRules departurePointVisible false → LUAW_NOT_VISIBLE for `LUAW LTAG/23` without intersection
});
```

- [ ] **Step 2: Run, verify they fail** — `… --test tests/flight-s2-leftovers.test.mjs`; expected FAIL.
- [ ] **Step 3: Implement.** S11 in `writerField` (the field of `args.runwayEnd` first for runway kinds) and the two
  BAD_ARGS checks in `surface.js`; S12 as a new row in `rows-clearance.js` over `releaseSwitch` changes (place facts
  reach `effectsOf` already); S10 reads `track.fafNm(end)` (null: only the 5 NM rule); S9 changes `attest` to a list in
  `writer-control.js` and every grammar that sets it (`CW <pos> [<pos>…]`); S8 in `split-record.js`; the follow-ends
  row in `rows-relations.js`. Each new row carries its cite.
- [ ] **Step 4: Run, verify they pass**, plus every `tests/flight-*.test.mjs` whose expectations S9/S11 touch (the ten
  walks in `tests/flight-scenarios/` must still pass: `tests/flight-scenarios.test.mjs`).
- [ ] **Step 5: Commit** — `feat(crc-sync): stage-1 leftovers (runway field, release backstop, FAF speed, attest list)`.

---

### Task 2: Create and end a flight in the engine

**Files:**
- Create: `crc-sync/src/flight/engine/create.js`, `crc-sync/src/flight/engine/end.js`
- Modify: `crc-sync/src/flight/engine/apply.js` (route `create` and `end` inputs), `crc-sync/src/flight/refusal.js`,
  `crc-sync/src/flight/engine/undo.js` (undo of a create removes the record; of an end reopens it)
- Test: `crc-sync/tests/flight-create-end.test.mjs`

**Interfaces:**
- Consumes: `newFlight(spec)` (`record.js`), `put`, `freshId` (`engine/world.js`), `may`'s hat check.
- Produces: `apply(world, CreateInput, ctx)` → `{ world, item }` with one `{ type: 'record' }` change and
  `cause: { create: flightId }`; `apply(world, EndInput, ctx)` → `{ world, item }` with the `life` change and
  `cause: { end: subjectId, reason }`; refusals `NO_CREATE_GRANT`, `CALLSIGN_IN_USE`.
  `Lookups.mayCreate(positionId) → boolean` (the Facility's `create` list).

Rules (DES §5.1, §5.6, S3): a controller's create needs `mayCreate(hat)`; the callsign (upper-cased, trimmed) must not
belong to another ACTIVE flight (`CALLSIGN_IN_USE`, `local`); control starts HELD by the hat (S3), surface
`{ airborne: false }`; a world create (posting) carries `holder` and `planRef` and the plan fact starts FILED through
the plan fact's `file` kind in the same item. An end by a controller: the control holder, or any Position the flight
is visible to when control is NONE (DES §5.1 "dropped by hand"); it ends every open request on the flight (WITHDRAWN)
and every relation the flight is a party of (the relation's `end` kind with reason `flightEnded`) in the same item.
Ids: `ctx.nextId('f')`.

- [ ] **Step 1: Write the failing tests:** `create by CD makes a HELD flight` (control HELD by CD, version 0 facts,
  one record change); `create without grant` → `NO_CREATE_GRANT`; `callsign in use` → `CALLSIGN_IN_USE`, case-blind;
  `world create files the plan` (plan FILED, `planRef: 'dd1801/7'`); `end by the holder withdraws requests and ends
  relations` (one item: life ENDED reason DROPPED, request WITHDRAWN, relation ENDED); `end by another Position while
  held` → `NOT_WRITER` by the holder; `undo create removes the record`; `undo end reopens the flight and its requests`.
- [ ] **Step 2: Run, verify they fail.**
- [ ] **Step 3: Implement** `create.js` and `end.js` and the two branches in `apply.js`; add `mayCreate` to
  `fixtureLookups` (OPS and CD).
- [ ] **Step 4: Run, verify they pass** (and `tests/flight-engine*.test.mjs`).
- [ ] **Step 5: Commit** — `feat(crc-sync): create and end inputs on the flight engine`.

---

### Task 3: The facility file format and its loader

**Files:**
- Create: `crc-sync/src/facility/schema.js` (one file: keys, positions, roles, sections, create, consolidation),
  `crc-sync/src/facility/schema-fields.js` (fields, runways, ends, LUAW), `crc-sync/src/facility/schema-transfers.js`
  (transfers, outbound, inbound), `crc-sync/src/facility/schema-kept.js` (the kept keys, moved from today's
  `facility-schema.js` with their checks), `crc-sync/src/facility/checks.js` (across files), `crc-sync/src/facility/
  files.js` (discovery, moved from `src/efsp/facility-files.js`), `crc-sync/src/facility/load.js`,
  `crc-sync/src/facility/directory.js`
- Create: `crc-sync/tests/fixtures/facility-s2/efsp-facility-incirlik.json`, `…/efsp-facility-center.json`,
  `…/efsp-facility-konya.json` (two fields, two towers: the satellite case)
- Test: `crc-sync/tests/facility-schema.test.mjs`, `crc-sync/tests/facility-load.test.mjs`,
  `crc-sync/tests/facility-directory.test.mjs`

**Interfaces:**
- Consumes: `ROLES` (`src/efsp/authority/roles.js`), `WHENS` and the CHOOSE word rule (`src/flight/route-pick.js`),
  the trigger names (`src/flight/control-triggers.js`).
- Produces: `loadFacilities({ env }) → { files: Facility[], directory }` (throws `FacilityFileError` naming file and
  reason); `createDirectory(files) →` `{ facilityIds(), facilityOf(pos), isPosition(pos), roleOf(pos),
  positionsWithRole(role, facilityId?), positionsOf(facilityId), sectionsOf(pos), consolidationOf(pos),
  transfersFrom(pos), outboundOf(pos), inboundOf(pos), fieldIds(), fieldOf(end), runwayEnds(end), fieldsOf(pos),
  towered(field), runwayOwner(field), movementAreaOwner(field), releaseOwner(end), luawRules(end), endGeometry(end) →
  { threshold: {lat, lon}, headingTrue, fafNm: number|null } | null, mayCreate(pos), planFieldsOf(facilityId),
  kept(facilityId) }` (`kept` answers the kept keys as today's modules read them). Unknown → null / [] / false.

The format (S1; one file per Facility; every key below is required unless marked optional):

```json
{
  "facility": "INCIRLIK", "displayOrder": 1,
  "positions": ["OPS","CD","GC","LC","AP","PAR"],
  "positionRoles": { "OPS": "OPS", "CD": "CD", "GC": "GC", "LC": "LC", "AP": "AP", "PAR": "PAR" },
  "sections": { "OPS": ["outbound"], "CD": ["outbound"], "GC": ["outbound","inbound"],
                "LC": [{"outbound": {"groupBy": "runwayEnd"}}, "inbound"], "AP": ["inbound","outbound","transit"],
                "PAR": ["inbound"] },
  "create": ["OPS","CD"],
  "fields": { "LTAG": { "towered": true, "surface": { "movementArea": "GC", "runways": "LC" },
      "runways": [ { "id": "05/23", "ends": {
        "05": { "threshold": {"lat": 0, "lon": 0}, "headingTrue": 52.7, "fafNm": null,
                "luaw": { "nightIntersections": [], "notVisible": [], "departurePointVisible": true } },
        "23": { "…": "same keys" } } } ] } },
  "transfers": [ "DES §6.4 transfers, verbatim (from, to | outside, flow, controlAt?, frequency?, release?, when?, separation?)" ],
  "outbound": { "AP": { "released": true, "frequency": "contact" } },
  "inbound":  { "AP": { "controlAt": "CHECK_IN" } },
  "consolidation": { "CD": ["GC","LC","AP"], "GC": ["LC","AP"], "LC": ["AP"], "PAR": ["AP"] },
  "…kept keys": "positionClasses, positionLetters, positionRadars, airportSurfacePositions, frequencyOwners, positionServices, singleFrequencyApproach {pool}, modeCIntruder, planFields?, planPostLeadMin?, planPurgeMin?"
}
```

Copy the threshold coordinates and headings from today's `config/efsp-facility-incirlik.json` (`parApproaches`,
`runwayStatus.endHeadingsTrue`). The Center file has `CTR` only, no `fields`, `transfers: []`, `planFields: ["*"]`,
`outbound`/`inbound` for CTR, `create: ["CTR"]`. Konya: copy positions from
`crc-desktop/e2e/fixtures/facilities/efsp-facility-konya.json` and give it two fields with their own tower Positions.

Start-up refuses (DES §6.4 and the handoff's deferred checks), each naming file and key: an unknown or missing key; an
old-format key (`bays`, `hiddenBlocks`, `dataOnly`, `aitAuthorized`, `departureHandoff`, `arrivalFrom`, `handBack`,
`tofiPartners`, `receivers`, `runwayStatus`, `parApproaches`, `singleFrequencyApproach.jurisdiction`,
`approachButtons`, `blockVisibility`) with the message "old facility format (ADR 0177): rewrite the file"; a route
naming an unknown Position, trigger, fix shape or `when`; a Position without a role or without sections; a field
without a runway owner or movement-area owner, or whose owner is not one of its Facility's Positions; two routes
between the same Positions that no typed word tells apart (route-pick's CHOOSE word); an `outside` route with
`controlAt: "IN_AIRSPACE"`; `release: true` on a route whose `from` is not a field's runway owner; a `create` or
`consolidation` entry naming an unknown Position; across files: duplicate Facility id, Position id or `displayOrder`,
a field named by two files, and today's `planFields` rules (ADR 0175 §1). Discovery stays as `facility-files.js`
does it (config dir and `CRCSYNC_EFSP_FACILITY_DIR`, a state copy replaces the shipped file whole).

- [ ] **Step 1: Write the failing tests:** `facility-schema` — one row per refusal above (`[name, mutate(json),
  /message/]`) plus `the three fixtures validate`; `facility-load` — discovery over a temp config and state dir, the
  state copy wins, an old-format state copy stops with "old facility format"; `facility-directory` — every directory
  member against the Incirlik fixture, and Konya's `fieldsOf` per tower, `positionsWithRole(ROLES.LC)` across files.
- [ ] **Step 2: Run, verify they fail.**
- [ ] **Step 3: Implement.** Keep each schema file under 300 lines; `schema-kept.js` moves the kept keys' checks out
  of `src/efsp/facility-schema.js` by copy (the old file stays until Task 15).
- [ ] **Step 4: Run, verify they pass**, plus `tests/no-position-ids.test.mjs` (the fixtures are tests, allowed).
- [ ] **Step 5: Commit** — `feat(crc-sync): the state-model facility file format and loader (src/facility)`.

---

### Task 4: The SOT's per-operation senders and the plan status

**Files:**
- Modify: `sot/src/domains/registry.ts` (`opSenders`), `sot/src/changes.ts` (the op check after `validate`),
  `sot/src/domains/served.ts` (start-up check), `sot/src/domains/flight-plans/domain.ts`,
  `sot/src/domains/flight-plans/validate.ts`, `sot/src/domains/flight-plans/store.ts`
- Create: `sot/migrations/flight-plans/0002_open_plan_callsign.sql`
- Modify: `sourcedcs-web/public/css/flightplan.css` (status classes), `sourcedcs-web/public/js/form1801-amend.js`
  (AMEND only while `submitted`)
- Test: `sot/tests/op-senders.test.ts`, `sot/tests/flight-plans-status.test.ts`; adjust `sot/tests/flight-plans.test.ts`
  (senders now two)

**Interfaces:**
- Produces: `ItemDef.opSenders?: Readonly<Record<string, ReadonlySet<string>>>`. When present, every op `validate`
  accepts is listed (a start-up error otherwise) and an op sent by an app outside its set is `403 "app <app> may not
  send <op> to <topic>"`. `flight-plans.dd1801`: `senders {sourcedcs-web, crc-sync}`; `opSenders { file, amend, delete:
  {sourcedcs-web}; status: {crc-sync} }`. Op `{ op: 'status', id, status: 'active'|'closed'|'cancelled'|'purged' }`
  sets `record.status` and `record.statusAt` (wall ISO), never `amendedAt`; event payload `{ op: 'status', id }`;
  404 on an unknown id; 409 `"status <s> cannot follow <t>"` outside `submitted → active|purged`, `active →
  closed|cancelled`. Migration 0002: the callsign is unique only among plans whose status is `submitted` or `active`
  (partial unique index); `file`/`amend` refuse 409 only against those.

- [ ] **Step 1: Write the failing tests:** `op-senders` (a throwaway item with `opSenders`: allowed op passes, other
  app 403, unlisted op is a start-up error); `flight-plans-status`: `crc-sync sends status, the web may not`,
  `sourcedcs-web may not send status`, `crc-sync may not file`, `status keeps amendedAt`, `bad order is 409`,
  `unknown id is 404`, `a closed plan frees its callsign` (file A → status active → closed → file A again passes),
  `an active plan still blocks its callsign`.
- [ ] **Step 2: Run, verify they fail** — `cd sot && nice -n 19 node --test tests/op-senders.test.ts
  tests/flight-plans-status.test.ts`.
- [ ] **Step 3: Implement**; the web: CSS classes `fp-plan-status--active` (green), `--closed`, `--cancelled`,
  `--purged` (grey), and the AMEND button hidden unless `status === 'submitted'`.
- [ ] **Step 4: Run, verify they pass**, plus `sot/tests/flight-plans*.test.ts`, `sot/tests/p04-e2e.test.ts`, `cd sot
  && npm run typecheck && npm run lint`.
- [ ] **Step 5: Commit** — `feat(sot): per-operation senders; crc-sync sends the DD1801 plan status`.

---

### Task 5: Visibility and sections

**Files:**
- Create: `crc-sync/src/flight/visibility.js`, `crc-sync/src/flight/sections.js`
- Test: `crc-sync/tests/flight-visibility.test.mjs`, `crc-sync/tests/flight-sections.test.mjs`

**Interfaces:**
- Consumes: the world, `Lookups` (`facilityOf` is added to `fixtureLookups` here: every fixture Position is
  `INCIRLIK`), `requests.js` `isOpen`.
- Produces: `partiesOf(world, flightId, ctx) → string[]` (Position ids, sorted); `seesFlight(world, flightId,
  positionId, ctx) → boolean`; `visibleTo(world, positionId, ctx) → string[]` (flight ids);
  `sectionOf(world, flightId, positionId, ctx, sections) → Section | null` where `sections` is the Position's list
  from the facility file (`directory.sectionsOf`).

Rules: a Position is a party (DES §5.1, §11) when it identified the flight or is offered its radar handoff, holds or
is the receiving Position of control, the frequency was sent to it or it is on it, it is the `to` or `from` of an open
request on the flight, a Position party of an active relation the flight is in, or `planTarget(flightId)`. A Facility
sees what any of its Positions sees (ENDED flights: nobody). Dimmed: the Position was a party through control and
control has moved away, until the next change that ends its last party link. Section: `outbound` when
`departureField(flight)` is one of the Facility's fields and the flight is not yet airborne-and-handed-off from the
Facility; `inbound` when the clearance limit or plan destination is one of the Facility's fields; else `transit`; a
section the Position does not list yields null (not shown). `groupBy: "runwayEnd"` groups by `surface.values.runwayEnd`
(null group otherwise). `sortKey`: surface phase order (PARKED < TAXIING < HOLDING_SHORT < LUAW <
CLEARED_FOR_TAKEOFF < AIRBORNE; for inbound CLEARED_TO_LAND first), then the flight id; the controller's manual order
is a view mark (Task 9) the client applies on top.

- [ ] **Step 1: Write the failing tests** (table rows `[name, world-setup, position, want]`): every party reason
  above, a non-party, an ENDED flight, the dimmed rule after an accepted handoff; sections for a departure at GC
  (outbound), an arrival at LC (inbound), an overflight at AP (transit), LC outbound grouped by `LTAG/23`, OPS asked
  for inbound (null).
- [ ] **Step 2: Run, verify they fail.** **Step 3: Implement.** **Step 4: Run, verify they pass.**
- [ ] **Step 5: Commit** — `feat(crc-sync): flight visibility and sections per Position`.

---

### Task 6: Field descriptions and their diffs

**Files:**
- Create: `crc-sync/src/flight/options.js`, `crc-sync/src/flight/options-diff.js`
- Test: `crc-sync/tests/flight-options.test.mjs`

**Interfaces:**
- Consumes: `may` (`authority.js`), `tokensFor` (`grammar/index.js`), the fact modules' `writers`, `oldestFor` and
  the open requests.
- Produces: `optionsFor(world, subjectId, hat, sessionHats, ctx) → Options`; `diffOptions(prev, next) →
  { [subjectId]: { [hat]: { [fact]: Description | null, requests?: RequestCue[] } } }` over maps
  `{ [subjectId]: { [hat]: Options } }` (a removed subject or hat is `null`).

Rules (DES §5.7): a fact is `writable` when `may` lets the hat write at least one of its controller kinds (probe each
kind with `args: {}`; a writer that depends on a typed runway end probes the flight's own end); `reason` is the
refusal of the first kind tried in the module's declared order, as text (`"AP holds control"`, `"offered by CD: accept
first"`). `shape`: `text` for facts whose tokens take free words (lateral route, clearance), `range` for vertical
(`[0, 600]` hundreds of feet) and speed, `choice` with the states a typed word reaches for rules, vfrService,
emergency, pattern, `none` for facts with no controller kind. `tokens` is `tokensFor(fact)`. `version` is the fact's.
Requests: every open request with `to === hat` on the subject, oldest first (`oldestFor` order). Place subjects
(runway end, runway) get their place facts the same way. Pure and deterministic: the same world gives the same object.

- [ ] **Step 1: Write the failing tests:** `the holder may write vertical` (`writable: true`, `tokens` equal to
  `tokensFor('vertical')`); `another hat sees why not` (`reason` names the holder); `an offered flight says accept
  first`; `the release request rides on AP` (`requests[0].fact === 'clearance'`); `place facts on a runway end`
  (releaseSwitch writable for AP only); `diff names only what changed` (two worlds one entry apart: one fact's
  description, and `null` for a hat that went).
- [ ] **Step 2: Run, verify they fail.** **Step 3: Implement.** **Step 4: Run, verify they pass.**
- [ ] **Step 5: Commit** — `feat(crc-sync): field descriptions per flight and hat, and their diffs`.

---

### Task 7: Receivers between Facilities

**Files:**
- Create: `crc-sync/src/flight/receivers.js`
- Modify: `crc-sync/src/flight/route-pick.js` (pass the flight to `lookups.routes`), `crc-sync/tests/helpers/
  flight-lookups.mjs` (`routes(from, flightId)` ignores the flight)
- Test: `crc-sync/tests/flight-receivers.test.mjs`

**Interfaces:**
- Consumes: the track view (`lat`, `lon`, `altFt`, `courseDeg`), an `areas` reader `{ areaAt(point) → [{ facilityId,
  ownerPositionIds }] }`.
- Produces: `crossFacilityRoutes({ from, fromFacility, track, areas, outboundOf, inboundOf }) → Route[]` (pure):
  S2's projection; each candidate route is `{ from, to, flow: 'outbound'|'inbound', frequency, released, controlAt }`
  from the two halves; a receiver Facility with no `inbound` half for that Position gives `controlAt: 'CHECK_IN'`;
  `[]` when nothing is found. `Lookups.routes(from, flightId)` = the file's transfers plus these (Task 8 wires it).

- [ ] **Step 1: Write the failing tests:** `projects into the Center` (AP's flight heading 090 leaving RAPCON, an area
  owned by CTR 20 NM ahead → one route to CTR with Incirlik's outbound `frequency` and the Center's `controlAt`);
  `no track, no receiver`; `two owners → two routes` (route-pick then answers CHOOSE); `own areas are skipped`;
  `beyond 60 NM nothing`.
- [ ] **Step 2: Run, verify they fail.** **Step 3: Implement.** **Step 4: Run, verify they pass** (and
  `tests/flight-control.test.mjs tests/flight-effects-handoff.test.mjs`).
- [ ] **Step 5: Commit** — `feat(crc-sync): receivers between Facilities by the next airspace`.

---

### Task 8: The real lookups

**Files:**
- Create: `crc-sync/src/flight-runtime/lookups.js`, `crc-sync/src/flight-runtime/track-view.js`,
  `crc-sync/src/flight-runtime/staffing.js`
- Test: `crc-sync/tests/flight-runtime-lookups.test.mjs`, `crc-sync/tests/flight-runtime-track-view.test.mjs`

**Interfaces:**
- Consumes: `createDirectory` (Task 3); the position stores (`src/efsp/position-store.js`: `isStaffed`,
  `consolidatedAt`, `primaryPositionsOf`); `trackStore.get(id)` (`src/tracks.js`); `buildPointIndex`
  (`src/efsp/airspace/route-geometry.js`) for `isFix`; the airspace store's `jurisdictionAt` / `isInsideJurisdictionOf`;
  `daylight(lat, lon, ms)` (`src/flight/sun.js`); `instantPhase` (`src/efsp/airborne.js`); the transponder model
  (`src/surveillance/transponder.js`) for the code; `crossFacilityRoutes` (Task 7).
- Produces: `createLookups({ directory, positionStores, trackStore, pointIndex, airspaces, missionData, planTargetOf })
  → (world) => Lookups` (every member of the handoff's table plus `facilityOf`, `mayCreate`); `staffing.hatsOf(
  controllerId) → string[]` (Primary Positions plus the unstaffed Positions they cover, across Facilities, sorted);
  `staffing.staffed(pos)` (staffed or covered: today's `isPresent`); `trackView(track, { directory, missionData,
  pointIndex, airspaces }) → Track` (stage 1's shape plus the Task 1 and shared-shape members).

Sources (the handoff table): `releaseSwitch(end)` reads the world's place fact (`world.places[end].facts.releaseSwitch
.state`, null when there is no such place); `planTarget(flightId)` from `planTargetOf` (Task 11; null before it);
`departureField(flight)`: `surface.values.runwayEnd`'s field while on the ground, else the filed plan's departure
aerodrome when it is one of the directory's fields, else null; `daylight(field, now)` at the field's first runway
threshold. Track members: `altFt` from `alt` (metres MSL); `aglFt` against the nearest field elevation (`instantPhase`'s
footprint); `airborne` from `instantPhase`; `turning` when the course changed by more than 3° over the last 2 s
(`local`; the view keeps the previous course per track); `finalNm(end)` the along-course distance to the threshold
when within 30° of the end's heading and in front of it, else null; `fafNm(end)` from the directory; `passed(fix)`
from the point index (the fix behind the track's course and within 1 NM, `local`); `inClassA` at or above 18,000 ft
MSL (14 CFR 71.33); `inSurfaceArea` inside a jurisdiction area whose `airspaceClass` is a surface area; `onRunway()`
the end whose runway segment (the two thresholds) lies within 75 m and whose heading is within 30° of the course;
`highAltApproach` and `belowMissedAlt` null (no data yet: the machines treat null as not known). `inAirspace(flightId,
pos)` is `isInsideJurisdictionOf(pos, point)`. Every lookup of an unknown id answers null, `[]` or false.

- [ ] **Step 1: Write the failing tests:** `lookups` — every member over the Incirlik fixture directory (Task 3) and a
  fake position store (staffed AP, CD covered by GC), releaseSwitch from a world place, unknown ids; `track-view` —
  `finalNm` on and off the course, `onRunway` on the centreline and 100 m off, `turning` from two samples, `inClassA`
  at 17,900 / 18,000 ft, `aglFt` over the field.
- [ ] **Step 2: Run, verify they fail.** **Step 3: Implement.** **Step 4: Run, verify they pass.**
- [ ] **Step 5: Commit** — `feat(crc-sync): the real lookups over the facility directory and the picture`.

---

### Task 9: The flight store

**Files:**
- Create: `crc-sync/src/flight-runtime/store/flight-store.js` (the facade), `…/store/persist.js` (read/write
  `flight-world.json`, strict), `…/store/history-log.js` (append `flight-history.jsonl`), `…/store/ids.js`,
  `…/store/places.js` (places from the directory), `…/store/views.js` (per-Facility marks), `…/store/undo-pick.js`
  (S7), `…/store/release-revert.js` (H189, H190), `…/store/archive.js` (S6), `…/store/atomic-write.js` (tmp + rename;
  the one helper, `ensureDirFor` from `state-paths.js`)
- Test: `crc-sync/tests/flight-store.test.mjs`, `crc-sync/tests/flight-store-persist.test.mjs`,
  `crc-sync/tests/flight-store-reset.test.mjs`

**Interfaces:**
- Consumes: `apply`, `recheck`, `undo` (`engine/`), `writeRecord`/`readRecord` (`record-io.js`), `newPlace`,
  `relationRegistry` checks (`relation-kit.js`), `openRequest`'s checks (`requests.js`), `SyncLog`
  (`src/efsp/sync/sync-log.js`), `statePaths` (`src/state-paths.js`), a clock `{ now() }`, `lookupsFor(world)`
  (Task 8, or `fixtureLookups` in tests).
- Produces: `createFlightStore({ env, clock, wallClock, directory, lookupsFor, log }) → FlightStore` (shared shapes).
  Files: `state/flight-world.json` `{ v: 1, persistedWallAt, missionId, ids: { next }, records: [], relations: [],
  requests: [], items: [], views: { [facilityId]: { [flightId]: { order?, colour?, remarks?, dismissed? } } },
  outbox: [] }` (env override `CRCSYNC_FLIGHT_WORLD_PATH`), `state/flight-history.jsonl` (one item per line with
  `missionId` and `wallAt`; env override `CRCSYNC_FLIGHT_HISTORY_PATH`; the audit, DES §7), archive
  `state/flight-archive/<missionId>.json` (`CRCSYNC_FLIGHT_ARCHIVE_DIR`).

Rules: one `apply` path for every source: `ctx = { now: clock.now(), nextId: ids.next, lookups: lookupsFor(world),
world }`; ids drawn on a refused entry are not given back (the handoff's note). An ok result replaces the world,
appends the item to memory and to the history log, persists the world atomically (skip when unchanged), advances the
sync log and calls `onChange`. `undo` picks with S7 and refuses `NOT_UNDOABLE` when nothing is left. `bind` and `view`
write without an item (S5) and persist. Places: one place per field (`placeKind: 'field'`), runway
(`'runway'`, `values.ends`) and runway end (`'runwayEnd'`, facts `releaseSwitch`), runway facts `runwayStatus`, made
at start from the directory; a place on disk the directory no longer names stops start-up ("place <id> is not in any
facility file"); a directory place missing on disk is made initial; a PROHIBITED airspace place starts HOT (the
handoff; 14 CFR 73.83) once airspace places exist (stage 4: none yet; the rule goes into `places.js` now).
Release revert (H189): after every staffing change, every REQUIRED end whose `releaseOwner` is not staffed goes AUTO
through the place fact's world `revert` kind, not before `wallClock.now() >= startedWall + signOnGraceMs` (H190;
`sessionConfig.signOnGraceMs`). Strict read: every record through `readRecord`, every relation and request against its
module's shape, every item's keys and ref types; any error throws `FlightFileError(file, reason)`; nothing is written.
Mission reset (S6): archive `{ missionId, records, relations, requests, items }`, then clear and re-make the places
at initial, `missionId` set, persist, one sync epoch step.

- [ ] **Step 1: Write the failing tests:** `flight-store` — `apply persists and appends history`, `refused entry
  changes nothing but the id counter`, `undo picks the hat's last own item on the subject` (skips an undo item, an
  undone item, another hat's item, a world item), `bind and view write no item`, `release revert waits for the grace`
  (REQUIRED end, AP signs off inside the grace: no change; after it: AUTO in one world item), `onChange fires once per
  item`; `flight-store-persist` — `round trip` (write, new store, same world), `strict read names the file` (a newer
  fact `v`, an unknown request key, an unknown relation kind, bad JSON: each throws `FlightFileError` naming
  `flight-world.json`, the file untouched), `atomic write leaves no tmp`, `place not in any facility file stops
  start-up`; `flight-store-reset` — `mission reset` (archive file holds the old records, world empty but places,
  place facts initial, next id above every archived id, history log keeps the old lines).
- [ ] **Step 2: Run, verify they fail.** **Step 3: Implement.** **Step 4: Run, verify they pass.**
- [ ] **Step 5: Commit** — `feat(crc-sync): the flight store (persistence, history, places, undo pick, reset)`.

### Mid-way review (after Task 9)

The supervisor runs `tests/flight-*.test.mjs tests/facility-*.test.mjs tests/no-*.test.mjs` and the SOT suite, then
dispatches one reviewer over Tasks 1–9 against DES and this plan (memory `feedback_small_jobs_two_reviews`).

---

### Task 10: The world feed: bindings, track events, the 1 Hz recheck

**Files:**
- Create: `crc-sync/src/flight-runtime/world-feed/bindings.js`, `…/world-feed/track-events.js`,
  `…/world-feed/clock-events.js`, `…/world-feed/ticker.js`
- Test: `crc-sync/tests/flight-world-feed.test.mjs`

**Interfaces:**
- Consumes: `FlightStore` (Task 9), `buildTrackIndices(tracks, beaconOf)` (`src/efsp/correlation-match.js`),
  `trackView` (Task 8), the track store.
- Produces: `createWorldFeed({ store, trackStore, trackViewOf, log }) → { tick(), onTracks() }`; the ticker
  `{ name: 'flight-recheck', periodMs: 1000, tick }` for `buildTickers`.

Rules: **bindings** (S5): each ACTIVE flight with a beacon code binds to the one track squawking it (two tracks on one
code: no binding, logged once; `local`); a bound track gone for 12 s (today's stale window, `CORRELATION_TICK_MS`
family) unbinds; a hand binding (`flight-bind`, Task 12) is kept while its track lives, whatever the code. **Track
events** (world inputs through `store.apply`, each only when the fact is not already there): airborne
(`surface airborne`, 3-9-11 by the track, `instantPhase` AIRBORNE); landed (`surface landed { runwayEnd:
track.onRunway(), landingType: 'FULL_STOP' }` when on a runway below 40 kt ground speed, after CLEARED_TO_LAND or
AIRBORNE: the handoff's world-landed note; 5-1-9 b rows then fire); 7700 / 7500 (`emergency squawk`, 10-2-5 e); 7600
(`frequency lost`, 5-2-4, H222); contact lost (`radarId contactLost` when IDENTIFIED and the binding is lost, 5-3-7 b)
and regained on a new binding (`local`). **Clock events** each tick: void time passed on the ground (`clearance
voidPassed`, 4-3-4 f), then `store.recheck()` over every ACTIVE flight (triggers and voids, Q29). A refused world event
is logged once per flight and kind, never retried in a loop. **No party left** (DES §5.1: the record ends when no
Facility is a party and nothing is pending): an ACTIVE flight with no party Position (`partiesOf`, Task 5), no open
request and no relation, for 60 s (`local`, so a hand-off in flight never ends it), ends with reason `NO_PARTY` (a
landed and parked flight whose tower dismissed it, a flight that left every area).

- [ ] **Step 1: Write the failing tests** (a fake track store and the fixture lookups): `binds by code`, `two tracks
  one code: no binding`, `hand binding survives a code change`, `airborne event once`, `landed full stop on the
  runway`, `7700 makes DISTRESS`, `7600 makes frequency LOST`, `contact lost and regained`, `void passed on the
  ground`, `no party for 60 s ends the flight` (and 59 s does not), `a trigger moves control on tick` (AIRBORNE route: the accept came first, the track gets airborne, control
  moves in the tick's item).
- [ ] **Step 2: Run, verify they fail.** **Step 3: Implement.** **Step 4: Run, verify they pass.**
- [ ] **Step 5: Commit** — `feat(crc-sync): the world feed (bindings, track events, 1 Hz recheck)`.

---

### Task 11: Plan posting onto flight records and the SOT status outbox

**Files:**
- Create: `crc-sync/src/flight-runtime/plans/post.js`, `…/plans/adopt.js`, `…/plans/purge.js`,
  `…/plans/status-outbox.js`, `…/plans/filed-cache.js` (the last SOT answer by plan id)
- Test: `crc-sync/tests/flight-plans-post.test.mjs`, `crc-sync/tests/flight-plans-outbox.test.mjs`

**Interfaces:**
- Consumes: the pure posting modules kept from ADR 0175 (`src/efsp/plan-post/plan-routing.js`, `plan-post-rule.js`,
  `plan-time.js`, `plan-fields.js`, `plan-version.js`), `followCollection` (`src/sim/collection-follower.js`), the SOT
  client's `send(domain, item, body)`, the code allocator (`src/efsp/code-allocator.js`), `FlightStore`.
- Produces: `createPlanLink({ store, routing, sot, codes, clock, wallClock, log }) → { onPlans(answer), tick(),
  planTargetOf(flightId), filedOf(flightId) }`; `planTargetOf` backs `Lookups.planTarget` (Task 8); `filedOf` gives
  the record view's `filed` block (route, altitude, departure, destination, EOBT real and mission) for Task 12.

Rules: ADR 0175 behaviour kept on records. **Post:** a plan `postFor` accepts, at its own tower field, becomes a world
create (Task 2) with `planRef: 'dd1801/<id>'` (S4), callsign `aircraftId`, rules from `flightRules` (I → IFR; Y, Z post
as IFR, H193; V never posts), `holder`: the routing target Position (S3), a beacon minted by the code allocator (ADR
0175 §7). One flight per plan (ADR 0175 §3: a live flight with the callsign stops the post). **Amend:** while the plan
fact is FILED and the flight has no controller item, the filed cache changes and nothing else; after that, the view
carries `planNote: 'CHANGED'` until a controller entry on the flight acknowledges it (ADR 0175 §4, I2). **Gone from
the SOT** while FILED: the record ends `PLAN_GONE` when it has no controller item, else `planNote: 'CANCELLED'`.
**Purge:** FILED past the plan's time plus `planPurgeMin` (wall, AIM 5-1-13; ADR 0175 §6, I3) → `plan purge` (world).
**Adopt** (H193): a controller's create whose callsign has a filed I/Y/Z plan for one of the Facility's fields within
the post window sets `planRef` and files the plan in the same item (`adopt.js` gives the create its `planRef`; Z never).
**Re-route** (ADR 0175 §8): end `PLAN_GONE` and post at the new Facility in one decision while FILED and untouched.
**Outbox:** every item whose changes move a plan fact to ACTIVE, CLOSED, CANCELLED or PURGED on a flight with a
`planRef` enqueues `{ planId, status, at }` (lower-case status); the outbox sends in order, one at a time; status 0,
403, 5xx retry every 30 s; 400, 404, 409 are dropped with one log line (they cannot succeed); the outbox persists in
`flight-world.json` (Task 9's `outbox`); entries never wait for it. crc-sync's own status event re-reads the plans
(`followCollection`): `postFor` must not post a plan whose status is not `submitted`.

- [ ] **Step 1: Write the failing tests:** `posts a tower-field IFR plan as a HELD flight with planRef`, `V never
  posts`, `a live flight with the callsign stops the post`, `amend before any entry changes only filed`, `amend after
  an entry raises CHANGED`, `gone untouched ends PLAN_GONE`, `purge after planPurgeMin`, `adopt on create`, `re-route
  is end plus post`; outbox: `activate sends active`, `close sends closed`, `outbox survives restart` (persisted,
  sent after a new store starts), `outbox drops a refusal` (409: dropped, logged, the next one sent), `SOT down never
  blocks an entry` (send hangs: apply returns at once).
- [ ] **Step 2: Run, verify they fail.** **Step 3: Implement.** **Step 4: Run, verify they pass.**
- [ ] **Step 5: Commit** — `feat(crc-sync): plans post onto flight records; plan status goes back to the SOT`.

---

### Task 12: The wire

**Files:**
- Create: `crc-sync/src/flight-runtime/wire/messages.js` (inbound shape checks), `…/wire/handle.js` (one handler per
  message type), `…/wire/frames.js` (ack, snapshot, delta builders), `…/wire/session-view.js` (what one session is
  sent), `…/wire/index.js` (`createFlightWire`)
- Test: `crc-sync/tests/flight-wire.test.mjs`, `crc-sync/tests/flight-wire-sessions.test.mjs`

**Interfaces:**
- Consumes: `FlightStore`, `parseEntry` (`grammar/index.js`), `optionsFor`/`diffOptions` (Task 6), `visibleTo`,
  `sectionOf` (Task 5), `staffing.hatsOf` (Task 8), `createPlanLink().filedOf` (Task 11), the code allocator.
- Produces: `createFlightWire({ store, staffing, directory, planLink, codes, lookupsFor, clock }) → { handles(type),
  handle(session, msg) → { ack, frames }, snapshotFor(session), filterForSession(session, frame), heartbeat() }`.
  The hub (Task 14) dispatches through `handles(type)` like the radio relay and delivers `frames` with
  `WsHub#deliverEfsp`, the one delivery path (DES §8).

Messages (all `version: 1`). Client → server: `flight-entry { clientMutationId, hat, subjectId, text, fact?,
basedOnVersion? }` (parse; a given `fact` must be what the text routes to, else `BAD_ARGS "routes to <fact>"`;
`basedOnVersion` required except for a relation the entry creates and for an answer word); `flight-answer {
clientMutationId, hat, requestId, answer, args? }`; `flight-undo { clientMutationId, hat, subjectId }`; `flight-create
{ clientMutationId, hat, callsign, rules, aircraft? }`; `flight-end { clientMutationId, hat, subjectId }`;
`flight-bind { clientMutationId, hat, subjectId, trackId }` (writer: the control holder, else any party; `local`);
`flight-view { clientMutationId, hat, subjectId, order?, colour?, remarks?, dismissed? }` (the hat's Facility);
`flight-resync {}`. Every message names a `hat` the session holds (`staffing.hatsOf`), else `UNKNOWN_POSITION`.
Server → client: `flight-ack { clientMutationId, ok, refusal?: { code, detail?, by?, candidates? }, itemId? }`;
`flight-snapshot { flightSeq, flightEpoch, missionId, hats, records, relations, requests, places, views, sections,
options, items }` (only what the session's hats see; `records` carry `filed` and `planNote`; `items` the last 50 per
visible subject); `flight-delta { flightSeq, flightEpoch, records: { updated, removed }, relations, requests, places,
views, sections, options, items }` (`options` is `diffOptions` for this session; a subject that became visible comes
whole, one that went is in `removed`). One delta per store change, built per session by `filterForSession`; the 1 Hz
tick sends a delta only when a session's options or sections changed. The hub heartbeat carries `flightSeq` and
`flightEpoch`; a client behind by two beats sends `flight-resync`.

- [ ] **Step 1: Write the failing tests** (`flight-wire`: a store over the fixture lookups and two fake sessions):
  `entry applies and both sessions get one delta`, `second writer is stale, both get the delta` (Review Focus 2),
  `fact mismatch is BAD_ARGS`, `unknown hat`, `answer grants the release`, `undo`, `create and end`, `bind`, `view
  marks are per Facility`; `flight-wire-sessions`: `snapshot holds only what the hats see`, `request follows the
  cover` (Review Focus 3: AP signs off, GC covers AP, the open request's cue moves to GC's options, AP's session loses
  it), `tick sends nothing when nothing changed`, `snapshot after reset` (Review Focus 5: a new epoch and empty
  flights).
- [ ] **Step 2: Run, verify they fail.** **Step 3: Implement.** **Step 4: Run, verify they pass.**
- [ ] **Step 5: Commit** — `feat(crc-sync): the flight wire family`.

---

### Task 13: Surveillance and conflict-alert adapters

**Files:**
- Create: `crc-sync/src/flight-runtime/adapters/identity.js`, `…/adapters/track-control.js`
- Test: `crc-sync/tests/flight-runtime-adapters.test.mjs`

**Interfaces:**
- Consumes: `FlightStore`; today's injected shapes of `src/surveillance/identity.js` (the callsign source it reads
  from `correlationStore.trackIndex` and `flightDataStore`) and `src/conflict-alert.js` (`trackControlOf`,
  `activeMarsaFor`, `isCarrierFlight`, `formationMembers`).
- Produces: `identityFeed(store) → { callsignOfTrack(trackId), flightOfTrack(trackId) }` (the correlated flight's
  callsign, DES §5.1 identity rule kept: a bound flight's callsign wins); `trackControlOf(store)(trackId) →
  string[]` (the control holder of the bound flight; the receiving Position too while TRANSFER_AGREED; ADR 0147
  routing kept); the conflict alert's exemptions answer none until stage 4 (`activeMarsaFor: () => []`,
  `isCarrierFlight: () => false`).

- [ ] **Step 1: Write the failing tests:** `callsign of a bound track`, `unbound track has none`, `track control is
  the holder`, `and the receiver while agreed`.
- [ ] **Step 2: Run, verify they fail.** **Step 3: Implement.** **Step 4: Run, verify they pass.**
- [ ] **Step 5: Commit** — `feat(crc-sync): identity and conflict-alert routing from flight records`.

---

### Task 14: The switch-over in `createApp`

**Files:**
- Create: `crc-sync/src/flight-runtime/index.js` (`createFlightRuntime`: directory, store, lookups, world feed, plan
  link, wire, adapters), `crc-sync/tools/split-board.js` (one-shot), `crc-sync/src/flight-runtime/old-state-guard.js`
- Modify: `crc-sync/src/app.js`, `crc-sync/src/app/{tickers,monitors,radar-picture,sim-wiring,archive,http-routes,
  sot-collections,active-runway,late-binding}.js`, `crc-sync/src/ws-hub.js`, `crc-sync/src/efsp/index.js` (only what
  the kept stores still need: airspaces, the code allocator, position stores, frequencies; the rest unwired),
  `crc-sync/src/efsp/stores.js` (registry trimmed to the kept stores, persisted in `state/efsp-stores.json`)
- Replace: `crc-sync/config/efsp-facility-incirlik.json`, `…-center.json` with Task 3's fixtures; delete
  `…-carrier.json`, `…-tactical.json`; replace `crc-desktop/e2e/fixtures/facilities/efsp-facility-konya.json` with
  Task 3's Konya
- Test: `crc-sync/tests/flight-runtime-app.test.mjs`, `crc-sync/tests/split-board.test.mjs`

**Interfaces:**
- Consumes: every task above.
- Produces: `createApp({ env })` builds the new runtime and no longer requires any CUT module (the inventory in
  `docs/wip/state-model-s2/cut-list.md`, written in Step 1). `state/efsp-board.json` present at start →
  `old-state-guard` throws `"state/efsp-board.json is the old model's (ADR 0177): run tools/split-board.js, then
  delete it"`. `node tools/split-board.js <state dir>` (human-run) writes `efsp-stores.json` (airspaces and their
  edits, the code allocator cursor) and the release switches as `REQUIRED` runway-end place facts into a fresh
  `flight-world.json` (DES §11: the non-flight parts carry over), refuses when either target exists, and never
  deletes the old file.

- [ ] **Step 1: Write the cut list** `docs/wip/state-model-s2/cut-list.md`: every file under `crc-sync/src/efsp/`
  and `crc-sync/src/app/` as CUT, KEEP or REBUILT (with the task that rebuilt it), from the stage-2 inventory
  (supervisor's notes in the ledger) and the human's 1A list; commit it alone.
- [ ] **Step 2: Write the failing tests:** `flight-runtime-app` — `createApp starts on the new facility files` (temp
  state dir), `old board refused` (Review Focus 1), `an old-format facility copy in the state dir stops start-up`,
  `a flight-entry over a real WebSocket gets its ack and delta` (one client, `createApp` + `listen(0)`),
  `the ticker list has flight-recheck`; `split-board` — `splits releases and airspaces`, `refuses an existing target`.
- [ ] **Step 3: Run, verify they fail.**
- [ ] **Step 4: Implement:** wire `createFlightRuntime` into `createApp`; the hub dispatches `flight-*` through
  `flightWire.handles`, delivers through `deliverEfsp`, filters with `flightWire.filterForSession`, adds the flight
  seq to its heartbeat; `missionSession.onMissionReset` calls `store.resetForMission`; `sot-collections` feeds
  `planLink.onPlans`; `identity` and `conflict-alert` read the Task 13 adapters; remove every old wiring (Board,
  NLA monitor, handoff-control ticker, plan poster, release reconcile, monitors over Strips, runway-status store,
  carrier tick, ATO, metrics and traffic-count routes) from the composition root.
- [ ] **Step 5: Run, verify they pass**, plus `tests/no-*.test.mjs`, `tests/flight-*.test.mjs`,
  `tests/facility-*.test.mjs`. Old-model tests now fail; Task 15 deletes them.
- [ ] **Step 6: Commit** — `feat(crc-sync)!: crc-sync runs the state model; the old Board is no longer wired`.

---

### Task 15: Delete the old server model

**Files:**
- Delete: every CUT file of the cut list, every PORT file not rebuilt, `src/efsp/facility-*.js`, `topology*.js`,
  `src/efsp/refusal-codes.js` codes that only the old model used, the old wire families and frames; `tests/` files
  that test them (and their helpers); `tests/freeze/` goldens and harness parts over the old model (3A);
  `tools/soak/` (3A: the driver, host, shadow, ledger, report and selfcheck) and `tests/soak-*.test.mjs`; the
  `freeze`, `soak*`, `walk` scripts in `crc-sync/package.json` and `.github/workflows/crc-sync-soak.yml`
- Modify: `crc-sync/tools/wire-surface.js` (scan `src/flight-runtime/wire/**` and the `flight-*` types),
  `tests/fixtures/wire-surface.json` (`npm run wire:record`), `tests/no-position-ids.test.mjs`,
  `tests/no-require-time-config.test.mjs`, `tests/refusal-codes.test.mjs` (`REFUSAL_CODES` = the kept families' codes
  plus `Object.keys(REFUSALS)`), `tests/wire-protocol.test.mjs`
- Test: the whole crc-sync suite

- [ ] **Step 1: Delete** in folder-sized commits (`board/`, `authority/` but `roles.js`, NLA and handoff files,
  facility files, the rest), each commit leaving `node -e "require('./src/app.js')"` working.
- [ ] **Step 2: Update the guard tests and the wire scan**; `npm run wire:record` (the protocol stays 11: the pending,
  unshipped bump; `tests/wire-protocol.test.mjs` passes).
- [ ] **Step 3: Run the whole crc-sync suite** — `cd crc-sync && nice -n 19 npm test`; expected: PASS, no test
  requiring a deleted path (`grep -rn "src/efsp/board\|nla\|permission.js" tests` is empty).
- [ ] **Step 4: Commit** — `refactor(crc-sync)!: remove the old EFSP model (ADR 0177 stage 2)`.

---

### Task 16: Airspace without the fallback Facility; the carrier runtime off

**Files:**
- Modify: `crc-sync/config/efsp-airspaces.json` (no `fallbackFacility`, no `CVN-72-CCA`, a hand-drawn Center area
  owned by `CTR`: a polygon over the Syria theater outside the Incirlik areas, DES §6.5), `crc-sync/src/efsp/
  airspace-schema.js` (`fallbackFacility` now an unknown key, refused), `crc-sync/src/efsp/airspace-store.js`
  (`isInsideJurisdictionOf` / `jurisdictionAt` outside every area: nobody, Class G), delete
  `crc-sync/src/efsp/airspace/fallback-facility.js` and `authority/fallback-owners.js`; delete the carrier runtime
  (`carrier-store.js`, `carrier-tick.js`, `wire/families/carrier.js`, `carrier/ato-bind.js`) and keep the pure
  `carrier/` modules and their tests for the ship machine (H204)
- Test: `crc-sync/tests/airspace-no-fallback.test.mjs`; adjust the airspace tests that named the fallback

- [ ] **Step 1: Write the failing tests:** `outside every area nobody owns it`, `fallbackFacility is refused`, `the
  Center area owns a point east of RAPCON`.
- [ ] **Step 2: Run, verify they fail.** **Step 3: Implement.** **Step 4: Run** the airspace tests and
  `tests/flight-receivers.test.mjs`. **Step 5: Commit** — `refactor(crc-sync)!: airspace without a fallback
  Facility; carrier runtime off (H204)`.

---

### Task 17: Delete the old client EFSP strip UI

**Files:**
- Delete: under `crc-desktop/app/public/js/panels/efsp/` every module that renders, edits or rules over Strips, Bays,
  the Board, NLA, dot commands, the authority mirror, the Block Map, strip menus, carrier and tactical panels; the
  crc-desktop tests that read a deleted crc-sync file or test a deleted client module (the stage-2 inventory lists
  them: `bay-descriptor-parity`, `client-mirror-parity`, `client-rule-tables-parity`, `efsp-block-map-parity`,
  `efsp-nla-client`, … and the `tests/helpers/server-config.mjs`, `topology-fixture.mjs` users); the EFSP Playwright
  specs under `crc-desktop/e2e/` (strips, bays, handoffs, NLA, carrier, ATO, metrics)
- Keep: the airspace, frequency, radio, map, scope, terrain, ATIS panels and their tests; `panels/efsp/roles.js` only
  if a kept module imports it
- Modify: `crc-desktop/app/public/js/main.js` and every kept importer; `crc-desktop/tests/module-graph.test.mjs`
  stays at bound 0; `tests/no-window-globals.test.mjs`; `tests/no-position-ids` scope
- Write: `docs/wip/state-model-s2/client-cut.md` (what went, what stayed, why)

- [ ] **Step 1: Write the client cut list** and commit it alone.
- [ ] **Step 2: Delete** in folder-sized commits, each leaving `cd crc-desktop && nice -n 19 npm test` passing.
- [ ] **Step 3: Run** `cd crc-desktop && nice -n 19 npm test` and `cd crc-sync && nice -n 19 npm test` (the parity
  tests read each other's files; CLAUDE.md "a lane runs both unit suites"); expected PASS.
- [ ] **Step 4: Commit** — `refactor(crc-desktop)!: remove the old EFSP strip UI (stage 3 builds the new one)`.

---

### Task 18: Documents, rulings, handoff

**Files:**
- Modify: `docs/adr/0177-flight-strips-are-faa-facts-on-one-flight-record.md` (stage 2 as built: the layout of
  `src/flight-runtime/` and `src/facility/`, the wire family, the state files), `docs/adr/0169*` (amendment: per-op
  senders, crc-sync's `status`), `docs/wip/DES-STATE-MODEL.md` (status; §12 stages renumbered: 2 = model + cut, 3
  client, 4 alerts and add-ons, 5 release readiness, 6 piece 1b), `docs/parallel/decisions.md` (H232 on: S1–S12 and
  every ruling of the build), `infra/RUNBOOK.md` ("Adding or removing a Facility" rewritten for the new format; a new
  "State-model switch-over": stop, `tools/split-board.js`, delete `efsp-board.json`, start; the releases and plan
  posting sections pointed at the new files), root `CLAUDE.md` (crc-sync architecture paragraph, the soak and freeze
  notes, the strict `state/` list, `CRCSYNC_FLIGHT_*` variables), `crc-sync/.env.example`, `.env.example`
- Create: `docs/wip/STATE-MODEL-S3-HANDOFF.md` (stage 3, the client: the wire family's messages and frames as built,
  the field descriptions, what the server still lacks; H218 and H229 if still open)

- [ ] **Step 1: Write** every change above. **Step 2: Run** `cd crc-sync && nice -n 19 node --test
  tests/no-*.test.mjs` (docs only; no code change). **Step 3: Commit** — `docs: state model stage 2 (ADR 0177,
  0169 amendment, RUNBOOK, CLAUDE.md, stage-3 handoff)`.

### End review (after Task 18)

The supervisor runs every unit suite once (crc-sync, crc-desktop, sot, sot-client, sourcedcs-web, atobrief: the SOT
change touches the web), then dispatches the end review over the whole branch. Freeze, soak and Playwright are not run
(3A: they are rebuilt before the release).

---

## Deferred past stage 2 (from the stage-1 ledger; name them in the stage-3 handoff)

- Aircraft category for `FREQ_CHANGE_RESTRICTED` (4-7-4, 3-9-3 b 2): no category data yet.
- Speed at or above FL390 without pilot consent (5-7-1): no consent word yet.
- `track.highAltApproach`, `track.belowMissedAlt`: no approach data; the lookups answer null.
- Participation `leftArea` (H216) and SUA places: airspace places come with stage 4's SUA work.
- Clearance limit `A<ICAO>`: needs an airport lookup (reference data).
- Q12 a (converted entries skip `checkRunway`), the receiver's own `FC Y` while SENT, 3-9-6 same-runway separation.
- The SRS check-in cue (frequency `confirm` offered when SRS hears the aircraft, DES §5.2): stage 4 with the radio
  add-ons; the confirm entry works by hand.

## Order and lanes

At most four lanes at once, file-disjoint (memory `feedback_parallel_agent_budget`):

| Wave | Tasks | Notes |
|---|---|---|
| 1 | 1, 2, 3, 4 | 1 and 2 both add refusal codes: keep both sides when merging `refusal.js` |
| 2 | 5, 6, 7 | after 1 and 2; 7 also after 3 |
| 3 | 8, then 9 | 8 after 3 and 7; 9 after 2 and 8 |
| — | mid-way review | |
| 4 | 10, 11, 12, 13 | after 9; 12 after 5 and 6; 11 after 4 |
| 5 | 14, then 15, then 16 and 17 | one lane each for 14 and 15 (they touch the composition root); 16 and 17 in parallel |
| 6 | 18 | then the end review |
