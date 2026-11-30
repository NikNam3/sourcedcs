import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { type ChangeResult, submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import { createWeaponsDomain } from '../src/domains/weapons/domain.ts';
import {
  CODE_CATS,
  DCS_NAME_CATS,
  validateCode,
  validateDcsName,
  validateName,
} from '../src/domains/weapons/validate.ts';

const ACTOR = { sub: null, name: 'admin' };
const REFDATA = fileURLToPath(new URL('../../refdata', import.meta.url));
const HARM_CODE = { name: 'HARM', full: 'AGM-88C HARM', cat: 'agm' };
const HARM_NAME = { cat: 'agm', code: '88C' };
const AMRAAM = { cat: 'fox3', code: null };

type Item = 'all' | 'codes' | 'dcs-names';

async function withDb(fn: (db: Db, items: Record<Item, ItemDef>) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const { all, codes, 'dcs-names': dcsNames } = createWeaponsDomain().items;
    assert.ok(all !== undefined && codes !== undefined && dcsNames !== undefined);
    await fn(db, { all, codes, 'dcs-names': dcsNames });
  } finally {
    await db.close();
  }
}

function send(db: Db, items: Record<Item, ItemDef>, item: Item, body: unknown) {
  const hub = { publish: () => undefined };
  return submitChange(db, { domain: 'weapons', item, def: items[item], app: 'admin', actor: ACTOR, body, hub });
}

function put(db: Db, items: Record<Item, ItemDef>, item: Item, key: string, record: unknown) {
  return send(db, items, item, { op: 'put', key, record });
}

// The error of a refused change, '' when it was taken.
function errorOf(result: ChangeResult): string {
  return result.status === 200 ? '' : result.error;
}

type Validator = (key: string, record: Record<string, unknown>) => { ok: true } | { ok: false; detail: string };

function detail(validate: Validator, key: string, record: unknown): string {
  const checked = validate(key, record as Record<string, unknown>);
  assert.ok(!checked.ok, 'expected a refusal');
  return checked.detail;
}

test('the domain is weapons, items all, codes and dcs-names, sent by admin only', () => {
  const domain = createWeaponsDomain();
  assert.equal(domain.name, 'weapons');
  assert.deepEqual(Object.keys(domain.items).sort(), ['all', 'codes', 'dcs-names']);
  for (const def of Object.values(domain.items)) assert.deepEqual([...def.senders], ['admin']);
});

test('the category lists are the values the refdata files use', () => {
  assert.deepEqual([...CODE_CATS], ['agm', 'gbu', 'cbu', 'mk', 'rkt']);
  assert.deepEqual([...DCS_NAME_CATS], ['fox1', 'fox2', 'fox3', 'agm']);
});

test('a put on each item is stored and read back', () =>
  withDb(async (db, items) => {
    assert.equal((await put(db, items, 'all', '{AIM_120C}', { name: 'AIM-120C AMRAAM' })).status, 200);
    assert.equal((await put(db, items, 'codes', '88C', HARM_CODE)).status, 200);
    assert.equal((await put(db, items, 'dcs-names', 'AGM-88C HARM', HARM_NAME)).status, 200);
    assert.equal((await put(db, items, 'dcs-names', 'AIM-120C', AMRAAM)).status, 200);
    const all = await items.all.read(db);
    assert.ok(all.state === 'OK');
    assert.deepEqual(all.value, [{ key: '{AIM_120C}', record: { name: 'AIM-120C AMRAAM' } }]);
    const codes = await items.codes.read(db);
    assert.ok(codes.state === 'OK');
    assert.deepEqual(codes.value, [{ key: '88C', record: HARM_CODE }]);
    const names = await items['dcs-names'].read(db);
    assert.ok(names.state === 'OK');
    assert.deepEqual(names.value, [
      { key: 'AGM-88C HARM', record: HARM_NAME },
      { key: 'AIM-120C', record: AMRAAM },
    ]);
  }));

test('the records follow the weapons schemas', () => {
  assert.equal(validateName('{X}', { name: 'X' }).ok, true);
  assert.match(detail(validateName, '{X}', { name: '' }), /name/);
  assert.equal(detail(validateName, '{X}', { name: 'X', cat: 'agm' }), 'record has an unknown key cat');

  assert.equal(validateCode('88C', HARM_CODE).ok, true);
  for (const key of ['65D', 'B107', '154A', '3']) assert.equal(validateCode(key, HARM_CODE).ok, true, key);
  for (const key of ['AB1', 'C', '88CC', '8-8']) assert.match(detail(validateCode, key, HARM_CODE), /key/, key);
  assert.match(detail(validateCode, '88C', { ...HARM_CODE, name: '' }), /name/);
  assert.match(detail(validateCode, '88C', { ...HARM_CODE, full: 7 }), /full/);
  assert.match(detail(validateCode, '88C', { ...HARM_CODE, cat: 'fox3' }), /cat/);
  assert.equal(detail(validateCode, '88C', { ...HARM_CODE, color: 'red' }), 'record has an unknown key color');

  assert.equal(validateDcsName('AIM-120C', AMRAAM).ok, true);
  assert.match(detail(validateDcsName, 'AGM-88C HARM', { ...HARM_NAME, cat: 'gbu' }), /cat/);
  for (const code of ['', 88, undefined]) assert.match(detail(validateDcsName, 'X', { ...HARM_NAME, code }), /code/);
  assert.equal(detail(validateDcsName, 'X', { ...HARM_NAME, name: 'x' }), 'record has an unknown key name');
});

test('a dcs-names code that names no codes row is 409', () =>
  withDb(async (db, items) => {
    const result = await put(db, items, 'dcs-names', 'AGM-88C HARM', HARM_NAME);
    assert.equal(result.status, 409);
    assert.equal(errorOf(result), 'Code 88C not found');
    assert.equal((await put(db, items, 'dcs-names', 'AIM-120C', AMRAAM)).status, 200, 'a null code needs no row');
  }));

test('a codes row that a dcs-names row names cannot be deleted', () =>
  withDb(async (db, items) => {
    await put(db, items, 'codes', '88C', HARM_CODE);
    await put(db, items, 'dcs-names', 'AGM-88C HARM', HARM_NAME);
    const refused = await send(db, items, 'codes', { op: 'delete', key: '88C' });
    assert.equal(refused.status, 409);
    assert.equal(errorOf(refused), 'Code 88C is used by AGM-88C HARM');
    assert.equal((await send(db, items, 'dcs-names', { op: 'delete', key: 'AGM-88C HARM' })).status, 200);
    assert.equal((await send(db, items, 'codes', { op: 'delete', key: '88C' })).status, 200);
  }));

test('deleting a key that is not there is 404 on each item', () =>
  withDb(async (db, items) => {
    const expected: Record<Item, string> = {
      all: 'Weapon not found',
      codes: 'Code not found',
      'dcs-names': 'DCS weapon name not found',
    };
    for (const item of ['all', 'codes', 'dcs-names'] as const) {
      const result = await send(db, items, item, { op: 'delete', key: 'nothing' });
      assert.equal(result.status, 404, item);
      assert.equal(errorOf(result), expected[item]);
    }
  }));

// Today's refdata (read only): every record of both weapons files goes in through the domain's checks and rules.
test('every record in refdata/weapons passes the checks and rules', () =>
  withDb(async (db, items) => {
    const read = (file: string): unknown => JSON.parse(readFileSync(join(REFDATA, 'weapons', file), 'utf8'));
    const { names } = read('clsid-names.json') as { names: Record<string, string> };
    const { codes, byDcsName } = read('short-codes.json') as {
      codes: Record<string, Record<string, unknown>>;
      byDcsName: Record<string, Record<string, unknown>>;
    };
    const rows: [Item, Record<string, unknown>][] = [
      ['all', Object.fromEntries(Object.entries(names).map(([key, name]) => [key, { name }]))],
      ['codes', codes],
      ['dcs-names', byDcsName],
    ];
    for (const [item, records] of rows) {
      for (const [key, record] of Object.entries(records)) {
        const result = await put(db, items, item, key, record);
        assert.equal(result.status, 200, `${item} ${key}: ${JSON.stringify(result)}`);
      }
      const answer = await items[item].read(db);
      assert.ok(answer.state === 'OK');
      assert.equal((answer.value as unknown[]).length, Object.keys(records).length, item);
    }
    assert.equal(Object.keys(names).length, 1265);
  }));
