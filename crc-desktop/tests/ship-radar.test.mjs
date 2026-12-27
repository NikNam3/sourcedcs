// The ship's radars (panels/ship/radar): what the antenna meets, what the tracker makes of it, the lines over the picture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, look, MIN, placeOf, text } from './helpers/ship-kit.mjs';
import { airContacts, surfaceContacts } from '../app/public/js/panels/ship/radar/contacts.js';
import { createEchoes, floorOf, reachable } from '../app/public/js/panels/ship/radar/echoes.js';
import { bearingOf, milesOf, placeAt, awayFrom } from '../app/public/js/panels/ship/radar/sea-plane.js';
import { routeAhead } from '../app/public/js/panels/ship/radar/route-line.js';
import { createWake } from '../app/public/js/panels/ship/radar/wake.js';
import { bridgeLines, isDangerous, readOf } from '../app/public/js/panels/ship/radar/bridge-lines.js';
import { createRadarScreen } from '../app/public/js/panels/ship/radar/radar-screen.js';
import { labelOf, tankerOf } from '../app/public/js/panels/ship/radar/air-tracks.js';
import { marksOf } from '../app/public/js/panels/ship/radar/air-marks.js';
import { findRoom } from '../app/public/js/panels/ship/radar/label-room.js';

const near = (a, b, by = 0.05) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const seaTrack = (at, dx, dy) => ({ domain: 'SEA', ...placeAt(at, { dx, dy }) });

test('ships: the escorts by their names, a contact on top of one is that one, the rest strangers', () => {
  load();
  const l = look(), { at, escorts } = l.picture, tracks = new Map([['9', { domain: 'SEA', lat: at.lat, lon: at.lon }], ['10', { domain: 'SEA', lat: escorts[0].at.lat, lon: escorts[0].at.lon }], ['11', seaTrack(at, 6, 8)], ['12', { domain: 'AIR', ...placeAt(at, { dx: 5, dy: 5 }) }]]);
  const list = surfaceContacts(l, tracks);
  assert.deepEqual(list.map(c => c.name), [...escorts.map(e => e.id), '01']);
  near(milesOf(list.at(-1)), 10);
  near(bearingOf(list.at(-1)), 36.9);
  near(milesOf(awayFrom(at, placeAt(at, { dx: 3, dy: -4 }))), 5);
});

test('aircraft: hers with the ship aircraft, a stranger without, none below the horizon', () => {
  load();
  const l = look(), { at } = l.picture, list = airContacts(l, new Map([['77', { domain: 'AIR', altitude: { ft: 20000, source: 'MODE_C' }, ...placeAt(at, { dx: 0, dy: 40 }) }], ['78', { domain: 'AIR', altitude: { ft: 100, source: 'MODE_C' }, ...placeAt(at, { dx: 0, dy: 40 }) }]]), () => 300);
  assert.deepEqual(list.filter(c => c.a).map(c => c.a.side).sort(), l.aircraft.filter(a => a.seen).map(a => a.side).sort());
  assert.deepEqual(list.filter(c => !c.isShip && !c.a).map(c => c.id), ['t:77']);
});

test('the tracker: course and speed after some time, and how close it comes', () => {
  const wake = createWake({ stepMin: 0.25, keptMin: 30, isStraight: true }), at = { lat: 35, lon: 34, headingDeg: 0, courseDeg: 0, kt: 0 };
  const ship = (min) => ({ id: 's', dx: 10 - min * 0.2, dy: 1, courseDeg: null, kt: null });
  wake.note(0, at, [ship(0)]);
  assert.equal(wake.tracksOf(0).get('s').stage, 'NEW');
  for (let m = 0.25; m <= 3; m += 0.25) wake.note(m * MIN, at, [ship(m)]);
  const t = wake.tracksOf(3 * MIN).get('s');
  assert.equal(t.stage, 'STEADY');
  near(t.courseDeg, 270);
  near(t.kt, 12);
  near(t.cpa.nm, 1);
  near(t.cpa.min, 47, 0.5);
  assert.equal(isDangerous({ isEscort: false }, t), false); // later than half an hour
  assert.equal(isDangerous({ isEscort: false }, { cpa: { nm: 1, min: 12 } }), true);
  assert.equal(isDangerous({ isEscort: true }, { cpa: { nm: 1, min: 12 } }), false);
  wake.note(1 * MIN, at, [ship(1)]); // the clock went back: it starts anew
  assert.equal(wake.tracksOf(1 * MIN).get('s').stage, 'NEW');
});

test('an echo stands where the ship is, land behind its coast', () => {
  const echoes = createEchoes(300, { beamDeg: 1.2, landDb: 0 }), s = { perNm: 25, gain: 50, sea: 45, wind: { fromDeg: 0, kt: 0 }, contacts: reachable([{ id: 's', dx: 0, dy: 8, courseDeg: 0, lenNm: 0.1, db: 56 }]), heightAt: null };
  const [on, beside] = [echoes.levelsAt(0, s).slice(), echoes.levelsAt(20, s).slice()];
  assert.ok(on[200] > floorOf(50) + 20 && beside[200] < floorOf(50) + 6);
  assert.ok(echoes.levelsAt(90, { ...s, contacts: [], heightAt: (dx) => (dx > 6 ? 300 : 0) })[160] > floorOf(50));
});

test('the route: from her on, a turn ends where the next part starts', () => {
  const f = load(), l = look(), { line, turns } = routeAhead(l.steering, l.picture.at, l.now);
  assert.deepEqual(line[0], { dx: 0, dy: 0 });
  assert.equal(turns[0].at, l.steering.track.find(p => p.turn && p.fromAt > f.now).fromAt);
  const turn = l.steering.track.findIndex(p => p.turn && p.fromAt > f.now), end = awayFrom(l.picture.at, l.steering.track[turn + 1].at);
  assert.ok(line.some(p => Math.hypot(p.dx - end.dx, p.dy - end.dy) < 0.02));
});

test('RADAR: rings, controls, the readings of the one that comes closest', () => {
  load();
  const l = look(), screen = createRadarScreen({ scales: [6, 12], size: 680, inset: 48, isRound: true, look: {}, wake: { stepMin: 0.25, keptMin: 30, isStraight: true }, start: { scale: 1, vector: 6, trail: 6 }, contactsOf: () => [] }, () => {});
  const c = { id: 't:1', name: '01', isEscort: false, dx: 6, dy: 8 }, tracks = new Map([['t:1', { stage: 'STEADY', courseDeg: 270, kt: 11, cpa: { nm: 1.2, min: 9 } }]]);
  const page = text(bridgeLines(l, { set: { ...screen.set, scale: 4 }, geo: screen.geo, contacts: [c], seen: new Map([['t:1', c]]), tracks: () => tracks }, new Set()));
  for (const part of ['RINGS 2 NM', 'TRAIL 6', 'VECT 6', 'BRG 036.9', 'RNG 10.00', 'SPD 11.0', 'CPA 1.20', 'TCPA 09']) assert.ok(page.includes(part), `${part} in ${page}`);
  assert.equal(readOf([c, { id: 'e:1', isEscort: true }], new Map([...tracks, ['e:1', { stage: 'NEW' }]]), 'e:1').id, 'e:1');
});

test('a label goes where nothing is', () => {
  const free = findRoom([100, 100], 40, 26, [], () => true), next = findRoom([100, 100], 40, 26, [free.box], () => true);
  assert.notDeepEqual(free.box, next.box);
  assert.equal(findRoom([100, 100], 40, 26, [], () => false), null);
});

/** 406 waits for its time, 405 comes down in Case III. */
function night(f) {
  const jet = (side) => f.snapshot.shipAircraft.find(a => a.side === side);
  placeOf(f).facts.flyingCase.state = 'CASE_3';
  Object.assign(jet('406').facts.recovery, { state: 'CHECKED_IN', values: { ...jet('406').facts.recovery.values, approachAt: Date.UTC(2020, 5, 1, 13, 44), fuelLb: 2600 } });
  Object.assign(f.picture, { marshalDme: { [jet('406').id]: 22 }, late: { [jet('406').id]: 2 }, gaps: [{ aheadId: 'x', id: 'y', nm: 1.2, atNm: 6, isTight: true }], rejoin: { [jet('405').id]: 9.5 } });
}
const contactOf = (l, side) => airContacts(l, new Map(), () => 233).find(c => c.a?.side === side);

test('labels: time for Marshal, speed on the way down for Approach, fuel of the low one for Departure', () => {
  load(night);
  const l = look(), say = (side, kind) => labelOf(contactOf(l, side), { kind, look: l });
  assert.deepEqual([say('406', 'MARSHAL').notes[0], say('406', 'MARSHAL').late], ['E44', '+2']);
  assert.deepEqual(say('406', 'APPROACH').notes.filter(n => typeof n === 'number'), []);
  assert.ok(say('405', 'APPROACH').notes.includes(230));
  assert.deepEqual([say('406', 'DEPARTURE').fuel, say('406', 'DEPARTURE').isLow], ['2.6', true]);
  assert.deepEqual(labelOf({ a: null, altFt: 24000 }, { kind: 'MARSHAL', look: l }).altitude, '240');
  assert.equal(tankerOf(contactOf(l, '406').a, []), null);
});

test('the yellow lines: the stack on the marshal radial, the way down with its gaps, nothing by day', () => {
  load(night);
  const l = look(), toTrue = (deg) => deg + 5, marshal = marksOf('MARSHAL', l, toTrue), approach = marksOf('APPROACH', l, toTrue);
  assert.deepEqual([marshal.toward, marshal.ticks], [l.numbers.marshalDeg + 5, [[l.numbers.marshalDeg + 5, 22, 7]]]);
  assert.deepEqual(approach.ticks.map(t => t[1]), [3, 8, 10, 12]);
  assert.deepEqual([approach.gaps[0].text, approach.gaps[0].isTight, approach.ghosts[0].name, approach.loops.length], ['1.2', true, '405', 1]);
  load();
  assert.equal(marksOf('APPROACH', look(), toTrue).toward, null);
  assert.deepEqual(marksOf('MARSHAL', look(), toTrue).arcs, [[5, 0, 360]]);
});
