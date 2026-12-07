import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createFlightPlansDomain } from '../src/domains/flight-plans/domain.ts';
import { expireFlightPlans } from '../src/domains/flight-plans/expiry.ts';
import { parseDof } from '../src/domains/flight-plans/validate.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import type { Hub } from '../src/stream/hub.ts';

const NOW = new Date('2026-11-30T12:00:00.000Z');
const ACTOR = { sub: 'u1', name: 'Viper' };
const BY = { sub: 'u1', name: 'Viper' };
const QUIET_HUB = { publish: () => undefined };

function plan(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { aircraftId: 'viper11', depAerodrome: 'olba', destAerodrome: 'llbg', submittedBy: BY, ...extra };
}

async function withDb(fn: (db: Db, def: ItemDef) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const def = createFlightPlansDomain({ now: () => NOW }).items.dd1801;
    assert.ok(def !== undefined);
    await fn(db, def);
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

async function seqOf(db: Db): Promise<number | null> {
  const { rows } = await db.query<{ seq: unknown }>(
    "select seq from sot_core.topics where topic = 'flight-plans.dd1801'",
  );
  return rows[0] === undefined ? null : Number(rows[0].seq);
}

function validPlan(def: ItemDef, p: Record<string, unknown>): Record<string, unknown> {
  const checked = def.validate({ op: 'file', plan: p });
  assert.ok(checked.ok, checked.ok ? '' : checked.detail);
  return (checked.value as { plan: Record<string, unknown> }).plan;
}

function refusal(def: ItemDef, p: Record<string, unknown>): string {
  const checked = def.validate({ op: 'file', plan: p });
  assert.ok(!checked.ok);
  return checked.detail;
}

test('the domain is flight-plans, item dd1801, sent by sourcedcs-web and crc-sync', () => {
  const domain = createFlightPlansDomain({ now: () => NOW });
  assert.equal(domain.name, 'flight-plans');
  assert.deepEqual([...(domain.items.dd1801?.senders ?? [])], ['sourcedcs-web', 'crc-sync']);
});

test('file then read', () =>
  withDb(async (db, def) => {
    const empty = await def.read(db);
    assert.deepEqual(empty, { state: 'OK', value: [], asOf: NOW.toISOString() });
    let published: unknown = null;
    const hub = { publish: (_t: string, _s: number, payload: unknown) => (published = payload) };
    assert.deepEqual(await send(db, def, { op: 'file', plan: plan() }, hub), {
      status: 200,
      seq: 1,
      result: { id: 1 },
    });
    assert.deepEqual(published, { op: 'file', id: 1 });
    assert.deepEqual(await send(db, def, { op: 'file', plan: plan({ aircraftId: 'COLT21' }) }), {
      status: 200,
      seq: 2,
      result: { id: 2 },
    });
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.equal(answer.asOf, NOW.toISOString());
    const plans = answer.value as Record<string, unknown>[];
    assert.deepEqual(
      plans.map((p) => [p.id, p.aircraftId]),
      [
        [1, 'VIPER11'],
        [2, 'COLT21'],
      ],
    );
    const first = plans[0];
    assert.ok(first !== undefined);
    assert.equal(first.submittedAt, NOW.toISOString());
    assert.equal(first.status, 'submitted');
    assert.deepEqual(first.submittedBy, BY);
    assert.equal(first.depAerodrome, 'OLBA');
  }));

test('a duplicate callsign is 409', () =>
  withDb(async (db, def) => {
    await send(db, def, { op: 'file', plan: plan() });
    assert.deepEqual(await send(db, def, { op: 'file', plan: plan({ aircraftId: ' Viper11 ' }) }), {
      status: 409,
      error: 'An active flight plan already exists for callsign VIPER11 (FPL-1). Delete it before filing a new one.',
    });
    assert.equal(await seqOf(db), 1);
  }));

test('a callsign can be filed again after delete', () =>
  withDb(async (db, def) => {
    await send(db, def, { op: 'file', plan: plan() });
    let published: unknown = null;
    const hub = { publish: (_t: string, _s: number, payload: unknown) => (published = payload) };
    assert.deepEqual(await send(db, def, { op: 'delete', id: 1 }, hub), { status: 200, seq: 2 });
    assert.deepEqual(published, { op: 'delete', id: 1 });
    assert.deepEqual(await send(db, def, { op: 'file', plan: plan() }), { status: 200, seq: 3, result: { id: 2 } });
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(
      (answer.value as Record<string, unknown>[]).map((p) => p.id),
      [2],
    );
  }));

test('delete of an unknown id is 404', () =>
  withDb(async (db, def) => {
    assert.deepEqual(await send(db, def, { op: 'delete', id: 9 }), { status: 404, error: 'Flight plan not found' });
    assert.equal(await seqOf(db), null);
    assert.equal(def.validate({ op: 'delete', id: 0 }).ok, false);
    assert.equal(def.validate({ op: 'delete', id: 1.5 }).ok, false);
    assert.equal(def.validate({ op: 'delete', id: '1' }).ok, false);
  }));

test("validate keeps today's field rules: lengths", () =>
  withDb((_db, def) => {
    const p = validPlan(def, plan({ aircraftId: 'ABCDEFGHIJ', route: 'x'.repeat(1200), pic: ' long name ' }));
    assert.equal(p.aircraftId, 'ABCDEFG');
    assert.equal((p.route as string).length, 1000);
    assert.equal(p.pic, 'LONG NAME');
    assert.equal(validPlan(def, plan({ depAerodrome: 'olbaxx' })).depAerodrome, 'OLBA');
    return Promise.resolve();
  }));

test("validate keeps today's field rules: upper-casing, but not on the free-text times and message", () =>
  withDb((_db, def) => {
    const p = validPlan(
      def,
      plan({ route: 'dct abc', otherInfo: 'dof/261130', depTime: '12ab', fplMessage: '(fpl-a)' }),
    );
    assert.equal(p.route, 'DCT ABC');
    assert.equal(p.otherInfo, 'DOF/261130');
    assert.equal(p.depTime, '12ab');
    assert.equal(p.fplMessage, '(fpl-a)');
    return Promise.resolve();
  }));

test("validate keeps today's field rules: defaults", () =>
  withDb((_db, def) => {
    const p = validPlan(def, plan());
    assert.equal(p.flightRules, 'I');
    assert.equal(p.typeOfFlight, 'M');
    assert.equal(p.wtc, 'M');
    assert.equal(p.numAircraft, 1);
    assert.equal(p.worldTour, false);
    assert.equal(p.aircraftType, '');
    assert.equal(validPlan(def, plan({ numAircraft: '250' })).numAircraft, 99);
    assert.equal(validPlan(def, plan({ numAircraft: -3 })).numAircraft, 1);
    assert.equal(validPlan(def, plan({ numAircraft: '4' })).numAircraft, 4);
    assert.equal(validPlan(def, plan({ flightRules: 'v' })).flightRules, 'V');
    assert.equal('id' in p || 'submittedAt' in p || 'status' in p, false);
    return Promise.resolve();
  }));

test("validate keeps today's field rules: the three required fields", () =>
  withDb((_db, def) => {
    assert.equal(refusal(def, plan({ aircraftId: '   ' })), 'Field 7 (Aircraft Identification) is required.');
    assert.equal(refusal(def, plan({ depAerodrome: '' })), 'Field 13 (Departure Aerodrome) is required.');
    assert.equal(refusal(def, plan({ destAerodrome: undefined })), 'Field 16 (Destination Aerodrome) is required.');
    assert.equal(def.validate({ op: 'file', plan: plan({ submittedBy: { sub: 'u1' } }) }).ok, false);
    assert.equal(def.validate({ op: 'file' }).ok, false);
    assert.equal(def.validate({ op: 'expire', ids: [1] }).ok, false);
    return Promise.resolve();
  }));

test('parseDof reads DOF/YYMMDD as a UTC date', () => {
  assert.deepEqual(parseDof('RMK/X DOF/261130 ORGN/Y'), new Date('2026-11-30T00:00:00.000Z'));
  assert.deepEqual(parseDof('dof/010203'), new Date('2001-02-03T00:00:00.000Z'));
  assert.equal(parseDof(''), null);
  assert.equal(parseDof('DOF/2611301'), null);
});

test('expiry removes a DOF older than 2 days, keeps exactly 2 days and keeps no DOF', () =>
  withDb(async (db, def) => {
    await send(db, def, { op: 'file', plan: plan({ aircraftId: 'OLD1', otherInfo: 'DOF/261127' }) });
    await send(db, def, { op: 'file', plan: plan({ aircraftId: 'EDGE1', otherInfo: 'DOF/261128' }) });
    await send(db, def, { op: 'file', plan: plan({ aircraftId: 'NODOF1', otherInfo: 'RMK/TEST' }) });
    // Exactly 2 days after the DOF: kept, as today's rule removes only a DOF before the cutoff.
    const at = new Date('2026-11-30T00:00:00.000Z');
    const published: unknown[] = [];
    const hub = { publish: (_t: string, _s: number, payload: unknown) => published.push(payload) };
    assert.equal(await expireFlightPlans(db, hub, () => at), 1);
    assert.deepEqual(published, [{ op: 'expire', ids: [1] }]);
    assert.equal(await seqOf(db), 4);
    const { rows } = await db.query<{ app: string; change: unknown }>(
      "select app, change from sot_core.audit where item = 'flight-plans.dd1801' order by id desc limit 1",
    );
    assert.deepEqual(rows[0], { app: 'sot', change: { body: { op: 'expire', ids: [1] } } });
    const answer = await def.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(
      (answer.value as Record<string, unknown>[]).map((p) => p.aircraftId),
      ['EDGE1', 'NODOF1'],
    );
  }));

test('expiry with nothing to do commits nothing', () =>
  withDb(async (db, def) => {
    let published = 0;
    const hub = { publish: () => (published += 1) };
    assert.equal(await expireFlightPlans(db, hub, () => NOW), 0);
    await send(db, def, { op: 'file', plan: plan({ otherInfo: 'DOF/261130' }) });
    assert.equal(await expireFlightPlans(db, hub, () => NOW), 0);
    assert.equal(await seqOf(db), 1);
    assert.equal(published, 0);
  }));
