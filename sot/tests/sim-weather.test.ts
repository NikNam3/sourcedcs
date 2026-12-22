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
  setOffset: (hours: number | null) => void;
};

async function withRig(fn: (rig: Rig) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const hub = createHub();
    const events: ChangeEvent[] = [];
    hub.subscribe([WEATHER_TOPIC], (e) => events.push(e));
    let mission: string | null = 'm1';
    let offset: number | null = 3;
    const weather = createWeatherTracker({
      db,
      hub,
      missionId: () => mission,
      utcOffsetHours: () => offset,
      wallNow: () => Date.parse('2026-12-21T10:00:00Z'),
    });
    try {
      await fn({ db, hub, weather, events, setMission: (id) => (mission = id), setOffset: (h) => (offset = h) });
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

test("the fog's keys are answered in Zulu by the theater's offset; an unknown offset answers NONE NO_UTC_OFFSET", async () => {
  await withRig(async ({ weather, setOffset }) => {
    const start = { date: { Day: 27, Year: 2026, Month: 8 }, start_time: 25200 };
    await weather.noteLoad(
      { ...RAW, fog2: { mode: 4, manual: [{ thickness: 310, time: 1200, visibility: 12000 }] } },
      start,
    );
    const a = await weather.answer();
    assert.ok(a.state === 'OK');
    assert.deepEqual(a.value.fog, {
      keys: [{ atZuluMs: Date.parse('2026-08-27T04:20:00Z'), visibilityM: 12000, thicknessM: 310 }],
    });
    setOffset(null);
    assert.deepEqual(await weather.answer(), { state: 'NONE', reason: 'NO_UTC_OFFSET' });
  });
});

test('a mission without fog answers with no offset known', async () => {
  await withRig(async ({ weather, setOffset }) => {
    setOffset(null);
    await weather.noteLoad(RAW);
    const a = await weather.answer();
    assert.ok(a.state === 'OK');
    assert.equal(a.value.fog, null);
  });
});

test("the visibility is the worse of the mission's and the preset's rain; a record that gives none leaves the mission's", async () => {
  await withRig(async ({ db, hub, weather }) => {
    const def = createWeatherDomain().items['cloud-presets'];
    assert.ok(def !== undefined);
    const record = { layers: [{ cover: 'OVC', baseOffsetM: 0, thicknessM: 900 }], precipitation: 'RAIN' };
    const put = (value: Record<string, unknown>) =>
      submitChange(db, {
        domain: 'weather',
        item: 'cloud-presets',
        def,
        app: 'admin',
        actor: { sub: null, name: 'admin' },
        body: { op: 'put', key: 'RainyPreset1', record: value },
        hub,
      });
    const seen = async (distance: number): Promise<number> => {
      await weather.noteLoad({ ...RAW, visibility: { distance }, clouds: { base: 1000, preset: 'RainyPreset1' } });
      const a = await weather.answer();
      assert.ok(a.state === 'OK');
      return a.value.visibilityM;
    };
    assert.equal((await put(record)).status, 200);
    assert.equal(await seen(80_000), 80_000);
    assert.equal((await put({ ...record, visibilityM: 4000 })).status, 200);
    assert.equal(await seen(80_000), 4000);
    assert.equal(await seen(2000), 2000);
  });
});
