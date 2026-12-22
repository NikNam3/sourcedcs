// The DD1801 plan status (state-model stage 2, Task 4; DES-STATE-MODEL §5.2 plan, §5.9): crc-sync sends a plan's
// status, sourcedcs-web files, amends and deletes. The status moves submitted → active | purged, active → closed |
// cancelled; a callsign is held only by a submitted or active plan.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createFlightPlansDomain } from '../src/domains/flight-plans/domain.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import type { Hub } from '../src/stream/hub.ts';

const FILED_AT = new Date('2026-11-30T12:00:00.000Z');
const AMENDED_AT = new Date('2026-11-30T12:10:00.000Z');
const ACTIVE_AT = new Date('2026-11-30T12:30:00.000Z');
const ACTOR = { sub: null, name: null };
const BY = { sub: 'u1', name: 'Viper' };
const QUIET_HUB = { publish: () => undefined };
const WEB = 'sourcedcs-web';
const CRC = 'crc-sync';

function plan(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { aircraftId: 'viper11', depAerodrome: 'olba', destAerodrome: 'llbg', submittedBy: BY, ...extra };
}

async function withDb(fn: (db: Db, def: ItemDef, clock: { now: Date }) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  const clock = { now: FILED_AT };
  try {
    await migrate(db);
    const def = createFlightPlansDomain({ now: () => clock.now }).items.dd1801;
    assert.ok(def !== undefined);
    await fn(db, def, clock);
  } finally {
    await db.close();
  }
}

function send(db: Db, def: ItemDef, app: string, body: unknown, hub: Pick<Hub, 'publish'> = QUIET_HUB) {
  return submitChange(db, { domain: 'flight-plans', item: 'dd1801', def, app, actor: ACTOR, body, hub });
}

const status = (id: number, s: string) => ({ op: 'status', id, status: s });

async function onlyPlan(def: ItemDef, db: Db): Promise<Record<string, unknown>> {
  const answer = await def.read(db);
  assert.ok(answer.state === 'OK');
  const [only, ...rest] = answer.value as Record<string, unknown>[];
  assert.equal(rest.length, 0);
  assert.ok(only !== undefined);
  return only;
}

test('the item has two senders and names each op’s', () => {
  const def = createFlightPlansDomain({ now: () => FILED_AT }).items.dd1801;
  assert.ok(def !== undefined);
  assert.deepEqual([...def.senders].sort(), [CRC, WEB]);
  assert.deepEqual(Object.fromEntries(Object.entries(def.opSenders ?? {}).map(([op, apps]) => [op, [...apps]])), {
    file: [WEB, CRC],
    amend: [WEB],
    delete: [WEB],
    status: [CRC],
  });
});

test('crc-sync sends status, the web may not', () =>
  withDb(async (db, def, clock) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    clock.now = ACTIVE_AT;
    let published: unknown = null;
    const hub = { publish: (_t: string, _s: number, payload: unknown) => (published = payload) };
    assert.deepEqual(await send(db, def, CRC, status(1, 'active'), hub), { status: 200, seq: 2 });
    assert.deepEqual(published, { op: 'status', id: 1 });
    const stored = await onlyPlan(def, db);
    assert.equal(stored.status, 'active');
    assert.equal(stored.statusAt, ACTIVE_AT.toISOString());
    assert.equal(stored.submittedAt, FILED_AT.toISOString());
  }));

test('sourcedcs-web may not send status', () =>
  withDb(async (db, def) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    assert.deepEqual(await send(db, def, WEB, status(1, 'active')), {
      status: 403,
      error: 'app sourcedcs-web may not send status to flight-plans.dd1801',
    });
    assert.equal((await onlyPlan(def, db)).status, 'submitted');
  }));

test('crc-sync files a plan (DES-STEREO §5: OPS files a stereo from CRC), filed by the plan’s own submittedBy', () =>
  withDb(async (db, def) => {
    assert.deepEqual(await send(db, def, CRC, { op: 'file', plan: plan() }), {
      status: 200,
      seq: 1,
      result: { id: 1 },
    });
    const stored = await onlyPlan(def, db);
    assert.equal(stored.status, 'submitted');
    assert.deepEqual(stored.submittedBy, BY);
  }));

test('crc-sync may not amend or delete', () =>
  withDb(async (db, def) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    for (const op of ['amend', 'delete']) {
      const body = op === 'amend' ? { op, id: 1, plan: plan() } : { op, id: 1 };
      assert.deepEqual(await send(db, def, CRC, body), {
        status: 403,
        error: `app crc-sync may not send ${op} to flight-plans.dd1801`,
      });
    }
  }));

test('status keeps amendedAt', () =>
  withDb(async (db, def, clock) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    clock.now = AMENDED_AT;
    await send(db, def, WEB, { op: 'amend', id: 1, plan: plan({ route: 'DCT' }) });
    clock.now = ACTIVE_AT;
    assert.equal((await send(db, def, CRC, status(1, 'active'))).status, 200);
    const active = await onlyPlan(def, db);
    assert.equal(active.route, 'DCT');
    assert.equal(active.amendedAt, AMENDED_AT.toISOString());
    assert.equal(active.statusAt, ACTIVE_AT.toISOString());
  }));

test('amend of an active plan is 409, and of a closed one', () =>
  withDb(async (db, def) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    await send(db, def, CRC, status(1, 'active'));
    assert.deepEqual(await send(db, def, WEB, { op: 'amend', id: 1, plan: plan({ route: 'UL620' }) }), {
      status: 409,
      error: 'plan is active',
    });
    await send(db, def, CRC, status(1, 'closed'));
    assert.deepEqual(await send(db, def, WEB, { op: 'amend', id: 1, plan: plan({ route: 'UL620' }) }), {
      status: 409,
      error: 'plan is closed',
    });
    const stored = await onlyPlan(def, db);
    assert.equal(stored.route, '');
    assert.equal('amendedAt' in stored, false);
  }));

test('delete of an active plan is 409', () =>
  withDb(async (db, def) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    await send(db, def, CRC, status(1, 'active'));
    assert.deepEqual(await send(db, def, WEB, { op: 'delete', id: 1 }), { status: 409, error: 'plan is active' });
    assert.equal((await onlyPlan(def, db)).status, 'active');
  }));

test('delete passes for a submitted, closed, cancelled or purged plan', () =>
  withDb(async (db, def) => {
    for (const [i, path] of [[], ['active', 'closed'], ['active', 'cancelled'], ['purged']].entries()) {
      const filed = await send(db, def, WEB, { op: 'file', plan: plan({ aircraftId: `VIPER${String(i)}` }) });
      const id = filed.status === 200 ? (filed.result as { id: number }).id : 0;
      for (const s of path) assert.equal((await send(db, def, CRC, status(id, s))).status, 200);
      assert.equal(
        (await send(db, def, WEB, { op: 'delete', id })).status,
        200,
        path.length === 0 ? 'submitted' : path.join(' > '),
      );
    }
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, []);
  }));

test('a repeated status is 409', () =>
  withDb(async (db, def) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    assert.equal((await send(db, def, CRC, status(1, 'active'))).status, 200);
    assert.deepEqual(await send(db, def, CRC, status(1, 'active')), {
      status: 409,
      error: 'status active cannot follow active',
    });
  }));

test('a plan never sent a status has no statusAt after an amend', () =>
  withDb(async (db, def) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    await send(db, def, WEB, { op: 'amend', id: 1, plan: plan({ route: 'DCT' }) });
    assert.equal('statusAt' in (await onlyPlan(def, db)), false);
  }));

test('bad order is 409', () =>
  withDb(async (db, def) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    assert.deepEqual(await send(db, def, CRC, status(1, 'closed')), {
      status: 409,
      error: 'status closed cannot follow submitted',
    });
    assert.deepEqual(await send(db, def, CRC, status(1, 'cancelled')), {
      status: 409,
      error: 'status cancelled cannot follow submitted',
    });
    assert.equal((await send(db, def, CRC, status(1, 'active'))).status, 200);
    assert.deepEqual(await send(db, def, CRC, status(1, 'active')), {
      status: 409,
      error: 'status active cannot follow active',
    });
    assert.deepEqual(await send(db, def, CRC, status(1, 'purged')), {
      status: 409,
      error: 'status purged cannot follow active',
    });
    assert.equal((await send(db, def, CRC, status(1, 'closed'))).status, 200);
    assert.deepEqual(await send(db, def, CRC, status(1, 'cancelled')), {
      status: 409,
      error: 'status cancelled cannot follow closed',
    });
    assert.equal((await onlyPlan(def, db)).status, 'closed');
  }));

test('submitted to purged, and active to cancelled, pass', () =>
  withDb(async (db, def) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    await send(db, def, WEB, { op: 'file', plan: plan({ aircraftId: 'COLT21' }) });
    assert.equal((await send(db, def, CRC, status(1, 'purged'))).status, 200);
    assert.equal((await send(db, def, CRC, status(2, 'active'))).status, 200);
    assert.equal((await send(db, def, CRC, status(2, 'cancelled'))).status, 200);
  }));

test('unknown id is 404', () =>
  withDb(async (db, def) => {
    assert.deepEqual(await send(db, def, CRC, status(9, 'active')), { status: 404, error: 'Flight plan not found' });
  }));

test('a bad status body is 400', () =>
  withDb(async (db, def) => {
    for (const body of [
      { op: 'status', id: 1, status: 'submitted' },
      { op: 'status', id: 1, status: 'ACTIVE' },
      { op: 'status', id: 1 },
      { op: 'status', id: 0, status: 'active' },
    ]) {
      const result = await send(db, def, CRC, body);
      assert.equal(result.status, 400, JSON.stringify(body));
    }
    const wrongOp = await send(db, def, CRC, { op: 'close', id: 1 });
    assert.deepEqual(wrongOp, {
      status: 400,
      error: 'invalid body',
      detail: "op must be 'file', 'amend', 'delete' or 'status'",
    });
  }));

test('a closed plan frees its callsign', () =>
  withDb(async (db, def) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    await send(db, def, CRC, status(1, 'active'));
    await send(db, def, CRC, status(1, 'closed'));
    assert.deepEqual(await send(db, def, WEB, { op: 'file', plan: plan() }), {
      status: 200,
      seq: 4,
      result: { id: 2 },
    });
    // An amend to the callsign of a closed plan passes too.
    await send(db, def, WEB, { op: 'file', plan: plan({ aircraftId: 'COLT21' }) });
    await send(db, def, CRC, status(3, 'purged'));
    assert.equal((await send(db, def, WEB, { op: 'amend', id: 2, plan: plan({ aircraftId: 'COLT21' }) })).status, 200);
  }));

test('an active plan still blocks its callsign, and the 409 says ATC ends it (AIM 5-1-15; Q24)', () =>
  withDb(async (db, def) => {
    await send(db, def, WEB, { op: 'file', plan: plan() });
    await send(db, def, CRC, status(1, 'active'));
    assert.deepEqual(await send(db, def, WEB, { op: 'file', plan: plan() }), {
      status: 409,
      error:
        'An open flight plan (active) already exists for callsign VIPER11 (FPL-1). ATC closes or cancels it (AIM 5-1-15).',
    });
    const colt = await send(db, def, WEB, { op: 'file', plan: plan({ aircraftId: 'COLT21' }) });
    const coltId = colt.status === 200 ? (colt.result as { id: number }).id : 0;
    assert.deepEqual(await send(db, def, WEB, { op: 'amend', id: coltId, plan: plan() }), {
      status: 409,
      error:
        'An open flight plan (active) already exists for callsign VIPER11 (FPL-1). ATC closes or cancels it (AIM 5-1-15).',
    });
  }));
