// The routes domain, item stereo (docs/wip/DES-STEREO.md §4): the squadron's canned routes, one record per name,
// sent by admin only. A record is the route, both aerodromes, the level, whether it is offered, and a note.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { type ChangeResult, submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import { createRoutesDomain } from '../src/domains/routes/domain.ts';
import { validateStereoRoute } from '../src/domains/routes/validate.ts';

const ACTOR = { sub: null, name: 'admin' };
const KEMER1 = {
  route: 'DCT KEMER DCT ERGEP/D1+00 ERGEP DCT KEMER DCT DAN LTAG',
  departure: 'LTAG',
  destination: 'LTAG',
  altitude: { unit: 'F', value: '220' },
  active: true,
  description: 'RWY 05: on departure turn left hdg 360',
};

async function withDb(fn: (db: Db, stereo: ItemDef) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const { stereo } = createRoutesDomain().items;
    assert.ok(stereo !== undefined);
    await fn(db, stereo);
  } finally {
    await db.close();
  }
}

function send(db: Db, stereo: ItemDef, body: unknown, app = 'admin'): Promise<ChangeResult> {
  const hub = { publish: () => undefined };
  return submitChange(db, { domain: 'routes', item: 'stereo', def: stereo, app, actor: ACTOR, body, hub });
}

function detail(key: string, record: unknown): string {
  const checked = validateStereoRoute(key, record as Record<string, unknown>);
  assert.ok(!checked.ok, 'expected a refusal');
  return checked.detail;
}

test('the domain is routes, item stereo, sent by admin only', () => {
  const domain = createRoutesDomain();
  assert.equal(domain.name, 'routes');
  assert.deepEqual(Object.keys(domain.items), ['stereo']);
  assert.deepEqual([...(domain.items.stereo?.senders ?? [])], ['admin']);
});

test('a put is stored and read back sorted by key, and a delete removes it', () =>
  withDb(async (db, stereo) => {
    assert.equal((await send(db, stereo, { op: 'put', key: 'MANAZ2', record: KEMER1 })).status, 200);
    assert.equal((await send(db, stereo, { op: 'put', key: 'KEMER1', record: KEMER1 })).status, 200);
    const answer = await stereo.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(
      (answer.value as { key: string }[]).map((r) => r.key),
      ['KEMER1', 'MANAZ2'],
    );
    assert.equal((await send(db, stereo, { op: 'delete', key: 'MANAZ2' })).status, 200);
    assert.deepEqual(await send(db, stereo, { op: 'delete', key: 'MANAZ2' }), {
      status: 404,
      error: 'Stereo route not found',
    });
  }));

test('crc-sync may not send a stereo route', () =>
  withDb(async (db, stereo) => {
    assert.equal((await send(db, stereo, { op: 'put', key: 'KEMER1', record: KEMER1 }, 'crc-sync')).status, 403);
  }));

test('the key is the name, upper-case letters and digits, a letter first, at most 12', () => {
  assert.equal(validateStereoRoute('KEMER1', KEMER1).ok, true);
  assert.equal(validateStereoRoute('A23456789012', KEMER1).ok, true);
  for (const key of ['PACK 1', 'pack1', 'PACK-1', '1PACK', 'A234567890123']) {
    assert.match(detail(key, KEMER1), /key must be/, key);
  }
});

test('a record has route, departure, destination, altitude and active; description is optional', () => {
  const bare: Record<string, unknown> = { ...KEMER1 };
  delete bare.description;
  assert.equal(validateStereoRoute('KEMER1', bare).ok, true);
  assert.match(detail('KEMER1', { ...KEMER1, route: '' }), /route/);
  assert.match(detail('KEMER1', { ...KEMER1, route: 'dct kemer' }), /route/);
  assert.match(detail('KEMER1', { ...KEMER1, route: `DCT ${'K'.repeat(1000)}` }), /route/);
  assert.match(detail('KEMER1', { ...KEMER1, departure: 'LTA' }), /departure/);
  assert.match(detail('KEMER1', { ...KEMER1, destination: undefined }), /destination/);
  assert.match(detail('KEMER1', { ...KEMER1, altitude: '220' }), /altitude/);
  assert.match(detail('KEMER1', { ...KEMER1, altitude: { unit: 'M', value: '220' } }), /altitude/);
  assert.match(detail('KEMER1', { ...KEMER1, altitude: { unit: 'F', value: '22O' } }), /altitude/);
  assert.match(detail('KEMER1', { ...KEMER1, altitude: { unit: 'F', value: '220', x: 1 } }), /altitude/);
  assert.match(detail('KEMER1', { ...KEMER1, active: 'yes' }), /active/);
  assert.match(detail('KEMER1', { ...KEMER1, description: 'x'.repeat(2001) }), /description/);
  assert.equal(validateStereoRoute('KEMER1', { ...KEMER1, altitude: { unit: 'A', value: '45' } }).ok, true);
});

test('any other key is refused by name, remarks included', () => {
  assert.match(detail('KEMER1', { ...KEMER1, remarks: 'x' }), /unknown key remarks/);
  assert.match(detail('KEMER1', { ...KEMER1, name: 'KEMER1' }), /unknown key name/);
});

test("the squadron's four routes (the fixture the e2e harness and the RUNBOOK's puts use) pass", () => {
  const file = fileURLToPath(new URL('fixtures/routes/stereo-routes.json', import.meta.url));
  const entries = JSON.parse(readFileSync(file, 'utf8')) as { key: string; record: Record<string, unknown> }[];
  assert.deepEqual(
    entries.map((e) => e.key),
    ['KEMER1', 'MANAZ2', 'MANAZ3', 'TARSU4'],
  );
  for (const { key, record } of entries) assert.equal(validateStereoRoute(key, record).ok, true, key);
});
