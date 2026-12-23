// The points domain, item published (docs/adr/0193): the waypoints of the AIRAC cycle, one record per name, sent by admin
// only. The names and places here are invented.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type ChangeResult, submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createPointsDomain } from '../src/domains/points/domain.ts';
import { validatePublishedPoint } from '../src/domains/points/validate.ts';
import type { ItemDef } from '../src/domains/registry.ts';

const ACTOR = { sub: null, name: 'admin' };
const P = {
  lat: 37.5,
  lon: 35.25,
  boundary: true,
  navaid: null,
  entry: 'ODD',
  exit: null,
  source: 'AIP-TR',
  cycle: '2026-11-26',
};

async function withDb(fn: (db: Db, published: ItemDef) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const { published } = createPointsDomain().items;
    assert.ok(published !== undefined);
    await fn(db, published);
  } finally {
    await db.close();
  }
}

function send(db: Db, published: ItemDef, body: unknown, app = 'admin'): Promise<ChangeResult> {
  const hub = { publish: () => undefined };
  return submitChange(db, { domain: 'points', item: 'published', def: published, app, actor: ACTOR, body, hub });
}

function detail(key: string, record: Record<string, unknown>): string {
  const checked = validatePublishedPoint(key, record);
  assert.ok(!checked.ok, `expected a refusal of ${key} ${JSON.stringify(record)}`);
  return checked.detail;
}

test('the domain is points, item published, sent by admin only', () =>
  withDb(async (db, published) => {
    const domain = createPointsDomain();
    assert.equal(domain.name, 'points');
    assert.deepEqual(Object.keys(domain.items), ['published']);
    assert.deepEqual([...published.senders], ['admin']);
    assert.equal((await send(db, published, { op: 'put', key: 'QQAAA', record: P }, 'crc-sync')).status, 403);
  }));

test('a put is stored and read back sorted by key, and a delete removes it', () =>
  withDb(async (db, published) => {
    assert.equal((await send(db, published, { op: 'put', key: 'QQBBB', record: P })).status, 200);
    assert.equal((await send(db, published, { op: 'put', key: 'QQAAA', record: P })).status, 200);
    const answer = await published.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [
      { key: 'QQAAA', record: P },
      { key: 'QQBBB', record: P },
    ]);
    assert.equal((await send(db, published, { op: 'delete', key: 'QQBBB' })).status, 200);
    assert.deepEqual(await send(db, published, { op: 'delete', key: 'QQBBB' }), {
      status: 404,
      error: 'Published point not found',
    });
  }));

test('the key is 2 to 5 capital letters or digits, a letter first', () => {
  for (const key of ['AA', 'AAAAA', 'A1234']) assert.equal(validatePublishedPoint(key, P).ok, true, key);
  for (const key of ['A', 'AAAAAA', '1AAAA', 'aaaaa', 'AA AA']) assert.match(detail(key, P), /key must be/, key);
});

test('a record has exactly its eight fields; without navaid it is a waypoint', () => {
  assert.equal(validatePublishedPoint('QQAAA', P).ok, true);
  const refused: [string, unknown][] = [
    ['lat', 90.1],
    ['lat', '37'],
    ['lon', -180.1],
    ['boundary', 'yes'],
    ['navaid', 'ILS'],
    ['entry', 'BOTH'],
    ['exit', undefined],
    ['source', ''],
    ['source', 'aip tr'],
    ['cycle', '26-11-26'],
    ['cycle', '2026-13-01'],
    ['cycle', '2026-02-30'],
  ];
  for (const [field, value] of refused) {
    assert.match(detail('QQAAA', { ...P, [field]: value }), new RegExp(`^${field} must`), `${field} ${String(value)}`);
  }
  assert.match(detail('QQAAA', { ...P, remarks: 'x' }), /unknown key remarks/);
  assert.equal(validatePublishedPoint('QQA', { ...P, navaid: 'VOR/DME' }).ok, true);
  const old: Record<string, unknown> = { ...P };
  delete old['navaid'];
  assert.deepEqual(validatePublishedPoint('QQAAA', old), { ok: true, value: P });
});

test('entry and exit are null, ODD, EVEN or ANY', () => {
  for (const rule of [null, 'ODD', 'EVEN', 'ANY']) {
    assert.equal(validatePublishedPoint('QQAAA', { ...P, entry: rule }).ok, true, `entry ${String(rule)}`);
    assert.equal(validatePublishedPoint('QQAAA', { ...P, exit: rule }).ok, true, `exit ${String(rule)}`);
  }
});
