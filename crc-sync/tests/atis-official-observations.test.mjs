// A field's official observation (docs/adr/0189): the live one frozen when it is made, replaced at the routine time, on an
// FMH-1 special or for another mission.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { observationSlot, specialDue, createOfficialObservations } = require('../src/atis/official-observations.js');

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

test('the observation slot: the routine observation the time falls in, by the field interval', () => {
  const at = Date.UTC(2016, 5, 21, 10, 47);
  assert.equal(observationSlot(at, 60), Date.UTC(2016, 5, 21, 10, 0));
  assert.equal(observationSlot(at, 30), Date.UTC(2016, 5, 21, 10, 30));
});
