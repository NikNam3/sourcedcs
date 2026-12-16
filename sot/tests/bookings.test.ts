import assert from 'node:assert/strict';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { refused, withAirspaces, type Harness } from './helpers/airspace-harness.ts';
import { CZ, MOAE, VR1 } from './helpers/airspace-records.ts';

// The harness's clock stands at 12:00; MOAE runs from 5000 MSL to FL250.
const REF = { theater: 'Syria', airspaceId: 'MOAE' };
const BY = { sub: 'u1', name: 'Viper' };
const msl = (value: number) => ({ value, unit: 'MSL' });
const fl = (value: number) => ({ value, unit: 'FL' });
const at = (hhmm: string) => `2026-12-16T${hhmm}:00.000Z`;

function booking(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { airspaceRef: REF, startUtc: at('14:00'), endUtc: at('16:00'), bookedBy: BY, ...extra };
}

async function withMoa(fn: (h: Harness, book: (extra?: object) => ReturnType<Harness['bookings']>) => Promise<void>) {
  await withAirspaces(async (h) => {
    assert.equal((await h.put(MOAE)).status, 200);
    await fn(h, (extra = {}) => h.bookings({ op: 'book', booking: booking({ ...extra }) }));
  });
}

async function statuses(sends: Promise<{ status: number }>[]): Promise<number[]> {
  return (await Promise.all(sends)).map((result) => result.status);
}

test('a booking is stored as it was typed, null limits included, and read back by start', () =>
  withMoa(async ({ readBookings }, book) => {
    assert.deepEqual(await book({ startUtc: '2026-12-17T10:00:00Z', endUtc: '2026-12-17T11:00:00Z' }), {
      status: 200,
      seq: 1,
      result: { id: 1 },
    });
    await book({ floor: msl(5000), ceiling: fl(150), callsigns: ['VIPER 1'] });
    const createdAt = at('12:00');
    assert.deepEqual(await readBookings(), [
      {
        id: 2,
        ...booking({ floor: msl(5000), ceiling: fl(150), callsigns: ['VIPER 1'], createdAt }),
      },
      {
        id: 1,
        ...booking({ floor: null, ceiling: null, callsigns: [], createdAt }),
        startUtc: '2026-12-17T10:00:00.000Z',
        endUtc: '2026-12-17T11:00:00.000Z',
      },
    ]);
  }));

test('two blocks of one area at one time clash when they overlap or share an altitude', () =>
  withMoa(async (_h, book) => {
    const low = { floor: msl(5000), ceiling: fl(150), callsigns: ['VIPER 1'] };
    assert.equal((await book(low)).status, 200);
    assert.equal((await book({ floor: fl(160), ceiling: fl(250) })).status, 200);
    assert.deepEqual(await book({ floor: fl(150), ceiling: fl(155) }), {
      status: 409,
      error: 'Already booked',
      conflict: { id: 1, startUtc: at('14:00'), endUtc: at('16:00'), ...low },
    });
    assert.equal((await book({ floor: fl(151), ceiling: fl(159) })).status, 200);
  }));

test('a booking without a block is the whole area, and clashes with any other', () =>
  withMoa(async (_h, book) => {
    assert.equal((await book()).status, 200);
    assert.deepEqual(await statuses([book(), book({ floor: fl(200) }), book({ ceiling: msl(6000) })]), [409, 409, 409]);
  }));

test('a booking may start as another ends, and the nearest one in the way is named', () =>
  withMoa(async (_h, book) => {
    await book({ startUtc: at('16:00'), endUtc: at('17:00') });
    assert.equal((await book()).status, 200);
    const long = await book({ startUtc: at('13:00'), endUtc: at('18:00') });
    assert.ok(long.status === 409);
    assert.equal(long.conflict?.['startUtc'], at('14:00'));
  }));

test('a booking that is over is in nobody’s way', () =>
  withMoa(async ({ clock }, book) => {
    await book({ startUtc: at('11:00'), endUtc: at('13:00') });
    const overlapping = { startUtc: at('12:30'), endUtc: at('15:00') };
    assert.equal((await book(overlapping)).status, 409);
    clock.now = new Date(at('13:00'));
    assert.equal((await book(overlapping)).status, 200);
  }));

test('only an existing area that takes bookings is booked', () =>
  withMoa(async ({ put }, book) => {
    await put({ ...MOAE, airspaceId: 'A-1', name: 'Alert', type: 'ALERT' });
    await put(VR1);
    await put(CZ);
    const none = { status: 409, error: 'This airspace takes no bookings' };
    for (const airspaceId of ['A-1', 'VR-101', 'LTAG-CZ']) {
      assert.deepEqual(await book({ airspaceRef: { theater: 'Syria', airspaceId } }), none);
    }
    const unknown = { status: 404, error: 'Airspace not found' };
    assert.deepEqual(await book({ airspaceRef: { theater: 'Syria', airspaceId: 'MOAW' } }), unknown);
    assert.deepEqual(await book({ airspaceRef: { theater: 'Caucasus', airspaceId: 'MOAE' } }), unknown);
  }));

test('a block lies inside the area and is not empty', () =>
  withMoa(async (_h, book) => {
    const outside = { status: 400, error: 'The block is outside the airspace limits' };
    for (const block of [
      { ceiling: fl(251) },
      { floor: msl(4999) },
      { floor: fl(150), ceiling: msl(15000) },
      { floor: fl(250) },
    ]) {
      assert.deepEqual(await book(block), outside, JSON.stringify(block));
    }
    assert.equal((await book({ floor: { value: 500, unit: 'AGL' } })).status, 400);
    assert.equal((await book({ floor: msl(5000), ceiling: fl(250) })).status, 200);
  }));

test('times: the end is after the start, and a new booking is not over yet', () =>
  withMoa(async (_h, book) => {
    assert.deepEqual(await book({ endUtc: at('14:00') }), { status: 400, error: 'The end must be after the start' });
    assert.deepEqual(await book({ startUtc: at('10:00'), endUtc: at('12:00') }), {
      status: 409,
      error: 'Booking is over',
    });
    assert.equal((await book({ startUtc: 'soon' })).status, 400);
    assert.equal((await book({ startUtc: at('10:00'), endUtc: at('12:01') })).status, 200);
  }));

test('callsigns are upper case, without spaces around them and without doubles', () =>
  withMoa(async ({ readBookings }, book) => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => `VIPER ${String(i)}`);
    await book({ callsigns: [' viper  1 ', 'VIPER 1', 'COLT2'] });
    assert.deepEqual((await readBookings())[0]?.callsigns, ['VIPER 1', 'COLT2']);
    for (const callsigns of [['V'], ['VIPER-1'], ['ABCDEFGHIJKLMNOPQ'], [7], 'VIPER 1', many(33)]) {
      assert.equal((await book({ callsigns })).status, 400, JSON.stringify(callsigns));
    }
    assert.equal((await book({ callsigns: many(32), startUtc: at('17:00'), endUtc: at('18:00') })).status, 200);
  }));

test('a body is refused for a field it may not have, or a missing one', () =>
  withMoa(async ({ bookings }, book) => {
    for (const extra of [{ altitudeFt: 20000 }, { id: 9 }, { airspaceRef: null }, { bookedBy: { sub: 'u1' } }]) {
      assert.equal((await book(extra)).status, 400, JSON.stringify(extra));
    }
    for (const body of [
      null,
      { op: 'move', id: 1 },
      { op: 'book' },
      { op: 'cancel', id: '1' },
      { op: 'change', id: 0, endUtc: at('15:00') },
      { op: 'change', id: 1 },
      { op: 'change', id: 1, bookedBy: BY },
      { op: 'change', id: 1, startUtc: null },
      { op: 'change', id: 1, callsigns: null },
    ]) {
      assert.equal((await bookings(body)).status, 400, JSON.stringify(body));
    }
  }));

test('each field changes alone, and the whole booking is checked again', () =>
  withMoa(async ({ bookings, readBookings }, book) => {
    await book({ floor: msl(5000), ceiling: fl(150) });
    await book({ floor: fl(200) });
    const change = (extra: object) => bookings({ op: 'change', id: 1, ...extra });
    const fields = { startUtc: at('14:30'), endUtc: at('15:30'), floor: null, ceiling: fl(190), callsigns: ['COLT 2'] };
    for (const [name, value] of Object.entries(fields)) {
      assert.equal((await change({ [name]: value })).status, 200, name);
    }
    const createdAt = at('12:00');
    assert.deepEqual(
      (await readBookings()).find((b) => b.id === 1),
      { id: 1, ...booking({ ...fields, createdAt }) },
    );
    assert.deepEqual(refused(await change({ endUtc: at('14:00') })).status, 400);
    assert.deepEqual(refused(await change({ ceiling: fl(300) })).status, 400);
    const clash = await change({ ceiling: null });
    assert.ok(clash.status === 409);
    assert.equal(clash.conflict?.['id'], 2);
    assert.deepEqual(refused(await bookings({ op: 'change', id: 9, callsigns: [] })), {
      status: 404,
      error: 'Booking not found',
    });
  }));

test('crc-sync ends a running booking the website made, and one that is over is history', () =>
  withMoa(async ({ bookings, clock }, book) => {
    await book({ startUtc: at('12:00') });
    clock.now = new Date('2026-12-16T12:00:01.000Z');
    const cold = { op: 'change', id: 1, endUtc: clock.now.toISOString() };
    assert.equal((await bookings(cold, 'crc-sync')).status, 200);
    const over = { status: 409, error: 'Booking is over' };
    assert.deepEqual(await bookings({ op: 'change', id: 1, endUtc: at('16:00') }, 'crc-sync'), over);
    assert.deepEqual(await bookings({ op: 'cancel', id: 1 }), over);
    assert.equal((await bookings({ op: 'cancel', id: 1 }, 'admin')).status, 403);
  }));

test('a booking is not moved into the past, where nobody could correct it', () =>
  withMoa(async ({ bookings, readBookings }, book) => {
    await book();
    await book({ startUtc: at('11:00'), endUtc: at('13:00') });
    const past = { startUtc: at('10:00'), endUtc: at('10:30') };
    for (const id of [1, 2]) {
      assert.deepEqual(await bookings({ op: 'change', id, ...past }), { status: 409, error: 'Booking is over' });
    }
    assert.equal((await readBookings()).find((b) => b.id === 1)?.startUtc, at('14:00'));
    // Ending a running booking in the past is cold now, sent by a clock that is a little behind.
    assert.equal((await bookings({ op: 'change', id: 2, startUtc: at('11:00'), endUtc: at('11:59') })).status, 200);
  }));

test('a cancelled booking is gone and its block is free', () =>
  withMoa(async ({ bookings, readBookings }, book) => {
    await book();
    assert.equal((await bookings({ op: 'cancel', id: 1 })).status, 200);
    assert.deepEqual(await readBookings(), []);
    assert.equal((await book()).status, 200);
    assert.deepEqual(refused(await bookings({ op: 'cancel', id: 1 })), { status: 404, error: 'Booking not found' });
  }));

test('two bookings of one block at once: one gets it', () =>
  withMoa(async (_h, book) => {
    assert.deepEqual((await statuses([book(), book()])).sort(), [200, 409]);
  }));

test('the migration sets the old bookings aside, and no id is given twice', async () => {
  const shipped = fileURLToPath(new URL('../migrations', import.meta.url));
  const dir = await mkdtemp(join(tmpdir(), 'sot-blocks-'));
  const db = await createPgliteDb();
  try {
    await cp(shipped, dir, { recursive: true });
    await rm(join(dir, 'bookings', '0002_blocks.sql'));
    await migrate(db, dir);
    const insert = (table: string, columns: string, values: string) =>
      db.query<{ id: unknown }>(
        `insert into sot_bookings.${table} (theater, airspace_id, ${columns} start_utc, end_utc, record) ` +
          `values ('Syria', 'R21', ${values} now(), now(), '{"altitudeFt": 20000}') returning id`,
      );
    await insert('airspace', 'altitude_ft,', '20000,');
    await insert('airspace', 'altitude_ft,', '20000,');
    await db.query('delete from sot_bookings.airspace where id = 2');
    assert.deepEqual(await migrate(db), ['bookings/0002_blocks.sql']);
    const kept = await db.query('select id, record from sot_bookings.airspace_before_blocks');
    assert.deepEqual(
      kept.rows.map((row) => row.record),
      [{ altitudeFt: 20000 }],
    );
    assert.deepEqual((await db.query('select 1 from sot_bookings.airspace')).rows, []);
    assert.equal(Number((await insert('airspace', '', '')).rows[0]?.id), 3);
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
});
