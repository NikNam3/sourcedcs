# 0177: Flight strips are FAA facts on one flight record

**Status.** Accepted (2026-12-07; stage 1 built on `sm-s1`; the old model runs until stage 5). [FAA-DERIVED]:
JO 7110.65BB, AIM, P/CG, JO 7210.3, 14 CFR 73, JO 7400.2, read on faa.gov 2026-12-05/06; the rules that are ours are
marked `local` (DES §5.8). Design `docs/wip/DES-STATE-MODEL.md`, plan `docs/wip/STATE-MODEL-PLAN-S1.md`, the human's
rulings H193–H214 and the supervisor's rulings of the build H215–H229, and of its final review H230–H231 (`docs/parallel/decisions.md`, "State-model
rework").
**Supersedes** (DES §10): ADR 0100 (undo per action) by DES §7; ADR 0101 and ADR 0122 (control) by the `control`
fact and H199, their invariants kept; ADR 0146 (the VFR strip type) by `rules` + `vfrService`, the H174/H175 face and
handoff rules kept; ADR 0172 §4 (topology) by DES §6.4; ADR 0174 (the release) except its answer set, the per-end
switch, the moment the request opens, its SELF release (H230: a session holding the tower and the release owner asks
nobody, DES §11 self-coordination) and H189/H190, which stay; the state list of every strip-type
ADR (for example 0008, 0023, 0087); ARCH-D7 (hand copies under parity tests) by H197. ADR 0110 (hat offers) stays as
behaviour. Each takes effect at stage 5, when the old model is cut.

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

## Consequences

- Stage 2: the flight, relation and request stores (apply, persist, history), the real lookups behind the `Lookups`
  interface, the field descriptions and option diffs, the new frames, the facility file format of DES §6.4 and the
  rewritten shipped files, and crc-sync as the second sender of the plan status (H211).
- Stage 3: the client renders field descriptions: a generic strip, the command line, sections, the request chip.
- Stage 4: alerts and add-ons move onto facts (conformance, CA/MCI, airspace conflict, posting, release, PAR, SFA,
  stereo routes, time chains).
- Stage 5: the old model is cut; the wire protocol bumps once; the new crc-sync starts with an empty flight store, and
  old `state/efsp-board.json` stops start-up (H201). The ADRs above are superseded from then.
- Stage 6: piece 1b (pickups) on the new model, then v2.6.0.
- Carrier and tactical are off from the switch-over and come back as their own machines on the record (H204).
