# 0177: Flight strips are FAA facts on one flight record

**Status.** Accepted (2026-12-07; stage 1 built on `sm-s1`; **stage 2 built on `sm-s2` 2026-12-08: crc-sync runs
the new model and the old one is cut**, server and client, H232). [FAA-DERIVED]: JO 7110.65BB, AIM, P/CG, JO 7210.3,
14 CFR 71/73, JO 7400.2, read on faa.gov 2026-12-05/07; the rules that are ours are marked `local` (DES §5.8). Design
`docs/wip/DES-STATE-MODEL.md`, plans `docs/wip/STATE-MODEL-PLAN-S1.md` and `STATE-MODEL-PLAN-S2.md`, the human's rulings
H193–H214 and H232–H237, the supervisor's rulings of stage 1 H215–H231 and of stage 2 H238–H270
(`docs/parallel/decisions.md`, "State-model rework" and "State-model rework, stage 2"). Stage 3 is
ADR 0178; airspace (`suaStatus`, participation, `IN`, Class B and C service) is amended by ADR 0183; stage 4 starts from `docs/wip/STATE-MODEL-S4-HANDOFF.md`.
**Supersedes** (DES §10): ADR 0100 (undo per action) by DES §7; ADR 0101 and ADR 0122 (control) by the `control`
fact and H199, their invariants kept; ADR 0146 (the VFR strip type) by `rules` + `vfrService`, the H174/H175 face and
handoff rules kept; ADR 0172 §4 (topology) by DES §6.4 and H238/H239, and ADR 0172 §5 and the fallback part of ADR 0125
(everything outside the areas is the fallback Facility's) by H266 (outside every jurisdiction area is Class G); ADR 0174
(the release) except its answer set, the per-end
switch, the moment the request opens, its SELF release (H230, H250: a session holding the tower and the release owner
asks nobody, DES §11 self-coordination) and H189/H190, which stay; ADR 0175 (plan posting) keeps its behaviour, now on
flight records (H263: its Strip-held `planRef` object becomes the plan link table); the state list of every strip-type
ADR (for example 0008, 0023, 0087); ARCH-D7 (hand copies under parity tests) by H197. ADR 0110 stays for its consolidation lists (an unstaffed
Position's hat is the first staffed Position's on its list, `staffing.hatsOf`); its `hatOffers` frame was cut with the old
combination module. Each took effect at stage 2, when the old model was cut (H232).

## Context

A Strip's `state` did four jobs: the flight's phase, who may act, where the strip is shown and which procedure is
next. Every new feature had to bend all four at once, and piece 1b (pickups) stopped on it (H194). The FAA tracks
none of this as one state. It tracks a set of separate facts about a flight: its rules, its clearance, its altitude,
whose frequency it is on, who holds control.

## Decision

1. **One record per flight** (H201). It holds identity, optional world bindings (track, DCS unit, SRS voice unit,
   group; H211), `planRef`, `life` (ACTIVE, or ENDED with a reason) and its facts. Each Facility's strip is a view of
   the record. A **place** (field, runway, runway end, ship, airspace) is a record too and carries facts (H212).
2. **Facts are small pure machines** (DES §5.2). There are 13 flight facts: `rules`, `plan`, `clearance`, `vertical`,
   `lateral`, `speed`, `surface`, `pattern`, `radarId`, `frequency`, `control`, `vfrService`, `emergency`. There are
   3 place facts: `runwayStatus`, `releaseSwitch` (per runway end), `suaStatus`. `separation` is computed from the
   others and is not stored: it says the regime and the responsible Position (H209, H212). Every transition
   `(fact, args, ctx) → fact | refusal` cites its paragraph. Every fact has its own version, and a stale entry is
   refused (`STALE_FACT`).
3. **Rules that cross facts live in one place**, the effects table (DES §5.3; 26 rows). An entry and all its effects
   are one history item, and they are undone as one (H211).
4. **Everything another party proposes is a request** to one Position (DES §5.4, H195): a handoff offer, a release,
   a point-out, airspace participation, a runway crossing. The answers are grant, grant with restrictions, stand by
   (not an answer) and unable (2-1-18). There is one control offer on a flight at a time (H227). `FC X` along a
   route is only the offer, and the frequency changes at X's accept (H214).
5. **Relations** (point-out, MARSA, formation, visual separation, follow, airspace participation) are small machines
   with N parties and a clean end (H203, H212). A relation whose request closes without a grant ends (H216).
6. **Authority is one pure function**, `may(input, subject, world, ctx)` (DES §5.6). It holds no list of its own: each fact
   and relation declares its writer rule. A grammar never refuses on authority (H221).
7. **The server decides, the client displays** (H197). The grammar is data the field descriptions carry (DES §5.7):
   built in stage 1 as tokens, sent to the client in stage 2.
8. **Strict handovers** (H205): every transfer is an offer the receiver accepts. Control moves when the accept and
   the route's trigger both hold.
9. **Persistence and tests** (H211): each fact persists its own versioned shape. A missing fact starts initial;
   unknown data stops start-up. Tests are tables that quote the FAA paragraph, and walks across facts and flights use
   one scenario format (ten FAA walks in stage 1).

## Module layout (as built, stage 1)

All pure: no I/O, no clock, no `require` outside `src/flight/` except `src/efsp/authority/roles.js` (a guard test).

```
crc-sync/src/flight/
  record.js                Flight and Place records, newFlight / newPlace, life
  record-shape.js          the keys a record may carry; the default fact registries
  record-io.js             a record to and from a JSON-ready object; per-fact persist versions
  fact-kit.js              defineFact, the one way a fact machine is made; factRegistry
  relation-kit.js          defineRelation, createRelation, stepRelation; relationRegistry
  refusal.js               the closed list of refusal codes; refuse()
  read-subject.js          reads of the subject flight, its facts and its track from ctx
  requests.js              the request machine: open, answer (grant, restrictions, stand by, unable, withdraw), void, oldestFor
  authority.js             may(): asks the module's writer rule and evaluates it
  writer-rules.js          one evaluator per writer rule (controlHolder, runwayOwner, releaseOwner, party, …)
  writer-control.js        the control side of the writer rules (holder, TRANSFER_AGREED, receiver approval)
  control-triggers.js      triggerMet(): CHECK_IN, IN_AIRSPACE, AIRBORNE, at fix/altitude/time, on final n NM
  route-pick.js            which transfer route an offer takes; several → CHOOSE, never a first match
  sun.js                   sunrise and sunset from position and date (the LUAW day/night rules)
  facts/
    index.js               the flight and place fact registry
    rules.js               VFR · SVFR · IFR
    plan.js                NONE · FILED · ACTIVE · AWAITING_CANCEL · CLOSED · CANCELLED · PURGED
    clearance.js           NONE · CLEARED · HOLD_FOR_RELEASE · RELEASED · VOID_PASSED
    clearance-args.js      the clearance's argument checks (route, limit, release, void)
    vertical.js            ASSIGNED · BLOCK · CRUISE · CLIMB/DESCEND VIA · VFR-ON-TOP · VFR CLIMB · PD
    speed.js               NONE · ASSIGNED
    lateral.js             ROUTE · DIRECT · VECTORED · HOLDING · IN AREA · APPROACH CLEARED · MISSED · CLIMB OUT
    lateral-route.js       the ROUTE block: trim on DCT, airways
    lateral-args.js        hold and approach argument checks
    surface.js             PARKED · TAXIING · HOLDING SHORT · LUAW · CLEARED FOR TAKEOFF · AIRBORNE · CTL · LANDED
    surface-values.js      the surface values and their stored shape
    pattern.js             INBOUND · IN PATTERN · GO AROUND · CLOSED TRAFFIC · DEPARTING
    radar-id.js            NONE · IDENTIFIED · CONTACT LOST · TERMINATED
    frequency.js           NONE · SENT · ON FREQUENCY · LOST
    control.js             NONE · HELD · TRANSFER AGREED
    vfr-service.js         NONE · FLIGHT FOLLOWING · CLASS C · CLASS B · TOWER
    emergency.js           NORMAL · MINIMUM FUEL · URGENCY · DISTRESS
    separation.js          computed: regime and responsible Position (not a machine)
    values-check.js        shared shape checks for persist.check
    place/runway-status.js   OPEN · CLOSED · SUSPENDED (works, inspection), per runway
    place/release-switch.js  AUTO · REQUIRED per runway end
    place/sua-status.js      COLD · PEND · HOT and to whom released
  relations/
    index.js               the relation registry
    parties.js             party builders and shared checks
    point-out.js           PROPOSED → APPROVED → ENDED
    marsa.js               RECORDED → TERMINATED
    formation.js           JOINED → SPLIT
    visual-sep.js          APPLIED → ENDED
    follow.js              ISSUED → ENDED
    airspace-participation.js  REQUESTED → AUTHORISED → ENDED
  effects/
    index.js               effectsOf(change, world, ctx): the fan-out table
    kit.js                 the pieces a row is made of
    rows-clearance.js      rules and plan an IFR clearance makes; the release in the runway queue
    rows-handoff.js        offers, accepts, frequency at the grant, radar handover
    rows-path.js           a heading off a SID; speeds a clearance cancels
    rows-service.js        IFR cancelled, service terminated, awaiting cancel, lost contact
    rows-surface.js        after touchdown; go-around and missed approach
    rows-relations.js      what relations end or start
    runway-checks.js       checkRunway: the LUAW and landing rules over other flights
    split-record.js        the record a formation split makes
  engine/
    world.js               the immutable world: records, relations, requests
    apply.js               apply(world, input, ctx): the one composition of all the above
    answer.js              step 1: an entry that answers an open request
    step.js                steps 3 and 5: find the target, run one transition
    derive.js              step 6: apply what effectsOf derives, in the same item
    settle.js              steps 7 and 8: triggers move control; moved facts void requests
    ungranted.js           a relation whose request closed without a grant ends
    undo.js                undo one item with all its effects, or refuse
  grammar/
    index.js               parseEntry: route the first word to the one module that claims it
    words.js               shared parse helpers
    time.js                hhmm and @-words on mission time
    runway-token.js        a runway token to `<field>/<end>`, no default field
    handoff-words.js       the words after FC / MON / HO
    answers.js             UN, SB
    rules.js · clearance.js · vertical.js · speed.js · lateral.js · surface.js · pattern.js · radar-id.js ·
    frequency.js · control.js · vfr-service.js · emergency.js   one fact's tokens each
    relations.js           the relations' tokens
  scenario/
    run.js                 runScenario: one walk, the format unit tests, freeze and soak share
    setup.js               the world and fake track of a scenario
    expect.js              match a step's expectations against the world
    clock.js               scenario times to mission time
```

Tests: `crc-sync/tests/flight-*.test.mjs` (228 tests) and `tests/flight-scenarios/*.json` (ten FAA walks).

## Stage 2 as built (`sm-s2`, 2026-12-08)

Stage 2 put a store, persistence, the real lookups, the field descriptions, the new facility files and a new `/feed`
wire family around stage 1's machines, made crc-sync the second sender of the SOT's plan status (ADR 0169, amendment
2026-12-08), and removed the old EFSP model from crc-sync (about 137,000 lines, the soak and freeze harnesses
included, H236) and the old strip UI from crc-desktop (about 56,000 lines, H235). What the human cut by 1A (H234)
comes back on facts in stage 4. `src/flight/**` stays pure (`tests/flight-purity.test.mjs`); I/O lives only in
`src/flight-runtime/**`, `src/facility/files.js` and `src/facility/load.js`.

### Added to `src/flight/` (pure)

```
engine/create.js · end.js · callsigns.js   make and end a record (Q10–Q15, Q42); who holds a callsign
visibility.js            partiesOf, seesFlight per Position, facilitiesSeeing (DES §5.1, §6.1, H258)
sections.js              sectionOf: outbound · inbound · transit, group, sortKey, dimmed (H198, H258)
options.js · options-shape.js · options-reason.js · options-diff.js   field descriptions per subject and hat, their diffs (DES §5.7)
receivers.js             receivers between Facilities along the track course (S2, H239)
world-reads.js           codeHeldBy, releaseSwitchOf, departureFieldOf, destinationFieldOf over the draft world (H261)
facts/surface-field.js   groundFieldOf and the one field rule of a surface entry (S11, H248)
grammar/release-switch.js · runway-status.js   RQD/AUTO, OPEN/CLSD/WORKS/INSP on a place id (H253)
```

### `src/facility/` (the facility files, H238)

```
files.js        where the files are: every efsp-facility-<name>.json in config/ and CRCSYNC_EFSP_FACILITY_DIR (default state/)
load.js         read them at start-up: an unreadable, invalid or old-format file stops it, naming the file
schema.js       one file: the keys and their checks; an old-format key is "old facility format (ADR 0177): rewrite the file"
schema-fields.js · schema-transfers.js · schema-kept.js   fields and runway ends; transfers and the outbound/inbound halves; the kept keys
checks.js       across files: unique ids, fields, frequency owners, the "*" plan catch-all, one posting target per field
directory.js    every question asked of the files (roleOf, facilityOf, fieldsOf, transfersFrom, outboundOf, inboundOf, kept, …)
```

A file: `facility`, `displayOrder`, `positions`, `positionRoles`, `sections`, `create`, `fields`, `transfers`,
`outbound`, `inbound`, `consolidation`, `positionClasses`, `positionLetters`, `positionRadars`; optional
`airportSurfacePositions`, `frequencyOwners`, `positionServices`, `singleFrequencyApproach`, `modeCIntruder`,
`planFields`, `planPostLeadMin`, `planPurgeMin`. Shipped: `config/efsp-facility-incirlik.json` (LTAG) and
`…-center.json`; Konya (two fields, LTAZ coordinates invented, H267) is a test and e2e fixture only. The carrier and
tactical files are deleted (H204).

### `src/flight-runtime/` (impure)

```
index.js                 createFlightRuntime: directory, store, lookups, world feed, plan link, wire, adapters, tickers
old-state-guard.js       state/efsp-board.json present → start-up stops ("run tools/split-board.js, then delete it")
lookups.js · track-view.js · track-geometry.js · nav.js · staffing.js   the real Lookups, the Track the machines read, hats
store/flight-store.js    the one holder of the world: apply, undo, recheck, bind, view, resetForMission, onChange, outbox, planLinks
store/store-setup.js · bind-change.js · item-index.js   paths and deps; a bind's next bindings; the kept items by subject (items(subjectId))
store/reset.js           the mission reset: every ACTIVE flight ends MISSION_RESET (id order), persist, archive, keep the
                         plan links of unsent outbox entries (end review R3a C1, H271)
store/status-moves.js    the plan status moves an item raises, put in the outbox in the same world write (R3a M2)
store/persist.js · persist-shapes.js · atomic-write.js   flight-world.json, strict read, atomic write
store/history-log.js · ended-log.js · jsonl.js   the audit; flight-ended.jsonl; their shared append and torn-last-line rule
store/retire.js · retirement.js   ENDED records leave the world once their end cannot be undone (R3a I4, below)
store/archive.js · retention.js · undo-pick.js · ids.js   the session archive (world + ended log), kept items, S7, the one counter
store/places.js · views.js · tables.js · codes.js · release-revert.js   places from the directory, view marks, plan tables, code reconcile, H189/H190
world-feed/ticker.js · bindings.js · track-events.js · clock-events.js · world-send.js   the 1 Hz world feed (flight-recheck);
                         bindings.js counts no silence while the track source refills: from a track-store clear (gRPC
                         connect, mission load) or the start until 12 s after the first pass with any track (R3a I3)
plans/plan-link.js · post.js · adopt.js · linked.js · notes.js · purge.js · routing.js · filed-cache.js · plan-ref.js · status-outbox.js
                         filed DD1801 plans onto records (ADR 0175) and the plan status back to the SOT (H263)
wire/index.js · messages.js · handle.js · frames.js · session-view.js · view-diff.js · item-scope.js · replay.js
                         the flight wire family (below)
wire/refusal-scope.js    a refusal never names a flight the session does not see (heldBy, by, candidates; a
                         CODE_IN_USE detail by callsign, only when seen) (R3b M2)
adapters/identity.js · track-control.js   surveillance identity and the conflict alert over the records (H265)
```

Kept under `src/efsp/` (P3): the airspace registry, the code allocator, the position stores and sign-on
(`position-stores.js`, `positions-wire.js`, the `efsp-positions` frame), the station frequencies, the booking
calendar, the conflict-alert suppress, `kept-facility.js` (the old getters over the new files), `kept-wire.js`
(airspace and frequency families, resync, snapshot with `facilityTopology` from the new directory), `wire/kept-frames.js`,
`wire/refusal-audit.js` and `refusal-codes.js` (`KEPT_CODES` plus every code of `src/flight/refusal.js`). The cut list is
`docs/wip/state-model-s2/cut-list.md`, the client's `docs/wip/state-model-s2/client-cut.md`.

### The wire family (`version: 1`, protocol 11)

- **Client → server:** `flight-entry { clientMutationId, hat, subjectId, text, basedOn }` (a line of one action or several,
  H290, ADR 0178 §10; `basedOn` is `{ facts: { name: version }, relations: { id: version } }` as the controller read them; a trailing `CW <POS>…` attests; `subjectId` may be a place), `flight-answer { …, requestId, answer,
  args? }`, `flight-undo { …, subjectId }`, `flight-create { …, callsign, rules, airborne, aircraft? }`, `flight-end { …,
  subjectId }`, `flight-bind { …, subjectId, trackId|null }`, `flight-view { …, subjectId, order?, colour?, remarks?,
  dismissed? }`, `flight-resync {}`. Every message but resync names a `hat` the session holds, else UNKNOWN_POSITION.
- **Server → client:** `flight-ack { clientMutationId, ok, refusal?: { code, detail?, by?, candidates?, heldBy?, entries?, action? },
  itemId? }`, sent before the change's delta; `flight-snapshot { flightSeq, flightEpoch, missionId, hats, records,
  relations, requests, places, views, sections, options, items }`; `flight-delta { flightSeq, flightEpoch, records,
  relations, requests, places, views, sections, options, items }` (records/relations/requests/places as `{ updated,
  removed }`, the rest as changed maps, `options` as `diffOptions`). The heartbeat carries `flightSeq` and `flightEpoch`.
  One delivery path (`WsHub#deliverEfsp`); a session sees only its hats' party flights, their places, relations,
  requests and items (H264). `flight-view` needs a hat of the session that sees the flight. One guard runs every
  message: a throw is logged and answered `INTERNAL_ERROR` (R3b M3).
- **End reasons:** a world end may be `MISSION_RESET`: a mission reset ends every ACTIVE flight before it archives, and
  its plan closes as at every other end (R3a C1, H271).

### State files (`state/`, strict, ADR 0095)

| File | Holds |
|---|---|
| `flight-world.json` | records, relations, requests, places, views, the last 50 items per ACTIVE subject, `undoFloors`, the id counter, the status outbox and the plan links (`CRCSYNC_FLIGHT_WORLD_PATH`) |
| `flight-history.jsonl` | the current session's audit, one item per line (`CRCSYNC_FLIGHT_HISTORY_PATH`) |
| `flight-ended.jsonl` | beside the world file: the session's ENDED records that left the world, one `{ record, relations, requests, missionId, wallAt }` per line, appended before the world write; a torn last line is skipped. A record leaves once its ending item leaves the kept items or 15 wall minutes after its end (memory only: a restart starts the 15 minutes again), never while a relation in force names it or a request is open on it; its end is then NOT_UNDOABLE (R3a I4) |
| `flight-archive/` | per ended session `<name>.json` (world and ended log merged), `flight-history-<name>.jsonl` and `flight-ended-<name>.jsonl` (`CRCSYNC_FLIGHT_ARCHIVE_DIR`); `efsp-mutations-pre-0177/`, the old audit log as split-board copied it |
| `efsp-stores.json` | the airspace registry and the beacon code allocator (`CRCSYNC_EFSP_STORES_PATH`); an area whose controlling or using Facility no facility file names stops start-up (R3b M1) |
| `efsp-board.json` | the old Board: its presence stops start-up; `tools/split-board.js <state dir>` writes `efsp-stores.json` and a fresh `flight-world.json` from it (ON_REQ ends as REQUIRED, runway statuses on the runway places, areas of unknown Facilities dropped and listed) and copies the old audit log to `flight-archive/efsp-mutations-pre-0177/`; it never deletes the Board (R3b I1, M1, M4) |

Tests: `crc-sync/tests/flight-*.test.mjs`, `facility-*.test.mjs`, `split-board.test.mjs`; the whole crc-sync suite had
1686 tests and crc-desktop's 863 at `e5271c7c` (crc-desktop 869 after the end fix, H271–H278). Freeze, soak and Playwright are rebuilt in stage 5 (H236).

## Consequences

- Stage 1 (`sm-s1`) built the machines; stage 2 (`sm-s2`) the store, the lookups, the descriptions, the files, the
  wire, the plan status, and the cut (above). The new crc-sync starts with an empty flight store (H201).
- Stage 3: the client renders field descriptions: a generic strip, the command line, sections, the request chip
  (`docs/wip/STATE-MODEL-S3-HANDOFF.md`).
- Stage 4: alerts and add-ons on facts (conformance, the airspace-entry alert, CA/MCI exemptions, SFA, PAR, metrics,
  traffic counts, alert scramble, time chains, the runway-status extras, stereo routes, SUA places).
- Stage 5: release readiness: the soak and the freeze goldens rebuilt on the new wire (the freeze from the scenario
  format), Playwright, every suite; the prod `state/` checks of the handoff.
- Stage 6: piece 1b (pickups) on the new model, then v2.6.0 (one client release for protocol 11).
- Carrier and tactical are off since the switch-over and come back as their own machines on the record (H204).
