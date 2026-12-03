// The release a ground departure has, on the wire beside `nla` and at the takeoff gate (docs/adr/0174 §3.3, §3.6).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { crew, hold, act, mustAct, advance, lapseNlaGuard, freshStrip, steppedWallClock, DEPARTURE_FLIGHT_DATA } from './helpers/efsp-scenario.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const paths = withPaths('efsp-release-stamp-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES });
fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
paths.apply();
const { createEfsp } = await import('../src/efsp/index.js');
const { stampStrip } = await import('../src/efsp/wire/frames.js');

const ATC = { OPS: 'INCIRLIK', CD: 'INCIRLIK', GC: 'INCIRLIK', LC: 'INCIRLIK', AP: 'INCIRLIK' };

async function linedUp(efsp, c, callsign) {
  fs.rmSync(paths.file('board.json'), { force: true });
  let strip = mustAct(efsp, c.OPS, 'OPS', null, { kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE', flightData: { ...DEPARTURE_FLIGHT_DATA, callsign } });
  strip = await advance(efsp, c.OPS, 'OPS', strip);
  strip = mustAct(efsp, c.CD, 'CD', strip, { kind: 'SetState', toState: 'CLEARED' });
  for (const [pos] of [['CD'], ['GC'], ['GC'], ['LC']]) strip = await advance(efsp, c[pos], pos, strip);
  assert.equal(strip.state, 'LUAW');
  return strip;
}
const stamped = (efsp, strip) => stampStrip(efsp.boardStoreFor('INCIRLIK'), freshStrip(efsp, strip), 'INCIRLIK', null);

test('AUTO (the default): released by the standing release, source AUTO; CLEARED FOR TAKEOFF at once', async () => {
  const efsp = createEfsp({ wallClock: steppedWallClock() });
  const c = crew(efsp, ATC);
  const strip = await linedUp(efsp, c, 'AUTO1');
  assert.deepEqual(stamped(efsp, strip).release, { state: 'RELEASED', source: 'AUTO', releaseTimeUtc: null, voidTimeUtc: null, expectDelayMin: null, by: null, requested: false, void: false, revoked: false });
  assert.deepEqual(stamped(efsp, strip).nla, { toState: 'DEPARTED' });
});

test('ON_REQ, tower split from departure: release required, the takeoff refused with RELEASE_REQUIRED', async () => {
  const efsp = createEfsp({ wallClock: steppedWallClock() });
  const c = crew(efsp, ATC);
  const strip = await linedUp(efsp, c, 'ONREQ1');
  efsp.releaseStore.setMode('LTAG', '23', 'ON_REQ');
  efsp.releaseStore.setMode('LTAG', '05', 'ON_REQ');
  const s = stamped(efsp, strip);
  assert.equal(s.release.state, 'RELEASE_REQUIRED');
  assert.equal(s.release.source, 'ON_REQ');
  assert.deepEqual(s.nla, { inhibited: 'release required', reason: 'RELEASE_REQUIRED' });
  await lapseNlaGuard(efsp.wallClock);
  assert.equal(act(efsp, c.LC, 'LC', freshStrip(efsp, strip), { kind: 'InvokeNla' }).reason, 'RELEASE_REQUIRED');
});

test('ON_REQ with one controller holding LC and AP: released, source SELF, no click', async () => {
  const efsp = createEfsp({ wallClock: steppedWallClock() });
  const c = crew(efsp, ATC);
  const strip = await linedUp(efsp, c, 'SELF1');
  efsp.releaseStore.setMode('LTAG', '23', 'ON_REQ');
  efsp.releaseStore.setMode('LTAG', '05', 'ON_REQ');
  hold(efsp, c.AP.session, 'INCIRLIK', []);
  hold(efsp, c.LC.session, 'INCIRLIK', ['LC', 'AP']);
  const s = stamped(efsp, strip);
  assert.equal(s.release.source, 'SELF');
  assert.deepEqual(s.nla, { toState: 'DEPARTED' });
});

test('an airborne departure and any other strip type carry no release', async () => {
  const efsp = createEfsp({ wallClock: steppedWallClock() });
  const c = crew(efsp, ATC);
  let strip = await linedUp(efsp, c, 'GONE1');
  strip = await advance(efsp, c.LC, 'LC', strip);
  assert.equal(strip.state, 'DEPARTED');
  assert.equal('release' in stamped(efsp, strip), false);
});

test('a switch moving re-states the Strip in the next sweep (the monitor keys on the release too)', async () => {
  const efsp = createEfsp({ wallClock: steppedWallClock() });
  const c = crew(efsp, ATC);
  const strip = await linedUp(efsp, c, 'SWEEP1');
  efsp.nlaStatusMonitor.tick();
  assert.deepEqual(efsp.nlaStatusMonitor.tick(), []);
  efsp.releaseStore.setMode('LTAG', '23', 'ON_REQ');
  efsp.releaseStore.setMode('LTAG', '05', 'ON_REQ');
  const moved = efsp.nlaStatusMonitor.tick().flatMap(p => p.strips).find(s => s.stripId === strip.stripId);
  assert.equal(moved.release.state, 'RELEASE_REQUIRED');
});
