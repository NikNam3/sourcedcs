// The dd1801 item's amend (DES-V26 §3): one change replaces a plan's fields and keeps its id, filer and filing time.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createFlightPlansDomain } from '../src/domains/flight-plans/domain.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import type { Hub } from '../src/stream/hub.ts';

const FILED_AT = new Date('2026-12-03T10:00:00.000Z');
const AMENDED_AT = new Date('2026-12-03T11:00:00.000Z');
const ACTOR = { sub: 'u1', name: 'Viper' };
const BY = { sub: 'u1', name: 'Viper' };
const QUIET_HUB = { publish: () => undefined };

function plan(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { aircraftId: 'viper11', depAerodrome: 'olba', destAerodrome: 'llbg', submittedBy: BY, ...extra };
}

async function withDb(fn: (db: Db, def: ItemDef, clock: { now: Date }) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const clock = { now: FILED_AT };
    const def = createFlightPlansDomain({ now: () => clock.now }).items.dd1801;
    assert.ok(def !== undefined);
    await fn(db, def, clock);
  } finally {
    await db.close();
  }
}

function send(db: Db, def: ItemDef, body: unknown, hub: Pick<Hub, 'publish'> = QUIET_HUB) {
  return submitChange(db, {
    domain: 'flight-plans',
    item: 'dd1801',
    def,
    app: 'sourcedcs-web',
    actor: ACTOR,
    body,
    hub,
  });
}

async function plans(def: ItemDef, db: Db): Promise<Record<string, unknown>[]> {
  const answer = await def.read(db);
  assert.ok(answer.state === 'OK');
  return answer.value as Record<string, unknown>[];
}

test('amend replaces the fields and keeps the id, filer and filing time', () =>
  withDb(async (db, def, clock) => {
    await send(db, def, { op: 'file', plan: plan({ depTime: '1200' }) });
    clock.now = AMENDED_AT;
    let published: unknown = null;
    const hub = { publish: (_t: string, _s: number, payload: unknown) => (published = payload) };
    const amended = plan({ aircraftId: 'viper12', depTime: '1300', submittedBy: { sub: 'u9', name: 'Other' } });
    assert.deepEqual(await send(db, def, { op: 'amend', id: 1, plan: amended }, hub), {
      status: 200,
      seq: 2,
      result: { id: 1 },
    });
    assert.deepEqual(published, { op: 'amend', id: 1 });
    const [only, ...rest] = await plans(def, db);
    assert.equal(rest.length, 0);
    assert.ok(only !== undefined);
    assert.equal(only.id, 1);
    assert.equal(only.aircraftId, 'VIPER12');
    assert.equal(only.depTime, '1300');
    assert.deepEqual(only.submittedBy, BY);
    assert.equal(only.submittedAt, FILED_AT.toISOString());
    assert.equal(only.amendedAt, AMENDED_AT.toISOString());
    assert.equal(only.status, 'submitted');
  }));

test('amend keeps the callsign free for its own plan and frees the old one', () =>
  withDb(async (db, def) => {
    await send(db, def, { op: 'file', plan: plan() });
    assert.equal((await send(db, def, { op: 'amend', id: 1, plan: plan({ route: 'DCT' }) })).status, 200);
    assert.equal((await send(db, def, { op: 'amend', id: 1, plan: plan({ aircraftId: 'COLT21' }) })).status, 200);
    assert.deepEqual(await send(db, def, { op: 'file', plan: plan() }), { status: 200, seq: 4, result: { id: 2 } });
  }));

test('amend of an unknown id is 404', () =>
  withDb(async (db, def) => {
    assert.deepEqual(await send(db, def, { op: 'amend', id: 9, plan: plan() }), {
      status: 404,
      error: 'Flight plan not found',
    });
  }));

test('amend to a callsign another plan holds is 409 and changes nothing', () =>
  withDb(async (db, def) => {
    await send(db, def, { op: 'file', plan: plan() });
    await send(db, def, { op: 'file', plan: plan({ aircraftId: 'COLT21' }) });
    assert.deepEqual(await send(db, def, { op: 'amend', id: 2, plan: plan({ aircraftId: 'Viper11' }) }), {
      status: 409,
      error: 'An open flight plan (submitted) already exists for callsign VIPER11 (FPL-1). Delete it first.',
    });
    assert.deepEqual(
      (await plans(def, db)).map((p) => [p.id, p.aircraftId]),
      [
        [1, 'VIPER11'],
        [2, 'COLT21'],
      ],
    );
  }));

test('amend bodies get the file rules and a positive integer id', () =>
  withDb((_db, def) => {
    assert.equal(def.validate({ op: 'amend', id: 0, plan: plan() }).ok, false);
    assert.equal(def.validate({ op: 'amend', id: '1', plan: plan() }).ok, false);
    assert.equal(def.validate({ op: 'amend', id: 1 }).ok, false);
    const missing = def.validate({ op: 'amend', id: 1, plan: plan({ depAerodrome: '' }) });
    assert.ok(!missing.ok);
    assert.equal(missing.detail, 'Field 13 (Departure Aerodrome) is required.');
    const checked = def.validate({ op: 'amend', id: 1, plan: plan() });
    assert.ok(checked.ok);
    assert.equal((checked.value as { plan: { aircraftId: string } }).plan.aircraftId, 'VIPER11');
    return Promise.resolve();
  }));
