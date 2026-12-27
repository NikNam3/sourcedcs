// The walk behind the lists (src/flight/airspaces-ahead.js), over invented airspace cut by longitude: one degree on the equator is 60 NM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const W = require('../src/flight/airspaces-ahead.js');
const { legsOver } = require('../src/flight/along.js');

const area = (...ownerPositionIds) => ({ facilityId: 'X', ownerPositionIds });
const AREAS = { areaAt: ({ lon, altFt }) => {
  if (lon < 1) return [area('A')];
  if (lon < 2) return [altFt >= 30000 ? area('BU') : area('BL')];
  if (lon < 2.1) return [];
  if (lon < 3) return [area('C', 'D')];
  return [];
} };
const own = (...positions) => (a) => a.ownerPositionIds.some(p => positions.includes(p));
const ahead = (from, { heightAt = () => 35000, reachNm = 200, over = [] } = {}) => {
  const legs = legsOver({ lat: 0, lon: from }, over, 90);
  return { legs, way: W.airspacesAhead({ legs, heightAt, areas: AREAS, reachNm }) };
};
const near = (nm, want) => assert.ok(Math.abs(nm - want) <= 1.5, `${nm}, not ${want}`);

test('every airspace on the way, each where it begins', () => {
  const { way } = ahead(0.5);
  assert.deepEqual(way.map(s => s.met.flatMap(a => a.ownerPositionIds).join()), ['A', 'BU', '', 'C,D', '']);
  [0, 30, 90, 96, 150].forEach((want, i) => near(way[i].nm, want));
});

test('a climb from the lower into the upper sector', () => {
  const { way } = ahead(1.1, { heightAt: (nm) => 20000 + nm * 500 });
  assert.deepEqual(way.slice(0, 2).map(s => s.met[0].ownerPositionIds[0]), ['BL', 'BU']);
  near(way[1].nm, 20);
});

test('out: from my airspace into the next, not over a gap in it, and not before the way has come in', () => {
  const { way } = ahead(0.5);
  near(W.exitOf(way, own('A')).nm, 30);
  near(W.exitOf(way, own('A', 'BU')).nm, 90); // nobody's begins there, whoever comes behind it
  assert.deepEqual(W.exitOf(way, own('A', 'BU')).met, [area('C', 'D')]);
  near(W.exitOf(way, own('BU')).nm, 90);
  const gapped = W.exitOf(way, own('BU', 'C'));
  near(gapped.nm, 150);
  assert.deepEqual(gapped.met, []);
  assert.equal(W.exitOf(way, own('Z')), null);
  assert.equal(W.exitOf(ahead(0.1, { reachNm: 40 }).way, own('A')), null, 'beyond reach');
});

test('in: where the way first comes into it, 0 inside it', () => {
  const { way } = ahead(0.5);
  near(W.entryOf(way, own('D')).nm, 96);
  assert.equal(W.entryOf(way, own('A')).nm, 0);
  assert.equal(W.entryOf(way, own('Z')), null);
});

test('the reach is twenty minutes, at most 200 NM, nothing for a slow one', () => {
  assert.equal(W.reachNm(300), 100);
  assert.equal(W.reachNm(900), 200);
  assert.equal(W.reachNm(49), 0);
  assert.equal(W.reachNm(null), 0);
});

test('the fix nearest the boundary, none far from it', () => {
  const { legs } = ahead(0, { over: [{ name: 'AAAAA', lat: 0, lon: 0.9 }, { name: 'BBBBB', lat: 0, lon: 1.2 }, { name: 'CCCCC', lat: 0, lon: 3 }] });
  assert.equal(W.fixNear(legs, 60), 'AAAAA');
  assert.equal(W.fixNear(legs, 70), 'BBBBB');
  assert.equal(W.fixNear(legs, 120), null);
});

test('an arrival comes down to its field and takes longer the nearer it is', () => {
  const height = W.downTo(() => 35000, 150);
  assert.equal(height(0), 35000);
  assert.ok(height(140) < 7000);
  assert.equal(W.minutesToLand(10, 480), 4);
  assert.equal(W.minutesToLand(100, 100), 60, 'never faster than it flies');
  assert.ok(W.minutesToLand(60, 480) > W.minutesTo(60, 480) + 3);
});
