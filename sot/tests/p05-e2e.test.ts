// The phase 5 step 1 domains end to end, on PGlite with the registry start.ts serves (served.ts) and the sim wired
// as start.ts wires it: a theater put by hand (tools/send.ts, app admin) reaches sim.time's UTC offset, a refused
// send exits non-zero, and app crc-sync may read the theaters but not send them.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import type { Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { createApp } from '../src/app.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { servedRegistry } from '../src/domains/served.ts';
import { followUtcOffsets } from '../src/domains/theaters/offsets.ts';
import { createDcsLink } from '../src/sim/dcs-link.ts';
import { buildSim, wireSim } from '../src/sim/wire-sim.ts';
import { createHub } from '../src/stream/hub.ts';
import { BASE_ENV } from './helpers/env.ts';
import { PROTO_ROOT, startFakeDcs } from './helpers/fake-dcs.ts';

type SotClient = typeof import('../../sot-client/index.js');

const require = createRequire(import.meta.url);
const { createSotClient } = require('../../sot-client/index.js') as SotClient;
const run = promisify(execFile);

const ENV = { ...BASE_ENV, SOT_KEY_ADMIN: 'adm', SOT_KEY_CRC_SYNC: 'crc' };
const NOW = new Date('2026-11-30T12:00:00.000Z');
const HOUR_MS = 3_600_000;
const SEND = fileURLToPath(new URL('../tools/send.ts', import.meta.url));
const SYRIA = { utcOffsetHours: 3, transitionAltFt: 10000 };

async function withStack(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  const dcs = await startFakeDcs({ theater: 'Syria' });
  try {
    const hub = createHub();
    const offsets = followUtcOffsets({ db, hub });
    const sim = buildSim({ db, hub, offsets: () => offsets.current() });
    const app = createApp({
      env: ENV,
      db,
      hub,
      registry: servedRegistry(sim.domain, () => NOW),
    });
    await migrate(db);
    await offsets.load();
    await sim.tracker.init();
    const link = createDcsLink({ host: dcs.host, protoRoot: PROTO_ROOT, pollMs: 50 });
    wireSim({ link, ...sim });
    link.start();
    const server: Server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    try {
      await fn(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`);
    } finally {
      offsets.stop();
      await link.stop();
      server.closeAllConnections();
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      );
    }
  } finally {
    await dcs.stop();
    await db.close();
  }
}

// Polls an async check every 10 ms until it holds or the time is up.
async function pollFor(check: () => Promise<boolean>, withinMs: number): Promise<boolean> {
  const deadline = Date.now() + withinMs;
  for (;;) {
    if (await check()) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// tools/send.ts as the human runs it; a non-zero exit is returned, not thrown.
async function send(baseUrl: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const env = { ...process.env, SOT_URL: baseUrl, SOT_KEY_ADMIN: 'adm', SOT_ACTOR_NAME: 'Viper' };
  try {
    const { stdout, stderr } = await run(process.execPath, [SEND, ...args], { env });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

test('start-up serves the sim, flight-plans, airspaces, bookings, theaters, airfields, weapons, units, weather, frequencies, routes, points, charts and approaches', () => {
  const names = servedRegistry({ name: 'sim', items: {} }, () => NOW).domains.map((domain) => domain.name);
  assert.deepEqual(names, [
    'sim',
    'flight-plans',
    'airspaces',
    'bookings',
    'theaters',
    'airfields',
    'weapons',
    'units',
    'weather',
    'frequencies',
    'routes',
    'points',
    'charts',
    'approaches',
  ]);
});

test('a theater put with tools/send.ts is seen in sim.time, and crc-sync may read it but not send', () =>
  withStack(async (baseUrl) => {
    const crc = createSotClient({ baseUrl, appKey: 'crc' });
    assert.ok(
      await pollFor(async () => {
        const time = await crc.get('sim', 'time');
        return time.state === 'NONE' && time.reason === 'UNKNOWN_THEATER';
      }, 5000),
      'no Syria record: sim.time is NONE UNKNOWN_THEATER',
    );

    const put = await send(baseUrl, ['theaters', 'all', JSON.stringify({ op: 'put', key: 'Syria', record: SYRIA })]);
    assert.deepEqual(put, { code: 0, stdout: 'seq 1\n', stderr: '' });

    // The offsets reload after the commit, not in the same tick: poll for it.
    let offsetMs: number | null = null;
    assert.ok(
      await pollFor(async () => {
        const time = await crc.get('sim', 'time');
        if (time.state !== 'OK') return false;
        const value = time.value as { zuluMs: number; localMs: number };
        offsetMs = value.localMs - value.zuluMs;
        return true;
      }, 1000),
      'sim.time is OK within 1 s of the put',
    );
    assert.equal(offsetMs, 3 * HOUR_MS);

    const read = await crc.get('theaters', 'all');
    assert.deepEqual(read.state === 'OK' ? read.value : null, [{ key: 'Syria', record: SYRIA }]);
    const refused = await crc.send('theaters', 'all', { op: 'delete', key: 'Syria' });
    assert.equal(refused.ok ? 0 : refused.status, 403);
  }));

test('tools/send.ts prints the refusal and exits non-zero', () =>
  withStack(async (baseUrl) => {
    const missing = await send(baseUrl, ['theaters', 'all', '{"op":"delete","key":"Nowhere"}']);
    assert.equal(missing.code, 1);
    assert.equal(missing.stdout, '');
    assert.equal(missing.stderr, '404 Theater not found\n');

    const bad = await send(baseUrl, ['theaters', 'all', '{"op":"put","key":"Syria","record":{}}']);
    assert.equal(bad.code, 1);
    assert.match(bad.stderr, /^400 invalid body: utcOffsetHours must be/);

    const usage = await send(baseUrl, ['theaters', 'all', 'not json']);
    assert.equal(usage.code, 2);
    assert.match(usage.stderr, /not JSON/);
  }));
