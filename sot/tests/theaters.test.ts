import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import { createTheatersDomain } from '../src/domains/theaters/domain.ts';
import { followUtcOffsets, readUtcOffsets } from '../src/domains/theaters/offsets.ts';
import { validateTheater } from '../src/domains/theaters/validate.ts';
import { createHub, type Hub } from '../src/stream/hub.ts';
import { waitFor } from './helpers/sse-harness.ts';

const ACTOR = { sub: null, name: 'admin' };
const SYRIA = {
  utcOffsetHours: 3,
  transitionAltFt: 10000,
  tm: { lon0: 39, fe: 282801.0, fn: -3879866.0, k0: 0.9996 },
  terrainExtent: { xMin: -320000, xMax: 300000, zMin: -579986, zMax: 579998 },
};

async function withDb(fn: (db: Db, def: ItemDef) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const def = createTheatersDomain().items.all;
    assert.ok(def !== undefined);
    await fn(db, def);
  } finally {
    await db.close();
  }
}

function send(db: Db, def: ItemDef, body: unknown, hub: Pick<Hub, 'publish'> = { publish: () => undefined }) {
  return submitChange(db, { domain: 'theaters', item: 'all', def, app: 'admin', actor: ACTOR, body, hub });
}

function detail(record: unknown): string {
  const checked = validateTheater('Syria', record as Record<string, unknown>);
  assert.ok(!checked.ok, 'expected a refusal');
  return checked.detail;
}

test('the domain is theaters, item all, sent by admin only', () => {
  const domain = createTheatersDomain();
  assert.equal(domain.name, 'theaters');
  assert.deepEqual(Object.keys(domain.items), ['all']);
  assert.deepEqual([...(domain.items.all?.senders ?? [])], ['admin']);
});

test('a put of a valid record is stored and read back', () =>
  withDb(async (db, def) => {
    assert.equal((await send(db, def, { op: 'put', key: 'Syria', record: SYRIA })).status, 200);
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [{ key: 'Syria', record: SYRIA }]);
  }));

test('a minimal record and each optional field are valid', () => {
  assert.equal(validateTheater('Iraq', { utcOffsetHours: 3, transitionAltFt: 18000 }).ok, true);
  assert.equal(validateTheater('Afghanistan', { utcOffsetHours: 4.5, transitionAltFt: 1 }).ok, true);
  assert.equal(
    validateTheater('X', { utcOffsetHours: -12, transitionAltFt: 1, magneticVariation: { fixedDeg: 5 } }).ok,
    true,
  );
  assert.equal(
    validateTheater('X', { utcOffsetHours: 14, transitionAltFt: 1, magneticVariation: { offsetDeg: -1.5 } }).ok,
    true,
  );
});

test('a bad utcOffsetHours is 400 invalid body naming the field', () =>
  withDb(async (db, def) => {
    const result = await send(db, def, { op: 'put', key: 'Syria', record: { ...SYRIA, utcOffsetHours: 15 } });
    assert.ok(result.status === 400);
    assert.equal(result.error, 'invalid body');
    assert.match(result.detail ?? '', /utcOffsetHours/);
    assert.match(detail({ ...SYRIA, utcOffsetHours: -12.5 }), /utcOffsetHours/);
    assert.match(detail({ ...SYRIA, utcOffsetHours: '3' }), /utcOffsetHours/);
    assert.match(detail({ transitionAltFt: 18000 }), /utcOffsetHours/);
  }));

test('an unknown key is 400 invalid body naming the key', () =>
  withDb(async (db, def) => {
    const result = await send(db, def, { op: 'put', key: 'Syria', record: { ...SYRIA, remarks: 'x' } });
    assert.ok(result.status === 400);
    assert.equal(result.detail, 'record has an unknown key remarks');
    assert.equal(detail({ ...SYRIA, tm: { ...SYRIA.tm, zone: 37 } }), 'tm has an unknown key zone');
    assert.match(detail({ ...SYRIA, terrainExtent: { ...SYRIA.terrainExtent, yMin: 0 } }), /terrainExtent.*yMin/);
  }));

test('the other field rules follow the theaters schema', () => {
  assert.match(detail({ ...SYRIA, transitionAltFt: 1000.5 }), /transitionAltFt/);
  assert.match(detail({ ...SYRIA, transitionAltFt: -1 }), /transitionAltFt/);
  // crc-sync drops a transition altitude that is not above 0, so a stored 0 would mean nothing.
  assert.equal(detail({ ...SYRIA, transitionAltFt: 0 }), 'transitionAltFt must be an integer of at least 1');
  assert.match(detail({ utcOffsetHours: 3 }), /transitionAltFt/);
  assert.match(detail({ ...SYRIA, tm: { lon0: 39, fe: 1, fn: 1 } }), /tm/);
  assert.match(detail({ ...SYRIA, tm: { ...SYRIA.tm, lon0: 181 } }), /tm/);
  assert.match(detail({ ...SYRIA, tm: { ...SYRIA.tm, k0: 0 } }), /tm/);
  assert.match(detail({ ...SYRIA, magneticVariation: {} }), /magneticVariation/);
  assert.match(detail({ ...SYRIA, magneticVariation: { fixedDeg: 1, offsetDeg: 1 } }), /magneticVariation/);
  assert.match(detail({ ...SYRIA, magneticVariation: { fixedDeg: '1' } }), /magneticVariation/);
  assert.match(detail({ ...SYRIA, terrainExtent: { ...SYRIA.terrainExtent, xMin: 300000 } }), /terrainExtent/);
  assert.match(detail({ ...SYRIA, terrainExtent: { xMin: 0, xMax: 1, zMin: 0 } }), /terrainExtent/);
  assert.match(detail({ ...SYRIA, terrainExtent: { ...SYRIA.terrainExtent, zMax: -600000 } }), /terrainExtent/);
});

test('the read is sorted by key', () =>
  withDb(async (db, def) => {
    for (const key of ['Syria', 'Caucasus', 'PersianGulf']) {
      assert.equal(
        (await send(db, def, { op: 'put', key, record: { utcOffsetHours: 4, transitionAltFt: 18000 } })).status,
        200,
      );
    }
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(
      (answer.value as { key: string }[]).map((r) => r.key),
      ['Caucasus', 'PersianGulf', 'Syria'],
    );
  }));

test('readUtcOffsets maps each theater to its offset', () =>
  withDb(async (db, def) => {
    assert.equal((await readUtcOffsets(db)).size, 0);
    await send(db, def, { op: 'put', key: 'Syria', record: SYRIA });
    await send(db, def, { op: 'put', key: 'Afghanistan', record: { utcOffsetHours: 4.5, transitionAltFt: 18000 } });
    assert.deepEqual(
      new Map(await readUtcOffsets(db)),
      new Map([
        ['Afghanistan', 4.5],
        ['Syria', 3],
      ]),
    );
  }));

test('followUtcOffsets loads the map, then reloads it on every theaters.all change until stopped', () =>
  withDb(async (db, def) => {
    const hub = createHub();
    await send(db, def, { op: 'put', key: 'Syria', record: SYRIA });
    const offsets = followUtcOffsets({ db, hub });
    assert.equal(offsets.current().size, 0, 'empty until the first load');
    await offsets.load();
    assert.equal(offsets.current().get('Syria'), 3);
    await send(db, def, { op: 'put', key: 'Syria', record: { ...SYRIA, utcOffsetHours: 2 } }, hub);
    assert.ok(await waitFor(() => offsets.current().get('Syria') === 2));
    await send(db, def, { op: 'delete', key: 'Syria' }, hub);
    assert.ok(await waitFor(() => !offsets.current().has('Syria')));
    offsets.stop();
    await send(db, def, { op: 'put', key: 'Syria', record: SYRIA }, hub);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(offsets.current().has('Syria'), false, 'no reload after stop');
  }));
