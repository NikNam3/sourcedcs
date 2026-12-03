// The release ops (docs/adr/0174, DES-RELEASE-2 §3.2, §3.4): RequestRelease, AnswerRelease, SetReleaseMode.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { crew, freshStrip, steppedWallClock, lapseNlaGuard, act } from './helpers/efsp-scenario.mjs';
import { releaseAct, mustReleaseAct, departureTo, allOnRequest, frameOf } from './helpers/release-scenario.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const paths = withPaths('efsp-release-ops-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES });
fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
paths.apply();
const { createEfsp } = await import('../src/efsp/index.js');

const ATC = { OPS: 'INCIRLIK', CD: 'INCIRLIK', GC: 'INCIRLIK', LC: 'INCIRLIK', AP: 'INCIRLIK', CTR: 'CENTER' };
const AP = { facilityId: 'INCIRLIK', positionId: 'AP' };
function fresh() {
  fs.rmSync(paths.file('board.json'), { force: true });
  const efsp = createEfsp({ wallClock: steppedWallClock() });
  return { efsp, c: crew(efsp, ATC) };
}
/** An ON_REQ field with a lined-up flight whose request LC has opened by hand. */
async function asked(callsign = 'VIPER11') {
  const { efsp, c } = fresh();
  allOnRequest(efsp, c.AP);
  const strip = await departureTo(efsp, c, callsign);
  const r = mustReleaseAct(efsp, c.LC, 'LC', { kind: 'RequestRelease', flightDataId: strip.flightDataId });
  return { efsp, c, strip, request: r.ack.request, r };
}

test('LC asks: the request opens with the flight\'s snapshot and the release Positions; the ack and delta carry it', async () => {
  const { efsp, strip, request, r } = await asked();
  assert.deepEqual({ ...request, requestedAt: 0 }, {
    flightDataId: strip.flightDataId, rev: 1, stripId: strip.stripId, facilityId: 'INCIRLIK',
    requestedBy: { facilityId: 'INCIRLIK', positionId: 'LC' }, requestedAt: 0, auto: false, airportIcao: 'LTAG', runwayEnd: request.runwayEnd,
    releasePositions: [AP], flight: { acid: 'VIPER11', aircraftType: 'F16', flightSize: request.flight.flightSize, stereoRouteName: '', requestedAltitude: '250', initialAltitude: null },
    state: 'OPEN', answer: null, revoked: false,
  });
  assert.equal(r.ack.type, 'efsp-release-ack');
  assert.equal(r.ack.flightDataId, strip.flightDataId);
  assert.equal(r.ack.releaseSeq, efsp.releaseStore.currentSeq);
  const delta = frameOf(r.broadcasts, 'efsp-release-delta');
  assert.deepEqual(delta.requests, { updated: [request], gone: [] });
  assert.equal('airfields' in delta, false, 'no switch moved');
  assert.equal(freshStrip(efsp, strip).state, 'LUAW');
});

test('AP answers RELEASED with a heading and altitude: the flight data and its clearance cells are written, CTO goes', async () => {
  const { efsp, c, strip, request } = await asked();
  const r = mustReleaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'RELEASED', heading: '270', altitude: '050' }, request.rev);
  assert.equal(r.ack.request.state, 'RELEASED');
  assert.deepEqual(r.ack.request.answer.by, AP);
  const fd = efsp.flightDataStore.getFlightData(strip.flightDataId);
  assert.equal(fd.assigned.departureRelease, 'RELEASED');
  assert.deepEqual(fd.assigned.releaseAnsweredBy, AP);
  assert.ok(fd.clearance.heading.entries.some(e => e.status === 'ACTIVE'), 'heading assigned');
  assert.ok(fd.clearance.altitude.entries.some(e => e.status === 'ACTIVE'), 'altitude assigned');
  const board = r.broadcasts.find(f => f.type === 'efsp-board-delta');
  assert.deepEqual(board.flightDataList.updated.map(f => f.flightDataId), [strip.flightDataId]);
  assert.equal(r.broadcasts.indexOf(board) < r.broadcasts.indexOf(frameOf(r.broadcasts, 'efsp-release-delta')), true, 'the flight data before the release');
  await lapseNlaGuard(efsp.wallClock);
  assert.equal(act(efsp, c.LC, 'LC', freshStrip(efsp, strip), { kind: 'InvokeNla' }).ok, true);
});

test('REL AT and HOLD, expect N min', async () => {
  const { efsp, c, strip, request } = await asked();
  const held = mustReleaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'HOLD', expectDelayMin: 10 }, request.rev);
  assert.equal(held.ack.request.state, 'HOLD');
  assert.equal(held.ack.request.revoked, false, 'never released: nothing revoked');
  assert.equal(efsp.flightDataStore.getFlightData(strip.flightDataId).assigned.expectDelayMin, 10);
  const at = mustReleaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'RELEASE_TIME', releaseTimeUtc: '2359' }, held.ack.request.rev);
  assert.equal(at.ack.request.state, 'RELEASE_TIME');
  assert.equal(releaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'RELEASE_TIME' }, at.ack.request.rev).ack.reason, 'VALIDATION_ERROR');
  assert.equal(releaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'MAYBE' }, at.ack.request.rev).ack.reason, 'VALIDATION_ERROR');
});

test('two answers on one rev: the first wins, the second is STALE_REV', async () => {
  const { efsp, c, strip, request } = await asked();
  mustReleaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'RELEASED' }, request.rev);
  const late = releaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'HOLD' }, request.rev);
  assert.equal(late.ack.reason, 'STALE_REV');
  assert.equal(efsp.releaseStore.get(strip.flightDataId).state, 'RELEASED');
});

test('a HOLD after a release marks the request revoked until it is released again', async () => {
  const { efsp, c, strip, request } = await asked();
  const rel = mustReleaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'RELEASED' }, request.rev);
  const back = mustReleaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'HOLD' }, rel.ack.request.rev);
  assert.equal(back.ack.request.revoked, true);
  const again = mustReleaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'RELEASED' }, back.ack.request.rev);
  assert.equal(again.ack.request.revoked, false);
});

test('who may: GC asking is PERMISSION_DENIED; CTR answering an Incirlik flight, or LC setting a switch, is NOT_RELEASE_POSITION', async () => {
  const { efsp, c, strip, request } = await asked();
  assert.equal(releaseAct(efsp, c.GC, 'GC', { kind: 'RequestRelease', flightDataId: strip.flightDataId }).ack.reason, 'PERMISSION_DENIED');
  const ctr = releaseAct(efsp, c.CTR, 'CTR', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'RELEASED' }, request.rev);
  assert.equal(ctr.ack.reason, 'NOT_RELEASE_POSITION');
  assert.equal(ctr.ack.detail, "CTR is not where LTAG's departures are released");
  assert.equal(releaseAct(efsp, c.LC, 'LC', { kind: 'SetReleaseMode', airportIcao: 'LTAG', runwayEnd: '23', mode: 'AUTO' }).ack.reason, 'NOT_RELEASE_POSITION');
  assert.equal(releaseAct(efsp, c.AP, 'AP', { kind: 'SetReleaseMode', airportIcao: 'LTAG', runwayEnd: '99', mode: 'AUTO' }).ack.reason, 'VALIDATION_ERROR');
  assert.equal(releaseAct(efsp, c.AP, 'AP', { kind: 'SetReleaseMode', airportIcao: 'XXXX', runwayEnd: '23', mode: 'AUTO' }).ack.reason, 'NOT_FOUND');
  assert.equal(releaseAct(efsp, c.AP, 'AP', { kind: 'Nope' }).ack.reason, 'VALIDATION_ERROR');
});

test('asking for a flight that is released already is refused', async () => {
  const { efsp, c } = fresh();
  const strip = await departureTo(efsp, c, 'AUTO11');
  const r = releaseAct(efsp, c.LC, 'LC', { kind: 'RequestRelease', flightDataId: strip.flightDataId });
  assert.equal(r.ack.reason, 'VALIDATION_ERROR');
  assert.equal(r.ack.detail, 'the flight is released already');
});

test('ON_REQ -> AUTO answers the end\'s open and held requests RELEASED, standing, by the Position that set it', async () => {
  const { efsp, c, strip, request } = await asked('OPEN11');
  const other = await departureTo(efsp, c, 'HOLD11');
  const asked2 = mustReleaseAct(efsp, c.LC, 'LC', { kind: 'RequestRelease', flightDataId: other.flightDataId }).ack.request;
  mustReleaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: other.flightDataId, answer: 'HOLD' }, asked2.rev);
  const end = request.runwayEnd;
  const r = mustReleaseAct(efsp, c.AP, 'AP', { kind: 'SetReleaseMode', airportIcao: 'LTAG', runwayEnd: end, mode: 'AUTO' });
  assert.deepEqual(r.ack.standing.sort(), [strip.flightDataId, other.flightDataId].sort());
  for (const id of [strip.flightDataId, other.flightDataId]) {
    const rec = efsp.releaseStore.get(id);
    assert.equal(rec.state, 'RELEASED');
    assert.equal(rec.answer.standing, true);
    assert.deepEqual(rec.answer.by, AP);
    assert.equal(efsp.flightDataStore.getFlightData(id).assigned.departureRelease, 'RELEASED');
  }
  const delta = frameOf(r.broadcasts, 'efsp-release-delta');
  assert.equal(delta.airfields[0].modes[end], 'AUTO');
  // Back to ON_REQ: the standing answer stays.
  mustReleaseAct(efsp, c.AP, 'AP', { kind: 'SetReleaseMode', airportIcao: 'LTAG', runwayEnd: end, mode: 'ON_REQ' });
  assert.equal(efsp.releaseStore.get(strip.flightDataId).state, 'RELEASED');
});

test('the snapshot carries releases: the airfields with their switches and Positions, and the requests', async () => {
  const { efsp, c, request } = await asked();
  const snap = efsp.snapshotFor(c.LC.session);
  assert.deepEqual(snap.releases.airfields, [{
    facilityId: 'INCIRLIK', airportIcao: 'LTAG', runwayEnds: ['05', '23'], modes: { '05': 'ON_REQ', '23': 'ON_REQ' },
    releasePositions: [AP], towerPositions: [{ facilityId: 'INCIRLIK', positionId: 'LC' }],
  }]);
  assert.deepEqual(snap.releases.requests, [request]);
  assert.equal(snap.storeSeqs.releases, efsp.releaseStore.currentSeq);
});

test('a release survives a restart: the switches and the requests come back', async () => {
  const { efsp, strip } = await asked();
  efsp.persist();
  const back = createEfsp();
  assert.equal(back.releaseStore.modeOf('LTAG', '23'), 'ON_REQ');
  assert.equal(back.releaseStore.get(strip.flightDataId).state, 'OPEN');
});

test('the mission reset puts the switches back to AUTO and clears the requests, with one release delta', async () => {
  const { efsp } = await asked();
  const { frames } = efsp.resetForMission();
  const delta = frames.find(f => f.type === 'efsp-release-delta');
  assert.ok(delta);
  assert.deepEqual(delta.airfields[0].modes, { '05': 'AUTO', '23': 'AUTO' });
  assert.equal(delta.requests.gone.length, 1);
  assert.equal(efsp.releaseStore.getAll().length, 0);
});
