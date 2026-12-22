import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import { createWeatherDomain } from '../src/domains/weather/domain.ts';
import { createHub } from '../src/stream/hub.ts';
import { DOCUMENTS, WEATHER } from './helpers/weather-documents.ts';

type Item = keyof typeof DOCUMENTS;
const SENDER: Record<Item, string> = {
  request: 'sourcedcs-web',
  plan: 'weather',
  forecast: 'weather',
  package: 'weather',
  start: 'sourcedcs-web',
  fields: 'crc-sync',
};
const ITEMS = Object.keys(SENDER) as Item[];
const NOW = new Date('2026-12-22T15:35:00Z');
const PRESET = {
  layers: [{ cover: 'BKN', baseOffsetM: 0, thicknessM: 2000 }],
  precipitation: 'RAIN',
  visibilityM: 4000,
  baseMinM: 840,
  baseMaxM: 2520,
};

type Rig = {
  db: Db;
  def: (item: string) => ItemDef;
  send: (item: string, value: unknown, app?: string) => Promise<Reply>;
};
type Reply = { status: number; error?: string; detail?: string };

async function withRig(fn: (rig: Rig) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const domain = createWeatherDomain({ now: () => NOW });
    const hub = createHub();
    const def = (item: string): ItemDef => {
      const found = domain.items[item];
      assert.ok(found !== undefined);
      return found;
    };
    const change = (item: string, app: string, body: unknown): Promise<Reply> =>
      submitChange(db, {
        domain: 'weather',
        item,
        def: def(item),
        app,
        actor: { sub: 'u-1', name: 'Admin' },
        body,
        hub,
      });
    const preset = await change('cloud-presets', 'admin', { op: 'put', key: 'Rain', record: PRESET });
    assert.equal(preset.status, 200, JSON.stringify(preset));
    await fn({ db, def, send: (item, value, app = SENDER[item as Item]) => change(item, app, { op: 'set', value }) });
  } finally {
    await db.close();
  }
}

test('each document has one sender, is NONE until it is stored, and is replaced whole', async () => {
  await withRig(async ({ db, def, send }) => {
    for (const item of ITEMS) {
      assert.deepEqual(await def(item).read(db), { state: 'NONE', reason: 'NOTHING_STORED' }, item);
      for (const app of ['weather', 'sourcedcs-web', 'crc-sync', 'admin'].filter((a) => a !== SENDER[item])) {
        assert.equal((await send(item, DOCUMENTS[item], app)).status, 403, `${item} from ${app}`);
      }
      const sent = await send(item, DOCUMENTS[item]);
      assert.equal(sent.status, 200, `${item}: ${JSON.stringify(sent)}`);
      assert.equal((await send(item, DOCUMENTS[item])).status, 200, `${item} again`);
      const answer = await def(item).read(db);
      assert.ok(answer.state === 'OK', item);
      assert.equal(answer.asOf, NOW.toISOString());
    }
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from sot_weather.documents');
    assert.equal(rows[0]?.n, ITEMS.length);
  });
});

test('a request carries who sent it and when; its cloud base lies in the range of its preset', async () => {
  await withRig(async ({ db, def, send }) => {
    await send('request', DOCUMENTS.request);
    const answer = await def('request').read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, { ...DOCUMENTS.request, at: NOW.getTime(), by: 'Admin' });

    const withClouds = (clouds: unknown) => ({
      ...DOCUMENTS.request,
      weather: { ...DOCUMENTS.request.weather, clouds },
    });
    const low = await send('request', withClouds({ preset: 'Rain', baseM: 300 }));
    assert.equal(low.status, 400);
    assert.equal(low.error, 'Cloud base out of range: 2800 ft to 8300 ft MSL');
    assert.equal((await send('request', withClouds({ preset: 'Nothing', baseM: 1000 }))).status, 400);
    assert.equal((await send('request', withClouds(null))).status, 200);
    assert.equal((await send('request', { ...DOCUMENTS.request, at: 5 })).status, 400);
    assert.equal((await send('request', { id: 'r-2', kind: 'REROLL' })).status, 200);
  });
});

test('plan and forecast answer with the sky as layers and the visibility the rain leaves', async () => {
  await withRig(async ({ db, def, send }) => {
    await send('plan', DOCUMENTS.plan);
    await send('forecast', DOCUMENTS.forecast);
    const seen = {
      ...WEATHER,
      visibilityM: 4000,
      sky: { state: 'OK', layers: [{ cover: 'BKN', baseM: 1000, thicknessM: 2000 }], precipitation: 'RAIN' },
    };
    const plan = await def('plan').read(db);
    assert.ok(plan.state === 'OK');
    assert.deepEqual((plan.value as { days: { weather: unknown }[] }).days[0]?.weather, seen);
    const forecast = await def('forecast').read(db);
    assert.ok(forecast.state === 'OK');
    assert.deepEqual((forecast.value as { segments: { weather: unknown }[] }).segments[0]?.weather, seen);

    await send('forecast', {
      ...DOCUMENTS.forecast,
      segments: [{ fromZuluMs: 0, weather: { ...WEATHER, clouds: null } }],
    });
    const clear = await def('forecast').read(db);
    assert.ok(clear.state === 'OK');
    const [first] = (clear.value as { segments: { weather: { sky: unknown } }[] }).segments;
    assert.deepEqual(first?.weather.sky, { state: 'OK', layers: [], precipitation: 'NONE' });
  });
});

test('a value out of its shape is refused with the path, and nothing of it is stored', async () => {
  await withRig(async ({ db, def, send }) => {
    const { package: pack, plan, start } = DOCUMENTS;
    const [day] = pack.days;
    const bad: [Item, unknown, RegExp][] = [
      ['plan', { ...plan, days: [] }, /value\.days/],
      ['plan', { ...plan, extra: 1 }, /unknown key extra/],
      ['package', { ...pack, days: [{ ...day, fog: [{ zuluS: 'now' }] }] }, /fog\[0\]/],
      ['package', { ...pack, days: [{ ...day, table: '["a"] = os.execute(1)' }] }, /table/],
      ['package', { ...pack, sunset: {} }, /sunset/],
      ['start', { ...start, mode: 'OTHER' }, /value\.mode/],
      ['fields', { ...DOCUMENTS.fields, fields: { ltag: {} } }, /value\.fields/],
    ];
    for (const [item, value, detail] of bad) {
      const reply = await send(item, value);
      assert.equal(reply.status, 400, item);
      assert.match(reply.detail ?? '', detail);
      assert.equal((await def(item).read(db)).state, 'NONE');
    }
  });
});
