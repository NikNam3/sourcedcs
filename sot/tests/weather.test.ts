import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createWeatherDomain, readPresets } from '../src/domains/weather/domain.ts';
import { validatePreset } from '../src/domains/weather/validate.ts';

const PRESET = {
  layers: [
    { cover: 'SCT', baseOffsetM: 0, thicknessM: 400 },
    { cover: 'BKN', baseOffsetM: 1500, thicknessM: 800 },
  ],
  precipitation: 'NONE',
};

test('a cloud preset record is checked and rebuilt', () => {
  assert.deepEqual(validatePreset('Preset7', PRESET), { ok: true, value: PRESET });
  const refused = (key: string, record: Record<string, unknown>) => {
    const r = validatePreset(key, record);
    return r.ok ? null : r.detail;
  };
  assert.match(refused('Preset 7', PRESET) ?? '', /key/);
  assert.match(refused('Preset7', { ...PRESET, name: 'x' }) ?? '', /unknown key name/);
  assert.match(refused('Preset7', { ...PRESET, layers: [] }) ?? '', /layers/);
  assert.match(
    refused('Preset7', { ...PRESET, layers: [{ cover: 'BRK', baseOffsetM: 0, thicknessM: 1 }] }) ?? '',
    /cover/,
  );
  assert.match(
    refused('Preset7', { ...PRESET, layers: [{ cover: 'SCT', baseOffsetM: -1, thicknessM: 1 }] }) ?? '',
    /baseOffsetM/,
  );
  assert.match(
    refused('Preset7', { ...PRESET, layers: [{ cover: 'SCT', baseOffsetM: 0, thicknessM: 0 }] }) ?? '',
    /thicknessM/,
  );
  assert.match(refused('Preset7', { ...PRESET, layers: [...PRESET.layers].reverse() }) ?? '', /lowest first/);
  assert.match(refused('Preset7', { ...PRESET, precipitation: 'HAIL' }) ?? '', /precipitation/);
  const full = { ...PRESET, visibilityM: 4000, baseMinM: 420, baseMaxM: 2940 };
  assert.deepEqual(validatePreset('Preset7', full), { ok: true, value: full });
  assert.match(refused('Preset7', { ...PRESET, visibilityM: 0 }) ?? '', /visibilityM/);
  assert.match(refused('Preset7', { ...PRESET, baseMinM: -1, baseMaxM: 10 }) ?? '', /baseMinM/);
  assert.match(refused('Preset7', { ...PRESET, baseMinM: 500, baseMaxM: 400 }) ?? '', /baseMinM/);
  assert.match(refused('Preset7', { ...PRESET, baseMinM: 0 }) ?? '', /baseMaxM/);
});

test('admin puts a preset and it is read back by name; another app may not', async () => {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const def = createWeatherDomain().items['cloud-presets'];
    assert.ok(def !== undefined);
    const send = (app: string) =>
      submitChange(db, {
        domain: 'weather',
        item: 'cloud-presets',
        def,
        app,
        actor: { sub: null, name: app },
        body: { op: 'put', key: 'Preset7', record: PRESET },
        hub: { publish: () => undefined },
      });
    assert.equal((await send('crc-sync')).status, 403);
    assert.equal((await send('admin')).status, 200);
    assert.deepEqual([...(await readPresets(db))], [['Preset7', PRESET]]);
  } finally {
    await db.close();
  }
});
