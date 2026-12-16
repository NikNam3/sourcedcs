// The phase 4 domains end to end: sot-client against the app with the registry start.ts serves (served.ts), on
// PGlite. A filed plan reaches a subscriber as { op, id }, a read returns it, a duplicate is refused with 409; a
// booking goes the same way. The hourly expiry schedule publishes an expire and stops when asked.

import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import { createApp } from '../src/app.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { scheduleExpiry } from '../src/domains/flight-plans/expiry-schedule.ts';
import type { Domain } from '../src/domains/registry.ts';
import { servedRegistry } from '../src/domains/served.ts';
import { createHub } from '../src/stream/hub.ts';
import { BASE_ENV } from './helpers/env.ts';
import { SYRIA } from './helpers/airspace-harness.ts';
import { MOAE } from './helpers/airspace-records.ts';
import { waitFor } from './helpers/sse-harness.ts';

type SotClient = typeof import('../../sot-client/index.js');
type Change = import('../../sot-client/index.js').Change;

const require = createRequire(import.meta.url);
const { createSotClient } = require('../../sot-client/index.js') as SotClient;

const ENV = { ...BASE_ENV, SOT_KEY_SOURCEDCS_WEB: 'web', SOT_KEY_CRC_SYNC: 'crc', SOT_KEY_ADMIN: 'admin' };
const NOW = new Date('2026-11-30T12:00:00.000Z');
const BY = { sub: 'u1', name: 'Viper' };
const SIM_STUB: Domain = { name: 'sim', items: {} };
const PLAN = { aircraftId: 'viper11', depAerodrome: 'olba', destAerodrome: 'llbg', submittedBy: BY };
const BOOKING = {
  airspaceRef: { theater: 'Syria', airspaceId: 'MOAE' },
  floor: { value: 5000, unit: 'MSL' },
  ceiling: { value: 150, unit: 'FL' },
  callsigns: ['VIPER 1'],
  startUtc: '2026-11-30T14:00:00.000Z',
  endUtc: '2026-11-30T16:00:00.000Z',
  bookedBy: BY,
};

async function withApp(fn: (baseUrl: string, db: Db) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  let server: Server | undefined;
  try {
    await migrate(db);
    const registry = servedRegistry(SIM_STUB, () => NOW);
    server = createApp({ env: ENV, db, registry }).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server?.once('listening', resolve));
    await fn(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, db);
  } finally {
    if (server !== undefined) {
      server.closeAllConnections();
      await new Promise<void>((resolve) =>
        server?.close(() => {
          resolve();
        }),
      );
    }
    await db.close();
  }
}

test('a filed plan is streamed as { op, id }, read back, and a duplicate is refused with 409', () =>
  withApp(async (baseUrl) => {
    const web = createSotClient({ baseUrl, appKey: 'web' });
    const crc = createSotClient({ baseUrl, appKey: 'crc' });
    const changes: Change[] = [];
    const resyncs: string[] = [];
    const sub = crc.subscribe(['flight-plans.dd1801'], {
      onChange: (change) => changes.push(change),
      onResync: (topic) => resyncs.push(topic),
    });
    try {
      assert.ok(await waitFor(() => resyncs.length === 1), 'the first resync within 5 s');
      assert.deepEqual(await web.send('flight-plans', 'dd1801', { op: 'file', plan: PLAN }), {
        ok: true,
        seq: 1,
        result: { id: 1 },
      });
      assert.ok(await waitFor(() => changes.length === 1), 'the change within 5 s');
      assert.deepEqual(changes, [{ topic: 'flight-plans.dd1801', seq: 1, payload: { op: 'file', id: 1 } }]);

      const read = await crc.get('flight-plans', 'dd1801');
      assert.ok(read.state === 'OK');
      const plans = read.value as Record<string, unknown>[];
      assert.deepEqual(
        plans.map((plan) => [plan['id'], plan['aircraftId']]),
        [[1, 'VIPER11']],
      );

      const duplicate = await web.send('flight-plans', 'dd1801', { op: 'file', plan: PLAN });
      assert.ok(!duplicate.ok);
      assert.equal(duplicate.status, 409);
      // crc-sync sends only the plan status: a delete is refused.
      const refused = await crc.send('flight-plans', 'dd1801', { op: 'delete', id: 1 });
      assert.equal(refused.ok ? 0 : refused.status, 403);
    } finally {
      sub.close();
    }
  }));

test('a booking is sent, read back, and a conflicting one is refused with 409', () =>
  withApp(async (baseUrl) => {
    const web = createSotClient({ baseUrl, appKey: 'web' });
    const admin = createSotClient({ baseUrl, appKey: 'admin' });
    assert.ok((await admin.send('theaters', 'all', { op: 'put', key: 'Syria', record: SYRIA })).ok);
    assert.ok((await web.send('airspaces', 'all', { op: 'put', key: 'Syria/MOAE', record: MOAE })).ok);
    assert.deepEqual(await web.send('bookings', 'airspace', { op: 'book', booking: BOOKING }), {
      ok: true,
      seq: 1,
      result: { id: 1 },
    });
    const read = await web.get('bookings', 'airspace');
    assert.ok(read.state === 'OK');
    assert.equal((read.value as unknown[]).length, 1);
    const { startUtc, endUtc, floor, ceiling, callsigns } = BOOKING;
    assert.deepEqual(await web.send('bookings', 'airspace', { op: 'book', booking: BOOKING }), {
      ok: false,
      status: 409,
      error: 'Already booked',
      conflict: { id: 1, startUtc, endUtc, floor, ceiling, callsigns },
    });
  }));

test('the expiry schedule publishes an expire on each run, and stop ends it', () =>
  withApp(async (baseUrl, db) => {
    const web = createSotClient({ baseUrl, appKey: 'web' });
    const old = { ...PLAN, otherInfo: 'DOF/261125' };
    assert.equal((await web.send('flight-plans', 'dd1801', { op: 'file', plan: old })).ok, true);
    const hub = createHub();
    const payloads: unknown[] = [];
    hub.subscribe(['flight-plans.dd1801'], (event) => payloads.push(event.payload));
    const expiry = scheduleExpiry({ db, hub, now: () => NOW, everyMs: 20, log: () => undefined });
    try {
      assert.ok(await waitFor(() => payloads.length === 1), 'an expire within 5 s');
      assert.deepEqual(payloads, [{ op: 'expire', ids: [1] }]);
    } finally {
      expiry.stop();
    }
    const read = await web.get('flight-plans', 'dd1801');
    assert.deepEqual(read.state === 'OK' ? read.value : null, []);
  }));
