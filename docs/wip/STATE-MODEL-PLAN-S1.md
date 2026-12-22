# State model, stage 1: the pure machines — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build crc-sync's new `src/flight/` core: every fact of a flight and of a place as a small pure state
machine, the fan-out table, requests, relations, authority, the typed-entry grammar and one pure `apply`, with tests
that quote the FAA paragraph of every transition. Nothing is wired to the running server.

**Architecture:** Each fact is one module that declares its states, its transitions `(fact, args, ctx) → next |
refusal`, the writer of each transition and its stored shape. `effects/` holds every rule that crosses facts or
flights. `engine/apply.js` is the one place that composes them: authority, version check, cross-flight checks,
transition, effects, control triggers and voided requests, returning a new world and one history item. Stage 2 puts
a store, persistence, the wire and the facility files around it.

**Tech Stack:** Node ≥ 22 CommonJS in `crc-sync/src` (`'use strict'`, `module.exports`), ES-module tests
(`tests/*.test.mjs`, `node:test`, `node:assert/strict`, `createRequire`), no new dependency.

**Spec:** `docs/wip/DES-STATE-MODEL.md` (approved 2026-12-06, rulings H193–H213 in `docs/parallel/decisions.md`).
Read it whole before your task; this plan argues from it and cites its sections as "DES §x".

**Branch:** worktree `../sourcedcs-sm1`, branch `sm-s1`, from `v26-p1` at the commit that adds this plan. Commit per
task; never push, never merge (the human does).

## Global Constraints

- Everything new lives in `crc-sync/src/flight/` and `crc-sync/tests/flight-*.test.mjs` (+ `tests/helpers/flight-*.mjs`,
  `tests/flight-scenarios/*.json`). No file outside them changes except `src/efsp/authority/roles.js` (Task 13) and the
  ADR (Task 17).
- **Pure:** no `require` of `fs`, `path`, `net`, `http`, `https`, `child_process`, `worker_threads` or anything outside
  `src/flight/**` and `src/efsp/authority/roles.js`; no `Date`, `Math.random`, `setTimeout`, `setInterval`, `process`.
  Time is `ctx.now` (mission milliseconds, ADR 0079); ids come from `ctx.nextId(prefix)`. The guard of Task 1 fails
  otherwise.
- **No literal Position id, role string, Facility id or Bay id** in `src/**` (`tests/no-position-ids.test.mjs`); a rule
  names `ROLES.X`. Tests may use the fixture's ids (`'GC'`, `'LC'`, …).
- **No defaults** for a Facility, a Position, a field or a runway (ADR 0172 §6): a missing lookup answer is a refusal
  or "nobody", never a guess. **No first match** where a controller should pick (DES §2 anti-goals): two candidates →
  the refusal `CHOOSE` with the candidates.
- **Every transition row in a test table carries its citation** (7110.65 paragraph, AIM, P/CG, 7210.3, 14 CFR, 7610.14,
  a ruling `H<n>`, or `local` for DES §5.8 rules). A row without one fails the table helper.
- One job per file, split before ~300 lines (memory `feedback_no_god_files`).
- `facts/index.js`, `relations/index.js` and `grammar/index.js` are registries: each task adds only its own lines, so
  parallel lanes merge by keeping both sides.
- Immutable data: a transition returns a new `{ state, values }`; nothing mutates its input (`Object.freeze` in tests
  catches it: the table helper freezes inputs deeply).
- State and kind names: states are `UPPER_SNAKE` (`LINE_UP_AND_WAIT` is spelled `LUAW`), kinds are `camelCase` verbs.
- Test runs: `cd crc-sync && nice -n 19 node --import ./tests/helpers/isolate-state.mjs --test tests/flight-<x>.test.mjs`
  (memory `feedback_keep_cpu_low`). The whole stage: `… --test tests/flight-*.test.mjs tests/no-position-ids.test.mjs`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

**Not in stage 1** (DES §12): the store and persistence I/O, history storage, the wire and option diffs
(`options.js`), sections (`sections.js`), receivers between Facilities (`receivers.js`), the facility file format,
alerts, the 1 Hz clock, the client. Stage 1 reads all of that through the `Lookups` interface (Task 1), faked in tests.

## Review Focus

1. **A controller entry based on a version an effect bumped** (e.g. LC typed against `surface` v3 while a landing
   effect made it v4): refused `STALE_FACT`, never applied over the effect. Test: Task 14 `stale after an effect`.
2. **A world event for an ENDED flight** (a late track update after the record ended): refused `SUBJECT_ENDED`, world
   unchanged, no history item. Test: Task 14 `event on an ended flight`.
3. **Typed input with lower case, doubled spaces or an unknown Position** (`fc  lc`, `FC XYZ`): parsed
   case-insensitively and whitespace-tolerant; an unknown Position is `UNKNOWN_POSITION`, never a guessed one. Test:
   Task 15 `normalises case and space` and `unknown position`.
4. **A request answered twice, or answered after it went VOID**: `REQUEST_CLOSED`, nothing applied. Test: Task 9
   `answer after close`.
5. **Undo whose effects reached a second flight that someone changed since** (formation join, then the member's split
   by another controller): `UNDO_SUPERSEDED`, and nothing is restored, not even the untouched part. Test: Task 14
   `undo is all or nothing`.

---

## Shared shapes (Task 1 defines them; every later task uses them as written here)

```js
// A fact on a record
Fact      = { state: string, values: object, version: number }          // version starts at 0
// What a transition returns
Next      = { state: string, values: object }
Refusal   = { refusal: string, detail?: string, by?: string, candidates?: string[] }
// A record
Flight    = { kind: 'flight', id, callsign, aircraft: { type, wake, equipment, military: boolean },
              beacon: string|null, bindings: { track?, unit?, voiceUnit?, group? }, planRef: string|null,
              life: { state: 'ACTIVE'|'ENDED', reason?: string, lead?: string }, facts: { [name]: Fact } }
Place     = { kind: 'place', id, placeKind: 'field'|'runwayEnd'|'ship'|'airspace', binding: object|null,
              position: object|null, values: object, facts: { [name]: Fact } }
Relation  = { id, kind, state, parties: [{ role: string, flightId?: string, positionId?: string, order?: number }],
              values: object, version: number }
Request   = { id, subjectId, fact, transition: { kind, args }, from: string /* positionId | 'pilot' | 'system' */,
              to: string /* positionId */, restrictions: string|null, state: 'OPEN'|'STANDING_BY'|'GRANTED'|
              'GRANTED_WITH_RESTRICTIONS'|'REFUSED'|'WITHDRAWN'|'VOID', basedOnVersion: number }
World     = { flights: { [id]: Flight }, places: { [id]: Place }, relations: { [id]: Relation },
              requests: { [id]: Request } }
// One input to apply()
Input     = { source: 'controller'|'world'|'pilot'|'effect'|'grant', hat?: string, sessionHats?: string[],
              subjectId: string, fact: string, kind: string, args: object, basedOnVersion?: number,
              attest?: string /* "coordinated with" Position */ }
           | { source: 'controller', hat, sessionHats, answer: 'grant'|'grantWithRestrictions'|'standBy'|'unable'
               |'withdraw', requestId, args? }
           | { source: 'controller'|'world', hat?, sessionHats?, relation: string /* kind */, relationId?: string,
               kind: string, args: object, basedOnVersion?: number }
// One history item (DES §7: undo restores `from` of every change)
Change    = { ref: { type: 'fact', subjectId, fact } | { type: 'life', subjectId } | { type: 'relation', id }
                 | { type: 'request', id } | { type: 'record', subjectId /* created */ },
              from: object|null, to: object|null }                    // whole Fact/Relation/Request/life snapshots
Item      = { id, at: number, source, hat: string|null, cause: { fact?, relation?, kind?, answer?, undo? },
              changes: Change[] }
// ctx, handed to every transition, writer rule, effect and check
Ctx       = { now: number, nextId: (prefix: string) => string, lookups: Lookups, world: World }
Lookups   = {
  isPosition(id): boolean,           roleOf(positionId): string|null,      staffed(positionId): boolean,
  routes(fromPositionId): Route[],   // DES §6.4 transfers, plus { from, outside: '<agency>', controlAt, when? }
  isFix(name): boolean,              fieldOf(runwayEnd): string|null,      towered(fieldId): boolean,
  fieldsOf(positionId): string[],    // the fields a Position works (runway tokens are resolved with it)
  runwayOwner(fieldId): string|null, movementAreaOwner(fieldId): string|null,
  releaseOwner(runwayEnd): string|null,  planTarget(flightId): string|null,  // posting target Position
  releaseSwitch(runwayEnd): 'AUTO'|'REQUIRED'|null,
  luawRules(runwayEnd): { nightIntersections: string[], notVisible: string[] },
  daylight(fieldId, now): 'DAY'|'NIGHT',
  track(flightId): null | { airborne: boolean, altFt: number, aglFt: number, turning: boolean,
                            finalNm(runwayEnd): number|null, passed(fix): boolean, inClassA: boolean,
                            inSurfaceArea: boolean, highAltApproach: boolean, belowMissedAlt: boolean },
  inAirspace(flightId, positionId): boolean,
}
Route     = { from, to?: string, outside?: string, flow: 'outbound'|'inbound'|'transit', controlAt?: Trigger,
              frequency?: 'contact'|'monitor'|'stays', release?: true, when?: string, separation?: 'receiver' }
Trigger   = 'CHECK_IN'|'IN_AIRSPACE'|'AIRBORNE'|'RELEASE_GRANTED'|{ atFix }|{ atAltFt }|{ atTime }|{ onFinalNm }
// Who may write a transition (DES §5.6, H212): a rule or a list of rules (any of)
WriterRule = { by: 'controlHolder' } | { by: 'movementAreaOwner' } | { by: 'runwayOwner' }
           | { by: 'clearanceIssuer' } | { by: 'releaseOwner' } | { by: 'usingAgency' }
           | { by: 'frequencyAddressee' } | { by: 'role', role } | { by: 'anyPosition' } | { by: 'world' }
```

A **fact module** (built with `defineFact`, Task 1) exports:

```js
{ name, states: string[], initial: (args?) => Next,
  transitions: { [kind]: (fact: Fact, args: object, ctx: Ctx) => Next | Refusal },
  writers:     { [kind]: WriterRule | WriterRule[] },
  cites:       { [kind]: string },                      // shown in history, checked non-empty
  persist:     { version: number, check(next: Next): string|null, migrate?: { [fromVersion]: (stored) => stored } } }
```

A **grammar module** (`grammar/<fact>.js`) exports `{ fact, tokens: string[] /* regex sources, anchored */,
parse(words: string[], ctx: Ctx & { subjectId, hat }) => { kind, args } | Refusal }`; `words[0]` matched one of
`tokens`. `ctx` gives the time (`EFC hhmm`), the flight (`surface.runwayEnd`) and `lookups` (`isPosition`, `isFix`).

---

### Task 1: The kit — refusals, facts, records, test helpers, purity guard

**Files:**
- Create: `crc-sync/src/flight/refusal.js`, `crc-sync/src/flight/fact-kit.js`, `crc-sync/src/flight/record.js`,
  `crc-sync/src/flight/facts/index.js` (registry, empty lists until later tasks add to them)
- Create: `crc-sync/tests/helpers/flight-kit.mjs`, `crc-sync/tests/helpers/flight-lookups.mjs`
- Test: `crc-sync/tests/flight-kit.test.mjs`, `crc-sync/tests/flight-purity.test.mjs`

**Interfaces:**
- Produces: `refuse(code, extra?) → Refusal` (throws on a code not in `REFUSALS`), `isRefusal(x) → boolean`,
  `REFUSALS` (frozen object code → code); `defineFact(spec) → spec` (validates: every kind has a transition, a writer
  and a non-empty cite; `initial()` returns a state in `states`; `persist.version` ≥ 1; throws naming the fact and kind);
  `newFlight({ id, callsign, aircraft, beacon, rules, planRef }) → Flight` (all registered flight facts at `initial`,
  version 0; `rules` required, `initial({ rules })` of the rules fact), `newPlace({ id, placeKind, binding, position,
  values, facts: string[] }) → Place`, `writeRecord(record) → json`, `readRecord(json) → record | { error }`
  (DES §5.9); `FLIGHT_FACTS`, `PLACE_FACTS` (name → module) from `facts/index.js`, each later task registering its own.
- Test helpers: `factTable(t, mod, rows)` — row `[cite, [state, values], kind, args, want, ctx?]`, `want` is
  `[state, valuesSubset]` or a refusal code; deep-freezes inputs; fails a row whose cite is empty. `fixtureLookups(over?)`
  returns the `Lookups` of DES §6.4's Incirlik example (Positions OPS CD GC LC AP PAR, routes exactly as listed there,
  field `LTAG`, runway ends `LTAG/05` and `LTAG/23`, towered, movement area GC, runways LC, release owner AP on both
  ends, switch `AUTO`, daylight `DAY`, `track()` null) with `over` replacing any member. `fixtureCtx(over?)` gives
  `{ now: 0, nextId: counter 'x1','x2',…, lookups: fixtureLookups(), world: emptyWorld() }`.

The refusal codes (DES §5–§7; add none elsewhere without adding them here):

```
STALE_FACT UNKNOWN_SUBJECT SUBJECT_ENDED UNKNOWN_FACT UNKNOWN_KIND BAD_TRANSITION BAD_ARGS NOT_WRITER
NOBODY_HOLDS_CONTROL OFFERED_ACCEPT_FIRST RECEIVER_APPROVAL_NEEDED UNKNOWN_TOKEN AMBIGUOUS_TOKEN UNKNOWN_POSITION
UNKNOWN_FIX CHOOSE NO_ROUTE REQUEST_CLOSED NOT_ADDRESSEE NOT_PROPOSER LUAW_CONFLICT LANDING_CONFLICT
LOW_APPROACH_OVER_LUAW SECOND_LUAW LUAW_NIGHT_INTERSECTION LUAW_NOT_VISIBLE SPEED_INSIDE_5NM FREQ_CHANGE_RESTRICTED
OTP_NOT_IFR OTP_CLASS_A SVFR_OUTSIDE_SURFACE_AREA HOLD_NEEDS_EFC RELEASE_NOT_STATED NOT_UNDOABLE UNDO_SUPERSEDED
EFFECT_LOOP
```

- [ ] **Step 1: Write the failing tests** (`flight-kit.test.mjs`)

```js
test('refuse knows its codes', () => {
  assert.deepEqual(refuse('STALE_FACT', { by: 'AP' }), { refusal: 'STALE_FACT', by: 'AP' });
  assert.throws(() => refuse('NOPE'), /NOPE/);
});
test('defineFact refuses a kind without writer or cite', () => {
  const base = { name: 'x', states: ['A'], initial: () => ({ state: 'A', values: {} }),
    transitions: { go: () => ({ state: 'A', values: {} }) }, writers: { go: { by: 'world' } }, cites: { go: '2-1-1' },
    persist: { version: 1, check: () => null } };
  assert.doesNotThrow(() => defineFact(base));
  assert.throws(() => defineFact({ ...base, cites: {} }), /x.*go/);
  assert.throws(() => defineFact({ ...base, writers: {} }), /x.*go/);
});
test('readRecord: a missing fact starts initial, an unknown key or a newer version is an error (DES §5.9)', () => {
  // register a throwaway fact `demo` (version 2, migrate[1] renames values.a → values.b) for this test only
  // json without demo → facts.demo is demo.initial() at version 0
  // json with demo {v:1, state, values:{a:1}, version:4} → values {b:1}, version 4
  // json with demo {v:3,…} → { error: /demo.*version 3/ }; json with facts.zzz → { error: /zzz/ }
});
test('factTable rejects a row without a cite', () => { /* run factTable on one uncited row, expect it to throw */ });
```

`flight-purity.test.mjs`: walk `src/flight/**/*.js` with comments stripped; fail on any `require(` whose argument is not
a relative path staying inside `src/flight/` or exactly `'../efsp/authority/roles.js'` at the right depth; fail on
`Date`, `Math.random`, `setTimeout`, `setInterval`, `process.`. Message: `<file>: <word>`.

- [ ] **Step 2: Run, verify they fail** — `… --test tests/flight-kit.test.mjs tests/flight-purity.test.mjs`; expected
  FAIL (modules missing).
- [ ] **Step 3: Implement** `refusal.js`, `fact-kit.js`, `record.js`, `facts/index.js`, the two helpers. `readRecord`
  checks each stored fact with its module's `persist.check` and reports `<fact>: <reason>`.
- [ ] **Step 4: Run, verify they pass** (same command, plus `tests/no-position-ids.test.mjs`).
- [ ] **Step 5: Commit** — `feat(crc-sync): flight kit (refusals, facts, records) for the state model`.

---

Tasks 2–7 each add fact modules. For every one: write the table test first (one row per line of the module's table
below, each with its cite and at least one refusal row per refusal named), run it failing, implement
`facts/<name>.js` + `grammar/<name>.js`, register the module in `facts/index.js`, run, commit. The grammar's own test
is a second table in the same file: `[text, want]` where `want` is `{ kind, args }` or a refusal code. Writers name the
`WriterRule` from the shared shapes; `ctl` below means `{ by: 'controlHolder' }`. A kind not allowed from the current
state is `BAD_TRANSITION`; malformed args are `BAD_ARGS`.

### Task 2: `vertical` and `speed`

**Files:** Create `src/flight/facts/vertical.js`, `src/flight/facts/speed.js`, `src/flight/grammar/vertical.js`,
`src/flight/grammar/speed.js`; Test `tests/flight-vertical-speed.test.mjs`.

**Interfaces:** Consumes Task 1. Produces fact modules `vertical`, `speed` (names as here); Task 13 reads
`vertical.values.alt`, `lateral`'s `sid`, and sends `speed` kind `clear`.

**vertical** — states `ASSIGNED BLOCK CRUISE CLIMB_VIA DESCEND_VIA VFR_ON_TOP VFR_CLIMB_DESCENT PILOT_DISCRETION`;
initial `ASSIGNED { alt: null }`. Altitudes are hundreds of feet (`120` = 12,000 ft / FL120).

| kind | from → to | args | writer | cite | refusals |
|---|---|---|---|---|---|
| maintain | any → ASSIGNED | `{ alt }` | ctl | 4-3-2 e (a bare maintain cancels SID/STAR restrictions) | |
| block | any → BLOCK | `{ lo, hi }` | ctl | P/CG BLOCK ALTITUDE | BAD_ARGS when lo ≥ hi |
| cruise | any → CRUISE | `{ alt }` | ctl | P/CG CRUISE | |
| climbVia / descendVia | any → CLIMB_VIA / DESCEND_VIA | `{ alt? }` (top/bottom altitude) | ctl | 4-3-2, 4-5-7 h | |
| otp | any → VFR_ON_TOP | `{ alt? }` | ctl | 7-3-1, AIM 5-5-13 | OTP_NOT_IFR (rules ≠ IFR), OTP_CLASS_A (`track.inClassA`) |
| vfrClimb | ASSIGNED → VFR_CLIMB_DESCENT | `{ alt }` | ctl | confirm the 7110.65 paragraph for "VFR climb/descent" before coding; none found → `local` | OTP_NOT_IFR |
| pd | any → PILOT_DISCRETION | `{ alt }` | ctl | 4-5-7 b–e, TBL 2-3-11 PD | |
| restrict | same state, adds to `values.crossings` | `{ fix, alt, mode: 'AT'|'AT_OR_ABOVE'|'AT_OR_BELOW' }` | ctl | 4-5-7 | UNKNOWN_FIX |
| expect | same state, `values.expectAlt` | `{ alt, at? }` | ctl | 4-3-2 e 3 | |

`otp` reads the rules fact from `ctx.world.flights[subjectId]`: the transition gets `ctx` and the engine puts the
subject id at `ctx.subjectId` (Task 14 sets it; tests pass it in `ctx`).

Grammar: `^\d{3}$` maintain · `^B\d{3}\d{3}$` block · `^CRZ\d{3}$` cruise · `^CVIA(\d{3})?$` / `^DVIA(\d{3})?$` ·
`^OTP(\d{3})?$` (TBL 2-3-12 OTP) · `^VFRC\d{3}$` (local) · `^PD\d{3}$` (TBL 2-3-11 PD) · `^CR$` + `<FIX> <alt>[A|B]`
(local; A = at or above, B = at or below) · `^EXP\d{3}$` (local).

**speed** — states `NONE ASSIGNED`; initial `NONE {}`.

| kind | from → to | args | writer | cite | refusals |
|---|---|---|---|---|---|
| assign | any → ASSIGNED | `{ kt? , mach?, mod: '+'|'-'|null }` (one of kt/mach) | ctl | 5-7-1, 5-7-2 | SPEED_INSIDE_5NM when `track.finalNm(end)` ≤ 5 for the cleared approach's runway end (5-7-1 d) |
| resume | ASSIGNED → NONE | `{}` | ctl | 5-7-4 | |
| clear | ASSIGNED → NONE | `{}` | `{ by: 'world' }` (effects only) | 5-7-1 (cancelled by approach clearance / via clearance unless restated) | |

Grammar: `^S\d{3}[+-]?$` · `^M\d{2}[+-]?$` (Mach `.nn`, local) · `^RNS$` (resume normal speed, local).

- [ ] Steps 1–5 as above. Commit `feat(crc-sync): vertical and speed facts`.

### Task 3: `lateral`

**Files:** Create `src/flight/facts/lateral.js`, `src/flight/facts/lateral-route.js` (the ROUTE block helpers:
`trimTo(route, fix) → route|null`, pure), `src/flight/grammar/lateral.js`; Test `tests/flight-lateral.test.mjs`.

**Interfaces:** Produces fact `lateral`; `values` = `{ route: string[], instruction: object|null, sid: string|null,
heading: number|null, fix: string|null, hold: object|null, area: string|null, approach: object|null }`. Task 13 reads
`sid` and the approach's `runwayEnd`.

States `ROUTE DIRECT VECTORED HOLDING IN_AREA APPROACH_CLEARED MISSED_APPROACH CLIMB_OUT`; initial `ROUTE` with empty
route.

| kind | from → to | args | writer | cite | refusals |
|---|---|---|---|---|---|
| route | any → ROUTE | `{ route: string[], sid? }` | ctl | 4-2-1, 4-4-1 | UNKNOWN_FIX for a fix `isFix` denies (airway names pass: `^[A-Z]{1,2}\d{1,3}$`) |
| direct | any → ROUTE (fix on the route: route trimmed to start there) or DIRECT (off route: route kept behind, `fix`) | `{ fix }` | ctl | 4-4-6 (DES §5.2 lateral) | UNKNOWN_FIX |
| heading | any → VECTORED | `{ heading, turn: 'L'|'R'|null }` | ctl | 4-2-7 (heading only), 5-6-1 | BAD_ARGS outside 1–360 |
| runwayHeading | any → VECTORED (`heading: 'RH'`) | `{}` | ctl | TBL 2-3-12 RH | |
| resume | VECTORED/DIRECT → ROUTE | `{}` | ctl | P/CG RESUME OWN NAVIGATION | |
| hold | any → HOLDING | `{ fix, dir?, legNm?, legMin?, turns: 'L'|'R', efc, via? }` | ctl | 4-6-1, 4-6-4, TBL 2-3-11 H | HOLD_NEEDS_EFC without `efc` (4-6-1 c); UNKNOWN_FIX |
| inArea | any → IN_AREA | `{ area }` | `[ctl, { by: 'world' }]` | 9-3-1; `local` (containment conformance, DES §5.10) | |
| approach | any → APPROACH_CLEARED | `{ type, runwayEnd, straightIn?, circling?, sidestep?, maintainUntilEstablished? }`, type one of `ILS PA SA VA CT TA RNAV GPS NDB VR BC FMS` (TBL 2-3-12) | ctl | 4-8-1, 4-8-6, 4-8-7, 7-4-1 | BAD_ARGS for another type |
| cancelApproach | APPROACH_CLEARED → VECTORED | `{}` | ctl | 4-8-1 *(cancel approach clearance)* | |
| missed | APPROACH_CLEARED → MISSED_APPROACH | `{}` | `[ctl, { by: 'world' }]` | AIM 5-4-21, TBL 2-3-12 MA | |
| climbOut | APPROACH_CLEARED → CLIMB_OUT | `{ text }` | ctl | 4-8-12 | |

`heading` keeps `values.sid` as it was; clearing the SID is the effect of Task 13 (DES §5.3 row 2), so the effect is
in one place. Grammar: `^DCT$ <FIX>` · `^RTE$ <route…>` (local) · `^(TL|TR)\d{3}$` (TBL 2-3-12 TL/TR) · `^FH\d{3}$`
(fly heading, local) · `^RH$` · `^RON$` (local) · `^H$ <FIX> [N|NE|…] [<n>NM|<n>M] [L] EFC<hhmm>` · `^IN$ <AREA>`
(local) · `^(ILS|PA|SA|VA|CT|TA|RNAV|GPS|NDB|VR|BC|FMS)$ <rwy> [SI|C|SS]` · `^CXA$` (local) · `^MA$` · `^CO$ <text>`
(local). The `EFC` time is `hhmm` mission time; the parser turns it into milliseconds with `ctx.now`'s day.

- [ ] Steps 1–5. Test rows include: DCT to the third fix of `TARSU UA1 KEMER MANAZ` gives route `KEMER MANAZ`; DCT to
  an off-route fix keeps the route behind. Commit `feat(crc-sync): lateral fact and the ROUTE block`.

### Task 4: `rules`, `plan`, `vfrService`, `emergency`

**Files:** Create `src/flight/facts/{rules,plan,vfr-service,emergency}.js`, `src/flight/grammar/{rules,vfr-service,
emergency}.js` (plan has no typed tokens); Test `tests/flight-rules-plan.test.mjs`, `tests/flight-service-emergency.test.mjs`.

**rules** — `VFR SVFR IFR`; `initial({ rules })` (required, no default).

| kind | from → to | args | writer | cite | refusals |
|---|---|---|---|---|---|
| ifr | VFR/SVFR → IFR | `{}` | `[{ by: 'clearanceIssuer' }, { by: 'world' }]` | 4-2-8 | |
| svfr | VFR → SVFR | `{}` | ctl | 7-5-1 | SVFR_OUTSIDE_SURFACE_AREA when `!track.inSurfaceArea` or `track.altFt ≥ 10000` |
| vfr | SVFR → VFR; IFR → VFR | `{ reason: 'cancel'|'initial'|'leftSurfaceArea' }` | `[ctl, { by: 'world' }]` | cancel: AIM 5-1-15; initial: 3-10-12 d, AIM 5-4-27; leftSurfaceArea: 7-5-6 | |

Grammar: `^IFR$` · `^SVFR$` · `^CXL$` (IFR cancel, local) · `^INIT$` (reported initial, local).

**plan** — `NONE FILED ACTIVE AWAITING_CANCEL CLOSED CANCELLED PURGED`; initial `NONE`.

| kind | from → to | args | writer | cite |
|---|---|---|---|---|
| file | NONE → FILED | `{ planRef }` | world | H193 (posting) |
| activate | NONE/FILED → ACTIVE | `{}` | world | DES §5.2 plan (first IFR clearance) |
| awaitCancel | ACTIVE → AWAITING_CANCEL | `{ arrivalAt }` | world | 4-8-8, 4-2-10 |
| close | ACTIVE → CLOSED | `{}` | world | DES §5.2 plan (landing at a towered field) |
| cancel | ACTIVE/AWAITING_CANCEL → CANCELLED | `{}` | `[{ by: 'anyPosition' }, { by: 'world' }]` | AIM 5-1-15 |
| purge | FILED → PURGED | `{}` | world | AIM 5-1-13 |

**vfrService** — `NONE FLIGHT_FOLLOWING CLASS_C CLASS_B TOWER`; initial `NONE`; values `{ remainOutside: boolean }`.

| kind | from → to | args | writer | cite |
|---|---|---|---|---|
| provide | any → FLIGHT_FOLLOWING / CLASS_C / CLASS_B / TOWER | `{ service }` | ctl | AIM 4-1-15 |
| terminate | any → NONE | `{}` | `[ctl, { by: 'world' }]` | 5-1-13, 5-1-9 b |
| remainOutside | same state, `remainOutside: true` | `{}` | ctl | 3-1-13, 7-8-4 |

Grammar: `^FF$` · `^CLC$` / `^CLB$` (local) · `^RST$` (radar service terminated; with no `radarId` meaning — Task 15's
router must still find exactly one fact: `RST` belongs to `vfrService`, and `radarId`'s terminate is reached by the
effect of Task 13 or `^RTERM$`) · `^ROS$` (remain outside and stand by, local).

**emergency** — `NORMAL MINIMUM_FUEL URGENCY DISTRESS`; initial `NORMAL`; values `{ cause, declaredBy }`.

| kind | from → to | args | writer | cite |
|---|---|---|---|---|
| minimumFuel | NORMAL → MINIMUM_FUEL | `{}` | `{ by: 'anyPosition' }` | 2-1-8, 2-3-4 |
| declare | any → URGENCY/DISTRESS | `{ level, by: 'pilot'|'personnel' }` | `{ by: 'anyPosition' }` | 10-2-5 a, 10-1-1 c |
| squawk | any → DISTRESS (7700, 7500) | `{ code }`; 7600 leaves the state (Task 13 sends `frequency.lost`) | world | 10-2-5, 5-2-4 |
| lostContact | any → DISTRESS | `{}` | world | 10-3-1 b |
| end | any → NORMAL | `{}` | `{ by: 'anyPosition' }` | 10-1-1 |

Grammar: `^MINFUEL$` · `^PAN$` (urgency) · `^MAYDAY$` (distress) · `^NORM$` (all local spellings of the declarations).

- [ ] Steps 1–5. Commit `feat(crc-sync): rules, plan, VFR service and emergency facts`.

### Task 5: `clearance`

**Files:** Create `src/flight/facts/clearance.js`, `src/flight/grammar/clearance.js`; Test `tests/flight-clearance.test.mjs`.

**Interfaces:** Produces fact `clearance`; values `{ route, limit, destination, depFreq, code, expectAlt, release:
'REL'|'HFR'|null, releaseAt, voidAt, expectedDelay, restrictions }`. Task 13 drives `holdForRelease`/`released` and
Task 9's release request grants `release`.

States `NONE CLEARED HOLD_FOR_RELEASE RELEASED VOID_PASSED`; initial `NONE`.

| kind | from → to | args | writer | cite | refusals |
|---|---|---|---|---|---|
| clear | NONE/CLEARED → CLEARED | `{ asFiled?, route?, limit?, depFreq?, code?, expectAlt?, release?, releaseAt?, voidAt? }` | `{ by: 'clearanceIssuer' }` | 4-2-1, 4-3-2, 3-9-3 a 1 | RELEASE_NOT_STATED at a field with `towered(field) === false` when none of `release`, `releaseAt` (4-3-4 a) |
| limit | CLEARED/RELEASED → same | `{ limit, destination? }` | ctl | TBL 2-3-11 A, F; DES §5.2 lateral (divert) | UNKNOWN_FIX |
| holdForRelease | CLEARED → HOLD_FOR_RELEASE | `{ runwayEnd }` | world | 4-3-4 b, H202 |
| released | CLEARED/HOLD_FOR_RELEASE → RELEASED | `{ at?, voidAt?, restrictions? }` | `[{ by: 'releaseOwner' }, { by: 'world' }]` | 4-3-4 b–d |
| holdRelease | HOLD_FOR_RELEASE → same | `{ expectedDelay }` | `{ by: 'releaseOwner' }` | 4-3-4 |
| voidPassed | RELEASED → VOID_PASSED (only if `voidAt ≤ ctx.now` and the flight is not airborne) | `{}` | world | 4-3-4 f note |

There is **no** kind that lets the tower hold a release on itself (H202). Grammar: `^CAF$` (TBL 2-3-11) · `^CLR$
<route…>` (local) · `^(A|F)$ <ICAO|FIX>` (TBL 2-3-11 A, F) · `^REL$` · `^REL@\d{4}$` · `^V\d{4}$` (void time, local) ·
`^HOLD$ <minutes>` (release held with expected delay, local).

- [ ] Steps 1–5. Commit `feat(crc-sync): clearance fact with the release`.

### Task 6: `surface` and `pattern`

**Files:** Create `src/flight/facts/{surface,pattern}.js`, `src/flight/grammar/{surface,pattern}.js`; Test
`tests/flight-surface-pattern.test.mjs`.

**Interfaces:** Produces `surface` (values `{ runwayEnd, intersection, taxiRoute, holdShort: string[], landingType:
'FULL_STOP'|'TOUCH_AND_GO'|'STOP_AND_GO'|'LOW_APPROACH'|'OPTION'|null, continue: boolean, restrictedLowApproach:
boolean, before: string|null }`) and `pattern` (values `{ leg, seq, reports: string[] }`). Task 13's runway checks
read `surface`.

**surface** — `PARKED TAXIING HOLDING_SHORT LUAW CLEARED_FOR_TAKEOFF AIRBORNE CLEARED_TO_LAND LANDED`; `initial({ airborne })`
→ `AIRBORNE` or `PARKED` (required arg).

| kind | from → to | args | writer | cite |
|---|---|---|---|---|
| taxi | PARKED/LANDED/TAXIING/HOLDING_SHORT → TAXIING | `{ route: string[], holdShort: string[] }` | movementAreaOwner | AIM 4-3-18, 3-7-2 |
| holdShort | TAXIING → HOLDING_SHORT | `{ runwayEnd }` | `[movementAreaOwner, runwayOwner, world]` | 3-7-2 |
| luaw | HOLDING_SHORT/TAXIING → LUAW | `{ runwayEnd, intersection? }` | runwayOwner | 3-9-4 |
| takeoff | HOLDING_SHORT/LUAW → CLEARED_FOR_TAKEOFF (`before` = the state it left) | `{ runwayEnd }` | runwayOwner | 3-9-10, 3-9-11 |
| cancelTakeoff | CLEARED_FOR_TAKEOFF → `before` | `{}` | runwayOwner | 3-9-11 |
| airborne | CLEARED_FOR_TAKEOFF → AIRBORNE; LANDED (touch-and-go) → AIRBORNE | `{}` | `[runwayOwner, world]` | DES §5.2 surface |
| land | AIRBORNE/CLEARED_TO_LAND → CLEARED_TO_LAND | `{ runwayEnd, landingType, restrictedLowApproach? }` | runwayOwner | 3-10-5, 3-8-1, TBL 2-3-11 L |
| continue | AIRBORNE → AIRBORNE (`continue: true`, `runwayEnd`) | `{ runwayEnd }` | runwayOwner | 3-10-5, 3-9-4 (no safety logic) |
| landed | CLEARED_TO_LAND → LANDED | `{}` | `[runwayOwner, world]` | 3-10-5, 3-8-2 |
| park | LANDED/TAXIING → PARKED | `{}` | `[movementAreaOwner, world]` | DES §5.1 life |

Grammar: `^TX$ <taxiway…> [HS <rwy>…]` (local) · `^HS$ <rwy>` · `^LUAW$ <rwy> [@<intersection>]` (3-9-4 phrase) ·
`^CTO$ <rwy>` (local) · `^CXT$` (local) · `^AB$` (local) · `^(L|TG|SG|LA|OPT)$ <rwy> [R]` (L: TBL 2-3-11; the others
local; `R` = altitude-restricted low approach, 3-10-10) · `^CONT$ <rwy>` (local) · `^LND$` (local) · `^PRK$` (local).
A runway token is the runway end name (`05`, `23L`); the parser makes it `<field>/<end>` with the field of the
flight's `surface.runwayEnd` or, when null, the hat's single field (`fieldsOf(hat)`) — two fields → `CHOOSE`.

**pattern** — `NONE INBOUND IN_PATTERN GO_AROUND CLOSED_TRAFFIC DEPARTING`; initial `NONE`.

| kind | from → to | args | writer | cite |
|---|---|---|---|---|
| inbound | NONE → INBOUND | `{}` | runwayOwner | DES §5.2 pattern |
| enter | INBOUND/CLOSED_TRAFFIC → IN_PATTERN | `{ leg }` | runwayOwner | AIM 4-3-3 |
| leg | IN_PATTERN → IN_PATTERN | `{ leg }` | runwayOwner | AIM 4-3-3 |
| sequence | any but NONE → same | `{ seq }` | runwayOwner | 3-8-1 |
| goAround | any but NONE → GO_AROUND | `{}` | `[runwayOwner, world]` | AIM 4-3-23 |
| closed | IN_PATTERN/GO_AROUND/DEPARTING → CLOSED_TRAFFIC | `{}` | runwayOwner | AIM 4-3-3 |
| depart | any → DEPARTING | `{}` | `[runwayOwner, world]` | 3-8-2 |
| report | any but NONE → same, adds to `reports` | `{ report }` | runwayOwner | TBL 2-3-12 RP, RX |
| leave | any → NONE | `{}` | `[runwayOwner, world]` | DES §5.2 pattern |

Grammar: `^PAT$ <leg>` (local; legs `UPWIND CROSSWIND DOWNWIND BASE FINAL INITIAL BREAK HIGHKEY LOWKEY`) · `^#\d$` · `^GA$`
· `^CL$` (closed traffic, local) · `^(RP|RX)$ <what>` (TBL 2-3-12).

- [ ] Steps 1–5. Commit `feat(crc-sync): surface and pattern facts`.

### Task 7: `radarId`, `frequency`, `control` and the control triggers

**Files:** Create `src/flight/facts/{radar-id,frequency,control}.js`, `src/flight/control-triggers.js`,
`src/flight/grammar/{radar-id,frequency,control}.js`; Test `tests/flight-radar-frequency.test.mjs`,
`tests/flight-control.test.mjs`.

**Interfaces:**
- `frequency` values `{ position: string|null, outside: string|null, mode: 'CONTACT'|'MONITOR'|'STAYS'|null, at: object|null }`.
- `control` values `{ holder: string|null, receiving: { position?: string, outside?: string }|null, route: Route|null,
  trigger: Trigger|null, restrictions: string|null, released: boolean, altAtAgree: number|null, movedVia: Route|null,
  outside: string|null }`.
- `radarId` values `{ identifiedBy: string|null }`.
- `triggerMet(flight, ctx) → boolean` for a flight whose control is `TRANSFER_AGREED` (Task 14 calls it after every
  change): `CHECK_IN` ⇔ frequency `ON_FREQUENCY` at `receiving.position`, or the route's frequency is `stays`;
  `IN_AIRSPACE` ⇔ `inAirspace(id, receiving.position)`; `AIRBORNE` ⇔ surface `AIRBORNE`; `RELEASE_GRANTED` ⇔
  clearance `RELEASED`; `{ atFix }` ⇔ `track.passed(fix)`; `{ atAltFt }` ⇔ the track altitude reached it from the side
  it was on at agreement (`altAtAgree`), or within 300 ft; `{ atTime }` ⇔ `ctx.now ≥ atTime`; `{ onFinalNm }` ⇔
  `track.finalNm(end) ≤ n` for the cleared approach's runway end. No track → false (never a guess).

**radarId** — `NONE IDENTIFIED CONTACT_LOST TERMINATED`.

| kind | from → to | args | writer | cite |
|---|---|---|---|---|
| identify | NONE/TERMINATED/CONTACT_LOST → IDENTIFIED (`identifiedBy` = hat) | `{}` | anyPosition | 5-3-1 *(DES cites 5-3-7; the builder checks which)* |
| lost | IDENTIFIED → CONTACT_LOST | `{}` | world | DES §5.2 radarId |
| regained | CONTACT_LOST → IDENTIFIED | `{}` | world | same |
| terminate | any → TERMINATED | `{}` | `[ctl, world]` | 5-1-13, 5-1-9 b |
| handedTo | IDENTIFIED → IDENTIFIED (`identifiedBy` = args.position) | `{ position }` | world (effect of a control move) | 5-4-5 |

Grammar: `^RC$` (radar contact, local) · `^RTERM$` (local).

**frequency** — `NONE SENT ON_FREQUENCY LOST`.

| kind | from → to | args | writer | cite | refusals |
|---|---|---|---|---|---|
| send | any → SENT; `mode MONITOR` → ON_FREQUENCY | `{ position?, outside?, mode, at? }` | ctl | 2-1-17, 2-1-17 e | FREQ_CHANGE_RESTRICTED for an **airborne** `aircraft.military` flight when `track.aglFt < 2500`, `turning`, `highAltApproach` or `belowMissedAlt` (4-7-4, 3-9-3 b 2, 10-1-7); on the ground never (3-9-3: departure frequency before takeoff) |
| confirm | SENT → ON_FREQUENCY | `{}` | `[{ by: 'frequencyAddressee' }, world]` | 2-1-15 a 2; `local` (DES §5.8) |
| lost | any → LOST | `{ cause: '7600'|'noContact' }` | `[ctl, world]` | 2-1-17 c, 5-2-4 |
| regained | LOST → ON_FREQUENCY | `{}` | ctl | 10-4-4 *(lost comms, builder checks)* |

Grammar: `^FC$ <POS|ADV> [@<FIX>|@<hhmm>|@<alt>]` (contact; `ADV` = the field's advisory frequency, sets `outside:
'ADVISORY'`) · `^MON$ <POS>` · `^CI$` (check-in confirmed, local). The Position word is checked with `isPosition`
(UNKNOWN_POSITION) and kept as typed in upper case.

**control** — `NONE HELD TRANSFER_AGREED`; `initial({ holder })` → `HELD` with holder, or `NONE` when holder is null.

| kind | from → to | args | writer | cite |
|---|---|---|---|---|
| take | NONE → HELD (`holder` = hat) | `{}` | anyPosition | H213 (pickup; piece 1b builds its UI) |
| offer | HELD → HELD (no state change; the engine opens the handoff request) | `{ to, trigger?, released? }` | ctl | 5-4-5, H205 |
| agree | HELD → TRANSFER_AGREED (`receiving`, `route`, `trigger`, `restrictions`, `altAtAgree`) | `{ receiving, route, trigger, restrictions?, altFt? }` | `{ by: 'world' }` (applied by a grant or an outside route) | 5-4-5, H205; outside: H213 |
| move | TRANSFER_AGREED → HELD (`holder` = receiving.position, `movedVia` = route) or NONE (`outside` = receiving.outside) | `{}` | world | 2-1-15 a 2, H213 |

Grammar: `^HO$ <POS> [@<FIX>|@<alt>|@<hhmm>] [NR]` (`HO AP @TARSU`, `HO CTR NR`, DES §5.2 control) · `^PU$` (local).

- [ ] Steps 1–5; `flight-control.test.mjs` also tables `triggerMet` (one row per trigger, a met and an unmet case,
  each cited 2-1-15 or H199). Commit `feat(crc-sync): radar identification, frequency and control facts`.

### Task 8: Place facts — runway status, release switch, SUA status

**Files:** Create `src/flight/facts/place/{runway-status,release-switch,sua-status}.js` (registered in `PLACE_FACTS`);
Test `tests/flight-place-facts.test.mjs`.

**Interfaces:** Produces place facts named `runwayStatus` (on a `field` place, values `{ ends: string[] }`),
`releaseSwitch` (on a `runwayEnd` place), `suaStatus` (on an `airspace` place, place `values` hold `usingAgency`,
`controllingAgency`, `type`, `jointUse`, `boundaryExempt`). `Lookups.releaseSwitch` in stage 2 reads the
`releaseSwitch` place; Task 13 reads it through `lookups`.

- **runwayStatus** — states and edges copied from today's `src/efsp/runway-status.js` (`OPEN CLOSED SUSPENDED_WORKS
  SUSPENDED_INSPECTION` and its `ALLOWED` table, comments included as cites `local (ADR 0119)` — check the ADR number
  in that file); kind `set { status }`; writer `runwayOwner`.
- **releaseSwitch** — `AUTO REQUIRED`; kinds `set { mode }` (writer `releaseOwner`, cite 4-3-4, H202) and `revert`
  (REQUIRED → AUTO, writer world, cite H189). The start-up grace (H190) is the store's (stage 2), not the machine's.
- **suaStatus** — `COLD PEND HOT`; values `{ releasedTo: string|null }`; kinds `pend` (COLD → PEND), `activate`
  (COLD/PEND → HOT), `deactivate` (any → COLD, `releasedTo` null), `release { to }` (HOT → HOT, `releasedTo`), `recall`
  (HOT → HOT, `releasedTo` null); writer `usingAgency`; cites 14 CFR 73.15, 73.17, H208.

- [ ] Steps 1–5. Commit `feat(crc-sync): runway, release switch and SUA as place facts`.

### Task 9: Requests

**Files:** Create `src/flight/requests.js`; Test `tests/flight-requests.test.mjs`.

**Interfaces:**
- `openRequest({ id, subjectId, fact, transition, from, to, restrictions = null, basedOnVersion }) → Request` (OPEN).
- `answerRequest(req, { hat, answer, args }) → { request, apply: Input|null } | Refusal`: `grant` → GRANTED, `apply` =
  `{ source: 'grant', subjectId, fact, kind, args: { ...transition.args, ...args } }`; `grantWithRestrictions` →
  GRANTED_WITH_RESTRICTIONS, `restrictions = args.restrictions` (BAD_ARGS when empty), `apply` carries `restrictions`;
  `standBy` → STANDING_BY, no apply (2-1-18: not an answer); `unable` → REFUSED; `withdraw` → WITHDRAWN (only
  `hat === from`, else NOT_PROPOSER). Any other hat than `to` for the first four → NOT_ADDRESSEE. A request not OPEN or
  STANDING_BY → REQUEST_CLOSED.
- `voidIfMoved(req, currentVersion) → Request` (VOID when `currentVersion !== basedOnVersion` and still open).
- `oldestFor(world, subjectId, hat) → Request|null` (open or standing by, `to === hat`, lowest id order of opening —
  ids from `ctx.nextId` are increasing; DES §5.4 "the strip's only button").

- [ ] Step 1: table test, one row per answer (cites 2-1-18, 5-4-5 i, 5-4-6 b, 5-4-7 b 3, DES §5.4), plus `answer after
  close` (Review Focus 4): grant, then grant again → REQUEST_CLOSED; void, then grant → REQUEST_CLOSED.
- [ ] Steps 2–5. Commit `feat(crc-sync): pending transitions (requests)`.

### Task 10: Relations

**Files:** Create `src/flight/relation-kit.js` (`defineRelation`, `newRelation`), `src/flight/relations/{point-out,
marsa,formation,visual-sep,follow,airspace-participation}.js`, `src/flight/relations/index.js` (registry
`RELATIONS`), `src/flight/grammar/relations.js`; Test `tests/flight-relations.test.mjs`.

**Interfaces:** `defineRelation({ kind, states, initial, transitions, writers, cites })` mirrors `defineFact`;
`newRelation({ id, kind, parties, values }) → Relation` (version 0; `parties` is a list of `{ role, flightId? ,
positionId?, order? }` — a pair is a list of two, H212). Writer rules for relations add `{ by: 'party' }` (any
Position party, or the control holder of a flight party) and reuse `ctl` (control holder of the relation's first
flight party).

| relation | states and kinds | writer | cite |
|---|---|---|---|
| pointOut | PROPOSED (opened as a request to the receiver) → APPROVED `approve { restrictions? }` → ENDED `end { reason: 'leftArea'|'handedOff' }` | approve: the receiver Position party; end: world | P/CG RADAR POINT OUT, 5-4-7; end: `local` |
| marsa | RECORDED `record` → TERMINATED `terminate` | record: party; terminate: `[ctl, party]` | 2-1-11, 9-2-13, H206 |
| formation | JOINED `join { type: 'STANDARD'|'NONSTANDARD', breakupFix? }` → SPLIT `split { members }` | party | 2-1-13, 5-5-8, 9-2-21, H207 |
| visualSep | APPLIED `apply { by: 'tower'|'pilot' }` → ENDED `end` | party | 7-2-1 |
| follow | ISSUED `issue` → ENDED `end` | `{ by: 'runwayOwner' }` | 3-8-1, 7-4-3 b 2 |
| airspaceParticipation | REQUESTED → AUTHORISED `authorise { as: 'PARTICIPANT'|'TRANSIT', by: 'PILOT_REPORTED'|'USING_AGENCY'|'JOINT_USE' }` → ENDED `end { reason: 'LEFT'|'RECALLED'|'COLD' }` | authorise: the area's using agency, or `ctl` with `by: PILOT_REPORTED`; end: `[ctl, world]` | 14 CFR 73.15, 9-3-1, 9-3-4, H208 |

A nonstandard formation needs `breakupFix` (BAD_ARGS without; 9-2-21). Grammar: `^PO$ <POS>` (point-out) · `^MARSA$
<CALLSIGN>` · `^MT$` (MARSA terminated, local) · `^FORM$ <CALLSIGN…> [NS <FIX>]` · `^SPLIT$ <CALLSIGN…>` · `^VS$`
(visual separation applied, local) · `^FLW$ <CALLSIGN>` (local) · `^PART$ <AREA> [T]` (participation, T = transit,
local). One three-party test (flight, two Positions) proves the list shape.

- [ ] Steps 1–5. Commit `feat(crc-sync): relations with party lists`.

### Task 11: Separation, computed

**Files:** Create `src/flight/facts/separation.js` (not a machine: `computeSeparation`); Test
`tests/flight-separation.test.mjs`.

**Interfaces:** `computeSeparation(flight, world, lookups) → { regime: 'ATC'|'VISUAL'|'MARSA'|'VFR'|'USING_AGENCY'|
'DUE_REGARD', responsible: string|null, outside: string|null }` (DES §5.2 separation, H209, H212). Order of rules:
1. rules `VFR` → `VFR`, responsible null (see and avoid); `SVFR` → `ATC`, the control holder (7-5-3 a).
2. a RECORDED `marsa` relation with this flight → `MARSA`, responsible = control holder (for everyone else) (2-1-11).
3. an APPLIED `visualSep` relation → `VISUAL`, responsible = its Position party (7-2-1).
4. control `NONE` with `outside` → `ATC`, responsible null, `outside` named (H213).
5. control moved via an `inbound` route whose sender's role is `ROLES.AP` (or `ROLES.CTR`) to a receiver whose role is
   `ROLES.LC`, and the route has no `separation: 'receiver'` → `ATC`, responsible = the route's `from` (5-9-5, H209).
6. otherwise `ATC`, the control holder.

`USING_AGENCY` and `DUE_REGARD` are in the type and unreachable until the tactical machine (DES §10b); a test asserts
no rule returns them yet.

- [ ] Steps 1–5 (one table row per rule, cited). Commit `feat(crc-sync): separation computed in one place`.

### Task 12: Authority

**Files:** Create `src/flight/authority.js` (`may`), `src/flight/writer-rules.js` (one evaluator per `WriterRule.by`);
Test `tests/flight-authority.test.mjs`.

**Interfaces:** `may(input, subject, world, ctx) → null | Refusal` for `source: 'controller'` inputs (every other
source returns null). Steps, in order:
1. `input.hat` must be in `input.sessionHats` and `isPosition` (UNKNOWN_POSITION).
2. **Offered to you** (H205): an OPEN/STANDING_BY request on this subject with `fact: 'control'` and `to ===
   input.hat`, and the input is not an answer to it → `OFFERED_ACCEPT_FIRST` with `by` = its `from`.
3. The module's `writers[kind]` (a list = any of). `world` for a controller → NOT_WRITER. Evaluators:
   `controlHolder`: control `HELD` and holder = hat; control `NONE` → NOBODY_HOLDS_CONTROL; `TRANSFER_AGREED`: the
   holder only with `input.attest === receiving.position`, else RECEIVER_APPROVAL_NEEDED `by` = receiver (5-4-5 b,
   5-4-7 a 2); the receiver when the trigger is `CHECK_IN` and the route's frequency is not `stays` (H205: its
   instruction implies the check-in). `movementAreaOwner` / `runwayOwner`: the owner of the field of the flight's
   `surface.runwayEnd` or of `args.runwayEnd`. `clearanceIssuer`: `planTarget(flightId)` or the control holder.
   `releaseOwner`: `releaseOwner(args.runwayEnd ?? surface.values.runwayEnd)`. `usingAgency`: the place's
   `values.usingAgency`. `frequencyAddressee`: `frequency.values.position`. `role`: `roleOf(hat) === role`.
   `anyPosition`: true. A failed rule → NOT_WRITER with `by` = the Position that may (when one).

- [ ] Step 1: table test — one row per evaluator and outcome, cited DES §5.6 / H205 / 5-4-5 b; include: GC types `TX`
  on a flight CD has offered it → OFFERED_ACCEPT_FIRST by CD; AP types `120` during TRANSFER_AGREED to LC →
  RECEIVER_APPROVAL_NEEDED by LC; same with `attest: 'LC'` → null; LC types `090` (heading) on CHECK_IN route → null.
- [ ] Steps 2–5. Commit `feat(crc-sync): authority asks each fact for its writer`.

### Task 13: Effects and runway checks

**Files:** Create `src/flight/effects/index.js` (`effectsOf`), `src/flight/effects/rows.js` (the table),
`src/flight/effects/runway-checks.js` (`checkRunway`), `src/flight/sun.js`; Modify `src/efsp/authority/roles.js` (add
`LOCAL_ASSIST: 'LOCAL_ASSIST'`, a file role: 7210.3 local assist / local monitor); Test `tests/flight-effects.test.mjs`,
`tests/flight-runway-checks.test.mjs`, `tests/flight-sun.test.mjs`.

**Interfaces:**
- `effectsOf(change, world, ctx) → Derived[]` where `change` = `{ subjectId, fact|relation, kind, args, from: Fact,
  to: Fact, input }` and `Derived` = `{ input: Input /* source 'effect' */ } | { open: Request-args } | { life:
  { subjectId, state, reason, lead? } } | { create: { from: subjectId, members } }`. Pure; the engine applies them.
- `checkRunway(input, world, ctx) → Refusal|null` for `surface` kinds `luaw`, `land`, `takeoff`.
- `sunTimes(latDeg, lonDeg, dayMs) → { riseMs, setMs } | { always: 'DAY'|'NIGHT' }` (NOAA solar position, zenith
  90.833°); `daylight(lat, lon, ms) → 'DAY'|'NIGHT'`. Stage 2's `Lookups.daylight` calls it.

Rows (each row's test quotes its cite):

| # | on | derived | cite |
|---|---|---|---|
| 1 | lateral `heading`/`runwayHeading` while `sid` set | lateral `sid` null (effect kind `route` keeping route); vertical CLIMB_VIA → `maintain { alt: vertical.values.alt }` | 4-3-2 c 1 a |
| 2 | lateral `approach`; vertical `climbVia`/`descendVia`, unless `args.speedRestated` | speed `clear` (when ASSIGNED) | 5-7-1 |
| 3 | rules `vfr` reason `cancel` or `initial` | plan `cancel` (when ACTIVE/AWAITING_CANCEL) | 3-10-12 d, AIM 5-1-15 |
| 4 | surface `landed` with FULL_STOP; frequency `send` with `outside: 'ADVISORY'` | radarId `terminate`, vfrService `terminate` | 5-1-9 b |
| 5 | surface `landed` with TOUCH_AND_GO/STOP_AND_GO/OPTION | pattern `depart` | 3-8-2 |
| 6 | surface `landed` FULL_STOP at a towered field, plan ACTIVE | plan `close` | DES §5.2 plan |
| 7 | frequency `send` `outside: 'ADVISORY'` for an IFR flight landing at an untowered field | plan `awaitCancel { arrivalAt: ctx.now }` | 4-8-8, 4-2-10 |
| 8 | radarId `lost` while frequency LOST; frequency `lost` while radarId CONTACT_LOST | emergency `lostContact` | 10-3-1 b |
| 9 | emergency `squawk` 7600 | frequency `lost { cause: '7600' }` | 5-2-4 |
| 10 | clearance `clear` on a flight whose rules are VFR/SVFR | rules `ifr` | 4-2-8 |
| 11 | clearance `clear` (IFR) with plan NONE/FILED | plan `activate` | DES §5.2 plan |
| 12 | surface `holdShort`/`luaw` for end E with clearance CLEARED at a towered field | switch AUTO: clearance `released`; REQUIRED: clearance `holdForRelease { runwayEnd: E }` and **open** a request `{ fact: 'clearance', transition: { kind: 'released' }, from: 'system', to: releaseOwner(E) }` | 4-3-4, H202, `local` (timing, DES §5.8) |
| 13 | frequency `send` to a Position with a route `from` holder `to` it (several routes: pick by `when` given in `args`; still several → CHOOSE) | **open** the handoff request `{ fact: 'control', transition: { kind: 'agree', args: { receiving: { position }, route, trigger: args.trigger ?? route.controlAt ?? null, released: args.released ?? true } }, from: holder, to }`; no route → nothing (frequency only, H212) | H205, H212 |
| 14 | control `offer` | the same request as row 13 | 5-4-5, H205 |
| 15 | frequency `send` or control `offer` along a route with `outside` | control `agree { receiving: { outside }, route, trigger: route.controlAt }` directly, no request | H213 |
| 16 | control `move` to a Position | radarId `handedTo { position }` when IDENTIFIED | 5-4-5 |
| 17 | any controller entry by the `receiving` Position of a TRANSFER_AGREED control on a route whose frequency is not `stays`, frequency SENT to it | frequency `confirm` | H205 |
| 18 | relation airspaceParticipation `authorise` for an IFR flight | lateral `inArea { area }` | 9-3-1, DES §5.10 |
| 19 | relation formation `join` | members' `life` ENDED reason `JOINED`, `lead` | DES §11, 2-1-13 |
| 20 | relation formation `split { members }` | `create` the leaving element's record from the lead's facts | DES §11 |

`checkRunway` (DES §5.2 surface, 3-9-4, 3-10-5, 3-10-10; we have no safety logic system):
- `luaw` on end E with another flight CLEARED_TO_LAND on E (any landing type) → LUAW_CONFLICT.
- `land` on E with another flight in LUAW on E → LANDING_CONFLICT (a flight cleared to LUAW is in LUAW at once, so
  "taxiing to LUAW" is covered); `land` with `restrictedLowApproach` over a flight in LUAW or CLEARED_FOR_TAKEOFF on
  E → LOW_APPROACH_OVER_LUAW.
- `luaw` on E with another flight already in LUAW on E: by day allowed only when a Position with role
  `ROLES.LOCAL_ASSIST` is staffed (`staffed`), else SECOND_LUAW; by night always SECOND_LUAW (3-9-4).
- `luaw` with an `intersection` at night unless it is in `luawRules(E).nightIntersections` → LUAW_NIGHT_INTERSECTION;
  an intersection in `notVisible` → LUAW_NOT_VISIBLE (any time).

- [ ] Step 1: tests — one per row and per check rule; `flight-sun.test.mjs`: lat 0, lon 0, 2026-03-20 → rise
  06:04 UTC ± 3 min, set 18:11 UTC ± 3 min; lat 78 N, lon 15 E, 2026-06-21 → `{ always: 'DAY' }`; lat 78 N,
  2026-12-21 → `{ always: 'NIGHT' }`.
- [ ] Steps 2–5 (run `tests/no-position-ids.test.mjs` too: the new role must not trip it). Commit
  `feat(crc-sync): effects table and the runway checks (3-9-4, 3-10-5)`.

### Task 14: The engine — `apply` and `undo`

**Files:** Create `src/flight/engine/world.js` (immutable get/set helpers, `emptyWorld()`), `src/flight/engine/apply.js`,
`src/flight/engine/derive.js` (effects, triggers, voiding), `src/flight/engine/undo.js`; Test
`tests/flight-engine.test.mjs`, `tests/flight-undo.test.mjs`.

**Interfaces:**
- `apply(world, input, ctx) → { world, item } | Refusal`. Order (stop at the first refusal; nothing applied):
  1. Answer inputs (`answer`/`requestId`) go to `answerRequest`; a grant's `apply` continues at step 5 with `source:
     'grant'`. A request whose `to` is in the proposer's `sessionHats` is granted when opened (self-coordination, DES
     §11) and written as one item.
  2. Subject: missing → UNKNOWN_SUBJECT; `life.state === 'ENDED'` → SUBJECT_ENDED (all sources).
  3. Fact/relation module and kind: UNKNOWN_FACT, UNKNOWN_KIND.
  4. Controller inputs: `basedOnVersion !== fact.version` → STALE_FACT (naming who changed it is
     stage 2's: the store knows the history); then `may` (Task 12); then `checkRunway` (Task 13).
  5. The transition with `ctx.subjectId` set; a refusal stops. Set the fact, `version + 1`.
  6. `effectsOf` for this change; apply each derived input from step 5 (no authority, no version check); opened
     requests via `openRequest` with `basedOnVersion` = the version of their fact now; `life`/`create` changes. Depth
     beyond 4 → EFFECT_LOOP.
  7. For every touched flight in TRANSFER_AGREED: `triggerMet` → control `move` (and its effects, step 6).
  8. Every open request whose fact moved this item → `voidIfMoved`.
  9. `item = { id: ctx.nextId('h'), at: ctx.now, source, hat, cause, changes }`, every change a whole before/after snapshot.
- `undo(world, item, hat, ctx) → { world, item } | Refusal`: only `item.source === 'controller'` and `item.hat === hat`
  (else NOT_UNDOABLE); every change's current version (or snapshot for life/request/record) must equal its `to`, else
  UNDO_SUPERSEDED and nothing changes; restores every `from` (a `record` change removes the created record; a
  `life` change reopens). The new item's cause is `{ undo: item.id }` (DES §7, H95, H211).

- [ ] Step 1: tests (cites DES §5.1, §5.3, §5.4, §7, H205, H211): FC on GC opens the request, LC grant moves control at
  CHECK_IN after `CI`; `stale after an effect` (Review Focus 1); `event on an ended flight` (Review Focus 2); depth
  guard with a fake effect that loops → EFFECT_LOOP; self-coordination; `undo restores a heading and its SID effect as
  one`; `undo is all or nothing` (Review Focus 5: formation join, the lead then split by another hat, undo of the join →
  UNDO_SUPERSEDED, world deep-equal before).
- [ ] Steps 2–5. Commit `feat(crc-sync): the flight engine (apply, effects, triggers, undo)`.

### Task 15: The grammar router

**Files:** Create `src/flight/grammar/index.js`; Test `tests/flight-grammar.test.mjs`.

**Interfaces:** `parseEntry(text, ctx) → { fact | relation, kind, args } | Refusal`: upper-case, trim, collapse spaces,
split on space; match `words[0]` against every grammar's `tokens`; none → UNKNOWN_TOKEN; more than one module →
AMBIGUOUS_TOKEN with `candidates` (never first match); then that module's `parse`. `tokensFor(fact) → string[]`
(stage 2's field descriptions take it, DES §5.7).

- [ ] Step 1: tests — `normalises case and space` (`'  fc  lc '` → frequency send LC), `unknown position` (`FC XYZ` →
  UNKNOWN_POSITION), and a **uniqueness table**: one example token per pattern of every grammar; each must route to
  exactly its own module (this is the test that catches `RST`-style collisions).
- [ ] Steps 2–5. Commit `feat(crc-sync): grammar router, one fact per token`.

### Task 16: The scenario format and the FAA walks

**Files:** Create `src/flight/scenario/run.js` (`runScenario`), `src/flight/scenario/expect.js` (matching); Create
`tests/flight-scenarios/*.json` (the walks below); Test `tests/flight-scenarios.test.mjs` (runs every file).

**Interfaces:** `runScenario(scenario, lookups) → { ok: boolean, steps: [{ i, ok, refusal?, mismatches: string[] }] }`,
pure; the soak and freeze (stage 5) replay the same files. Format (H211):

```json
{ "name": "…", "cites": ["3-9-4"], "facility": "incirlik-example", "now": "12:00:00",
  "flights": [{ "id": "F1", "callsign": "VIPER11", "aircraft": { "type": "F16", "wake": "L", "military": true },
                "rules": "IFR", "control": "CD", "surface": "PARKED" }],
  "track": { "F1": { "airborne": false } },
  "steps": [
    { "at": "12:01:00", "as": ["CD"], "on": "F1", "enter": "CAF", "expect": { "F1.clearance": "CLEARED" } },
    { "event": { "on": "F1", "fact": "surface", "kind": "airborne" }, "track": { "F1": { "airborne": true } } },
    { "as": ["LC"], "answer": "grant", "request": "last", "expect": { "F1.control": ["TRANSFER_AGREED", { "receiving": { "position": "AP" } }] } },
    { "as": ["GC"], "on": "F1", "enter": "TX A HS 05", "refuse": "OFFERED_ACCEPT_FIRST" },
    { "as": ["AP"], "undo": "last", "expect": { "F1.vertical": "CLIMB_VIA" } } ] }
```

`as` is the session's hats (the first is the hat), `enter` goes through `parseEntry` then `apply` with
`basedOnVersion` = the current version of the parsed fact, `expect` keys are `<flightId>.<fact>` or
`<flightId>.separation` (via `computeSeparation`) or `<flightId>.life`; a value is a state or `[state,
valuesSubset]`. `facility` names a fixture the test file maps to `fixtureLookups` (Task 1); `track` updates the fake
track.

Walks (one file each, every step's cite in `cites`):
1. `departure-auto` — CD `CAF`, `FC GC` + GC grant (moves at the accept: no `controlAt`), `TX …`, `HS 05`, `FC LC` +
   grant, `LUAW 05`, `FC AP` + AP grant (TRANSFER_AGREED, trigger AIRBORNE), `CTO 05`, airborne event → control moves
   to AP, AP `RC` (3-9-3, 3-9-4, 2-1-15, H199).
2. `departure-release-required` — switch REQUIRED: `HS 05` opens the release request to AP; AP grant `REL` with `V1210`;
   clock past void while on the ground → `VOID_PASSED` (4-3-4 b, f note).
3. `arrival-5-9-5` — AP `FC LC` + LC grant + `CI` → LC holds; separation responsible AP; LC `VS` → responsible LC
   (5-9-5, 7-2-1, H209).
4. `arrival-sfa` — route `when: SFA`, frequency stays, control moves at `onFinalNm 3` from the track (4-7-3, H199).
5. `luaw-conflicts` — F1 `L 05`, F2 `LUAW 05` → LUAW_CONFLICT; F2 `LUAW 05` first, F1 `L 05` → LANDING_CONFLICT, F1
   `CONT 05` passes; F1 `LA 05 R` over F2 in LUAW → LOW_APPROACH_OVER_LUAW; night with no LOCAL_ASSIST → SECOND_LUAW
   (3-9-4, 3-10-5, 3-10-10).
6. `strict-handover` — GC types on a flight CD offered it → OFFERED_ACCEPT_FIRST; stale version → STALE_FACT (H205,
   DES §5.1).
7. `outside-lso` — fixture route `{ from: 'AP', outside: 'LSO', controlAt: { onFinalNm: 0.75 } }`; `HO LSO`; at 0.7 NM
   control NONE, separation `outside: 'LSO'`; AP `PU` → HELD by AP (H213).
8. `undo-with-effects` — AP `FH090` on a flight with a SID and CLIMB_VIA → vertical ASSIGNED; undo → both back; LC's
   later entry on `vertical` makes the undo UNDO_SUPERSEDED (DES §7, H95, H211).
9. `lost-comms-emergency` — radar `lost` + squawk 7600 → emergency DISTRESS (10-3-1 b, 5-2-4).
10. `go-around-hand-back` — LC `GA`, `FC AP` picks the `when: GO_AROUND` route (args `when`), AP grant + `CI` (H205).

- [ ] Steps 1–5. Commit `test(crc-sync): FAA walks in the shared scenario format`.

### Task 17: Close the stage — guards, the ADR, the plan's bookkeeping

**Files:** Create `docs/adr/0177-flight-strips-are-faa-facts-on-one-flight-record.md`; Modify
`docs/wip/DES-STATE-MODEL.md` (status line: "stage 1 built"); Modify `docs/parallel/decisions.md` only if a builder
question was ruled during the stage.

- [ ] Step 1: Run the whole stage: `cd crc-sync && nice -n 19 node --import ./tests/helpers/isolate-state.mjs --test
  tests/flight-*.test.mjs tests/no-position-ids.test.mjs tests/no-require-time-config.test.mjs
  tests/no-own-sim-time.test.mjs`. Expected: all pass. Then `wc -l src/flight/**/*.js`: no file over 300 lines.
- [ ] Step 2: Write ADR 0177 (the repo's ADR format, see 0175): decision = DES §5 in a page; **Supersedes** = DES §10's
  list (0100, 0101/0122 with invariants kept, 0146, 0172 §4, 0174 kept parts, every strip-type ADR's state list,
  ARCH-D7); consequences = stages 2–6. Status "accepted (stage 1 built; the old model runs until stage 5)".
- [ ] Step 3: Commit `docs(adr): 0177, flight strips are FAA facts on one flight record`.

---

## Self-review notes (writer's, for the reviewer)

- Spec coverage: DES §5.1 (Task 1, 14), §5.2 facts (Tasks 2–7, 11), §5.3 (13), §5.4 (9, 14), §5.5 (10), §5.6 (12),
  §5.7 tokens only (15; the descriptions are stage 2), §5.8 local marks (cites `local`), §5.9 persistence shape and
  scenario format (1, 16), §5.10 places and IN AREA (8, 3, 13), §6.2 switch (8, 13), §7 undo (14), §10 ADR (17).
  Not here by design: §5.7 descriptions, §6.1 sections, §6.3 alerts, §6.4 file format, §6.5 areas (stages 2–4).
- Three cites are marked for the builder to confirm in the text (`vfrClimb`, `radarId identify` 5-3-1 vs DES's 5-3-7,
  `frequency regained`): confirm in 7110.65 before coding the row; if the text has none, the row's cite is `local`.

## Corrections during the build (2026-12-07)

Stage 1 is built on `sm-s1` (ADR 0177). The builders read the cites on faa.gov (plain `curl`, 2026-12-06); the code
carries the right ones, and the tables above are left as written. Where a row above differs, the code is right:
- Task 3 `heading`: **5-6-1, 5-6-2**, not 4-2-7 (ALTRV CLEARANCE).
- Task 6 `goAround`: **P/CG GO AROUND, 3-8-1**, not AIM 4-3-23 (option approach).
- Tasks 4 and 7 `terminate`: **5-1-9 a, b**; 7110.65 has no 5-1-13.
- Task 7 `identify`: **5-3-7 a 1, a 2** (DES was right; 5-3-1 is "Application"). `regained` on frequency: **10-4-4**;
  on radarId: `local`.
- Task 2 `vfrClimb`: **7-1-2 a**, not in Class A (7-1-1).
- Task 4 `squawk`: **10-2-5 e**; 7700 5-2-3; 7500 5-2-5, 10-2-6. A 7600 squawk is BAD_ARGS there and enters as frequency
  `lost { cause: '7600' }` (5-2-4, H222), so Task 13's row 9 is dropped and walk 9 sends the frequency event.
- Task 5 4-3-4 lettering: lead text (untowered release), a departure release, b hold for release, c release times,
  d EDCT, e call for release, f void times. So `released` is **4-3-4 a, c, f**, `holdRelease` **4-3-4 b 2**, and the
  untowered `RELEASE_NOT_STATED` is the lead text.
- The build's rulings that change the design are H214–H229 (`docs/parallel/decisions.md`); DES-STATE-MODEL has them.
