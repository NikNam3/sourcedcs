import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { type ChangeResult, submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import { createUnitsDomain } from '../src/domains/units/domain.ts';
import { UNIT_KINDS } from '../src/domains/units/kinds.ts';
import { type KindTable, validateUnit as validateWith } from '../src/domains/units/validate.ts';

const ACTOR = { sub: null, name: 'admin' };
const SAM_FILE = fileURLToPath(new URL('../../refdata/sam-systems.json', import.meta.url));
const SA5 = {
  kind: 'SAM',
  shortName: 'SA-5',
  name: 'SA-5 Gammon / S-200',
  detect: ['S-200_Launcher', 'RPC_5N62V', 'RLS_19J6'],
  launchers: ['S-200_Launcher'],
  radars: ['RPC_5N62V', 'RLS_19J6'],
  rangeNm: 100,
  maxAltFt: 80000,
  priority: 0,
};
const SA2 = {
  ...SA5,
  shortName: 'SA-2',
  name: 'SA-2 Guideline',
  detect: ['S_75M_Volhov'],
  launchers: ['S_75M_Volhov'],
  radars: ['SNR_75V'],
  priority: 1,
};

async function withDb(fn: (db: Db, all: ItemDef) => Promise<void>, kinds: KindTable = UNIT_KINDS): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const { all } = createUnitsDomain(kinds).items;
    assert.ok(all !== undefined);
    await fn(db, all);
  } finally {
    await db.close();
  }
}

function send(db: Db, all: ItemDef, body: unknown): Promise<ChangeResult> {
  const hub = { publish: () => undefined };
  return submitChange(db, { domain: 'units', item: 'all', def: all, app: 'admin', actor: ACTOR, body, hub });
}

function put(db: Db, all: ItemDef, key: string, record: unknown): Promise<ChangeResult> {
  return send(db, all, { op: 'put', key, record });
}

const validateUnit = (key: string, record: Record<string, unknown>) => validateWith(UNIT_KINDS, key, record);

function detail(key: string, record: unknown): string {
  const checked = validateUnit(key, record as Record<string, unknown>);
  assert.ok(!checked.ok, 'expected a refusal');
  return checked.detail;
}

test('the domain is units, item all, sent by admin only; SAM is the only kind', () => {
  const domain = createUnitsDomain();
  assert.equal(domain.name, 'units');
  assert.deepEqual(Object.keys(domain.items), ['all']);
  assert.deepEqual([...(domain.items.all?.senders ?? [])], ['admin']);
  assert.deepEqual(Object.keys(UNIT_KINDS), ['SAM']);
});

test('a SAM put is stored and read back, and a delete removes it', () =>
  withDb(async (db, all) => {
    assert.equal((await put(db, all, 'SAM/SA-5', SA5)).status, 200);
    const answer = await all.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [{ key: 'SAM/SA-5', record: SA5 }]);
    assert.equal((await send(db, all, { op: 'delete', key: 'SAM/SA-5' })).status, 200);
    assert.deepEqual(await send(db, all, { op: 'delete', key: 'SAM/SA-5' }), {
      status: 404,
      error: 'Unit not found',
    });
  }));

test('an unknown kind is refused with a 400', () =>
  withDb(async (db, all) => {
    assert.deepEqual(await put(db, all, 'SHIP/CVN-71', { ...SA5, kind: 'SHIP' }), {
      status: 400,
      error: 'invalid body',
      detail: 'unknown unit kind SHIP',
    });
    assert.equal(detail('SAM/SA-5', { ...SA5, kind: 3 }), 'kind must be a non-empty string');
  }));

test('the key must be <kind>/<shortName> of the record', () =>
  withDb(async (db, all) => {
    assert.deepEqual(await put(db, all, 'SAM/SA-2', SA5), {
      status: 400,
      error: 'invalid body',
      detail: 'key must be <kind>/<shortName> of the record, SAM/SA-5',
    });
  }));

test('a SAM record follows the old schema, plus priority', () => {
  assert.equal(validateUnit('SAM/SA-5', SA5).ok, true);
  assert.match(detail('SAM/SA-5', { ...SA5, extra: 1 }), /unknown key extra/);
  assert.match(detail('SAM/SA-5', { ...SA5, name: '' }), /name/);
  assert.match(detail('SAM/', { ...SA5, shortName: '' }), /shortName/);
  assert.match(detail('SAM/SA-5', { ...SA5, detect: [] }), /detect/);
  assert.match(detail('SAM/SA-5', { ...SA5, launchers: ['a', 'a'] }), /launchers/);
  assert.match(detail('SAM/SA-5', { ...SA5, radars: [''] }), /radars/);
  assert.match(detail('SAM/SA-5', { ...SA5, rangeNm: 0 }), /rangeNm/);
  assert.match(detail('SAM/SA-5', { ...SA5, rangeNm: Number.POSITIVE_INFINITY }), /rangeNm/);
  assert.match(detail('SAM/SA-5', { ...SA5, maxAltFt: 1.5 }), /maxAltFt/);
  assert.match(detail('SAM/SA-5', { ...SA5, maxAltFt: 0 }), /maxAltFt/);
  assert.match(detail('SAM/SA-5', { ...SA5, priority: -1 }), /priority/);
  assert.match(detail('SAM/SA-5', { ...SA5, priority: 0.5 }), /priority/);
  assert.match(detail('SAM/SA-5', { ...SA5, priority: undefined }), /priority/);
  assert.equal(validateUnit('SAM/SA-5', { ...SA5, rangeNm: 2.5 }).ok, true);
});

test('a priority is unique among SAM records; a put of the same key keeps its own', () =>
  withDb(async (db, all) => {
    assert.equal((await put(db, all, 'SAM/SA-5', SA5)).status, 200);
    assert.deepEqual(await put(db, all, 'SAM/SA-2', { ...SA2, priority: 0 }), {
      status: 409,
      error: 'Priority 0 is already SAM/SA-5',
    });
    assert.equal((await put(db, all, 'SAM/SA-5', { ...SA5, rangeNm: 90 })).status, 200);
    assert.equal((await put(db, all, 'SAM/SA-2', SA2)).status, 200);
    const answer = await all.read(db);
    assert.ok(answer.state === 'OK');
    assert.equal((answer.value as unknown[]).length, 2);
  }));

test("today's SAM systems pass, priority their file index", () =>
  withDb(async (db, all) => {
    const { systems } = JSON.parse(readFileSync(SAM_FILE, 'utf8')) as { systems: Record<string, unknown>[] };
    assert.equal(systems.length, 9);
    for (const [index, system] of systems.entries()) {
      const record = { kind: 'SAM', ...system, priority: index };
      const result = await put(db, all, `SAM/${String(system.shortName)}`, record);
      assert.equal(result.status, 200, `${String(system.shortName)}: ${JSON.stringify(result)}`);
    }
    const answer = await all.read(db);
    assert.ok(answer.state === 'OK');
    const byPriority = (answer.value as { record: { priority: number; shortName: string } }[])
      .map((row) => row.record)
      .sort((a, b) => a.priority - b.priority)
      .map((record) => record.shortName);
    assert.deepEqual(
      byPriority,
      systems.map((system) => system.shortName),
    );
  }));

// A throwaway second kind, only here: its check takes any priority, and it has no rules of its own.
const TEST_KINDS: KindTable = {
  ...UNIT_KINDS,
  TEST: {
    check: (key, record) =>
      key === `TEST/${String(record.name)}`
        ? { ok: true, value: { ...record, kind: 'TEST' } }
        : { ok: false, detail: 'bad key' },
  },
};

test('a second kind comes from its table entry alone, and the SAM priority rule does not touch it', () =>
  withDb(async (db, all) => {
    assert.equal((await put(db, all, 'SAM/SA-5', SA5)).status, 200);
    assert.equal((await put(db, all, 'TEST/one', { kind: 'TEST', name: 'one', priority: 0 })).status, 200);
    assert.equal((await put(db, all, 'TEST/two', { kind: 'TEST', name: 'two', priority: 0 })).status, 200);
    assert.deepEqual(await put(db, all, 'SAM/SA-2', { ...SA2, priority: 0 }), {
      status: 409,
      error: 'Priority 0 is already SAM/SA-5',
    });
    const answer = await all.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(
      (answer.value as { key: string }[]).map((row) => row.key),
      ['SAM/SA-5', 'TEST/one', 'TEST/two'],
    );
  }, TEST_KINDS));
