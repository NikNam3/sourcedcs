import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createWeatherDomain } from '../src/domains/weather/domain.ts';
import { createWeatherTracker, WEATHER_TOPIC, type WeatherTracker } from '../src/sim/weather/weather-tracker.ts';
import { createHub, type ChangeEvent, type Hub } from '../src/stream/hub.ts';
import { RAW } from './helpers/mission-weather.ts';

type Rig = {
  db: Db;
  hub: Hub;
  weather: WeatherTracker;
  events: ChangeEvent[];
  setMission: (id: string | null) => void;
};

async function withRig(fn: (rig: Rig) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const hub = createHub();
    const events: ChangeEvent[] = [];
    hub.subscribe([WEATHER_TOPIC], (e) => events.push(e));
    let mission: string | null = 'm1';
    const weather = createWeatherTracker({
      db,
      hub,
      missionId: () => mission,
      wallNow: () => Date.parse('2026-12-21T10:00:00Z'),
    });
    try {
      await fn({ db, hub, weather, events, setMission: (id) => (mission = id) });
    } finally {
      weather.stop();
    }
  } finally {
    await db.close();
  }
}

test('no mission, or no weather read for it, answers NONE', async () => {
  await withRig(async ({ weather, setMission }) => {
    assert.deepEqual(await weather.answer(), { state: 'NONE', reason: 'NO_WEATHER' });
    setMission(null);
    assert.deepEqual(await weather.answer(), { state: 'NONE', reason: 'NO_MISSION' });
  });
});

test("a load's weather is the mission's answer, with the sky resolved; a new mission answers NONE until its load", async () => {
  await withRig(async ({ weather, events, setMission }) => {
    await weather.noteLoad(RAW);
    const a = await weather.answer();
    assert.ok(a.state === 'OK');
    assert.equal(a.asOf, '2026-12-21T10:00:00.000Z');
    assert.equal(a.value.missionId, 'm1');
    assert.deepEqual(a.value.wind, { fromDegTrue: 270, speedMps: 5, turbulenceMps: 2 });
    assert.deepEqual(a.value.sky, {
      state: 'OK',
      layers: [{ cover: 'BKN', baseM: 900, thicknessM: 300 }],
      precipitation: 'RAIN',
    });
    assert.equal(a.value.qnhHpa, 1013.25);
    assert.deepEqual(
      events.map((e) => e.payload),
      [{ missionId: 'm1' }],
    );
    setMission('m2');
    assert.deepEqual(await weather.answer(), { state: 'NONE', reason: 'NO_WEATHER' });
  });
});

test('the same weather loaded again for the same mission is no change; a failed Eval changes nothing', async () => {
  await withRig(async ({ weather, events }) => {
    await weather.noteLoad(RAW);
    await weather.noteLoad(RAW);
    await weather.noteLoad(undefined);
    assert.equal(events.length, 1);
    assert.equal((await weather.answer()).state, 'OK');
  });
});

test('an unreadable weather answers NONE WEATHER_UNREADABLE, never an old weather', async () => {
  await withRig(async ({ weather, events }) => {
    await weather.noteLoad(RAW);
    await weather.noteLoad({ ...RAW, qnh: 'x' });
    assert.deepEqual(await weather.answer(), { state: 'NONE', reason: 'WEATHER_UNREADABLE' });
    assert.equal(events.length, 2);
  });
});

test('a preset sky is unknown until its record is sent, and the send is announced on sim.weather', async () => {
  await withRig(async ({ db, hub, weather, events }) => {
    await weather.noteLoad({ ...RAW, clouds: { base: 1000, preset: 'Preset3' } });
    const before = await weather.answer();
    assert.ok(before.state === 'OK');
    assert.deepEqual(before.value.sky, { state: 'UNKNOWN', reason: 'NO_PRESET_RECORD', preset: 'Preset3' });
    const presets = createWeatherDomain().items['cloud-presets'];
    assert.ok(presets !== undefined);
    const sent = await submitChange(db, {
      domain: 'weather',
      item: 'cloud-presets',
      def: presets,
      app: 'admin',
      actor: { sub: null, name: 'admin' },
      body: {
        op: 'put',
        key: 'Preset3',
        record: { layers: [{ cover: 'FEW', baseOffsetM: 0, thicknessM: 200 }], precipitation: 'NONE' },
      },
      hub,
    });
    assert.equal(sent.status, 200);
    await weather.settled();
    const after = await weather.answer();
    assert.ok(after.state === 'OK');
    assert.deepEqual(after.value.sky, {
      state: 'OK',
      layers: [{ cover: 'FEW', baseM: 1000, thicknessM: 200 }],
      precipitation: 'NONE',
    });
    assert.equal(events.length, 2);
  });
});
