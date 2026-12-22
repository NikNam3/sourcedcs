// The service against the SOT's own weather items on its test database: what it sends is what the SOT takes.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Known, SotClient } from 'sot-client';

import { submitChange } from '../../sot/src/changes.ts';
import { migrate } from '../../sot/src/db/migrate.ts';
import { createPgliteDb } from '../../sot/src/db/pglite.ts';
import type { ItemDef } from '../../sot/src/domains/registry.ts';
import { createWeatherDomain } from '../../sot/src/domains/weather/domain.ts';
import { createHub } from '../../sot/src/stream/hub.ts';
import { createWeatherService } from '../src/service.ts';
import type { Forecast, Plan } from '../src/types.ts';
import { PRESETS } from './helpers.ts';

const at = (text: string): number => Date.parse(text);

test('it fills the SOT, sends only what changed, follows a request to its start, and waits out an outage', async () => {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    let now = at('2026-12-22T15:35:00Z');
    const { items } = createWeatherDomain({ now: () => new Date(now) });
    const hub = createHub();
    const def = (item: string): ItemDef => {
      const found = items[item];
      assert.ok(found !== undefined, item);
      return found;
    };
    const actor = { sub: null, name: 'Admin' };
    const change = (app: string, item: string, body: unknown) =>
      submitChange(db, { domain: 'weather', item, def: def(item), app, actor, body, hub });
    const put = (app: string, item: string, value: unknown) => change(app, item, { op: 'set', value });
    for (const [key, record] of PRESETS) {
      assert.equal((await change('admin', 'cloud-presets', { op: 'put', key, record })).status, 200, key);
    }

    let down = false;
    const sent: string[] = [];
    const errors: string[] = [];
    const sot = {
      get: async (domain: string, item: string) => {
        if (down) return { state: 'NONE', reason: 'UNREACHABLE' };
        return domain === 'weather' ? await def(item).read(db) : { state: 'NONE', reason: 'NO_MISSION' };
      },
      send: async (_domain: string, item: string, body: unknown) => {
        sent.push(item);
        const { status, ...reply } = await change('weather', item, body);
        return status === 200 ? { ok: true, seq: 1 } : { ok: false, status, error: 'refused', ...reply };
      },
      subscribe: () => ({ close: () => undefined }),
    } as unknown as SotClient;
    const service = createWeatherService({
      sot,
      restartHourZ: 6,
      now: () => now,
      newSeed: () => 7,
      log: { info: () => undefined, error: (text) => errors.push(text) },
    });
    const read = async <T>(item: string): Promise<T> => {
      const known = (await def(item).read(db)) as Known<T>;
      assert.ok(known.state === 'OK', item);
      return known.value;
    };

    await service.run();
    assert.deepEqual(errors, []);
    assert.deepEqual(sent.splice(0), ['package', 'plan', 'forecast']);
    now += 60_000;
    await service.run();
    assert.deepEqual(sent.splice(0), [], 'nothing changed, nothing is sent');

    await put('sourcedcs-web', 'request', { id: 'r-1', kind: 'REROLL' });
    await service.run();
    assert.deepEqual(sent.splice(0), ['package', 'plan', 'forecast']);
    assert.notEqual((await read<Forecast>('forecast')).amendedAtZuluMs, null);

    down = true;
    now = at('2026-12-23T06:03:00Z');
    await service.run();
    assert.deepEqual(sent.splice(0), []);
    assert.equal(errors.length, 1);
    down = false;
    await put('sourcedcs-web', 'start', {
      at: now,
      date: '2026-12-23',
      requestId: 'r-1',
      requestAt: now,
      mode: 'PACKAGE',
      detail: '',
    });
    await service.run();
    const plan = await read<Plan>('plan');
    assert.equal(plan.next, null);
    assert.equal(plan.days.find((day) => day.date === '2026-12-23')?.requestId, 'r-1');
  } finally {
    await db.close();
  }
});
