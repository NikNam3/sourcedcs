# ATIS Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The automatic ATIS stays right while the weather moves: it says when its observation was made, takes a new
letter only when a new observation is due, and reports the lower visibility of DCS's rain presets.

**Architecture:** One chain: `sim.weather` -> live observation (`field-observations.js`, as today) -> **official
observation** (new: frozen when made, replaced on the routine interval or when an FMH-1 special is due) -> ATIS text,
and in plan 4 the METAR. The official observation is kept in memory only. The rain visibility is part of the SOT's
`weather.cloud-presets` record and is applied in `sim.weather`, so crc-sync needs no rule for it.

**Tech Stack:** crc-sync: CommonJS, `node:test` (`.mjs`). SOT: TypeScript with Node type stripping, `node:test`, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-22-dynamic-weather-design.md`, §9 (all), §5 "What DCS can show", §11 step 1.
Steps 2 to 5 of §11 (weather service, tool on the DCS machine, METAR and TAF, the two pages) each get their own plan.

## Does this duplicate any existing or new system?

| Piece | Verdict |
| --- | --- |
| `atis/official-observations.js` (new) | The one place that decides when an observation is made. It takes `observationSlot` over from `letter.js` (its only user) and works out no weather. Plan 4's METAR asks it too, whether the ATIS is on the air or not. |
| `field-observations.js` (live, each minute) | Stays, and is the only source of the official one. The airport panel, the PAR and the runway pick need the wind of now. |
| `letterFor`, the `atis` fact | Unchanged: a changed key is the next letter. |
| Rain visibility | Goes into the existing preset record and the existing `sim.weather.visibilityM`; no new item, no new field on the wire, no change in crc-sync. |
| Updating the live preset records | The existing `--resume` (check), `delete` and import. No new import mode. |

**Review goals (human, 2026-12-22), for this plan and for the review of the branch:**
1. No duplicated structure: one place per rule and per stored value.
2. No unnecessarily complicated wiring: data goes one way, no service calls another, and nothing is unpacked from a
   place that was made for something else.

## Global Constraints

- Special observation (spec §9): "visibility through 3, 2, 1 or 1/2 SM, ceiling through 3,000, 1,500, 1,000 or 500 ft,
  or a kind of weather starting or ending."
- "A runway change gives a new letter at once, as now."
- "An observation shall carry the time it was made."
- The SOT is the hub: no service calls another.
- Both unit suites run before the branch is done: crc-sync and crc-desktop; for the SOT also typecheck, lint, format.
- Nothing is deployed, and nothing is sent to the live SOT, without the human's approval.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Commit by path:
  `crc-sync/tools/soak/` is not ours.

## Review Focus

1. The mission restarts within the same hour with other weather: a new observation, never the old mission's (Task 1).
2. The mission clock is corrected back a second just after the hour: no extra letters (Task 1).
3. crc-sync restarts while the ATIS is on the air: the next letter with an observation of now, no throw (Task 2).
4. The mission time is lost and comes back: the same letter, and no observation made on wall time (Task 2).
5. A preset record from before the new fields: still valid, and the ATIS says the mission's visibility (Tasks 3, 4).

---

### Task 1: When an observation is made

**Files:**
- Create: `crc-sync/src/atis/official-observations.js`
- Modify: `crc-sync/src/atis/letter.js` (`observationSlot` and its comment move out)
- Test: `crc-sync/tests/atis-official-observations.test.mjs`; the slot test moves there from `tests/atis-letter.test.mjs`

**Interfaces:**
- Consumes: `observations.of(icao)` (`field-observations.js`), `directory.atisObservationMin(icao)`.
- Produces:
  - `observationSlot(zuluMs, minutes)`, moved unchanged
  - `specialDue(before: Observation, now: Observation): boolean`
  - `createOfficialObservations({ observations, directory, missionId: () => string|null, clock }).of(icao)`:
    `{ observedAt: number, observation: Observation } | null`, null without a live observation. While nothing is due it
    returns the same object. Ask it only while there is mission time.

- [ ] **Step 1: Write the failing tests**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { specialDue, createOfficialObservations } = require('../src/atis/official-observations.js');

const obs = ({ sm = 10, less = false, ceilingFt = null, wx = [], speedKt = 5 } = {}) => ({
  wind: { calm: false, fromTrue: 230, fromMagnetic: 225, speedKt, gustKt: null }, visibility: { sm, less },
  presentWeather: wx, sky: { state: 'OK', clear: ceilingFt === null, obscured: false, layers: [], ceilingFt },
  temperatureC: 20, altimeterInHg: 29.92, qnhHpa: 1013, qfeHpa: 1006,
});
const T = (h, m, s = 0) => Date.UTC(2026, 11, 22, h, m, s);
/** A keeper that made its first observation at 10:00, with what it reads. */
function kit({ at = T(10, 0), minutes = 60 } = {}) {
  const s = { now: at, live: obs(), mission: 'm1' };
  const keeper = createOfficialObservations({
    observations: { of: () => s.live }, directory: { atisObservationMin: () => minutes }, missionId: () => s.mission, clock: { now: () => s.now },
  });
  return { s, first: keeper.of('LTAG'), of: () => keeper.of('LTAG') };
}

test('a special is due when the visibility passes 3, 2, 1 or 1/2 SM, down or up', () => {
  const vis = (a, b) => specialDue(obs({ sm: a }), obs({ sm: b }));
  for (const [a, b] of [[3, 2.75], [2.75, 3], [2, 1.75], [1, 0.75], [0.5, 0.25], [0.25, 10]]) assert.equal(vis(a, b), true, `${a} to ${b}`);
  for (const [a, b] of [[10, 3], [2.75, 2], [1.75, 1], [0.75, 0.5]]) assert.equal(vis(a, b), false, `${a} to ${b}`);
  assert.equal(specialDue(obs({ sm: 0.25 }), obs({ sm: 0.25, less: true })), false);
});

test('a special is due when the ceiling passes 3,000, 1,500, 1,000 or 500 ft; no ceiling is above them all', () => {
  const cig = (a, b) => specialDue(obs({ ceilingFt: a }), obs({ ceilingFt: b }));
  for (const [a, b] of [[3000, 2900], [2900, 3000], [1500, 1400], [1000, 900], [500, 400], [null, 2500], [0, null]]) assert.equal(cig(a, b), true, `${a} to ${b}`);
  for (const [a, b] of [[null, 3000], [2900, 1500], [900, 500]]) assert.equal(cig(a, b), false, `${a} to ${b}`);
});

test('a special is due when a kind of weather starts or ends; wind and temperature alone make none', () => {
  assert.equal(specialDue(obs(), obs({ wx: ['MIST'] })), true);
  assert.equal(specialDue(obs({ wx: ['FOG'] }), obs({ wx: ['MIST'] })), true);
  assert.equal(specialDue(obs({ wx: ['RAIN'] }), obs({ wx: ['RAIN'] })), false);
  assert.equal(specialDue(obs({ speedKt: 5 }), obs({ speedKt: 15 })), false);
});

test('the first observation carries the whole minute it is made in; no live one, none', () => {
  const { s, first, of } = kit({ at: T(10, 5, 42) });
  assert.deepEqual(first, { observedAt: T(10, 5), observation: obs() });
  s.live = null;
  assert.equal(of(), null);
});

test('nothing due: the same object, though the live one moved a step', () => {
  const { s, first, of } = kit();
  s.now = T(10, 20); s.live = obs({ sm: 4 });
  assert.equal(of(), first);
});

test('a special, or the next routine time, is a new observation of now', () => {
  const a = kit(); a.s.now = T(10, 20); a.s.live = obs({ sm: 2 });
  assert.deepEqual(a.of(), { observedAt: T(10, 20), observation: obs({ sm: 2 }) });
  const b = kit(); b.s.now = T(11, 0, 1);
  assert.equal(b.of().observedAt, T(11, 0));
  const c = kit({ minutes: 30 }); c.s.now = T(10, 31);
  assert.equal(c.of().observedAt, T(10, 31));
});

test("another mission never keeps the last one's observation, in the same hour too", () => {
  const { s, of } = kit();
  s.now = T(10, 20); s.mission = 'm2'; s.live = obs({ speedKt: 15 });
  assert.deepEqual(of(), { observedAt: T(10, 20), observation: obs({ speedKt: 15 }) });
});

test('a clock corrected back by up to a minute changes nothing; further back is a new observation', () => {
  const { s, first, of } = kit({ at: T(11, 0) });
  s.now = T(10, 59, 59);
  assert.equal(of(), first);
  s.now = T(10, 58, 59);
  assert.equal(of().observedAt, T(10, 58));
});
```

- [ ] **Step 2: Run them, see them fail**

Run in `crc-sync/`: `node --import ./tests/helpers/isolate-state.mjs --test tests/atis-official-observations.test.mjs`
Expected: FAIL, `Cannot find module '../src/atis/official-observations.js'`

- [ ] **Step 3: Implement** `crc-sync/src/atis/official-observations.js` with a header comment citing FMH-1 and the spec,
  one held observation per field with the mission it was made in. A value has passed a limit when the number of limits *above* it (`value < limit`) differs;
  `less` counts as 0 SM and a `null` ceiling as Infinity. A new one is due when: none is held; the mission differs; the
  slot of now is *later* than the slot of `observedAt`; now is more than 60,000 ms before `observedAt`; or
  `specialDue`.

- [ ] **Step 4: Run them, see them pass** (same command; 9 pass with the moved slot test). `loop.js` now takes
  `observationSlot` from the new file; `npm test` has 0 fail.

- [ ] **Step 5: Commit** by path: `feat(atis): when an official observation is made (FMH-1 routine and special)`

### Task 2: The ATIS broadcasts the official observation

**Files:**
- Modify: `crc-sync/src/atis/loop.js`, `crc-sync/src/app/atis-wiring.js`
- Modify: `docs/adr/0189-the-runway-in-use-and-the-automatic-atis.md` (the letter bullets), `CLAUDE.md` (`src/atis/`)
- Test: `crc-sync/tests/atis-loop.test.mjs`

**Interfaces:**
- Consumes: `createOfficialObservations` (Task 1).
- Produces: `createAtisLoop(d)` takes one more dependency, `d.official: { of(icao) }`, and reads the live `observations`
  only for on or off the air and the airport. The fact's `key` is
  `JSON.stringify({ observedAt, observation, ends, closed })`; nothing ever reads it back.

- [ ] **Step 1: Change and add the tests.** `kit()` builds the real `createOfficialObservations` from its own stand-ins
  (`missionId: () => 'm1'`) and passes it as `official`. Building keeper and loop is a function `newLoop()` that `kit()`
  also returns, so a test can start a second one on the same world. In the first test the time is now
  `ONE ZERO ZERO FIVE ZULU` and `observedAt` `Date.UTC(2016, 5, 21, 10, 5)`. In the mission-time test the clock also
  jumps to `Date.UTC(2026, 11, 22, 20, 0)` while the source is `WALL` and back with `MISSION_HELD`; its assertions stay.
  Add:

```js
const MIN = 60_000;
const vis = (sm) => ({ ...OBS, visibility: { sm, less: false } });

test('visibility sliding between limits keeps the letter and the text; through 3 SM it is a new one, with its own time', () => {
  const { s, loop } = kit();
  loop.tick();
  s.zulu += 10 * MIN; s.obs = vis(4); loop.tick();
  assert.deepEqual(s.applied, ['broadcast A']);
  assert.match(s.plays.at(-1).text, /VISIBILITY ONE ZERO\./);
  s.zulu += 5 * MIN; s.obs = vis(2.75); loop.tick();
  assert.deepEqual(s.applied, ['broadcast A', 'broadcast B']);
  assert.match(s.plays.at(-1).text, /\nONE ZERO TWO ZERO ZULU\.\n/);
  assert.match(s.plays.at(-1).text, /VISIBILITY TWO AND THREE QUARTERS\./);
});

test('a runway change between observations is a new letter with the same observation and time', () => {
  const { s, w, loop } = kit();
  loop.tick();
  s.zulu += 10 * MIN; s.obs = vis(4);
  w.places['LTAG/23'].facts.runwayUse.values.approach = 'ILS';
  loop.tick();
  assert.deepEqual(s.applied, ['broadcast A', 'broadcast B']);
  assert.match(s.plays.at(-1).text, /\nONE ZERO ZERO FIVE ZULU\.\n[^]*VISIBILITY ONE ZERO\./);
});

test('after a crc-sync restart the ATIS goes on with the next letter and an observation of now', () => {
  const { s, loop, newLoop } = kit();
  loop.tick();
  s.zulu += 10 * MIN; s.obs = vis(4);
  newLoop().tick();
  assert.deepEqual(s.applied, ['broadcast A', 'broadcast B']);
  assert.match(s.plays.at(-1).text, /\nONE ZERO ONE FIVE ZULU\.\n[^]*VISIBILITY FOUR\./);
});
```

- [ ] **Step 2: Run `tests/atis-loop.test.mjs`** (command as in Task 1). Expected: the changed first test and the new
  tests FAIL.

- [ ] **Step 3: Implement.** In `plan()`, after the on-air decision, take `official.of(field)` for the key, `observedAt`
  and the text. `atis-wiring.js` builds the keeper with `missionId: () => d.missionSession.missionId()` and the mission
  clock, and passes it to the loop.

- [ ] **Step 4: Run crc-sync's whole suite:** `npm test`. Expected: 0 fail.

- [ ] **Step 5: Amend ADR 0189 and `CLAUDE.md`:** the routine interval, the specials and their limits, the time said is
  the time made, the panel still shows the live observation, a crc-sync restart makes a new one. Date it 2026-12-22.

- [ ] **Step 6: Commit** by path: `fix(atis): the ATIS says when its observation was made, and takes a new letter only when one is due`

### Task 3: The preset record gains the rain's visibility and the allowed base

**Files:**
- Modify: `sot/src/domains/weather/validate.ts`, `sot/tools/cloud-presets/convert.ts`,
  `sot/tools/cloud-presets/shipped.json` (generated)
- Test: `sot/tests/weather.test.ts`, `sot/tests/cloud-presets-convert.test.ts`, `sot/tests/import-cloud-presets.test.ts`

**Interfaces:**
- Produces: `CloudPreset = { layers; precipitation; visibilityM?: number; baseMinM?: number; baseMaxM?: number }`,
  metres. All three are optional, so the records on the live server stay valid; an absent one is left out of the
  rebuilt record. The base range is for plan 2; it goes in now so that the live records change once.

**The visibility (decided here, from DCS's own titles; to be checked by hand on the server):** the middle of the
title's `VIS a-bKM`; a rain preset whose title gives none, 5,000 m; a preset without rain, none.

- [ ] **Step 1: Write the failing tests**
  - `weather.test.ts`: `{ ...PRESET, visibilityM: 4000, baseMinM: 420, baseMaxM: 2940 }` is accepted and rebuilt equal.
    Refused, detail matching the name: `visibilityM: 0`; `baseMinM: -1` with `baseMaxM: 10`; `baseMinM: 500` with
    `baseMaxM: 400`; `baseMinM: 0` without `baseMaxM`.
  - `cloud-presets-convert.test.ts`: give both visible presets of `FILE` `presetAltMin = 420.00, presetAltMax = 2940.00`
    and RainyPreset1 the `readableName` `'28 ##'.._('Overcast with Rain \\nMETAR: VIS 3-5KM RA')`. Preset9's expected
    record gains `baseMinM: 420, baseMaxM: 2940` and no `visibilityM`. RainyPreset1 has `visibilityM: 4000`. A rain
    preset without `VIS` in its title has 5000. A preset without `presetAltMin` is a fault naming it. The base range is
    read after the layers, so the existing fault tests keep their messages.
  - `import-cloud-presets.test.ts`, on the shipped file:

```ts
test("the shipped presets carry DCS's allowed base, and the rain ones a visibility", () => {
  const vis = Object.fromEntries(Object.entries(shipped).flatMap(([k, r]) => ('visibilityM' in r ? [[k, r['visibilityM']]] : [])));
  assert.deepEqual(vis, {
    NEWRAINPRESET4: 5000, RainyPreset1: 4000, RainyPreset2: 3000, RainyPreset3: 4000,
    RainyPreset4: 5000, RainyPreset5: 5000, RainyPreset6: 5000,
  });
  for (const [key, r] of Object.entries(shipped)) assert.ok('baseMinM' in r && 'baseMaxM' in r, key);
  assert.equal(shipped['RainyPreset1']?.['baseMinM'], 420);
});
```

- [ ] **Step 2: Run them** in `sot/`:
  `node --test tests/weather.test.ts tests/cloud-presets-convert.test.ts tests/import-cloud-presets.test.ts`
  Expected: the new assertions FAIL.

- [ ] **Step 3: Implement** the three fields in `validatePreset` and `convertPreset`, then regenerate:
  `node tools/cloud-presets/from-clouds-lua.ts /home/nklx/dev/personal/dcs-data/extracted/clouds.lua > /tmp/p.json && mv /tmp/p.json tools/cloud-presets/shipped.json`
  (expected on stderr: `34 presets`). `git diff` shows added fields only, no changed layer.

- [ ] **Step 4: Run them again.** Expected: PASS. Then `npm run typecheck && npm run lint && npm run format:check`.

- [ ] **Step 5: Commit** by path: `feat(sot): cloud presets carry the rain's visibility and the allowed cloud base`

### Task 4: `sim.weather` applies it

**Files:**
- Modify: `sot/src/sim/weather/sky.ts`, `sot/src/sim/weather/weather-tracker.ts`
- Modify: `infra/RUNBOOK.md` ("Cloud presets"), `docs/adr/0188-the-missions-weather-lives-in-the-sot.md`
- Test: `sot/tests/sim-weather.test.ts`

**Interfaces:**
- Consumes: `CloudPreset.visibilityM` (Task 3).
- Produces:
  - `presetVisibilityM(clouds: MissionClouds, presets: ReadonlyMap<string, CloudPreset>): number | null` in `sky.ts`
  - `sim.weather`'s `visibilityM` is the smaller of the mission's and the preset's. Its shape does not change.

- [ ] **Step 1: Write the failing tests**
  With a stored RainyPreset1 record that has `visibilityM: 4000`, a mission of
    `visibilityM` 80000 answers 4000 and a mission of 2000 answers 2000; with a record without the field, the
    mission's own. (Send the record as the existing preset test does; set the mission's visibility through `RAW`'s own
    field for it, `tests/helpers/mission-weather.ts`.)

- [ ] **Step 2: Run it, see the new test FAIL** (`node --test tests/sim-weather.test.ts` in `sot/`).

- [ ] **Step 3: Implement** `presetVisibilityM` and use it in the tracker's `answer()`; read the presets once there.

- [ ] **Step 4: Run the SOT's whole check:** `npm test && npm run typecheck && npm run lint && npm run format:check`.
  Expected: 0 fail.

- [ ] **Step 5: Docs.** RUNBOOK, updating records that are already stored, with the tools that exist: **before** the
  deploy `import-cloud-presets.ts --resume` must print `weather.cloud-presets 34` (a record changed by hand is named
  and stops here: decide on it first). **After** the deploy, delete the 34 with `send.ts weather cloud-presets
  '{"op":"delete","key":"<name>"}'` in a shell loop over the keys of `shipped.json`, then import as the first time.
  For that minute the ATIS of a preset mission is off the air (`no preset record`). Until it is done, the ATIS says the
  mission's own visibility in rain, as today. ADR 0188: the three fields, where the visibility comes from,
  that `sim.weather` applies it, and that it is not yet checked on the server.

- [ ] **Step 6: Run the other suites:** `npm test` in `crc-sync/`, and crc-desktop's unit suite. Expected: 0 fail.

- [ ] **Step 7: Commit** by path: `fix(sot): the visibility in DCS's rain presets reaches the ATIS`

## After the last task

A review of the whole branch, then a pull request for the human. **With the human's approval only:** the check, the deploy and
the renewal of the preset records (RUNBOOK). **By hand on the server:** the visibility seen in a rain preset against the ATIS.
