// A simulated aircraft on a published approach (docs/adr/0216): traffic/fly.js by flight/approach-path.js, on the charts of an
// invented airfield, in calm and in strong wind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { inventedField } from './helpers/invented-approach.mjs';

const require = createRequire(import.meta.url);
const { follow } = require('../src/traffic/fly.js');
const { lookAhead } = require('../src/traffic/look-ahead.js');
const { procedureFrom, onLine, nmBetween } = require('../src/flight/approach-procedure.js');
const { isEstablishedOn } = require('../src/flight/approach-path.js');
const { haversineM, projectPos } = require('../src/geo.js');
const { approachAhead } = require('../src/flight/approach-ahead.js');

const END = 'QQQQ/23';
const SPEEDS = { arcKt: 180, finalKt: 150 };
const CALM = { eastKt: 0, northKt: 0 };
const WINDS = { calm: CALM, 'from the west': { eastKt: 45, northKt: 0 }, 'from the north': { eastKt: 0, northKt: -45 }, 'from the south east': { eastKt: -30, northKt: 30 } };
const FIELDS = { 'right arc': inventedField(), 'left arc': inventedField({ courseTrue: 53, side: -1 }) };

const procedure = (field, type) => procedureFrom(field.chart, field.geometry, { end: END, type });
function envOf(field, wind = CALM) {
  const places = Object.fromEntries([...field.chart.starts, ...field.chart.final, field.chart.missed].map(p => [p.fix, p]));
  const both = Object.fromEntries(['TAC', 'ILS', 'LOC'].map(t => [t, procedure(field, t)]));
  return { pointOf: (name) => places[name] ?? null, magVarAt: () => field.variation, windOver: () => wind,
    speedsOf: () => SPEEDS, procedureOf: (type) => both[type] ?? null };
}
const cleared = (approach, { altFt = 80, version = 5, state = 'APPROACH_CLEARED' } = {}) => ({
  lateral: { version, state, values: { route: [], instruction: null, sid: null, heading: null, fix: null, hold: null,
    approach: { type: 'TAC', start: null, runwayEnd: END, straightIn: false, circling: false, sidestep: false, maintainUntilEstablished: null, joins: null, ...approach } } },
  vertical: { version: 1, values: { alt: altFt } } });

/** An aircraft `nm` out from `place` on the bearing `deg`, flying towards it. */
function outOf(place, deg, nm, levelFt = 8000) {
  const [lat, lon] = projectPos(place.lat, place.lon, deg, nm * 1852);
  return { id: 'T1', flightId: 'f1', cruiseKt: 300, lat, lon, levelFt, hdg: (deg + 180) % 360, course: (deg + 180) % 360, kt: 300, groundKt: 300, flown: null };
}

/** Flies on until `done(at)` or `most` seconds; every place on the way with its leg. */
function fly(ac, facts, env, { done = () => false, most = 3000, dtS = 1 } = {}) {
  const way = [];
  let at = ac;
  for (let t = 0; t < most && !done(at); t += dtS) { at = follow(at, facts, env, dtS); way.push(at); }
  return way;
}
const toThreshold = (p) => (at) => at.approach?.leg === 'FINAL' && onLine(at, p.threshold, p.courseTrue).alongNm <= 0.05;
const legs = (way) => [...new Set(way.map(at => at.approach?.leg ?? null))];

/** What the acceptance asks of a flown approach: the arc, the final course, the heights. */
function checkFlown(way, p, start, what) {
  const off = (at) => onLine(at, p.threshold, p.courseTrue);
  if (start.arcNm !== null) {
    const arc = way.filter(at => at.approach?.leg === 'ARC');
    const off12 = arc.map(at => Math.abs(nmBetween(p.navaid, at) - start.arcNm));
    const on = off12.findIndex((nm, i) => nm <= 0.1 && off12[i + 10] <= 0.1);
    assert.ok(on >= 0 && on <= 170, `${what}: on the arc after ${on} s`);
    assert.ok(Math.max(...off12.slice(on)) <= 0.2, `${what}: ${Math.max(...off12.slice(on)).toFixed(2)} NM off the arc`);
  }
  const settled = way.findIndex(at => at.approach?.leg === 'FINAL' && Math.abs(off(at).rightNm) <= 0.05 && Math.abs(at.course - p.courseTrue) < 3);
  const last = way.slice(settled).map(off);
  assert.ok(settled > 0 && last[0].alongNm > p.fafNm, `${what}: on the final course only at ${last[0]?.alongNm} NM`);
  const beside = Math.max(...last.map(o => Math.abs(o.rightNm)));
  assert.ok(beside <= 0.1, `${what}: ${beside.toFixed(2)} NM beside the final course`);
  for (const f of p.final.slice(0, p.hasGlideslope ? 2 : 3)) {
    const before = way.slice(settled).filter(at => off(at).alongNm > f.nm);
    if (before.length === 0) continue;
    const low = Math.min(...before.map(at => at.levelFt));
    assert.ok(low >= f.minFt - 1, `${what}: ${low.toFixed(0)} ft before ${f.fix}, ${f.minFt} published`);
    if (f !== p.final[0]) assert.ok(before.at(-1).levelFt <= f.minFt + 450, `${what}: ${before.at(-1).levelFt.toFixed(0)} ft at ${f.fix}, too high`);
  }
  const climbs = way.findIndex((at, i) => i > 0 && at.approach?.leg !== 'START' && at.levelFt > way[i - 1].levelFt + 0.01);
  assert.equal(climbs, -1, `${what}: climbs at ${way[climbs]?.levelFt.toFixed(0)} ft on ${way[climbs]?.approach.leg}`);
  const over = way.at(-1);
  assert.ok(Math.abs(over.levelFt - 150) < 40, `${what}: ${over.levelFt.toFixed(0)} ft at the threshold`);
  assert.ok(over.kt < 160, `${what}: ${over.kt.toFixed(0)} kt at the threshold`);
}

for (const [name, field] of Object.entries(FIELDS)) {
  test(`${name}: every procedure in every wind, from three sides`, () => {
    for (const type of ['TAC', 'ILS', 'LOC']) for (const start of ['HI', 'LO']) for (const [wind, w] of Object.entries(WINDS)) for (const from of [-60, 0, 60]) {
      const p = procedure(field, type);
      const s = p.starts.find(x => x.name === start);
      const outward = start === 'LO' ? p.courseTrue + 180 : s.hold.outboundTrue;
      const way = fly(outOf(s, (outward + from + 360) % 360, 20, start === 'LO' ? 5000 : 8000), cleared({ type, start }, { altFt: start === 'LO' ? 50 : 80 }), envOf(field, w), { done: toThreshold(p) });
      checkFlown(way, p, s, `${type} ${start}, wind ${wind}, from ${from}`);
      assert.deepEqual(legs(way), start === 'HI' ? ['START', 'ARC', 'FINAL'] : ['START', 'FINAL']);
    }
  });
}

test('from the wrong side of the start it turns round and is on the final course by the final approach fix', () => {
  const field = FIELDS['right arc'];
  const p = procedure(field, 'ILS');
  const s = p.starts[1];
  checkFlown(fly(outOf(s, p.courseTrue, 9, 5000), cleared({ type: 'ILS', start: 'LO' }, { altFt: 50 }), envOf(field), { done: toThreshold(p) }), p, s, 'reversed');
});

test('on a vector it keeps the heading until it meets the final course, and its altitude until established', () => {
  const field = FIELDS['right arc'];
  const env = envOf(field, WINDS['from the north']);
  const p = procedure(field, 'ILS');
  const heading = Math.round(p.courseTrue - 30 - field.variation);
  const [lat, lon] = projectPos(p.final[0].lat, p.final[0].lon, p.courseTrue - 90 + 180, 4 * 1852);
  const ac = { ...outOf(p.final[0], 0, 0.1, 4000), lat, lon, hdg: heading + field.variation, course: heading + field.variation, kt: 200, groundKt: 200 };
  const facts = cleared({ type: 'ILS', joins: { heading }, maintainUntilEstablished: 30 }, { altFt: 40 });
  const way = fly(ac, facts, env, { done: toThreshold(p) });
  assert.deepEqual(legs(way), ['HEADING', 'FINAL']);
  const vector = way.filter(at => at.approach.leg === 'HEADING');
  assert.ok(vector.length > 30 && vector.every(at => Math.abs(at.hdg - heading - field.variation) < 0.01));
  const before = way.filter(at => Math.abs(onLine(at, p.threshold, p.courseTrue).rightNm) > 0.5);
  assert.equal(Math.min(...before.map(at => at.levelFt)), 3000, '4-8-1: maintain 3,000 until established');
  const settled = way.findIndex(at => Math.abs(onLine(at, p.threshold, p.courseTrue).rightNm) <= 0.1);
  assert.ok(way.slice(settled).every(at => Math.abs(onLine(at, p.threshold, p.courseTrue).rightNm) <= 0.1));
  assert.ok(Math.abs(way.at(-1).levelFt - 150) < 40);
  assert.equal(fly({ ...ac, hdg: 90, course: 90 }, facts, env, { most: 60 }).at(-1).hdg, heading + field.variation, 'the heading given, not the one it has');
});

test('beside the final course and along it: joined while the needle is off its stop, not farther out', () => {
  const field = FIELDS['right arc'];
  const env = envOf(field);
  const p = procedure(field, 'ILS');
  const heading = Math.round(p.courseTrue - field.variation);
  const legAt = (nm, beside) => {
    const [oLat, oLon] = projectPos(p.threshold.lat, p.threshold.lon, p.courseTrue + 180, nm * 1852);
    const [lat, lon] = projectPos(oLat, oLon, p.courseTrue - 90, beside * 1852);
    const ac = { ...outOf(p.final[0], 0, 0.1, 4000), lat, lon, hdg: p.courseTrue - 1, course: p.courseTrue - 1, kt: 200, groundKt: 200 };
    return follow(ac, cleared({ type: 'ILS', joins: { heading } }, { altFt: 40 }), env, 1).approach.leg;
  };
  assert.deepEqual([legAt(24, 0.3), legAt(24, 0.6), legAt(8, 0.05), legAt(8, 0.3)], ['FINAL', 'HEADING', 'FINAL', 'HEADING']);
});

test('without HI or LO it takes the start it was cleared to, else the strip does not say how to begin', () => {
  const field = FIELDS['right arc'];
  const env = envOf(field);
  const ac = outOf(field.chart.starts[0], 0, 20);
  const leg = (approach, route = []) => {
    const facts = cleared(approach);
    facts.lateral.values.route = route;
    return follow(ac, facts, env, 1).approach ?? null;
  };
  assert.equal(leg({ joins: { fix: 'QQHII' } }).fix, 'QQHII');
  assert.equal(leg({}, ['AAAAA', 'QQLOO']).fix, 'QQLOO');
  assert.equal(leg({}), null);
  assert.equal(leg({ joins: { fix: 'AAAAA' } }), null);
  assert.equal(leg({ type: 'VA', joins: { fix: 'QQHII' } }), null, 'no chart, no way of its own');
  assert.equal(follow(ac, cleared({ start: 'HI' }), { ...env, procedureOf: () => null }, 1).approach, undefined, 'a chart the SOT does not have');
  assert.equal(follow(ac, cleared({ start: 'HI' }), { ...env, speedsOf: () => null }, 1).approach, undefined, 'a type that flies none');
});

test('cleared again on the arc it goes on, to the other type too; told the other start it turns to that', () => {
  const field = FIELDS['right arc'];
  const env = envOf(field);
  const p = procedure(field, 'TAC');
  const onArc = fly(outOf(p.starts[0], p.starts[0].hold.outboundTrue, 10), cleared({ start: 'HI' }), env, { done: at => at.approach?.leg === 'ARC' }).at(-1);
  const again = (approach) => follow(onArc, cleared(approach, { version: 6 }), env, 1).approach.leg;
  assert.equal(again({ joins: null }), 'ARC');
  assert.equal(again({ type: 'ILS', start: 'HI' }), 'ARC');
  assert.equal(again({ start: 'LO' }), 'START');
});

test('cleared for the same approach again while it goes around over the final course, it starts at the start fix again', () => {
  const field = Object.values(FIELDS)[0];
  const env = envOf(field, WINDS['from the west']);
  const p = procedure(field, 'ILS');
  const s = p.starts[1];
  const at4 = fly(outOf(s, p.courseTrue + 180 - 360 * (p.courseTrue > 180), 10, 5000), cleared({ type: 'ILS', start: 'LO' }, { altFt: 50 }), env, { done: at => at.approach?.leg === 'FINAL' && onLine(at, p.threshold, p.courseTrue).alongNm < 4 }).at(-1);
  const around = follow(at4, cleared({ type: 'ILS', start: 'LO' }, { state: 'MISSED_APPROACH', version: 6 }), env, 1);
  assert.equal(around.approach.leg, 'AROUND');
  assert.equal(follow(around, cleared({ type: 'ILS', start: 'LO' }, { version: 7 }), env, 1).approach.leg, 'START');
});

test('a missed approach goes on to the missed approach point, climbing, then to its fix, and holds there', () => {
  for (const [name, field] of Object.entries(FIELDS)) {
    const env = envOf(field, WINDS['from the west']);
    const p = procedure(field, 'ILS');
    const s = p.starts[1];
    const at4 = fly(outOf(s, p.courseTrue + 180 - 360 * (p.courseTrue > 180), 10, 5000), cleared({ type: 'ILS', start: 'LO' }, { altFt: 50 }), env, { done: at => at.approach?.leg === 'FINAL' && onLine(at, p.threshold, p.courseTrue).alongNm < 4 }).at(-1);
    const way = fly(at4, cleared({ type: 'ILS', start: 'LO' }, { state: 'MISSED_APPROACH', version: 6 }), env, { most: 1800 });
    assert.deepEqual(legs(way), ['AROUND', 'MISSED', 'HOLD'], name);
    assert.ok(way.every((at, i) => i === 0 || at.levelFt >= way[i - 1].levelFt) && way.at(-1).levelFt === 5000);
    const straight = way.filter(at => at.approach.leg !== 'HOLD').map(at => Math.abs(onLine(at, p.threshold, p.courseTrue).rightNm));
    assert.ok(Math.max(...straight) < 0.15, `${name}: ${Math.max(...straight)}`);
    const held = way.filter(at => at.approach.leg === 'HOLD');
    assert.ok(held.length > 900 && Math.max(...held.map(at => haversineM(at.lat, at.lon, p.missed.lat, p.missed.lon) / 1852)) < 12);
    // AIM 5-3-8: it comes in opposite to the hold, flies out along the course and turns back towards the side it holds on;
    // the wind behind it in the turn takes it a little across the course
    const { outboundTrue, turns } = p.missed.hold;
    const beside = held.map(at => onLine(at, p.missed, outboundTrue + 180).rightNm * (turns === 'R' ? 1 : -1));
    assert.ok(Math.min(...beside) > -1.6, `${name}: ${Math.min(...beside).toFixed(1)} NM out on the wrong side`);
    assert.ok(held.slice(300).some(at => nmBetween(at, p.missed) < 0.6), 'over the fix again');
  }
});

test('DCS gets the arc in points close enough to follow it, and the same path as crc-sync flies', () => {
  const field = FIELDS['right arc'];
  const env = envOf(field, WINDS['from the west']);
  const p = procedure(field, 'TAC');
  const { points } = lookAhead(outOf(p.starts[0], p.starts[0].hold.outboundTrue, 10), cleared({ start: 'HI' }), env);
  const onArc = points.filter(at => Math.abs(nmBetween(p.navaid, at) - 12) < 0.2);
  assert.ok(onArc.length >= 4, `${onArc.length} points on the arc`);
  for (const [i, a] of onArc.entries()) {
    const b = onArc[i + 1];
    if (!b) continue;
    const middle = { lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 };
    assert.ok(Math.abs(nmBetween(p.navaid, middle) - 12) < 0.2, 'a straight leg between two points stays on the arc');
  }
  const final = points.filter(at => { const o = onLine(at, p.threshold, p.courseTrue); return o.alongNm > 0.5 && o.alongNm < p.fafNm; });
  assert.ok(final.length > 0 && final.every(at => Math.abs(onLine(at, p.threshold, p.courseTrue).rightNm) < 0.1));
});

test('told to fly fast it slows down in time by itself, and turns onto the final course without weaving about it', () => {
  for (const [name, field] of Object.entries(FIELDS)) {
    const p = procedure(field, 'ILS');
    const start = p.starts.find(s => s.name === 'HI');
    const facts = { ...cleared({ type: 'ILS', start: 'HI' }), speed: { version: 1, values: { kt: 330, mach: null, mod: null } } };
    const way = fly({ ...outOf(start, 60, 15), kt: 370, groundKt: 370 }, facts, envOf(field), { done: toThreshold(p) });
    const final = way.filter(at => at.approach?.leg === 'FINAL').map(at => ({ at, ...onLine(at, p.threshold, p.courseTrue) }));
    const side = Math.sign(final[0].rightNm);
    const beyond = Math.max(...final.map(f => -side * f.rightNm));
    assert.ok(beyond <= 0.2, `${name}: ${beyond.toFixed(2)} NM through the final course`);
    const atFaf = final.find(f => f.alongNm <= p.fafNm);
    assert.ok(atFaf.at.kt <= 170, `${name}: ${atFaf.at.kt.toFixed(0)} kt at the final approach fix`);
  }
});

test('established (P/CG): within half scale of the final course, along it, and on the charted part of it', () => {
  const field = FIELDS['right arc'];
  const at = (nm, offDeg = 0, turnedDeg = 0) => {
    const [lat, lon] = projectPos(field.geometry.threshold.lat, field.geometry.threshold.lon, field.courseTrue + 180 + offDeg, nm * 1852);
    return { lat, lon, course: field.courseTrue + turnedDeg };
  };
  const says = (type, ...where) => isEstablishedOn(at(...where), procedure(field, type));
  for (const type of ['ILS', 'LOC', 'TAC']) {
    assert.deepEqual([says(type, 12), says(type, 5), says(type, 14), says(type, 30)], [true, true, false, false], `${type}: from the first fix, 13 NM`);
    assert.deepEqual([says(type, 10, 0, 9), says(type, 10, 0, 15), says(type, 10, 0, 180)], [true, false, false], `${type}: along it`);
  }
  assert.deepEqual([says('ILS', 10, 1.1), says('ILS', 10, -1.4), says('LOC', 5, 1.4)], [true, false, false]);
  assert.deepEqual([says('TAC', 10, 4.8), says('TAC', 10, -5.2)], [true, false]);
});

for (const [name, field] of Object.entries(FIELDS)) for (const remembers of [true, false]) {
  test(`${name}: the way shown is the one it flies, ${remembers ? 'with' : 'without'} what the aircraft remembers`, () => {
    const p = procedure(field, 'ILS');
    const [hi] = p.starts;
    const facts = cleared({ type: 'ILS', start: 'HI' });
    const shown = (at) => approachAhead(facts.lateral, { ...at, approachLeg: remembers ? at.approach ?? null : null }, p, field.geometry.threshold);
    const names = (at) => shown(at).map(x => x.name).filter(Boolean);
    const from = outOf(hi, 0, 15);
    const whole = shown(from);
    assert.deepEqual(names(from), ['QQHII', 'QQLOO', 'QQFAF', 'QQSTP', '23']);
    const arc = whole.filter(x => x.name === null);
    assert.ok(arc.length >= 8 && arc.every(x => Math.abs(nmBetween(p.navaid, x) - 12) < 0.05));
    const flown = fly(from, facts, envOf(field), { done: toThreshold(p) });
    for (const place of whole.filter(x => x.name !== 'QQLOO')) assert.ok(Math.min(...flown.map(at => nmBetween(at, place))) < 1, `${place.name ?? 'the arc'} is flown over`);
    const midArc = flown.find(at => at.approach.leg === 'ARC' && nmBetween(at, hi) > 5);
    assert.deepEqual(names(midArc), ['QQLOO', 'QQFAF', 'QQSTP', '23']);
    assert.ok(shown(midArc).length < whole.length - 3, 'the arc behind it is gone');
    const late = flown.find(at => at.approach.leg === 'FINAL' && onLine(at, p.threshold, p.courseTrue).alongNm < 5);
    assert.deepEqual(names(late), ['QQSTP', '23']);
  });
}

test('going around: on to the runway and the missed approach\'s fix, then that fix alone', () => {
  const field = FIELDS['right arc'];
  const p = procedure(field, 'ILS');
  const { lateral } = cleared({ type: 'ILS', start: 'HI' }, { state: 'MISSED_APPROACH' });
  const on = (nm) => { const [lat, lon] = projectPos(p.threshold.lat, p.threshold.lon, p.courseTrue + 180, nm * 1852); return { lat, lon }; };
  const names = (at, procedureNow = p) => approachAhead(lateral, at, procedureNow, field.geometry.threshold).map(x => x.name);
  assert.deepEqual(names(on(2)), ['23', 'QQMIS']);
  assert.deepEqual(names(on(-1)), ['QQMIS']);
  assert.deepEqual(names(on(2), null), [], 'no published one: nobody knows');
});
