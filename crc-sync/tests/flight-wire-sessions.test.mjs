// What one session is sent (STATE-MODEL-PLAN-S2 Task 12; docs/wip/DES-STATE-MODEL.md §5.1, §5.7, §6.1; S6; Review
// Focus 3 and 5; questions.md Q9, Q27, Q41): the snapshot holds only what the session's hats see, a covered hat's
// request follows the cover within one tick, a quiet tick sends nothing, and a mission reset gives every session a
// fresh snapshot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wireKit } from './helpers/flight-wire-kit.mjs';
import { INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ROLES } = require('../src/efsp/authority/roles.js');

const IFR = { rules: 'IFR', airborne: false };
const INCIRLIK_PLACES = ['LTAG', 'LTAG/05', 'LTAG/23', 'LTAG/05-23'];   // id order (requests.js compareIds)
const SNAPSHOT_KEYS = ['flightEpoch', 'flightSeq', 'hats', 'items', 'missionId', 'options', 'places', 'records', 'relations',
  'requests', 'sections', 'type', 'version', 'views'];

/** One frame for the session, and it must be a snapshot. */
function snapshotIn(out, s) {
  const got = out.get(s);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.equal(got[0].type, 'flight-snapshot');
  return got[0];
}

/** VIPER21 cleared, taxied and holding short of REQUIRED LTAG/05: the release request is open to AP (4-3-4 b). */
function releaseAsked(w, s) {
  w.ok(s.ap, 'flight-entry', w.entry('AP', 'LTAG/05', 'RQD', 'releaseSwitch'));
  w.ok(s.cd, 'flight-create', { hat: 'CD', callsign: 'VIPER21', ...IFR });
  const f = w.flightNamed('VIPER21').id;
  w.ok(s.cd, 'flight-entry', w.entry('CD', f, 'CAF', 'clearance'));
  w.ok(s.cd, 'flight-entry', w.entry('CD', f, 'FC GC', 'frequency'));
  w.ok(s.gc, 'flight-answer', { hat: 'GC', requestId: w.openTo('GC')[0].id, answer: 'grant' });
  w.ok(s.gc, 'flight-entry', w.entry('GC', f, 'TX A HS 05', 'surface'));
  w.ok(s.gc, 'flight-entry', w.entry('GC', f, 'HS 05', 'surface'));
  const [release] = w.openTo('AP');
  return { f, release };
}

test('snapshot holds only what the hats see (DES §5.1, §6.1; Q9)', () => {
  const w = wireKit({ over: { roles: { ...INCIRLIK_ROLES, CTR: ROLES.CTR } } });
  const cd = w.session('alice', ['CD']);
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', ...IFR });
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER12', ...IFR });
  const f1 = w.flightNamed('VIPER11').id;
  const f2 = w.flightNamed('VIPER12').id;
  w.ok(cd, 'flight-entry', w.entry('CD', f2, 'HO GC', 'control'));
  w.filed[f2] = { route: 'TARSU', altitude: 'FL250', departure: 'LTAG', destination: 'LTAN' };
  w.notes[f2] = 'CHANGED';

  const gc = w.session('bob', ['GC']).snapshot;
  assert.deepStrictEqual(Object.keys(gc).sort(), SNAPSHOT_KEYS);
  assert.deepStrictEqual(gc.hats, ['GC']);
  assert.deepStrictEqual(gc.records.map(r => r.id), [f2], 'GC is a party of VIPER12 only (the offer)');
  assert.deepStrictEqual(gc.records[0].filed, w.filed[f2]);
  assert.equal(gc.records[0].planNote, 'CHANGED');
  assert.deepStrictEqual(gc.places.map(p => p.id), INCIRLIK_PLACES, 'the places of the hat\'s Facility\'s fields');
  assert.deepStrictEqual(Object.keys(gc.options).sort(), [f2, ...INCIRLIK_PLACES].sort());
  assert.deepStrictEqual(Object.keys(gc.options[f2]), ['GC']);
  assert.equal(gc.options[f2].GC.requests.length, 1);
  assert.deepStrictEqual(Object.keys(gc.sections), [f2]);
  assert.equal(gc.sections[f2].GC.section, 'outbound');
  assert.deepStrictEqual(gc.requests.map(r => [r.subjectId, r.to, r.fact]), [[f2, 'GC', 'control']]);
  assert.ok(gc.items.length > 0 && gc.items.every(i => i.cause.subjectId === f2), 'items of the shown subjects only');
  assert.deepStrictEqual(gc.relations, []);
  assert.deepStrictEqual(gc.views, {});
  assert.equal(gc.flightSeq, w.store.seq);
  assert.equal(gc.missionId, null);

  const mine = w.session('alice2', ['CD']).snapshot;
  assert.deepStrictEqual(mine.records.map(r => r.id), [f1, f2]);
  assert.equal(mine.records.find(r => r.id === f1).filed, null);
  // a Center hat: no Incirlik field is its Facility's, and it is party of nothing
  const ctr = w.session('dave', ['CTR']).snapshot;
  assert.deepStrictEqual([ctr.records, ctr.places, ctr.options, ctr.items], [[], [], {}, []]);
  // a session with no hat sees nothing
  const none = w.wire.snapshotFor({ controllerId: 'nobody' });
  assert.deepStrictEqual([none.hats, none.records, none.places], [[], [], []]);
});

test('request follows the cover (Review Focus 3; docs/adr/0110 consolidation)', () => {
  const w = wireKit();
  const s = { ap: w.session('carol', ['AP']), cd: w.session('alice', ['CD']), gc: w.session('bob', ['GC']) };
  const { f, release } = releaseAsked(w, s);
  const cue = { requestId: release.id, fact: 'clearance', kind: 'released', from: 'system', shape: 'none' };
  assert.deepStrictEqual(w.wire.snapshotFor(s.ap).options[f].AP.requests, [cue]);
  w.wire.snapshotFor(s.gc);
  assert.equal(w.outside.length, 0);

  // AP signs off and GC covers AP (staffing.hatsOf: GC's controller now also wears AP; AP stays staffed)
  w.setHats('carol', []);
  w.setHats('bob', ['GC', 'AP']);
  w.wire.tick();
  assert.equal(w.outside.length, 1);
  const out = w.deliver(w.outside);
  const gc = snapshotIn(out, s.gc);
  assert.deepStrictEqual(gc.hats, ['AP', 'GC']);
  assert.deepStrictEqual(gc.options[f].AP.requests, [cue], 'the cue moved to the covering session');
  assert.deepStrictEqual(gc.requests.map(r => r.id), [release.id]);
  const ap = snapshotIn(out, s.ap);
  assert.deepStrictEqual([ap.hats, ap.records, ap.options, ap.requests], [[], [], {}, []], 'the signed-off session lost it');
  assert.deepStrictEqual(out.get(s.cd), [], 'nothing changed for CD');
  assert.equal(w.store.world().requests[release.id].state, 'OPEN', 'the request stays');

  // the covering session answers it as AP
  w.ok(s.gc, 'flight-answer', { hat: 'AP', requestId: release.id, answer: 'grant' });
  assert.equal(w.store.world().flights[f].facts.clearance.state, 'RELEASED');
});

test('tick sends nothing when nothing changed (DES §5.7 1 Hz check)', () => {
  const w = wireKit();
  const s = { ap: w.session('carol', ['AP']), cd: w.session('alice', ['CD']), gc: w.session('bob', ['GC']) };
  const { f } = releaseAsked(w, s);
  w.wire.tick();
  w.wire.tick();
  assert.equal(w.outside.length, 2);
  for (const [, frames] of w.deliver(w.outside)) assert.deepStrictEqual(frames, []);

  // a change outside the store (the plan link's note) goes out on the next tick, to whoever is shown the flight
  w.outside.length = 0;
  w.notes[f] = 'CHANGED';
  w.wire.tick();
  const out = w.deliver(w.outside);
  for (const who of ['ap', 'gc']) {
    const [d] = out.get(s[who]);
    assert.equal(d.type, 'flight-delta');
    assert.deepStrictEqual(d.records.updated.map(r => [r.id, r.planNote]), [[f, 'CHANGED']]);
    assert.deepStrictEqual(d.items, []);
    assert.equal(d.flightSeq, w.store.seq);
  }
  assert.deepStrictEqual(out.get(s.cd), [], 'CD handed it off: not a party');
});

test('snapshot after reset (Review Focus 5; S6)', () => {
  const w = wireKit();
  const s = { ap: w.session('carol', ['AP']), cd: w.session('alice', ['CD']), gc: w.session('bob', ['GC']) };
  const { f } = releaseAsked(w, s);
  w.ok(s.gc, 'flight-bind', { hat: 'GC', subjectId: f, trackId: 't7' });
  const before = w.wire.heartbeat();

  w.store.resetForMission('M2');
  assert.equal(w.outside.length, 2, 'the MISSION_RESET end of VIPER21 (end review R3a C1), then the reset snapshot');
  const out = w.deliver(w.outside.slice(-1));
  const after = w.wire.heartbeat();
  assert.notEqual(after.flightEpoch, before.flightEpoch);
  for (const who of ['ap', 'cd', 'gc']) {
    const snap = snapshotIn(out, s[who]);
    assert.equal(snap.flightEpoch, after.flightEpoch);
    assert.equal(snap.flightSeq, after.flightSeq);
    assert.equal(snap.missionId, 'M2');
    assert.deepStrictEqual([snap.records, snap.relations, snap.requests, snap.items, snap.sections, snap.views], [[], [], [], [], {}, {}]);
    assert.deepStrictEqual(snap.places.map(p => p.id), INCIRLIK_PLACES);
    assert.ok(snap.places.every(p => Object.values(p.facts).every(x => x.version === 0)), 'place facts initial');
    assert.equal(snap.places.find(p => p.id === 'LTAG/05').facts.releaseSwitch.state, 'AUTO');
  }
  // a flight-resync answers the same snapshot to the sender alone
  const again = w.send(s.cd, 'flight-resync');
  assert.equal(again.ack.type, 'flight-snapshot');
  assert.deepStrictEqual(again.frames, []);
  assert.equal(again.ack.flightEpoch, after.flightEpoch);
});
