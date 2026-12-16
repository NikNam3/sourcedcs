// What a booking fixes of its area (DES-SSOT-P05-AIRSPACE §5.1, rules 5 and 6). The clock stands at 12:00.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Area, Geometry } from '../src/domains/airspaces/validate.ts';
import { withAirspaces, type Harness } from './helpers/airspace-harness.ts';
import { CZ, MOAE } from './helpers/airspace-records.ts';

const msl = (value: number) => ({ value, unit: 'MSL' }) as const;
const fl = (value: number) => ({ value, unit: 'FL' }) as const;
const at = (hhmm: string) => `2026-12-16T${hhmm}:00.000Z`;
const OTHER: Geometry = CZ.geometry;

const BLOCK = { floor: fl(100), ceiling: fl(150), callsigns: ['VIPER 1'] };
const RUNNING = { startUtc: at('11:00'), endUtc: at('13:00') };
const COMING = { startUtc: at('14:00'), endUtc: at('16:00') };

async function withBooking(
  slot: object,
  fn: (h: Harness, put: (extra: Partial<Area>) => ReturnType<Harness['put']>) => Promise<void>,
) {
  await withAirspaces(async (h) => {
    await h.put(MOAE);
    const booking = {
      airspaceRef: { theater: 'Syria', airspaceId: 'MOAE' },
      bookedBy: { sub: 'u1', name: 'V' },
      ...slot,
    };
    assert.equal((await h.bookings({ op: 'book', booking })).status, 200);
    await fn(h, (extra) => h.put({ ...MOAE, ...extra }));
  });
}

test('while a booking runs the area keeps its type, limits and outline, and stays', () =>
  withBooking({ ...RUNNING, ...BLOCK }, async ({ remove }, put) => {
    const running = { status: 409, error: 'A booking is running', conflict: { id: 1, ...RUNNING, ...BLOCK } };
    for (const extra of [
      { type: 'WARNING' },
      { floor: msl(4000) },
      { ceiling: null },
      { geometry: OTHER },
      { geometry: null },
    ] as const) {
      assert.deepEqual(await put(extra), running, JSON.stringify(extra));
    }
    assert.deepEqual(await remove('MOAE'), running);
  }));

test('while a booking runs the rest may change, and the same record passes again', () =>
  withBooking({ ...RUNNING, ...BLOCK }, async (_h, put) => {
    assert.equal((await put({})).status, 200);
    const rest = { name: 'East', controllingPositionId: 'AP', workingFrequencyMhz: null, boundaryExempt: true };
    assert.equal((await put(rest)).status, 200);
  }));

test('a coming booking keeps its block and its area', () =>
  withBooking({ ...COMING, ...BLOCK }, async ({ remove }, put) => {
    const booked = { status: 409, error: 'Booked', conflict: { id: 1, ...COMING, ...BLOCK } };
    for (const extra of [{ ceiling: fl(149) }, { floor: fl(101) }, { type: 'ALERT' }] as const) {
      assert.deepEqual(await put(extra), booked, JSON.stringify(extra));
    }
    assert.deepEqual(await remove('MOAE'), booked);
    assert.equal((await put({ ceiling: fl(150), geometry: OTHER, type: 'WARNING' })).status, 200);
  }));

test('a coming booking of the whole area moves with its limits', () =>
  withBooking(COMING, async (_h, put) => {
    assert.equal((await put({ floor: msl(8000), ceiling: fl(120) })).status, 200);
  }));

test('a booking that is over or cancelled fixes nothing', () =>
  withBooking({ ...COMING, ...BLOCK }, async ({ bookings, clock, remove }, put) => {
    await bookings({ op: 'cancel', id: 1 });
    assert.equal((await put({ ceiling: fl(120) })).status, 200);
    const booking = { airspaceRef: { theater: 'Syria', airspaceId: 'MOAE' }, bookedBy: { sub: 'u1', name: 'V' } };
    await bookings({ op: 'book', booking: { ...booking, ...RUNNING } });
    clock.now = new Date(at('13:00'));
    assert.equal((await put({ type: 'WARNING' })).status, 200);
    assert.equal((await remove('MOAE')).status, 200);
  }));
