// Where the route leads (src/automation/way-ahead.js), on two invented Facilities either side of 30 east.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { wayAhead, wayOf } = require('../src/automation/way-ahead.js');

const FIXES = { HERE: { lat: 35, lon: 29 }, NEAR: { lat: 35, lon: 29.8 }, THERE: { lat: 35, lon: 31 }, SOUTH: { lat: 34, lon: 29.2 } };
const pointOf = (name) => FIXES[name] ?? null;
const areasWith = (east) => ({ areaAt: ({ lon }) => (lon < 30 ? [{ facilityId: 'A', ownerPositionIds: ['A_CTR'] }] : east) });
const areas = areasWith([{ facilityId: 'B', ownerPositionIds: ['B_CTR'] }]);
const own = (facilityId) => (area) => area.facilityId === facilityId;
const track = (over = {}) => ({ lat: 35, lon: 29, altFt: 35000, courseDeg: 90, groundSpeedKt: 480, flown: null, ...over });
const NM_PER_DEG = 60 * Math.cos(35 * Math.PI / 180);
const close = (got, want, by) => assert.ok(Math.abs(got - want) <= by, `${got} is not ${want} ± ${by}`);

test('the next Center on the route, how far it is, and the last fix before it', () => {
  const way = wayAhead({ track: track(), fixes: ['NEAR', 'THERE'], pointOf, areas, isOwn: own('A') });
  assert.equal(way.next, 'B_CTR');
  close(way.boundaryNm, NM_PER_DEG, 1.5);
  assert.equal(way.lastFix, 'NEAR');
  close(way.minutesToLastFix, 0.8 * NM_PER_DEG / 8, 0.1);
  assert.equal(way.side, 'W', 'flown in on 090: held on the west side');
});

test('the route counts, not the nose; beyond 60 NM there is nobody', () => {
  const south = wayAhead({ track: track({ courseDeg: 180 }), fixes: ['THERE'], pointOf, areas, isOwn: own('A') });
  assert.equal(south.next, 'B_CTR');
  assert.equal(south.lastFix, 'THERE', 'no fix on this side: the next one it meets');
  const nobody = { next: null, boundaryNm: null, lastFix: null, minutesToLastFix: null, side: null, back: false };
  assert.deepStrictEqual(wayAhead({ track: track({ lon: 28.7 }), fixes: ['THERE'], pointOf, areas, isOwn: own('A') }), nobody);
  assert.deepStrictEqual(wayAhead({ track: track(), fixes: ['SOUTH'], pointOf, areas, isOwn: own('A') }), nobody);
});

test('after its last fix a flight flies straight on; two owners are nobody\'s first match', () => {
  const on = wayAhead({ track: track(), fixes: [], pointOf, areas, isOwn: own('A') });
  assert.deepStrictEqual([on.next, on.lastFix, on.minutesToLastFix], ['B_CTR', null, null]);
  const two = areasWith([{ facilityId: 'B', ownerPositionIds: ['B_CTR', 'B_APP'] }]);
  assert.equal(wayAhead({ track: track(), fixes: ['THERE'], pointOf, areas: two, isOwn: own('A') }).next, null);
});

test('taken over early: the Center it came from is not ahead of it, the one after its own is', () => {
  const three = { areaAt: ({ lon }) => [{ facilityId: lon < 30 ? 'A' : lon < 30.7 ? 'B' : 'C', ownerPositionIds: [lon < 30 ? 'A_CTR' : lon < 30.7 ? 'B_CTR' : 'C_CTR'] }] };
  const inA = (lon) => wayAhead({ track: track({ lon }), fixes: ['THERE'], pointOf, areas: three, isOwn: own('B') });
  assert.equal(inA(29).next, null, 'C is more than 60 NM away');
  const nearer = inA(29.6);
  assert.equal(nearer.next, 'C_CTR');
  close(nearer.boundaryNm, 1.1 * NM_PER_DEG, 1.5);
  const away = wayAhead({ track: track({ courseDeg: 270 }), fixes: [], pointOf, areas: three, isOwn: own('B') });
  assert.equal(away.next, 'A_CTR', 'one that never comes in goes back');
  const beyond = wayAhead({ track: track({ lon: 30.8 }), fixes: ['THERE'], pointOf, areas: three, isOwn: own('B') });
  assert.equal(beyond.next, 'C_CTR', 'one already out of it goes on');
});

test('in a hold the way is looked at from its fix, inbound, wherever the flight is in it', () => {
  const lateral = (state, over) => ({ lateral: { state, values: { route: ['HERE', 'NEAR', 'THERE'], heading: null, fix: null, hold: null, ...over } } });
  const hold = { fix: 'NEAR', dir: 'W', legNm: 10, legMin: null, turns: 'R', efc: 0, noDelay: false, via: null };
  const outbound = track({ lon: 29.6, courseDeg: 270 });
  const way = wayOf({ facts: lateral('HOLDING', { hold }), track: outbound, pointOf, areas, isOwn: own('A') });
  assert.equal(way.next, 'B_CTR');
  close(way.boundaryNm, 0.2 * NM_PER_DEG, 1.5);
  assert.deepStrictEqual(way.rest, ['NEAR', 'THERE'], 'and on over the fix it holds at');
  const vectored = wayOf({ facts: lateral('VECTORED', { heading: 180 }), track: track({ courseDeg: 180, flown: { version: null, behind: ['HERE'], fix: false } }), pointOf, areas, isOwn: own('A') });
  assert.deepStrictEqual([vectored.next, vectored.rest], ['B_CTR', ['NEAR', 'THERE']], 'on a heading: the route it goes back to');
});

test('sectors on top of each other: the way climbs to the cleared altitude, and is the own one from there', () => {
  const layers = { areaAt: ({ lon, altFt }) => [{ facilityId: 'A', ownerPositionIds: [lon >= 30 ? 'EAST' : altFt <= 32500 ? 'LOW' : 'HIGH'] }] };
  const isOwn = (pos) => (area) => area.ownerPositionIds.includes(pos);
  const facts = (alt) => ({ lateral: { state: 'ROUTE', values: { route: ['THERE'], hold: null } }, vertical: { state: 'ASSIGNED', values: { alt, lo: null, hi: null } } });
  const way = (pos, alt, over = {}) => wayOf({ facts: facts(alt), track: track({ lon: 29.1, altFt: 30000, verticalFpm: 1500, ...over }), pointOf, areas: layers, isOwn: isOwn(pos) });
  const up = way('LOW', 360);
  assert.equal(up.next, 'HIGH');
  close(up.boundaryNm, 13.4, 1.5);
  assert.equal(way('LOW', 300).next, 'EAST');
  assert.equal(way('HIGH', 360).next, 'EAST', 'taken over early: the layer below is not ahead of it');
  assert.equal(way('HIGH', 300).next, 'LOW', 'one that will not come up goes back');
});

test('a corner of its airspace: back to whoever it came from only when the flight has left there', () => {
  const corner = { areaAt: ({ lon }) => { const id = lon >= 29.5 && lon < 29.8 ? 'B' : 'A'; return [{ facilityId: id, ownerPositionIds: [`${id}_CTR`] }]; } };
  const way = (lon, facility) => { const { next, back } = wayAhead({ track: track({ lon }), fixes: ['THERE'], pointOf, areas: corner, isOwn: own(facility) }); return [next, back]; };
  assert.deepStrictEqual(way(29.2, 'A'), ['B_CTR', false], 'over to the corner');
  assert.deepStrictEqual(way(29.2, 'B'), ['A_CTR', true], 'taken early: not back yet');
  assert.deepStrictEqual(way(29.6, 'B'), ['A_CTR', false], 'in the corner: on');
  assert.deepStrictEqual(way(29.9, 'B'), ['A_CTR', false], 'past it, still held: on');
});

/** Stripes, each `[west, east, floor, owner]`; at one place the highest floor under the flight counts. */
const stripes = (...list) => ({ areaAt: ({ lon, altFt }) => {
  const at = list.filter(([west, east, floor]) => lon >= west && lon < east && altFt >= floor).sort((a, b) => b[2] - a[2])[0];
  return at ? [{ facilityId: 'X', ownerPositionIds: [at[3]] }] : [];
} });
const nextOf = (pos, all, over) => {
  const w = wayAhead({ track: track(over), fixes: [], pointOf, areas: all, isOwn: (a) => a.ownerPositionIds.includes(pos), clearedFt: 37000 });
  return w.back ? null : w.next;
};

test('climbing through the upper sector for a mile or two: past it to the one after, and it does not give the flight back', () => {
  const east = 29 + 3.5 / NM_PER_DEG; // the border, 3.5 NM on; at 32,500 ft in 2 NM
  const all = stripes([20, east, 0, 'LOW'], [20, east, 32500, 'UP'], [east, 40, 0, 'EAST']);
  const over = { altFt: 32000, verticalFpm: 2000 };
  assert.equal(nextOf('LOW', all, over), 'EAST');
  assert.equal(nextOf('UP', all, { ...over, altFt: 34000 }), 'EAST');
});

test('a sector whose airspace the way comes through before and after my own is not offered the flight until it is in mine', () => {
  const at = (nm) => 29 + nm / NM_PER_DEG;
  const all = stripes([20, at(12), 0, 'FIRST'], [at(12), at(22), 0, 'ROUND'], [at(22), at(35), 0, 'MINE'], [at(35), 40, 0, 'ROUND']);
  assert.equal(nextOf('ROUND', all), 'MINE');
  assert.equal(nextOf('MINE', all), null);
  assert.equal(nextOf('MINE', all, { lon: at(23) }), 'ROUND');
});

test('a corner of less than 5 NM is nobody\'s next, wherever the 5 NM looks fall, and who has the flight for one does not give it straight back', () => {
  const at = (nm) => 29 + nm / NM_PER_DEG;
  for (let from = 0; from < 10; from += 0.7) {
    const over = { lon: at(from) };
    const corner = stripes([20, at(50), 0, 'MINE'], [at(50), at(54), 0, 'CORNER'], [at(54), 40, 0, 'MINE']);
    assert.equal(nextOf('MINE', corner, over), null, `past the corner, from ${from}`);
    const through = stripes([20, at(40), 0, 'MINE'], [at(40), at(44), 0, 'CORNER'], [at(44), 40, 0, 'NEXT']);
    assert.equal(nextOf('MINE', through, over), 'NEXT', `the one behind it, from ${from}`);
    assert.equal(nextOf('CORNER', through, over), 'NEXT', `taken for the corner: on, not back, from ${from}`);
    const sliver = stripes([20, at(20), 0, 'BEFORE'], [at(20), at(21), 0, 'LAST'], [at(21), at(55), 0, 'MIDDLE'], [at(55), 40, 0, 'LAST']);
    assert.notEqual(nextOf('LAST', sliver, over), 'MIDDLE', `a mile of my own is not my turn, from ${from}`);
  }
});
