import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import { createApp } from '../src/app.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createDcsLink } from '../src/sim/dcs-link.ts';
import { buildSim, wireSim, type Sim } from '../src/sim/wire-sim.ts';
import { createHub } from '../src/stream/hub.ts';
import { BASE_ENV } from './helpers/env.ts';
import { PROTO_ROOT, startFakeDcs, type FakeDcs } from './helpers/fake-dcs.ts';
import { RAW } from './helpers/mission-weather.ts';
import { readStream, waitFor } from './helpers/sse-harness.ts';

const ENV = { ...BASE_ENV, SOT_KEY_READER: 'rk' };
const OFFSETS = new Map([
  ['Syria', 3],
  ['Caucasus', 4],
]);

type Rig = { base: string; dcs: FakeDcs; sim: Sim };

async function withSim(fn: (rig: Rig) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  const dcs = await startFakeDcs();
  try {
    await migrate(db);
    const hub = createHub();
    const sim = buildSim({ db, hub, offsets: () => OFFSETS });
    await sim.tracker.init();
    const server: Server = createApp({ env: ENV, db, hub, registry: { domains: [sim.domain] } }).listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const link = createDcsLink({ host: dcs.host, protoRoot: PROTO_ROOT, pollMs: 50 });
    wireSim({ link, ...sim });
    link.start();
    try {
      await fn({ base: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, dcs, sim });
    } finally {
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

const auth = { authorization: 'Bearer rk' };

async function getJson(url: string): Promise<{ state?: string; value?: Record<string, unknown> }> {
  const response = await fetch(url, { headers: auth });
  assert.equal(response.status, 200);
  return (await response.json()) as { state?: string; value?: Record<string, unknown> };
}

test('GET /v1/sim/time answers OK RUNNING Syria', () =>
  withSim(async ({ base, sim }) => {
    assert.ok(await waitFor(() => sim.clock.answer().state === 'OK'));
    const body = await getJson(`${base}/v1/sim/time`);
    assert.equal(body.state, 'OK');
    const value = body.value ?? {};
    assert.deepEqual([value['state'], value['theater']], ['RUNNING', 'Syria']);
  }));

test("GET /v1/sim/weather answers the load's weather for the current mission", () =>
  withSim(async ({ base, dcs, sim }) => {
    assert.ok(await waitFor(() => sim.tracker.current() !== null));
    assert.equal((await getJson(`${base}/v1/sim/weather`)).state, 'NONE');
    dcs.setFields({ sortie: 'Op One', date: { Year: 2016, Month: 6, Day: 21 }, start_time: 9000, weather: RAW });
    dcs.missionStart();
    let body = await getJson(`${base}/v1/sim/weather`);
    for (let i = 0; i < 100 && body.state !== 'OK'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      body = await getJson(`${base}/v1/sim/weather`);
    }
    assert.equal(body.state, 'OK');
    assert.equal(body.value?.['missionId'], sim.tracker.current()?.id);
    assert.deepEqual(body.value?.['wind'], { fromDegTrue: 270, speedMps: 5, turbulenceMps: 2 });
  }));

test('POST /v1/sim/time is 403', () =>
  withSim(async ({ base }) => {
    const response = await fetch(`${base}/v1/sim/time`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ zuluMs: 0 }),
    });
    assert.equal(response.status, 403);
  }));

test('a mission_start with a new fingerprint shows on the stream as one MISSION_START change, reset YES', () =>
  withSim(async ({ base, dcs, sim }) => {
    assert.ok(await waitFor(() => sim.tracker.current() !== null && dcs.streams() > 0));
    assert.equal((await getJson(`${base}/v1/sim/mission`)).value?.['reason'], 'FIRST');
    const abort = new AbortController();
    const response = await fetch(`${base}/v1/stream?topics=sim.mission`, { headers: auth, signal: abort.signal });
    const stream = readStream(response, abort);
    try {
      const resync = await stream.next();
      assert.equal(resync.event, 'resync');
      const seen = Number(/sim\.mission=(\d+)$/.exec(resync.id ?? '')?.[1]);
      dcs.setFields({ sortie: 'Op Two', date: { Year: 2016, Month: 6, Day: 22 }, start_time: 3600 });
      dcs.missionStart();
      const message = await stream.next();
      assert.equal(message.event, 'change');
      const { topic, seq, payload } = message.data as { topic: string; seq: number; payload: Record<string, unknown> };
      assert.equal(topic, 'sim.mission');
      // The very next change on the topic: nothing came between the resync and the roll.
      assert.equal(seq, seen + 1);
      assert.equal(payload['reason'], 'MISSION_START');
      assert.equal(payload['reset'], 'YES');
      assert.equal(payload['seq'], 2);
    } finally {
      stream.close();
    }
  }));
