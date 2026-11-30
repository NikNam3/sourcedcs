import assert from 'node:assert/strict';
import { test } from 'node:test';

import { submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createBookingsDomain } from '../src/domains/bookings/domain.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import type { Hub } from '../src/stream/hub.ts';

const NOW = new Date('2026-11-30T12:00:00.000Z');
const ACTOR = { sub: 'u1', name: 'Viper' };
const BY = { sub: 'u1', name: 'Viper' };
const REF = { theater: 'Syria', airspaceId: 'R-1' };
const QUIET_HUB = { publish: () => undefined };
const CONFLICT_AT = (alt: number) =>
  `Airspace already booked at ${String(alt)}ft in an overlapping time window — choose an altitude at least 999ft away`;

function booking(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    airspaceRef: REF,
    altitudeFt: 20000,
    startUtc: '2026-11-30T14:00:00.000Z',
    endUtc: '2026-11-30T16:00:00.000Z',
    bookedBy: BY,
    ...extra,
  };
}

async function withDb(fn: (db: Db, def: ItemDef) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const def = createBookingsDomain({ now: () => NOW }).items.airspace;
    assert.ok(def !== undefined);
    await fn(db, def);
  } finally {
    await db.close();
  }
}

function send(db: Db, def: ItemDef, body: unknown, hub: Pick<Hub, 'publish'> = QUIET_HUB) {
  return submitChange(db, { domain: 'bookings', item: 'airspace', def, app: 'sourcedcs-web', actor: ACTOR, body, hub });
}

async function seqOf(db: Db): Promise<number | null> {
  const { rows } = await db.query<{ seq: unknown }>(
    "select seq from sot_core.topics where topic = 'bookings.airspace'",
  );
  return rows[0] === undefined ? null : Number(rows[0].seq);
}

async function records(db: Db, def: ItemDef): Promise<Record<string, unknown>[]> {
  const answer = await def.read(db);
  assert.ok(answer.state === 'OK');
  return answer.value as Record<string, unknown>[];
}

test('the domain is bookings, item airspace, sent by sourcedcs-web only', () => {
  const domain = createBookingsDomain({ now: () => NOW });
  assert.equal(domain.name, 'bookings');
  assert.deepEqual(Object.keys(domain.items), ['airspace']);
  assert.deepEqual([...(domain.items.airspace?.senders ?? [])], ['sourcedcs-web']);
});

test('book then read', () =>
  withDb(async (db, def) => {
    assert.deepEqual(await def.read(db), { state: 'OK', value: [], asOf: NOW.toISOString() });
    let published: unknown = null;
    const hub = { publish: (_t: string, _s: number, payload: unknown) => (published = payload) };
    const later = booking({ startUtc: '2026-12-01T10:00:00Z', endUtc: '2026-12-01T11:00:00Z' });
    assert.deepEqual(await send(db, def, { op: 'book', booking: later }, hub), {
      status: 200,
      seq: 1,
      result: { id: 1 },
    });
    assert.deepEqual(published, { op: 'book', id: 1 });
    assert.deepEqual(await send(db, def, { op: 'book', booking: booking({ id: 99, createdAt: 'x' }) }), {
      status: 200,
      seq: 2,
      result: { id: 2 },
    });
    const all = await records(db, def);
    assert.deepEqual(all, [
      {
        id: 2,
        airspaceRef: REF,
        altitudeFt: 20000,
        startUtc: '2026-11-30T14:00:00.000Z',
        endUtc: '2026-11-30T16:00:00.000Z',
        bookedBy: BY,
        createdAt: NOW.toISOString(),
      },
      {
        id: 1,
        airspaceRef: REF,
        altitudeFt: 20000,
        startUtc: '2026-12-01T10:00:00.000Z',
        endUtc: '2026-12-01T11:00:00.000Z',
        bookedBy: BY,
        createdAt: NOW.toISOString(),
      },
    ]);
  }));

test('a conflict is 409 and commits nothing', () =>
  withDb(async (db, def) => {
    await send(db, def, { op: 'book', booking: booking() });
    const overlap = booking({ altitudeFt: 20998, startUtc: '2026-11-30T15:59:00Z', endUtc: '2026-11-30T18:00:00Z' });
    assert.deepEqual(await send(db, def, { op: 'book', booking: overlap }), {
      status: 409,
      error: CONFLICT_AT(20000),
    });
    assert.equal(await seqOf(db), 1);
    assert.equal((await records(db, def)).length, 1);
  }));

test('a block 999 ft away, another airspace, or a touching window is fine', () =>
  withDb(async (db, def) => {
    await send(db, def, { op: 'book', booking: booking() });
    assert.equal((await send(db, def, { op: 'book', booking: booking({ altitudeFt: 20999 }) })).status, 200);
    assert.equal((await send(db, def, { op: 'book', booking: booking({ altitudeFt: 19001 }) })).status, 200);
    const other = booking({ airspaceRef: { theater: 'Syria', airspaceId: 'R-2' } });
    assert.equal((await send(db, def, { op: 'book', booking: other })).status, 200);
    const otherTheater = booking({ airspaceRef: { theater: 'Caucasus', airspaceId: 'R-1' } });
    assert.equal((await send(db, def, { op: 'book', booking: otherTheater })).status, 200);
    const after = booking({ startUtc: '2026-11-30T16:00:00Z', endUtc: '2026-11-30T17:00:00Z' });
    assert.equal((await send(db, def, { op: 'book', booking: after })).status, 200);
  }));

test('an ended booking does not conflict', () =>
  withDb(async (db, def) => {
    // Booked from 10:00 to 12:00; NOW is 12:00, so it has ended (endUtc > now is false).
    const past = booking({ startUtc: '2026-11-30T10:00:00Z', endUtc: '2026-11-30T12:00:00Z' });
    await send(db, def, { op: 'book', booking: past });
    const overlapping = booking({ startUtc: '2026-11-30T09:00:00Z', endUtc: '2026-11-30T13:00:00Z' });
    assert.deepEqual(await send(db, def, { op: 'book', booking: overlapping }), {
      status: 200,
      seq: 2,
      result: { id: 2 },
    });
    // A booking still running at NOW does conflict.
    const running = booking({ altitudeFt: 30000, startUtc: '2026-11-30T11:00:00Z', endUtc: '2026-11-30T12:00:01Z' });
    await send(db, def, { op: 'book', booking: running });
    const clash = booking({ altitudeFt: 30500, startUtc: '2026-11-30T11:30:00Z', endUtc: '2026-11-30T12:30:00Z' });
    assert.equal((await send(db, def, { op: 'book', booking: clash })).status, 409);
  }));

test('a move that conflicts is 409, and one that does not is fine', () =>
  withDb(async (db, def) => {
    await send(db, def, { op: 'book', booking: booking() });
    await send(db, def, { op: 'book', booking: booking({ altitudeFt: 25000 }) });
    const onto = { op: 'move', id: 2, startUtc: '2026-11-30T15:00:00Z', endUtc: '2026-11-30T17:00:00Z' };
    assert.deepEqual(await send(db, def, { ...onto, altitudeFt: 20500 }), { status: 409, error: CONFLICT_AT(20000) });
    assert.equal(await seqOf(db), 2);
    let published: unknown = null;
    const hub = { publish: (_t: string, _s: number, payload: unknown) => (published = payload) };
    assert.deepEqual(await send(db, def, { ...onto, altitudeFt: 21000 }, hub), { status: 200, seq: 3 });
    assert.deepEqual(published, { op: 'move', id: 2 });
    // A booking moved onto its own old slot does not conflict with itself.
    assert.equal((await send(db, def, { ...onto, altitudeFt: 21200 })).status, 200);
    const moved = (await records(db, def)).find((b) => b.id === 2);
    assert.deepEqual(moved, {
      id: 2,
      airspaceRef: REF,
      altitudeFt: 21200,
      startUtc: '2026-11-30T15:00:00.000Z',
      endUtc: '2026-11-30T17:00:00.000Z',
      bookedBy: BY,
      createdAt: NOW.toISOString(),
    });
    assert.deepEqual(await send(db, def, { ...onto, id: 9, altitudeFt: 5000 }), {
      status: 404,
      error: 'Booking not found',
    });
  }));

test('a cancel removes the booking; a cancel of an unknown id is 404', () =>
  withDb(async (db, def) => {
    assert.deepEqual(await send(db, def, { op: 'cancel', id: 9 }), { status: 404, error: 'Booking not found' });
    assert.equal(await seqOf(db), null);
    await send(db, def, { op: 'book', booking: booking() });
    let published: unknown = null;
    const hub = { publish: (_t: string, _s: number, payload: unknown) => (published = payload) };
    assert.deepEqual(await send(db, def, { op: 'cancel', id: 1 }, hub), { status: 200, seq: 2 });
    assert.deepEqual(published, { op: 'cancel', id: 1 });
    assert.deepEqual(await records(db, def), []);
    // The slot is free again.
    assert.equal((await send(db, def, { op: 'book', booking: booking() })).status, 200);
  }));

test('two book sends at once: one 200, one 409', () =>
  withDb(async (db, def) => {
    const results = await Promise.all([
      send(db, def, { op: 'book', booking: booking() }),
      send(db, def, { op: 'book', booking: booking({ altitudeFt: 20500 }) }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal(await seqOf(db), 1);
    assert.equal((await records(db, def)).length, 1);
  }));

test('validate: book', () =>
  withDb((_db, def) => {
    const bad = (b: Record<string, unknown>) => def.validate({ op: 'book', booking: booking(b) }).ok;
    assert.equal(bad({}), true);
    assert.equal(bad({ altitudeFt: 0 }), true);
    assert.equal(bad({ altitudeFt: 100000 }), true);
    assert.equal(bad({ altitudeFt: 100001 }), false);
    assert.equal(bad({ altitudeFt: -1 }), false);
    assert.equal(bad({ altitudeFt: 1000.5 }), false);
    assert.equal(bad({ altitudeFt: '20000' }), false);
    assert.equal(bad({ airspaceRef: { theater: '', airspaceId: 'R-1' } }), false);
    assert.equal(bad({ airspaceRef: { theater: 'Syria', airspaceId: 'x'.repeat(65) } }), false);
    assert.equal(bad({ airspaceRef: { theater: 'Syria', airspaceId: 'x'.repeat(64) } }), true);
    assert.equal(bad({ airspaceRef: null }), false);
    assert.equal(bad({ startUtc: 'not a time' }), false);
    assert.equal(bad({ endUtc: '2026-11-30T14:00:00Z' }), false);
    assert.equal(bad({ bookedBy: { sub: 'u1' } }), false);
    assert.equal(def.validate({ op: 'book' }).ok, false);
    assert.equal(def.validate({ op: 'expire', ids: [1] }).ok, false);
    assert.equal(def.validate(null).ok, false);
    return Promise.resolve();
  }));

test('validate: move and cancel', () =>
  withDb((_db, def) => {
    const move = { op: 'move', id: 1, startUtc: '2026-11-30T14:00:00Z', endUtc: '2026-11-30T15:00:00Z', altitudeFt: 1 };
    assert.equal(def.validate(move).ok, true);
    assert.equal(def.validate({ ...move, id: 0 }).ok, false);
    assert.equal(def.validate({ ...move, endUtc: move.startUtc }).ok, false);
    assert.equal(def.validate({ ...move, altitudeFt: 100001 }).ok, false);
    assert.equal(def.validate({ ...move, altitudeFt: undefined }).ok, false);
    assert.equal(def.validate({ op: 'cancel', id: 3 }).ok, true);
    assert.equal(def.validate({ op: 'cancel', id: '3' }).ok, false);
    assert.equal(def.validate({ op: 'cancel', id: 1.5 }).ok, false);
    return Promise.resolve();
  }));
