// The sim.weather follower (src/sim/weather-follower.js): the collection follower on sim.weather, answering a mission's
// weather only for the mission crc-sync is in.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { createWeatherFollower } = await import('../src/sim/weather-follower.js');

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

function fakeSot(answer) {
  const f = { topics: null, handlers: null };
  f.sot = {
    get: async (domain, item) => { assert.deepEqual([domain, item], ['sim', 'weather']); return f.answer; },
    subscribe: (topics, handlers) => { f.topics = topics; f.handlers = handlers; return { close() {} }; },
  };
  f.answer = answer;
  return f;
}

const WEATHER = { missionId: 'm1', qnhHpa: 1013.25 };

test("the weather is the follower's only for the mission it belongs to, and every answer is handed on", async () => {
  let mission = 'm1';
  const seen = [];
  const f = fakeSot({ state: 'OK', value: WEATHER, asOf: '2026-12-21T10:00:00.000Z' });
  const follower = createWeatherFollower({ missionId: () => mission, onAnswer: () => seen.push('answer') });
  assert.equal(follower.weather(), null, 'not started');
  follower.start(f.sot);
  assert.deepEqual(f.topics, ['sim.weather']);
  f.handlers.onChange({});
  await settle();
  assert.deepEqual(follower.weather(), WEATHER);
  assert.deepEqual(seen, ['answer']);
  mission = 'm2';
  assert.equal(follower.weather(), null, "another mission's weather is no weather");
  follower.stop();
  assert.equal(follower.weather(), null);
});

test('a NONE answer is no weather, and says why', async () => {
  const f = fakeSot({ state: 'NONE', reason: 'NO_WEATHER' });
  const follower = createWeatherFollower({ missionId: () => 'm1' });
  follower.start(f.sot);
  f.handlers.onChange({});
  await settle();
  assert.equal(follower.weather(), null);
  assert.equal(follower.reason(), 'NO_WEATHER');
});

test('an old answer of the same mission still counts: the briefing weather does not change in a mission', async () => {
  const f = fakeSot({ state: 'OK', value: WEATHER, asOf: '2026-12-21T10:00:00.000Z', old: true });
  const follower = createWeatherFollower({ missionId: () => 'm1' });
  follower.start(f.sot);
  f.handlers.onChange({});
  await settle();
  assert.deepEqual(follower.weather(), WEATHER);
});

test('without a SOT there is no weather, and the reason says so', () => {
  const follower = createWeatherFollower({ missionId: () => 'm1' });
  follower.start(null);
  assert.equal(follower.weather(), null);
  assert.equal(follower.reason(), 'NO_ANSWER');
});
