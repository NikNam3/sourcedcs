# Simulated Pilots, Step 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every change of a strip has a defined answer from a simulated pilot (flies it, says it, nothing, cannot), and the overflights do and say it correctly by the FAA texts.

**Architecture:** Each transition on the state machines carries one word, `pilot`, which start-up demands as it demands a writer and a cite. The engine refuses `CANNOT` on a simulated flight. What the aircraft flies stays one pure function of the strip (`cleared-path.js`), which learns crossings and the clearance limit; what the pilot says stays in `src/voices/`.

**Tech Stack:** Node (CommonJS, `node --test`), crc-sync; one table in crc-desktop. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-25-simulated-pilots-design.md` (§3, §5, §7 step 1, appendix)

## Global Constraints

- FAA correct all the way (human). Every new word or behaviour carries its paragraph of JO 7110.65CC or the AIM, or `local`.
- A pilot never says "level" (human).
- What only an arrival needs (approach, landing, go-around, pattern) is `CANNOT` in this step.
- `src/flight/**` stays pure (`tests/flight-purity.test.mjs`); pilots' words exist only under `src/voices/`.
- One job per file, under about 300 lines. Tests: the named files only, always `nice -n 19`.
- Players' flights behave exactly as before.
- Work in `/home/nklx/dev/personal/sourcedcs-arrivals`, branch `arrivals`. Commit there only once the human has said so; never push.

## Review Focus

1. A simulated flight named on **somebody else's** strip (`FORM RCH412` on a player's): refused too. Task 2.
2. A crossing at a fix that is not on the way, is behind, or while on a heading: the aircraft flies its assigned altitude. Task 4.
3. A crossing given too late to make: the pilot says "unable", and does not read it back as if it would. Task 4.
4. A flight holding at its limit when the human signs off: the automatic Center clears it on; it does not hold for ever. Task 5.
5. A crossing or a limit undone: the aircraft goes back to what the strip says. Tasks 4 and 5.

## Does this duplicate any existing or new system?

Searched in `origin/main` at 3259997f.

| New piece | Verdict |
|---|---|
| `flight/pilot-word.js` | Extends the start-up checks of `fact-kit.js` and `relation-kit.js`. A file of its own because both use it |
| `flight/crossings.js` | New. `vertical.js` stores crossings, `phrases.js` words them, nobody flies them. `height-ahead.js` guesses a climb for "who is next" and knows no crossing; it stays, it is asked about players too |
| `flight/clearance-limit.js` | New. `world-reads.js` reads the limit as a destination field only |
| The hold at the limit | Reuses the hold `fly.js` flies |
| `voices/own-calls.js` | Takes the first calls out of `calls.js`; no second copy |
| Airport names | Extends `airfields.js`, the one index over the SOT's airfields |
| Refusal | Extends `refusal.js` and the client's one table `refusal-words.js` |

## Files

Create: `crc-sync/src/flight/{pilot-word,crossings,clearance-limit}.js`, `crc-sync/src/voices/own-calls.js`, `crc-sync/tests/{pilot-word,flight-crossings,flight-clearance-limit,voices-own-calls,pilot-contract}.test.mjs`, `docs/adr/0214-every-transition-says-what-a-simulated-pilot-does.md`.

---

### Task 1: The word on every transition

**Files:** Create `src/flight/pilot-word.js`, `tests/pilot-word.test.mjs`. Modify `src/flight/fact-kit.js` (`defineFact`, `registry`), `src/flight/relation-kit.js` (`defineRelation`, `relationRegistry`), the 13 flight facts under `src/flight/facts/` and the 6 relations. (Paths in this plan are under `crc-sync/` unless they say otherwise.)

**Interfaces, produces:**
- `PILOT_WORDS = ['FLIES', 'SAYS', 'NOTHING', 'CANNOT']`
- `checkPilotTable(where: string, pilot: object, kinds: string[]): void`, throws naming `where` and the kind: missing, unknown kind, or neither a word nor a function
- `pilotWord(mod, kind, args, { role = null, lookups }): string`; a table entry is a word or `(args, { role, lookups }) => word`; an unknown answer throws
- `mod.pilot`: `defineFact`/`defineRelation` check and freeze it when given; `registry('flight', …)` and `relationRegistry(…)` demand it. Place facts need none.

- [ ] **Step 1: Failing tests** in `tests/pilot-word.test.mjs`:

```js
test('start-up stops on a transition without its word', () => {
  assert.throws(() => checkPilotTable('speed', { assign: 'FLIES' }, ['assign', 'resume']), /speed.*resume/);
  assert.throws(() => checkPilotTable('speed', { assign: 'MAYBE' }, ['assign']), /speed.*assign.*MAYBE/);
  assert.throws(() => checkPilotTable('speed', { assign: 'FLIES', go: 'SAYS' }, ['assign']), /speed.*go/);
  assert.throws(() => registry('flight', [demo]), /demo.*pilot/);   // helpers/flight-kit-fakes.mjs
  assert.doesNotThrow(() => registry('place', [lamp]));
});
test('the words are the design\'s', () => {
  const word = (fact, kind, args = {}) => pilotWord(FLIGHT_FACTS[fact], kind, args, { lookups: {} });
  assert.equal(word('vertical', 'restrict'), 'FLIES');
  assert.equal(word('vertical', 'expect'), 'SAYS');
  assert.equal(word('vertical', 'climbVia'), 'CANNOT');
  assert.equal(word('frequency', 'send', { mode: 'STAYS' }), 'NOTHING');
  assert.equal(word('frequency', 'send', { mode: 'CONTACT' }), 'SAYS');
  const rel = (kind, k, args, role, rule) => pilotWord(RELATIONS[kind], k, args, { role, lookups: { airspace: () => ({ rule }) } });
  assert.equal(rel('visualSep', 'apply', { by: 'pilot' }, 'flight'), 'CANNOT');
  assert.equal(rel('visualSep', 'apply', { by: 'pilot' }, 'traffic'), 'NOTHING');
  assert.equal(rel('follow', 'issue', {}, 'follower'), 'CANNOT');
  assert.equal(rel('follow', 'issue', {}, 'traffic'), 'NOTHING');
  assert.equal(rel('airspaceEntry', 'grant', { airspace: 'IR141' }, 'flight', 'IR'), 'CANNOT');
  assert.equal(rel('airspaceEntry', 'grant', { airspace: 'MOAE' }, 'flight', 'BLOCK'), 'NOTHING');
});
```

- [ ] **Step 2:** `cd crc-sync && nice -n 19 node --test tests/pilot-word.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement**, the words exactly these:

| Fact or relation | FLIES | SAYS | NOTHING | CANNOT |
|---|---|---|---|---|
| clearance | clear, limit | | holdForRelease, voidPassed | released, holdRelease |
| lateral | route, direct, heading, runwayHeading, resume, hold | | cancelSid | approach, cancelApproach, missed, climbOut |
| vertical | maintain, block, cruise, pd, restrict | expect | expectOver | climbVia, descendVia, otp, vfrClimb, beginDescent |
| speed | assign, resume, clear | | | |
| frequency | | send | send with `mode: 'STAYS'`, confirm, lost, regained | |
| surface | | | airborne, landed, park | taxi, holdShort, luaw, takeoff, cancelTakeoff, land, continue |
| pattern | | | depart, leave | inbound, enter, leg, sequence, goAround, closed, report |
| rules | | | ifr | svfr, vfr |
| vfrService | | | terminate, mayEnter | provide, remainOutside |
| radarId, control, plan, emergency | | | all | |
| pointOut | | | all | |
| marsa, formation | | | all others | record; join |
| visualSep | | | end; apply by the tower, or as `traffic` | apply by the pilot, as `flight` |
| follow | | | end; issue as `traffic` | issue as `follower` |
| airspaceEntry | | | all | grant and regrant where `lookups.airspace(args.airspace).rule === 'IR'` (`regrant` has no `airspace`: NOTHING) |

- [ ] **Step 4:** `nice -n 19 node --test tests/pilot-word.test.mjs tests/flight-kit.test.mjs tests/flight-kit-helpers.test.mjs tests/flight-relations.test.mjs tests/flight-purity.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(crc-sync): every transition says what a simulated pilot does with it`

### Task 2: What a pilot cannot do is refused

**Files:** Modify `src/flight/refusal.js`, `src/flight/engine/apply.js` (`viaEntry`), `src/flight/pilot-word.js`, `src/flight/options.js` (`judge`), `tests/flight-kit.test.mjs` (the code list), `tests/helpers/flight-lookups.mjs` (`aircraft: () => null`), `crc-desktop/app/public/js/panels/flight/refusal-words.js`. Test in `tests/pilot-word.test.mjs`.

**Interfaces:**
- Consumes: `pilotWord`.
- Produces: refusal code `PILOT_UNABLE`, `detail` the callsign of the simulated flight; client words `always('the simulated pilot cannot do that')`. `pilotRefusal(input, tgt, world, ctx): Refusal | null` in `pilot-word.js`: null unless `input.source === 'controller'`; a flight is simulated when `ctx.lookups.aircraft(id)?.simulated === true`.

- [ ] **Step 1: Failing tests**, on `voicesKit` (`k.type`, `k.fly`):

```js
test('a simulated pilot refuses what it cannot fly, a player does not', () => {
  for (const text of ['SID', 'STAR', 'OTP 085', 'X IFR', 'CO RH 040']) assert.equal(k.type(WEST, sim, text).refusal.refusal, 'PILOT_UNABLE', text);
  assert.equal(k.type(WEST, player, 'STAR').ok, true);
});
test('also when it is the other flight of a player\'s strip', () => {
  assert.equal(k.type(WEST, player, 'FORM RCH412').refusal.refusal, 'PILOT_UNABLE');
  assert.equal(k.type(WEST, player, 'FLW RCH412').ok, true);   // the player follows, the simulated one is only followed
});
test('nothing is offered that would be refused', () => {
  assert.ok(!suggested(sim).includes('STAR') && suggested(player).includes('STAR'));   // suggestFor(...).map(s => s.text)
  assert.match(described(sim, 'surface').reason, /simulated pilot/);                   // optionsFor
});
```

- [ ] **Step 2:** Run it. Expected: FAIL (`ok: true` for `STAR`).
- [ ] **Step 3: Implement.** A fact or a step on an existing relation: checked in `viaEntry` directly after `target()`, before staleness and `may`, so the reason is always this one. A relation being made: after `runStep`, over the flights in its `parties`, each with its role. `judge` leaves out kinds whose word is the plain `CANNOT`; none left: not writable, the same reason.
- [ ] **Step 4:** `nice -n 19 node --test tests/pilot-word.test.mjs tests/flight-kit.test.mjs tests/refusal-codes.test.mjs tests/automation-center.test.mjs tests/flight-options*.test.mjs tests/flight-suggest*.test.mjs tests/traffic-fleet.test.mjs` and `cd ../crc-desktop && nice -n 19 node --test tests/refusal-sentence.test.mjs tests/flight-ws.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(crc-sync): a simulated pilot refuses what it cannot fly`

### Task 3: The words, by the book

**Files:** Modify `src/voices/phrases.js`, `src/voices/words.js`, `src/voices/pilots.js`, `src/voices/index.js`, `src/app/voices-wiring.js`, `src/app.js`, `src/airfields.js`. Tests: `tests/voices-phrases.test.mjs`, `tests/voices-calls.test.mjs`, `tests/airfields.test.mjs`.

**Interfaces, produces:**
- `createAirfieldIndex().nameFor(theater, icao): string | null`, the record's `dcsName`
- `wordsFor(...)` (the phrases' `ctx`) gains `placeName(name): string`: an airport's name when `nameFor` knows the code, else `spokenName(name)`

- [ ] **Step 1: Failing tests** (the helpers of `voices-phrases.test.mjs`; `ctx.placeName` answers `INCIRLIK` for `LTAG`):

```js
// AIM 5-3-1 b 2, without "level" (human)
assert.equal(call(350, 35_040), 'Mid center, turkish six four three, flight level three five zero.');
// AIM 5-3-3 a 1
assert.equal(said({ vertical: vertical(240) }), 'descend and maintain flight level two four zero, leaving flight level three five zero');
assert.equal(said({ vertical: vertical(240, 'PILOT_DISCRETION') }), "descend at pilot's discretion, maintain flight level two four zero, leaving flight level three five zero");
assert.equal(said({ vertical: vertical(240) }, {}, { altFt: 28_000 }), 'descend and maintain flight level two four zero'); // was not at it yet
// 4-5-7 d: the crossing first
assert.equal(said({ vertical: vertical(60, 'ASSIGNED', { crossings: [{ fix: 'KEMER', alt: 200, mode: 'AT_OR_ABOVE' }] }) }),
  'cross KEMER at or above flight level two zero zero, descend and maintain six thousand, leaving flight level three five zero'.toLowerCase());
// 4-8-8
assert.equal(said({ frequency: frequency('SENT', { outside: 'ADVISORY', mode: 'CONTACT' }) }), 'change to advisory frequency approved');
assert.equal(said({ clearance: clearance({ asFiled: true, limit: 'LTAG' }) }), 'cleared to incirlik as filed');
assert.equal(said({ vertical: vertical(350) }, { vertical: vertical(350, 'ASSIGNED', { expectAlt: 390 }) }), null);           // X E
```

- [ ] **Step 2:** `nice -n 19 node --test tests/voices-phrases.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** "Leaving" only when `before` had one assigned altitude, the aircraft is within `NEAR_HUNDREDS` of it, and the new one is a climb or descent. `placeName` is used for the limit and route words, not for fixes of holds and crossings. In `voices-calls.test.mjs` the first calls lose "level", readbacks of a new altitude gain "leaving", and "no words for an instruction" moves to `readbackOf` in `voices-phrases.test.mjs`, since `STAR` is now refused.
- [ ] **Step 4:** `nice -n 19 node --test tests/voices-*.test.mjs tests/airfields.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(crc-sync): the pilots' words follow the AIM, and nobody says "level"`

### Task 4: Crossings are flown

**Files:** Create `src/flight/crossings.js`, `tests/flight-crossings.test.mjs`. Modify `src/flight/cleared-path.js` (`clearedPath`), `src/traffic/fly.js` (`step`, `steer`), `src/voices/{calls,pilots,phrases}.js`. Tests also in `tests/traffic-fly.test.mjs`, `tests/voices-calls.test.mjs`.

**Interfaces, produces:**
- `clearedPath(...)` gains `crossings: { fix, altFt, mode }[]`, only those at fixes in its `fixes`, in their order; `[]` on a heading
- `crossings.js`: `wantedAltFt(assignedFt: number, crossings): number`; `neededFtMin(levelFt, crossing, nm, groundKt): number` (0 when it is met already); `isReachable(levelFt, crossing, nm, groundKt): boolean`; `MOST_FT_MIN = { up: 1000, down: 3000 }` (`local`)

`wantedAltFt`: from the last crossing back to the first, `AT` gives its altitude, `AT_OR_ABOVE` the higher and `AT_OR_BELOW` the lower of it and the value so far.

- [ ] **Step 1: Failing tests**

```js
const at = (altFt, mode = 'AT') => ({ fix: 'X', altFt, mode });
assert.equal(wantedAltFt(6000, [at(20000, 'AT_OR_ABOVE')]), 20000);          // 4-5-7 d's example: not below FL200 before the fix
assert.equal(wantedAltFt(6000, [at(24000, 'AT_OR_BELOW'), at(20000, 'AT_OR_ABOVE')]), 20000); // the later floor counts already
assert.equal(wantedAltFt(35000, [at(24000, 'AT_OR_BELOW')]), 24000);
assert.equal(wantedAltFt(35000, []), 35000);
assert.equal(isReachable(35000, at(24000), 40, 480), true);                  // 5 minutes, 2,200 ft/min
assert.equal(isReachable(35000, at(24000), 20, 480), false);                 // 2.5 minutes, 4,400 ft/min
assert.equal(isReachable(20000, at(24000, 'AT_OR_BELOW'), 1, 480), true);
```

  In `traffic-fly.test.mjs`: `240 @` the second fix 40 NM ahead from FL350 at 480 kt is over it at FL240 within 200 ft, and 10 minutes later back at the assigned FL350; the same crossing at a fix off the route, at one behind, and on a heading changes nothing; with the crossing taken out of the facts it climbs again at once.
  In `voices-calls.test.mjs`: `240 @MIDAA` typed 20 NM before it gives `Unable to cross midaa at flight level two four zero, turkish six four three.` and not "Cross midaa"; the text does not change while its sound is made.

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.** `step` flies `wantedAltFt`, at the type's rate or, for the next crossing not met, at `neededFtMin` up to `MOST_FT_MIN`; the distance is along the fixes. The hold's fix counts as ahead for as long as it holds. The pilot judges "unable" when he looks (`seen`), so the text stands still.
- [ ] **Step 4:** `nice -n 19 node --test tests/flight-crossings.test.mjs tests/cleared-path.test.mjs tests/traffic-*.test.mjs tests/voices-calls.test.mjs tests/automation-*.test.mjs tests/flight-purity.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(crc-sync): simulated flights fly their crossing altitudes, or say unable`

### Task 5: The clearance limit

**Files:** Create `src/flight/clearance-limit.js`, `tests/flight-clearance-limit.test.mjs`. Modify `src/flight/cleared-path.js` (`flownOn`, `clearedPath`), `src/traffic/dcs-pilot.js` (`keyOf`), `src/automation/center-duties.js` (`keep`). Test also in `tests/automation-center.test.mjs`, `tests/traffic-dcs.test.mjs`.

**Interfaces, produces:**
- `shortLimitOf(facts): string | null`: `clearance.values.limit` when it is a fix of the lateral route with route after it, else null
- `limitHold(route: string[], limit: string, pointOf): hold`, a stored hold: `turns: 'R'`, `legNm` and `legMin` null (the AIM's minute), `dir` the one of the eight nearest to the opposite of the course from the route's known fix before it; no such fix: `dir` null
- `clearedPath`: `fixes` end at the limit; `hold` is `limitHold` once the limit is the only fix left

**Kept on purpose:** a limit that is the last fix of the route does not hold. The overflights are cleared to their last fix, at the edge of the airspace, and fly out over it.

- [ ] **Step 1: Failing tests**: with the route `WESTA WESTB MIDAA MIDBB` (all on 35 N) and `C MIDAA`: `shortLimitOf` is `MIDAA`, `limitHold(...).dir` is `W`; `C MIDBB` and `C LTAG` give null. Flown for 40 minutes it stays within 15 NM of MIDAA, passes over it twice at least, and `flown.behind` never holds MIDAA; after `C MIDBB`, and equally after undoing `C MIDAA`, it is over MIDBB within 15 minutes. `onwardFixes` still names MIDBB. An automatic Center holding a flight with a short limit types `C MIDBB` as its next act; not while a human holds it. `traffic-dcs`: `C MIDAA` alone sends DCS a new way.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.** `flownOn` never puts the short limit behind the aircraft. `keyOf` adds `shortLimitOf(facts)`. In `keep`, before the other duties and with no offer open: `{ enter: `C ${route.at(-1)}` }`.
- [ ] **Step 4:** `nice -n 19 node --test tests/flight-clearance-limit.test.mjs tests/cleared-path.test.mjs tests/traffic-*.test.mjs tests/automation-*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(crc-sync): a simulated flight holds at its clearance limit`

### Task 6: Calls of the pilot's own

**Files:** Create `src/voices/own-calls.js`, `tests/voices-own-calls.test.mjs`. Modify `src/voices/calls.js` (first calls move out unchanged), `src/voices/phrases.js`, `src/voices/index.js`. The first-call tests move from `voices-calls.test.mjs` to the new file.

**Interfaces, produces:**
- `createOwnCalls({ pilots, calls, settings, clock, wallClock, random, log })` → `{ waiting(), over(id, { isSaid }), note(item), clear(), reportedFix(flightId): string | null }`. `voices/index.js` joins its `waiting()` with `calls.js`'s, sorted by `dueAt`, and hands the speaker both `over`s.
- `fixReportOf(fix, atMs, ctx): string | null`: `KEMER at one two three zero, flight level two four zero, turkish six four three.` (AIM 5-3-3 a 6)
- `ctx.leavingFix: string | null` for `readbackOf`: the reported fix when the clearance that ends the hold is read back; the route words end with `LEAVING <fix>` (AIM 5-3-3 a 7)

- [ ] **Step 1: Failing tests** on `voicesKit`: `H MIDAA W 10NM EFC 1130` at a human: one report when the aircraft is within 1.5 NM of MIDAA for the first time, with the time and altitude of that moment even when the call has to wait; none on the next lap; none with nobody human there. The hold given again with a later EFC: no second report. `C MIDAA`: the same report at the limit. `VIA MIDBB` in the hold: `Cleared via midbb, leaving midaa, turkish six four three.`; the same line before the fix was reached: without "leaving". After a restart in the hold it reports once more, as pilots still SENT call again.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Implement.** What was reported is kept per flight as the fix's name, and forgotten when the flight neither holds nor is limited there.
- [ ] **Step 4:** `nice -n 19 node --test tests/voices-*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(crc-sync): pilots report a holding fix, and leaving it`

### Task 7: The contract, and the documents

**Files:** Create `tests/pilot-contract.test.mjs`, `docs/adr/0214-…md`. Modify `docs/strip-commands.md` (a line on what a simulated pilot refuses), `CLAUDE.md` (the `src/flight/` paragraph), headers of ADR 0196 and 0197 (amended by 0214).

- [ ] **Step 1: The test.** Every command in the tables of `docs/strip-commands.md` (read as `strip-commands-doc.test.mjs` does; move that reading to `tests/helpers/strip-commands.mjs` for both) is typed on a fresh simulated flight on its route at a human's Position, its places replaced by the kit's points. The word comes from `parseEntry` and `pilotWord`. Then:

```js
const outcome = { CANNOT: () => refusal === 'PILOT_UNABLE',
  FLIES: () => refused || !sameValues(pathBefore, pathAfter),
  SAYS: () => refused || said !== null,
  NOTHING: () => refused || (sameValues(pathBefore, pathAfter) && said === null) };
```

  `path` is `clearedPath`; `said` is the readback once a `FLIES` is typed too, which must not be null. `refused` means refused for another reason; those commands are listed in the test, each with its code, so one that starts to be refused fails it. The test also counts that each `FLIES` and `SAYS` kind of the facts was reached at least once.
- [ ] **Step 2:** Run it. Expected: PASS; every failure is a fault to fix in its own task's file, not in the test.
- [ ] **Step 3:** Write ADR 0214 (the word, the refusal, crossings, limit, reports, "level", what the FAA check took out: climb-out in advance, `ENT` spoken) and the other documents.
- [ ] **Step 4: Before the merge**, once: both unit suites, `cd crc-sync && nice -n 19 npm test`, `cd crc-desktop && nice -n 19 npm test`. `npm run wire:record` must report no change of the wire.
- [ ] **Step 5: Commit** `docs: ADR 0214, what a simulated pilot does with every transition`

## Not in this step

First calls to an Approach or a Tower with position, ATIS and request; approach, landing, go-around, self-announced calls: step 3, with the first flight that lands. `src/traffic/phase.js` and orders by changed way: step 3 too; until something is released to DCS, a way sent twice does no harm. The two `CO` faults for players: step 2.
