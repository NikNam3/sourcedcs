/* The client's flight store (STATE-MODEL-PLAN-S3 Task 5): the frames are the real server's, built with crc-sync's own wire
   kit, so the two sides cannot drift. After any run of deltas the client holds what a fresh snapshot would give it. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { wireKit } from '../../crc-sync/tests/helpers/flight-wire-kit.mjs';

const IFR = { rules: 'IFR', airborne: false };
const wire = (frame) => JSON.parse(JSON.stringify(frame));

/** A client store fed by one session of a real flight wire. */
async function client(hats, opts) {
  const g = freshGraph();
  const store = await g.import('panels/flight/flight-store.js');
  const selection = await g.import('panels/flight/selection.js');
  const w = wireKit(opts);
  const me = w.session('alice', hats);
  store.applyFlightSnapshot(wire(me.snapshot));
  /** One message by `session`, its frames applied to the client. */
  const act = (session, type, body) => {
    const r = w.ok(session, type, body);
    for (const f of r.out.get(me)) {
      if (f.type === 'flight-snapshot') store.applyFlightSnapshot(f); else assert.equal(store.applyFlightDelta(f), true);
    }
    return r;
  };
  const create = (session, hat, callsign) => {
    act(session, 'flight-create', { hat, callsign, ...IFR });
    return w.flightNamed(callsign).id;
  };
  return { store, selection, w, me, act, create };
}

/** The store's state, in the snapshot's form. */
function stateOf(store, snap) {
  const byId = (list) => Object.fromEntries(list.map(x => [x.id, x]));
  const perHat = (read) => Object.fromEntries(snap.records.concat(snap.places).map(r => [r.id,
    Object.fromEntries(snap.hats.map(h => [h, read(r.id, h)]).filter(([, v]) => v !== null))]).filter(([, v]) => Object.keys(v).length));
  return {
    hats: store.flightHats(), records: byId(store.flightRecords()), places: byId(store.flightPlaces()),
    relations: byId(snap.records.concat(snap.places).flatMap(r => store.relationsOf(r.id))),
    requests: byId(snap.records.concat(snap.places).flatMap(r => store.openRequestsFor(r.id))),
    sections: perHat(store.sectionAt), options: perHat(store.optionsAt),
    items: [...new Set(snap.records.concat(snap.places).flatMap(r => store.itemsOf(r.id)).map(i => i.id))].sort(),
  };
}

function assertIsFreshSnapshot(c) {
  const snap = wire(c.w.wire.snapshotFor(c.me));
  const byId = (list) => Object.fromEntries(list.map(x => [x.id, x]));
  assert.deepEqual(stateOf(c.store, snap), {
    hats: snap.hats, records: byId(snap.records), places: byId(snap.places), relations: byId(snap.relations),
    requests: byId(snap.requests), sections: snap.sections, options: snap.options, items: snap.items.map(i => i.id).sort(),
  });
  for (const [fac, marks] of Object.entries(snap.views)) {
    for (const [id, m] of Object.entries(marks)) assert.deepEqual(c.store.viewMarksAt(fac, id), m);
  }
  assert.deepEqual(c.store.flightPosition(), { seq: snap.flightSeq, epoch: snap.flightEpoch });
}

test('after a run of entries the client holds what a fresh snapshot would give it', async () => {
  const c = await client(['CD', 'GC']);
  const lc = c.w.session('bob', ['LC']);
  const f = c.create(c.me, 'CD', 'VIPER11');
  const steps = [
    () => c.act(c.me, 'flight-entry', c.w.entry('CD', f, 'HO GC', 'control')),
    () => c.create(c.me, 'CD', 'COLT21'),
    () => c.act(c.me, 'flight-entry', c.w.entry('GC', f, 'HO LC', 'control')),                      // an open request
    () => c.act(lc, 'flight-answer', { hat: 'LC', requestId: c.w.openTo('LC')[0].id, answer: 'grant' }),
    () => c.act(c.me, 'flight-view', { hat: 'CD', subjectId: c.w.flightNamed('COLT21').id, remarks: 'LOW ON GAS' }),
    () => c.create(c.me, 'CD', 'HAWG31'),
  ];
  assertIsFreshSnapshot(c);
  for (const step of steps) { step(); assertIsFreshSnapshot(c); }
  assert.equal(c.store.flightRecord(f), null, 'LC has it now');
  const colt = c.w.flightNamed('COLT21').id;
  assert.equal(c.store.flightRecord(colt).callsign, 'COLT21');
  c.act(c.me, 'flight-entry', c.w.entry('CD', colt, 'MINFUEL', 'emergency'));
  c.act(c.me, 'flight-entry', c.w.entry('CD', colt, 'X MINFUEL', 'emergency'));
  const ids = c.store.itemsOf(colt).map(i => i.id);
  assert.ok(ids.length >= 3);
  assert.deepEqual(ids, [...ids].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })), 'oldest first');
});

test('a delta already held, one of another lifetime and one after a gap change nothing', async () => {
  const c = await client(['CD']);
  const f = c.create(c.me, 'CD', 'VIPER11');
  const r = c.act(c.me, 'flight-entry', c.w.entry('CD', f, 'MINFUEL', 'emergency'));
  const [delta] = r.out.get(c.me);
  c.act(c.me, 'flight-entry', c.w.entry('CD', f, 'X MINFUEL', 'emergency'));
  const before = JSON.stringify(c.store.flightRecord(f));
  assert.equal(c.store.applyFlightDelta(delta), false, 'an older one');
  const { seq } = c.store.flightPosition();
  assert.equal(c.store.applyFlightDelta({ ...delta, flightSeq: seq + 1, flightEpoch: 'other' }), false, 'another lifetime');
  assert.equal(c.store.applyFlightDelta({ ...delta, flightSeq: seq + 2 }), false, 'one was missed');
  assert.equal(JSON.stringify(c.store.flightRecord(f)), before);
  assert.equal(c.store.flightPosition().seq, seq);
  c.store.clearFlights();
  assert.equal(c.store.flightPosition(), null);
  assert.deepEqual(c.store.flightRecords(), []);
  assert.equal(c.store.applyFlightDelta({ ...delta, flightSeq: 1 }), false, 'nothing to apply it to');
});

test('a flight given to another of the controller\'s own hats stays selected, at that hat', async () => {
  const c = await client(['CD', 'GC']);
  const f = c.create(c.me, 'CD', 'VIPER11');
  c.selection.selectStrip(f, 'CD');
  const entry = (hat, text, fact) => c.act(c.me, 'flight-entry', c.w.entry(hat, f, text, fact));
  entry('CD', 'C', 'clearance');
  entry('CD', 'GC', 'frequency');
  entry('GC', 'CI', 'frequency');
  assert.equal(c.store.sectionAt(f, 'CD'), null, 'it left Delivery');
  assert.deepEqual(c.selection.selectedStrip(), { id: f, hat: 'GC' });
});

test('a strip that goes takes its section, its options and the selection with it', async () => {
  const c = await client(['CD']);
  const f = c.create(c.me, 'CD', 'VIPER11');
  const other = c.create(c.me, 'CD', 'COLT21');
  c.selection.selectStrip(f, 'CD');
  c.act(c.me, 'flight-entry', c.w.entry('CD', other, 'MINFUEL', 'emergency'));
  assert.deepEqual(c.selection.selectedStrip(), { id: f, hat: 'CD' }, 'another strip\'s change leaves it');
  c.act(c.me, 'flight-end', { hat: 'CD', subjectId: f });
  assert.equal(c.store.sectionAt(f, 'CD'), null);
  assert.equal(c.store.optionsAt(f, 'CD'), null);
  assert.equal(c.selection.selectedStrip(), null);
  assert.deepEqual(c.store.flightRecords().map(r => r.id), [other]);
  c.selection.selectStrip(other, 'CD');
  c.selection.clearSelection();
  assert.equal(c.selection.selectedStrip(), null);
});

test('a snapshot replaces everything: another mission, other hats', async () => {
  const c = await client(['CD']);
  const f = c.create(c.me, 'CD', 'VIPER11');
  c.selection.selectStrip(f, 'CD');
  const other = wireKit();
  const s = other.session('alice', ['GC']);
  c.store.applyFlightSnapshot(wire(s.snapshot));
  assert.deepEqual(c.store.flightHats(), ['GC']);
  assert.deepEqual(c.store.flightRecords(), []);
  assert.deepEqual(c.store.itemsOf(f), []);
  assert.equal(c.selection.selectedStrip(), null);
});

test('a record is found by the track it is bound to', async () => {
  const c = await client(['CD']);
  const f = c.create(c.me, 'CD', 'VIPER11');
  assert.equal(c.store.flightByTrack('t7'), null);
  c.act(c.me, 'flight-bind', { hat: 'CD', subjectId: f, trackId: 't7' });
  assert.equal(c.store.flightByTrack('t7').id, f);
  assert.equal(c.store.flightByTrack(null), null);
});
