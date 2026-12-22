// Per-operation senders (state-model stage 2, Task 4): an item may name, per op its validate accepts, the apps that
// may send it. The check runs after validate; start-up refuses an item whose ops and opSenders disagree.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { none } from '../src/answer.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { checkOpSenders } from '../src/domains/op-senders.ts';
import type { Domain, ItemDef } from '../src/domains/registry.ts';
import { servedRegistry } from '../src/domains/served.ts';
import { ACTOR, QUIET_HUB } from './helpers/pipeline-cases.ts';

// A throwaway item: ops a and b, app one may send a, app two may send b.
const opsItem: ItemDef = {
  senders: new Set(['one', 'two']),
  ops: ['a', 'b'],
  opSenders: { a: new Set(['one']), b: new Set(['two']) },
  validate(body) {
    const op = (body as { op?: unknown }).op;
    if (op !== 'a' && op !== 'b') return { ok: false, detail: "op must be 'a' or 'b'" };
    return { ok: true, value: { op } };
  },
  apply: (_tx, value) => Promise.resolve({ payload: value }),
  read: () => Promise.resolve(none('NOTHING')),
};

const registryOf = (item: ItemDef): { domains: Domain[] } => ({ domains: [{ name: 'test', items: { ops: item } }] });

async function withDb(fn: (db: Db) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    await fn(db);
  } finally {
    await db.close();
  }
}

function send(db: Db, app: string, body: unknown, def: ItemDef = opsItem) {
  return submitChange(db, { domain: 'test', item: 'ops', def, app, actor: ACTOR, body, hub: QUIET_HUB });
}

test('an op its own app sends passes', () =>
  withDb(async (db) => {
    assert.deepEqual(await send(db, 'one', { op: 'a' }), { status: 200, seq: 1 });
    assert.deepEqual(await send(db, 'two', { op: 'b' }), { status: 200, seq: 2 });
  }));

test('an op another sender of the item sends is 403 and writes nothing', () =>
  withDb(async (db) => {
    assert.deepEqual(await send(db, 'two', { op: 'a' }), { status: 403, error: 'app two may not send a to test.ops' });
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from sot_core.events');
    assert.equal(rows[0]?.n, 0);
  }));

test('an app that is no sender of the item still gets the item 403', () =>
  withDb(async (db) => {
    assert.deepEqual(await send(db, 'three', { op: 'a' }), {
      status: 403,
      error: 'app three is not a sender of test.ops',
    });
  }));

test('the op check comes after validate: a bad body is 400', () =>
  withDb(async (db) => {
    const result = await send(db, 'two', { op: 'z' });
    assert.equal(result.status, 400);
  }));

// Asserts that checkOpSenders refuses the item, naming the topic and the reason.
function refusedAtStart(item: ItemDef, reason: RegExp): void {
  assert.throws(() => {
    checkOpSenders(registryOf(item));
  }, reason);
}

function without(item: ItemDef, key: 'ops' | 'opSenders'): ItemDef {
  return Object.fromEntries(Object.entries(item).filter(([name]) => name !== key)) as ItemDef;
}

test('an op validate accepts that opSenders does not list is a start-up error', () => {
  refusedAtStart({ ...opsItem, opSenders: { a: new Set(['one']) } }, /test\.ops: op b has no opSenders entry/);
});

test('an opSenders entry for an op validate does not accept is a start-up error', () => {
  refusedAtStart(
    { ...opsItem, opSenders: { ...opsItem.opSenders, c: new Set(['one']) } },
    /test\.ops: opSenders names op c, which is not one of its ops/,
  );
});

test('an op sender that is no sender of the item is a start-up error', () => {
  refusedAtStart(
    { ...opsItem, opSenders: { a: new Set(['one']), b: new Set(['three']) } },
    /test\.ops: op b names app three, which is not a sender of the item/,
  );
});

test('an op nobody may send is a start-up error', () => {
  refusedAtStart({ ...opsItem, opSenders: { a: new Set(['one']), b: new Set() } }, /test\.ops: op b has no sender/);
});

test('ops without opSenders, or opSenders without ops, is a start-up error', () => {
  refusedAtStart(without(opsItem, 'opSenders'), /test\.ops: ops and opSenders come together/);
  refusedAtStart(without(opsItem, 'ops'), /test\.ops: ops and opSenders come together/);
});

test('an item with neither passes, and so does the served registry', () => {
  checkOpSenders(registryOf(without(without(opsItem, 'ops'), 'opSenders')));
  assert.doesNotThrow(() => servedRegistry({ name: 'sim', items: {} }, () => new Date(0)));
});
