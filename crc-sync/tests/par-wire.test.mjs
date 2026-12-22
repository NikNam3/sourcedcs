// The PAR picture on the wire (src/par/wire.js; docs/adr/0190, V26-PLAN-PAR §4.6): only sessions with a PAR hat of the
// field, flights only of that hat, the empty frame once, consolidation, the order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DIRECTORY } from './helpers/par-kit.mjs';

const require = createRequire(import.meta.url);
const { createParWire, APPROACH_KEYS, FLIGHT_KEYS } = require('../src/par/wire.js');

const picture = (id, flights = []) => ({
  id, field: 'LTAG', courseTrueDeg: 52.7, courseMagneticDeg: 48, values: [], daFt: 438,
  sensor: { elevation: 'OK', azimuth: 'OK', reason: null }, flights, others: [{ rangeNm: 8, heightFt: 1300, elevDevDeg: 0.1, azDeg: 2 }],
  ref: { refLat: 1, refLon: 2 },
});
const worked = (flightId, positionIds) => ({ flightId, positionIds, trackId: '11', plot: null, plotAgeMs: null, trail: [], headings: {} });

function rig({ pictures = [picture('LTAG/05'), picture('LTAG/23')], hats = { s: ['PAR'] }, inUse = () => null } = {}) {
  let list = pictures;
  const wire = createParWire({ pictures: () => list, hatsOf: (session) => hats[session.id] ?? [], directory: DIRECTORY, inUseOf: inUse, clock: { now: () => 7 } });
  return { wire, set: (x) => { list = x; }, hats };
}

test('a session with the PAR hat of LTAG gets its approaches; the frame\'s keys; `ref` and the track stay on the server', () => {
  const { wire } = rig({ pictures: [picture('LTAG/05', [worked('f1', ['PAR'])]), picture('LTAG/23')] });
  const f = wire.frameFor({ id: 's' });
  assert.deepEqual(Object.keys(f), ['version', 'type', 'at', 'approaches']);
  assert.equal(f.type, 'par-picture');
  assert.equal(f.at, 7);
  assert.deepEqual(f.approaches.map(a => a.id), ['LTAG/05', 'LTAG/23']);
  assert.deepEqual(Object.keys(f.approaches[0]), [...APPROACH_KEYS]);
  assert.deepEqual(Object.keys(f.approaches[0].flights[0]), [...FLIGHT_KEYS]);
  assert.equal(f.approaches[0].flights[0].positionId, 'PAR');
  assert.equal(f.approaches[0].inUse, null, 'the seam answers null until v26-wx is wired');
  assert.deepEqual(f.approaches[0].others, [{ rangeNm: 8, heightFt: 1300, elevDevDeg: 0.1, azDeg: 2 }]);
});

test('no PAR hat, or a PAR of another field: nothing; AP alone gets nothing, AP holding the PAR\'s hat gets it', () => {
  const { wire } = rig({ hats: { ap: ['AP'], konya: ['KONYA_PAR'], cons: ['AP', 'PAR'] } });
  assert.equal(wire.frameFor({ id: 'ap' }), null);
  assert.equal(wire.frameFor({ id: 'konya' }), null);
  assert.equal(wire.frameFor({ id: 'cons' }).approaches.length, 2);
});

test('flights only of the session\'s own PAR hat', () => {
  const { wire } = rig({ pictures: [picture('LTAG/05', [worked('f1', ['PAR']), worked('f2', ['OTHER_PAR'])])] });
  assert.deepEqual(wire.frameFor({ id: 's' }).approaches[0].flights.map(f => f.flightId), ['f1']);
});

test('a session that had approaches and has none now gets one empty frame, then nothing', () => {
  const r = rig();
  const s = { id: 's' };
  assert.equal(r.wire.frameFor(s).approaches.length, 2);
  r.hats.s = ['AP'];
  assert.deepEqual(r.wire.frameFor(s).approaches, []);
  assert.equal(r.wire.frameFor(s), null);
});

test('order: an approach with a worked flight first, then one in use, then the directory\'s order', () => {
  const { wire } = rig({ inUse: (end) => end === 'LTAG/23' });
  assert.deepEqual(wire.frameFor({ id: 's' }).approaches.map(a => [a.id, a.inUse]), [['LTAG/23', true], ['LTAG/05', false]]);
  const busy = rig({ pictures: [picture('LTAG/05', [worked('f1', ['PAR'])]), picture('LTAG/23')], inUse: (end) => end === 'LTAG/23' });
  assert.deepEqual(busy.wire.frameFor({ id: 's' }).approaches.map(a => a.id), ['LTAG/05', 'LTAG/23']);
});

test('the hub sends each open controller session its frame, and nothing to a session with none (WsHub#sendPar)', () => {
  const WsHub = require('../src/ws-hub.js');
  const TrackStore = require('../src/tracks.js');
  const Collab = require('../src/collab-store.js');
  const { wire } = rig({ hats: { s: ['PAR'], ap: ['AP'] } });
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new Collab(), parWire: wire });
  const sent = { s: [], ap: [], radio: [] };
  const sock = (id) => ({ readyState: 1, send: (x) => sent[id].push(JSON.parse(x)) });
  hub._sessions = new Map([[sock('s'), { id: 's' }], [sock('ap'), { id: 'ap' }], [sock('radio'), { id: 's', radioOnly: true }]]);
  hub.sendPar();
  assert.equal(sent.s.length, 1);
  assert.equal(sent.s[0].type, 'par-picture');
  assert.deepEqual(sent.ap, []);
  assert.deepEqual(sent.radio, [], 'a radio-only session gets no picture');
});
