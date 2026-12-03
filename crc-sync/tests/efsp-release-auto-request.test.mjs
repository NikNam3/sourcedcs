// The request goes by itself (docs/adr/0174, DES-RELEASE-2 §3.7): one test per row of the whole-stack table, and a
// property over generated holdings.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { crew, hold, freshStrip, steppedWallClock, lapseNlaGuard, mustAct } from './helpers/efsp-scenario.mjs';
import { mustReleaseAct, departureTo, allOnRequest } from './helpers/release-scenario.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const paths = withPaths('efsp-release-auto-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES });
fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
paths.apply();
const { createEfsp } = await import('../src/efsp/index.js');

const SPLIT = { OPS: 'INCIRLIK', CD: 'INCIRLIK', GC: 'INCIRLIK', LC: 'INCIRLIK', AP: 'INCIRLIK', CTR: 'CENTER' };
const LOCAL = ['OPS', 'CD', 'GC', 'LC', 'AP'];
function fresh(staffed = SPLIT) {
  fs.rmSync(paths.file('board.json'), { force: true });
  const efsp = createEfsp({ wallClock: steppedWallClock() });
  return { efsp, c: crew(efsp, staffed) };
}
/** One controller holding every Incirlik Position (its own session under each name). */
function oneController(efsp) {
  const session = { controllerId: 'solo' };
  hold(efsp, session, 'INCIRLIK', LOCAL);
  return Object.fromEntries(LOCAL.map(p => [p, { session, facilityId: 'INCIRLIK' }]));
}
const stampOf = (efsp, strip) => efsp.boardStoreFor('INCIRLIK').releaseStatusFor(freshStrip(efsp, strip), efsp.clock.now());

test('row 1: one controller holds CD..LC and the release Position: no request, the flight is released (SELF)', async () => {
  fs.rmSync(paths.file('board.json'), { force: true });
  const efsp = createEfsp({ wallClock: steppedWallClock() });
  const c = oneController(efsp);
  allOnRequest(efsp, c.AP);
  const strip = await departureTo(efsp, c, 'SOLO11', 'RUNWAY_QUEUE');
  assert.deepEqual(efsp.reconcileReleases().opened, []);
  assert.equal(efsp.releaseStore.getAll().length, 0);
  assert.equal(stampOf(efsp, strip).source, 'SELF');
});

test('row 2: tower split from departure, runway AUTO: nothing opens, the flight is released', async () => {
  const { efsp, c } = fresh();
  const strip = await departureTo(efsp, c, 'AUTO11');
  assert.deepEqual(efsp.reconcileReleases().opened, []);
  assert.equal(stampOf(efsp, strip).state, 'RELEASED');
});

test('row 3: tower split, runway ON REQ: the request opens by itself at RUNWAY_QUEUE, asked by LC, not before', async () => {
  const { efsp, c } = fresh();
  allOnRequest(efsp, c.AP);
  const taxi = await departureTo(efsp, c, 'TAXI11', 'RUNWAY_QUEUE');
  assert.equal(efsp.releaseStore.getAll().length, 0, 'nothing until the sweep');
  const r = efsp.reconcileReleases();
  assert.deepEqual(r.opened, [taxi.flightDataId]);
  assert.equal(r.messages[0].type, 'efsp-release-delta');
  const rec = efsp.releaseStore.get(taxi.flightDataId);
  assert.equal(rec.auto, true);
  assert.deepEqual(rec.requestedBy, { facilityId: 'INCIRLIK', positionId: 'LC' });
  assert.deepEqual(efsp.reconcileReleases().opened, [], 'once');
  // Departure's one tap.
  mustReleaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: taxi.flightDataId, answer: 'RELEASED' }, rec.rev);
  assert.equal(stampOf(efsp, taxi).state, 'RELEASED');
});

test('row 4: a hat moves during an open request so requester and release Position are one controller: the card goes, released', async () => {
  const { efsp, c } = fresh();
  allOnRequest(efsp, c.AP);
  const strip = await departureTo(efsp, c, 'HAT11');
  efsp.reconcileReleases();
  assert.ok(efsp.releaseStore.get(strip.flightDataId));
  hold(efsp, c.AP.session, 'INCIRLIK', []);
  hold(efsp, c.LC.session, 'INCIRLIK', ['LC', 'AP']);
  const r = efsp.reconcileReleases();
  assert.deepEqual(r.closed, [strip.flightDataId]);
  assert.equal(efsp.releaseStore.get(strip.flightDataId), null);
  assert.equal(stampOf(efsp, strip).source, 'SELF');
});

test('row 5: the stack splits again (a new LC signs on): an uncleared flight follows the switch, its request goes by itself', async () => {
  fs.rmSync(paths.file('board.json'), { force: true });
  const efsp = createEfsp({ wallClock: steppedWallClock() });
  const c = oneController(efsp);
  allOnRequest(efsp, c.AP);
  const strip = await departureTo(efsp, c, 'SPLIT11', 'RUNWAY_QUEUE');
  efsp.reconcileReleases();
  assert.equal(efsp.releaseStore.getAll().length, 0);
  hold(efsp, c.AP.session, 'INCIRLIK', ['OPS', 'CD', 'GC', 'AP']);
  hold(efsp, { controllerId: 'new-lc' }, 'INCIRLIK', ['LC']);
  assert.deepEqual(efsp.reconcileReleases().opened, [strip.flightDataId]);
  assert.equal(stampOf(efsp, strip).state, 'RELEASE_REQUIRED');
});

/** Every audit line of `op` in the Mutation log. */
const auditOf = (op) => (fs.existsSync(paths.file('mutations.jsonl')) ? fs.readFileSync(paths.file('mutations.jsonl'), 'utf8') : '')
  .split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(e => e.op === op);

test('H189 (3c): the last release Position leaves: the field goes back to AUTO, the open request released standing, audited', async () => {
  const { efsp, c } = fresh();
  allOnRequest(efsp, c.AP);
  const strip = await departureTo(efsp, c, 'GONE11');
  efsp.reconcileReleases();
  assert.equal(efsp.releaseStore.get(strip.flightDataId).state, 'OPEN');
  const auditBefore = auditOf('SystemReleaseModeAuto').length;
  hold(efsp, c.AP.session, 'INCIRLIK', []);
  hold(efsp, c.CTR.session, 'CENTER', []);
  const r = efsp.reconcileReleases();
  assert.deepEqual(efsp.releaseStore.modesOf('LTAG', ['05', '23']), { '05': 'AUTO', 23: 'AUTO' });
  assert.deepEqual(r.standing, [strip.flightDataId]);
  const rec = efsp.releaseStore.get(strip.flightDataId);
  assert.equal(rec.state, 'RELEASED');
  assert.equal(rec.answer.standing, true);
  assert.equal(rec.answer.by, null, 'no Position answered: the switch went back by itself');
  assert.equal(efsp.flightDataStore.getFlightData(strip.flightDataId).assigned.departureRelease, 'RELEASED');
  assert.equal(stampOf(efsp, strip).state, 'RELEASED');
  // The same change the switch sends: the release delta with the airfields whole, and the flight data on its Board.
  const delta = r.messages.find(m => m.type === 'efsp-release-delta');
  assert.deepEqual(delta.airfields[0].modes, { '05': 'AUTO', 23: 'AUTO' });
  assert.ok(r.messages.some(m => m.type === 'efsp-board-delta' && m.flightDataList.updated.some(f => f.flightDataId === strip.flightDataId)), 'the flight data goes out');
  const lines = auditOf('SystemReleaseModeAuto').slice(auditBefore);
  assert.deepEqual(lines.map(l => [l.airportIcao, l.runwayEnd, l.actorId, l.reason, l.ok]), [['LTAG', '05', 'system', 'NO_RELEASE_POSITION', true], ['LTAG', '23', 'system', 'NO_RELEASE_POSITION', true]]);
  assert.ok(lines.some(l => (l.standing || []).includes(strip.flightDataId)));
  // Once: nothing moves again.
  const again = efsp.reconcileReleases();
  assert.equal(again.changed, false);
  // A returning release controller finds AUTO; ON_REQ is set again by hand.
  hold(efsp, c.AP.session, 'INCIRLIK', ['AP']);
  efsp.reconcileReleases();
  assert.equal(efsp.releaseStore.modeOf('LTAG', '23'), 'AUTO');
});

test('H190: within the sign-on grace after start-up the switch stays; once it is over, a field with nobody goes back to AUTO', async () => {
  fs.rmSync(paths.file('board.json'), { force: true });
  const wallClock = steppedWallClock();
  const first = createEfsp({ wallClock });
  const c = crew(first, SPLIT);
  allOnRequest(first, c.AP);
  first.persist();
  // A restart: the Board (and its switches) come back, nobody is signed on yet.
  const efsp = createEfsp({ wallClock, releaseRevertGraceMs: 15000 });
  assert.equal(efsp.releaseStore.modeOf('LTAG', '23'), 'ON_REQ');
  wallClock.step(14000);
  assert.deepEqual(efsp.reconcileReleases().ends, [], 'inside the grace: controllers are reconnecting');
  assert.equal(efsp.releaseStore.modeOf('LTAG', '23'), 'ON_REQ');
  wallClock.step(1000);
  assert.equal(efsp.reconcileReleases().ends.length, 2, 'the grace is over and nobody came back');
  assert.equal(efsp.releaseStore.modeOf('LTAG', '23'), 'AUTO');
});

test('H190: a release controller back inside the grace keeps the switch', async () => {
  fs.rmSync(paths.file('board.json'), { force: true });
  const wallClock = steppedWallClock();
  const first = createEfsp({ wallClock });
  allOnRequest(first, crew(first, SPLIT).AP);
  first.persist();
  const efsp = createEfsp({ wallClock, releaseRevertGraceMs: 15000 });
  efsp.reconcileReleases();
  crew(efsp, { AP: 'INCIRLIK' });
  wallClock.step(60000);
  efsp.reconcileReleases();
  assert.equal(efsp.releaseStore.modeOf('LTAG', '23'), 'ON_REQ');
});

test('H189 (3c): a held request is released standing too', async () => {
  const { efsp, c } = fresh();
  allOnRequest(efsp, c.AP);
  const strip = await departureTo(efsp, c, 'HELD11');
  efsp.reconcileReleases();
  const rec = efsp.releaseStore.get(strip.flightDataId);
  mustReleaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'HOLD', expectDelayMin: 10 }, rec.rev);
  hold(efsp, c.AP.session, 'INCIRLIK', []);
  hold(efsp, c.CTR.session, 'CENTER', []);
  efsp.reconcileReleases();
  assert.equal(efsp.releaseStore.get(strip.flightDataId).state, 'RELEASED');
  assert.equal(stampOf(efsp, strip).state, 'RELEASED');
});

test('H189 (3c): a release Position consolidated at a staffed one keeps the switch', async () => {
  const { efsp, c } = fresh();
  allOnRequest(efsp, c.AP);
  await departureTo(efsp, c, 'KEEP11');
  hold(efsp, c.AP.session, 'INCIRLIK', []);
  hold(efsp, c.LC.session, 'INCIRLIK', ['LC', 'AP']);
  efsp.reconcileReleases();
  assert.equal(efsp.releaseStore.modeOf('LTAG', '23'), 'ON_REQ');
  assert.equal(auditOf('SystemReleaseModeAuto').filter(l => l.at === efsp.clock.now()).length, 0);
});

test('the request closes once the flight is airborne', async () => {
  const { efsp, c } = fresh();
  allOnRequest(efsp, c.AP);
  const strip = await departureTo(efsp, c, 'GO11');
  efsp.reconcileReleases();
  const rec = efsp.releaseStore.get(strip.flightDataId);
  mustReleaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'RELEASED' }, rec.rev);
  await lapseNlaGuard(efsp.wallClock);
  mustAct(efsp, c.LC, 'LC', freshStrip(efsp, strip), { kind: 'InvokeNla' });
  assert.deepEqual(efsp.reconcileReleases().closed, [strip.flightDataId]);
});

test('property: over generated holdings, no request where one controller holds both ends, every open request has someone to answer it, and the switch is AUTO when no release Position is left', async () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const { efsp, c } = fresh();
  allOnRequest(efsp, c.AP);
  const strip = await departureTo(efsp, c, 'PROP11');
  const sessions = [c.LC.session, c.AP.session, c.CTR.session, { controllerId: 'x' }];
  const rp = efsp.releasePositions;
  for (let round = 0; round < 60; round++) {
    const incirlik = sessions.map(() => []);
    for (const pos of ['CD', 'GC', 'LC', 'AP']) { const k = rnd(sessions.length + 1); if (k < sessions.length) incirlik[k].push(pos); }
    sessions.forEach((s, i) => {
      hold(efsp, s, 'INCIRLIK', incirlik[i]);
      hold(efsp, s, 'CENTER', rnd(3) === 0 ? ['CTR'] : []);
    });
    // The switch as a release controller would have set it (H189: it goes back to AUTO when none is left).
    for (const end of ['05', '23']) efsp.releaseStore.setMode('LTAG', end, 'ON_REQ');
    efsp.reconcileReleases();
    const live = freshStrip(efsp, strip);
    const rec = efsp.releaseStore.get(strip.flightDataId);
    const why = `round ${round}: ${JSON.stringify(incirlik)}`;
    const anyRelease = rp.releasePositionsOfAirfield('INCIRLIK').some(p => rp.isPresent(p));
    assert.equal(efsp.releaseStore.modeOf('LTAG', '23'), anyRelease ? 'ON_REQ' : 'AUTO', `${why}: AUTO exactly when no release Position is left`);
    if (rp.selfHeld('INCIRLIK', live)) assert.equal(rec, null, why);
    if (rec && rec.state === 'OPEN') {
      const present = rp.releasePositionsOfStrip('INCIRLIK', live).filter(p => rp.isPresent(p));
      assert.ok(present.length, `${why}: someone to answer`);
      const asker = rp.controllerAt(rec.requestedBy);
      assert.ok(present.every(p => rp.controllerAt(p) !== asker), `${why}: the asker is not the answerer`);
    }
  }
});

test('a request that closes and opens again goes on from its rev: an answer to the old one is STALE_REV', async () => {
  const { efsp, c } = fresh();
  allOnRequest(efsp, c.AP);
  const strip = await departureTo(efsp, c, 'REV11');
  efsp.reconcileReleases();
  const old = efsp.releaseStore.get(strip.flightDataId);
  // The hat moves to LC's controller (rule 1 closes it), then AP signs on again (it opens again).
  hold(efsp, c.AP.session, 'INCIRLIK', []);
  hold(efsp, c.LC.session, 'INCIRLIK', ['LC', 'AP']);
  assert.deepEqual(efsp.reconcileReleases().closed, [strip.flightDataId]);
  hold(efsp, c.LC.session, 'INCIRLIK', ['LC']);
  hold(efsp, c.AP.session, 'INCIRLIK', ['AP']);
  efsp.reconcileReleases();
  const again = efsp.releaseStore.get(strip.flightDataId);
  assert.ok(again.rev > old.rev);
  const { releaseAct } = await import('./helpers/release-scenario.mjs');
  assert.equal(releaseAct(efsp, c.AP, 'AP', { kind: 'AnswerRelease', flightDataId: strip.flightDataId, answer: 'RELEASED' }, old.rev).ack.reason, 'STALE_REV');
});
