// A simulated aircraft as a track (src/traffic/as-track.js), and what its transponder answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const TrackStore = require('../src/tracks.js');
const { asTrack, altMFor } = require('../src/traffic/as-track.js');
const { indicatedAltFt } = require('../src/altimetry.js');
const { Transponders } = require('../src/surveillance/transponder.js');
const { FLYING } = require('../src/traffic/phase.js');
const { loadSensorSpecs } = require('../src/radars.js');

const AC = Object.freeze({ id: 3, flightId: 'f7', cruiseKt: 450, lat: 38, lon: 30, levelFt: 35000, hdg: 90, kt: 450, course: 95, groundKt: 500, field: null, step: FLYING });
const OTHER_DAY = { pressurePa: 99000, tempK: 303 };
const pressureAltFt = (altM) => indicatedAltFt(altM, OTHER_DAY, 10000);
const said = (over = {}) => ({ callsign: 'THY123', type: 'A320', code: '2345', convergenceAt: () => 2, altMFor: (ft) => altMFor(ft, pressureAltFt), ...over });

test('the scope shows FL350 for a flight at FL350 in non-standard weather', () => {
  const store = new TrackStore();
  store.update(asTrack(AC, said()));
  const track = store.get('sim:3');
  assert.ok(Math.abs(pressureAltFt(track.alt) - 35000) < 50, `${pressureAltFt(track.alt)}`);
  assert.ok(Math.abs(track.alt - 35000 * 0.3048) > 50, 'the true altitude is another one');
  assert.equal(altMFor(35000, () => null), null, 'no transition altitude: not known');
});

test('a track has grid directions, no player, and the strip\'s names', () => {
  const store = new TrackStore();
  store.update(asTrack(AC, said()));
  const t = store.get('sim:3');
  assert.deepEqual([t.callsign, t.type, t.category, t.coalition, t.player, t.simulated, t.squawk], ['THY123', 'A320', 1, 1, null, true, '2345']);
  assert.deepEqual([t.heading, t.course], [88, 93], 'the nose, and where the wind takes it');
  assert.ok(Math.abs(t.groundSpeed - 500 * 0.514444) < 0.01);
  assert.equal(t.flown, null);
  const landsAt = (step) => { store.update(asTrack({ ...AC, field: 'QQQQ', step }, said())); return store.get('sim:3').landsAt; };
  assert.deepEqual([t.landsAt, landsAt(FLYING), landsAt({ name: 'RELEASED' }), landsAt({ name: 'ROLLING_OUT' })], [null, 'QQQQ', 'QQQQ', null]);
  const flown = { version: 3, behind: ['AAAAA'], fix: false };
  store.update(asTrack({ ...AC, flown }, said()));
  assert.deepEqual(store.get('sim:3').flown, flown, 'what it has flown over is on its track');
  store.update(asTrack(AC, said({ convergenceAt: () => null })));
  assert.equal(store.get('sim:3').course, null, 'no convergence known: never a guess');
});

test('a track with a squawk answers that code, null before it has one; other AI keep theirs', () => {
  const xpdr = new Transponders({ config: loadSensorSpecs().transponder });
  const store = new TrackStore();
  store.update(asTrack(AC, said()));
  assert.deepEqual(xpdr.transponderOf(store.get('sim:3')), { code: '2345', ident: false, emergency: null });
  store.update(asTrack(AC, said({ code: null })));
  assert.equal(xpdr.transponderOf(store.get('sim:3')), null);
  store.update({ id: 9, callsign: 'AI', type: 'A320', category: 1, coalition: 1, lat: 38, lon: 30, alt: 9000, player: null });
  assert.match(xpdr.transponderOf(store.get(9)).code, /^6[0-7]{3}$/);
  assert.equal(Object.hasOwn(store.get(9), 'simulated'), false, 'a DCS unit is not marked');
});
