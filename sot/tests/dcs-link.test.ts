import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createDcsLink, type DcsLink } from '../src/sim/dcs-link.ts';
import { backoffMs } from '../src/sim/dcs-protos.ts';
import { PROTO_ROOT, startFakeDcs, type FakeDcs } from './helpers/fake-dcs.ts';
import { waitFor } from './helpers/sse-harness.ts';

type Seen = { kind: string; detail?: unknown };

async function withLink(
  fn: (dcs: FakeDcs, link: DcsLink, seen: Seen[]) => Promise<void>,
  token: string | null = null,
): Promise<void> {
  const dcs = await startFakeDcs();
  const link = createDcsLink({ host: dcs.host, token, protoRoot: PROTO_ROOT, pollMs: 50 });
  const seen: Seen[] = [];
  link.on('link', (up) => seen.push({ kind: 'link', detail: up }));
  link.on('time', (localMs) => seen.push({ kind: 'time', detail: new Date(localMs).toISOString() }));
  link.on('mission-start', () => seen.push({ kind: 'mission-start' }));
  link.on('load', (theater, fields) => seen.push({ kind: 'load', detail: { theater, fields } }));
  try {
    link.start();
    await fn(dcs, link, seen);
  } finally {
    await link.stop();
    await dcs.stop();
  }
}

const kinds = (seen: Seen[]) => seen.map((s) => s.kind);

test('emits link up, load and time against the fake', () =>
  withLink(async (_dcs, _link, seen) => {
    assert.ok(await waitFor(() => kinds(seen).includes('load') && kinds(seen).includes('time')));
    assert.deepEqual(seen[0], { kind: 'link', detail: true });
    assert.deepEqual(
      seen.find((s) => s.kind === 'load'),
      {
        kind: 'load',
        detail: {
          theater: 'Syria',
          fields: { sortie: 'Op One', date: { Year: 2016, Month: 6, Day: 21 }, start_time: 9000 },
        },
      },
    );
    assert.deepEqual(
      seen.find((s) => s.kind === 'time'),
      { kind: 'time', detail: '2016-06-21T02:40:07.000Z' },
    );
  }));

test('a mission_start emits mission-start then a fresh load', () =>
  withLink(async (dcs, _link, seen) => {
    assert.ok(await waitFor(() => kinds(seen).includes('load') && dcs.streams() > 0));
    dcs.setTheater('Caucasus');
    dcs.setFields({ sortie: 'Op Two' });
    const before = seen.length;
    dcs.missionStart();
    assert.ok(await waitFor(() => kinds(seen.slice(before)).includes('load')));
    const after = seen.slice(before).filter((s) => s.kind !== 'time');
    assert.deepEqual(after, [
      { kind: 'mission-start' },
      { kind: 'load', detail: { theater: 'Caucasus', fields: { sortie: 'Op Two' } } },
    ]);
  }));

test('a time answer from before a mission_start is dropped', () =>
  withLink(async (dcs, _link, seen) => {
    assert.ok(await waitFor(() => kinds(seen).includes('time') && dcs.streams() > 0));
    dcs.silence();
    assert.ok(await waitFor(() => dcs.held() >= 1));
    const old = dcs.held();
    dcs.setTime('2020-01-01T12:00:00Z');
    dcs.missionStart();
    assert.ok(await waitFor(() => kinds(seen).includes('mission-start')));
    const start = seen.findIndex((s) => s.kind === 'mission-start');
    dcs.answerHeld(old, '2016-06-21T09:00:00Z');
    dcs.speak();
    assert.ok(await waitFor(() => seen.slice(start).some((s) => s.kind === 'time')));
    // Give a late answer from before the mission_start time to show up.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const times = seen.slice(start).filter((s) => s.kind === 'time');
    assert.ok(times.length > 0);
    for (const t of times) assert.equal(t.detail, '2020-01-01T12:00:00.000Z');
  }));

test('the time goes on into the next day at midnight', () =>
  withLink(async (dcs, _link, seen) => {
    dcs.setTime('2026-12-23T23:59:00Z');
    dcs.runOn(120);
    assert.ok(await waitFor(() => seen.some((s) => s.detail === '2026-12-24T00:01:00.000Z')));
  }));

test('a time ask DCS holds is not asked again until it answers; a mission_start asks at once', () =>
  withLink(async (dcs, _link, seen) => {
    assert.ok(await waitFor(() => kinds(seen).includes('time') && dcs.streams() > 0));
    dcs.silence();
    assert.ok(await waitFor(() => dcs.held() === 1));
    const asked = dcs.timeRequests();
    // Ten polls of 50 ms: a paused DCS would hold ten calls without the guard.
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(dcs.held(), 1);
    assert.equal(dcs.timeRequests(), asked);
    dcs.missionStart();
    assert.ok(await waitFor(() => dcs.held() === 2));
    // The new mission's ask is pending now: the polls wait for it too.
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(dcs.held(), 2);
    dcs.speak();
    const before = dcs.timeRequests();
    assert.ok(await waitFor(() => dcs.timeRequests() > before));
  }));

test('the reconnect backoff doubles from 1 s to the cap, jittered to 50-100 % and never below 1 s', () => {
  const top = () => 0.999999;
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 40].map((n) => Math.round(backoffMs(n, top, 30_000) / 1000)),
    [1, 2, 4, 8, 16, 30, 30, 30],
  );
  assert.equal(
    backoffMs(10, () => 0, 30_000),
    15_000,
  );
  assert.equal(
    backoffMs(0, () => 0, 30_000),
    1000,
  );
  // The Playwright harness's cap: a fake DCS started late is found within a couple of seconds.
  assert.equal(backoffMs(10, top, 2000), 2000);
  assert.equal(
    backoffMs(10, () => 0, 2000),
    1000,
  );
});

for (const token of ['s3cret', null]) {
  test(`every call carries ${token === null ? 'no X-API-Key without a token' : 'the token as X-API-Key'}`, () =>
    withLink(async (dcs) => {
      const methods = ['GetTheatre', 'GetTime', 'GetTimeZero', 'StreamEvents', 'Eval'];
      assert.ok(await waitFor(() => methods.every((m) => dcs.tokens.has(m))));
      for (const method of methods) assert.equal(dcs.tokens.get(method), token, method);
    }, token));
}
