import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { channelProblem } from '../src/domains/frequencies/channel.ts';
import { createFrequenciesDomain } from '../src/domains/frequencies/domain.ts';
import type { Actor } from '../src/auth/actor.ts';
import type { ItemDef } from '../src/domains/registry.ts';

const WALL = new Date('2026-12-01T10:00:00.000Z');
const ZULU_MS = Date.parse('2016-06-21T14:30:00.000Z');
const ACTOR: Actor = { sub: 'sub-1', name: 'Viper' };

type Deps = { zuluNow?: () => number | null };

async function withDb(fn: (db: Db, def: ItemDef) => Promise<void>, { zuluNow = () => ZULU_MS }: Deps = {}) {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const def = createFrequenciesDomain({ zuluNow, now: () => WALL }).items.all;
    assert.ok(def !== undefined);
    await fn(db, def);
  } finally {
    await db.close();
  }
}

function send(
  db: Db,
  def: ItemDef,
  body: unknown,
  { app = 'crc-sync', actor = ACTOR }: { app?: string; actor?: Actor } = {},
) {
  return submitChange(db, {
    domain: 'frequencies',
    item: 'all',
    def,
    app,
    actor,
    body,
    hub: { publish: () => undefined },
  });
}

async function records(db: Db, def: ItemDef): Promise<unknown> {
  const answer = await def.read(db);
  assert.ok(answer.state === 'OK');
  return answer.value;
}

test('the domain is frequencies, item all, sent by crc-sync and admin', () => {
  const domain = createFrequenciesDomain({ zuluNow: () => null, now: () => WALL });
  assert.equal(domain.name, 'frequencies');
  assert.deepEqual(Object.keys(domain.items), ['all']);
  assert.deepEqual([...(domain.items.all?.senders ?? [])].sort(), ['admin', 'crc-sync']);
});

test('a key that is not <owner>/<service> is a 400', () =>
  withDb(async (db, def) => {
    for (const key of [
      'LTAG',
      'LTAG/',
      '/TWR',
      'ltag/TWR',
      'L/TWR',
      'LTAGLTAGLTAGL/TWR',
      'LTAG/TOWERTOWERTOW',
      'LTAG/T W',
      'A/B/C',
    ]) {
      const result = await send(db, def, { op: 'put', key, record: { mhz: 251 } });
      assert.ok(result.status === 400, key);
      assert.match(result.detail ?? '', /key/);
    }
    for (const key of ['LTAG/TWR', 'CVN-71/MARSHAL', 'KR/1']) {
      assert.equal((await send(db, def, { op: 'put', key, record: { mhz: 251 } })).status, 200, key);
    }
  }));

test('a record with a key other than mhz is a 400', () =>
  withDb(async (db, def) => {
    for (const record of [{ mhz: 251, setAt: '2026-01-01T00:00:00.000Z' }, { mhz: 251, setBy: 'x' }, {}]) {
      const result = await send(db, def, { op: 'put', key: 'LTAG/TWR', record });
      assert.equal(result.status, 400, JSON.stringify(record));
    }
    const text = await send(db, def, { op: 'put', key: 'LTAG/TWR', record: { mhz: '251' } });
    assert.equal(text.status, 400);
  }));

test('mhz 251 passes, 251.01 fails, 118.005 passes, 118.020 fails, 29.9 and 400.1 fail', () => {
  assert.equal(channelProblem(251), null);
  assert.notEqual(channelProblem(251.01), null);
  assert.equal(channelProblem(118.005), null);
  assert.notEqual(channelProblem(118.02), null);
  assert.notEqual(channelProblem(29.9), null);
  assert.notEqual(channelProblem(400.1), null);
  assert.equal(channelProblem(30), null);
  assert.equal(channelProblem(400), null);
  assert.notEqual(channelProblem(Number.NaN), null);
});

test('a bad mhz is a 400 naming the problem', () =>
  withDb(async (db, def) => {
    const result = await send(db, def, { op: 'put', key: 'LTAG/TWR', record: { mhz: 251.01 } });
    assert.ok(result.status === 400);
    assert.match(result.detail ?? '', /25 kHz/);
  }));

test('setAt is the sim zulu when the clock has one', () =>
  withDb(async (db, def) => {
    assert.equal((await send(db, def, { op: 'put', key: 'LTAG/TWR', record: { mhz: 251 } })).status, 200);
    assert.deepEqual(await records(db, def), [
      { key: 'LTAG/TWR', record: { mhz: 251, setAt: '2016-06-21T14:30:00.000Z', setBy: 'Viper' } },
    ]);
  }));

test('setAt is wall time with setAtClock WALL otherwise', () =>
  withDb(
    async (db, def) => {
      assert.equal((await send(db, def, { op: 'put', key: 'LTAG/TWR', record: { mhz: 251 } })).status, 200);
      assert.deepEqual(await records(db, def), [
        {
          key: 'LTAG/TWR',
          record: { mhz: 251, setAt: '2026-12-01T10:00:00.000Z', setBy: 'Viper', setAtClock: 'WALL' },
        },
      ]);
    },
    { zuluNow: () => null },
  ));

test("setBy is the actor's name, else its sub, else null", () =>
  withDb(async (db, def) => {
    await send(db, def, { op: 'put', key: 'LTAG/A', record: { mhz: 251 } }, { actor: { sub: 's', name: 'Ace' } });
    await send(db, def, { op: 'put', key: 'LTAG/B', record: { mhz: 251 } }, { actor: { sub: 's', name: null } });
    await send(db, def, { op: 'put', key: 'LTAG/C', record: { mhz: 251 } }, { actor: { sub: null, name: null } });
    const setBy = ((await records(db, def)) as { record: { setBy: unknown } }[]).map((row) => row.record.setBy);
    assert.deepEqual(setBy, ['Ace', 's', null]);
  }));

test('app crc-sync may send, app sourcedcs-web gets 403', () =>
  withDb(async (db, def) => {
    const body = { op: 'put', key: 'LTAG/TWR', record: { mhz: 251 } };
    assert.equal((await send(db, def, body, { app: 'crc-sync' })).status, 200);
    assert.equal((await send(db, def, body, { app: 'admin' })).status, 200);
    assert.equal((await send(db, def, body, { app: 'sourcedcs-web' })).status, 403);
  }));

test('expect absent and present are kept: 409 Frequency already exists, 404 Frequency not found', () =>
  withDb(async (db, def) => {
    const put = (expect: string) => send(db, def, { op: 'put', key: 'LTAG/TWR', record: { mhz: 251 }, expect });
    assert.deepEqual(await put('present'), { status: 404, error: 'Frequency not found' });
    assert.equal((await put('absent')).status, 200);
    assert.deepEqual(await put('absent'), { status: 409, error: 'Frequency already exists' });
    assert.equal((await put('present')).status, 200);
    assert.equal((await send(db, def, { op: 'delete', key: 'LTAG/TWR' })).status, 200);
  }));

test('read is OK sorted by key', () =>
  withDb(async (db, def) => {
    assert.deepEqual(await records(db, def), []);
    for (const key of ['LTAG/TWR', 'CVN-71/MARSHAL', 'LTAG/GND', 'KR/1']) {
      assert.equal((await send(db, def, { op: 'put', key, record: { mhz: 251 } })).status, 200);
    }
    const keys = ((await records(db, def)) as { key: string }[]).map((row) => row.key);
    assert.deepEqual(keys, ['CVN-71/MARSHAL', 'KR/1', 'LTAG/GND', 'LTAG/TWR']);
  }));
