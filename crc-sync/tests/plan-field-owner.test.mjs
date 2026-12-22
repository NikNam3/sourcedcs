// Who owns the airspace over a field (V26-PLAN-PICKUPS §4.1 step 2, ADR 0191 §1; the human's Q1): the one owner
// Position at the field elevation, then every 1,000 ft up to 18,000 ft MSL (local), several owners answered as such,
// `unknown` while the mission or the areas are not known, null for a field the mission does not have.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createFieldOwner, missionFieldAt } = require('../src/flight-runtime/plans/field-owner.js');

const MISSION = { airports: [
  { icao: 'LTXS', lat: 37.0, lon: 35.0, elev: 0 },      // under the approach's area
  { icao: 'OSXX', lat: 34.0, lon: 37.0, elev: 610 },    // 2,001 ft, under the Center only
  { icao: 'LTGG', lat: 38.0, lon: 33.0, elev: 0 },      // Class G at the field, Class E from 1,200 ft
  { icao: 'LTBB', lat: 39.0, lon: 32.0, elev: 0 },      // two owners
  { icao: 'LTHI', lat: 40.0, lon: 31.0, elev: 0 },      // nobody's up to 18,000 ft
  { icao: null, lat: 41.0, lon: 30.0, elev: 0 },
] };

/** A fake reader: the area at a point by its lat, Class G (null) below `floorFt`. */
function jurisdictionAt({ lat, altFt }) {
  if (lat === 37.0) return { positionIds: ['AP'] };
  if (lat === 34.0) return altFt >= 2001 ? { positionIds: ['DAM'] } : null;
  if (lat === 38.0) return altFt >= 1200 ? { positionIds: ['CTR'] } : null;
  if (lat === 39.0) return { positionIds: ['CTR', 'IST'] };
  return null;
}

function owner({ ready = true, mission = MISSION, positions = ['AP', 'DAM', 'CTR', 'IST'] } = {}) {
  const asked = [];
  const o = createFieldOwner({
    fieldAt: (icao) => missionFieldAt(mission, icao),
    jurisdictionAt: (p) => { asked.push(p.altFt); return jurisdictionAt(p); },
    ready: () => ready,
    isPosition: (id) => positions.includes(id),
  });
  return { o, asked };
}

test('a field under an approach area: that approach', () => {
  assert.deepStrictEqual(owner().o.ownerOf('LTXS'), { positionId: 'AP' });
});

test('a field under a Center only, read from its elevation (metres to feet)', () => {
  const { o, asked } = owner();
  assert.deepStrictEqual(o.ownerOf('OSXX'), { positionId: 'DAM' });
  assert.equal(asked[0], 2001, 'the first height is the field elevation in feet');
});

test('Class G at the field, Class E at 1,200 ft: the owner of the first height that names one (local, 1,000 ft steps)', () => {
  const { o, asked } = owner();
  assert.deepStrictEqual(o.ownerOf('LTGG'), { positionId: 'CTR' });
  assert.deepStrictEqual(asked, [0, 1000, 2000]);
});

test('two owners at that point: several, never a first match', () => {
  assert.deepStrictEqual(owner().o.ownerOf('LTBB'), { several: ['CTR', 'IST'] });
});

test('an owner the facility files do not know is not an owner', () => {
  assert.equal(owner({ positions: ['AP'] }).o.ownerOf('OSXX'), null);
  assert.deepStrictEqual(owner({ positions: ['CTR'] }).o.ownerOf('LTBB'), { positionId: 'CTR' });
});

test('nobody owns it up to 18,000 ft MSL: null, and the search stops there', () => {
  const { o, asked } = owner();
  assert.equal(o.ownerOf('LTHI'), null);
  assert.equal(asked.at(-1), 18000);
});

test('not loaded or no areas: unknown; a field the mission does not have: null', () => {
  assert.equal(owner({ ready: false }).o.ownerOf('LTXS'), 'unknown');
  assert.equal(owner().o.ownerOf('ZZZZ'), null);
  assert.equal(owner().o.ownerOf('LTAX'), null);
  assert.equal(owner({ mission: null }).o.ownerOf('LTXS'), null);
});

test('an answer is kept until the stamp (mission, areas) moves; unknown is never kept', () => {
  let stamp = ['m1', 'v1'];
  let ready = false;
  let asks = 0;
  const o = createFieldOwner({ fieldAt: (icao) => missionFieldAt(MISSION, icao), jurisdictionAt: (p) => { asks++; return jurisdictionAt(p); },
    ready: () => ready, isPosition: () => true, stamp: () => stamp });
  assert.equal(o.ownerOf('LTXS'), 'unknown');
  ready = true;
  assert.deepStrictEqual(o.ownerOf('LTXS'), { positionId: 'AP' });
  o.ownerOf('LTXS');
  assert.equal(asks, 1, 'kept');
  stamp = ['m1', 'v2'];
  o.ownerOf('LTXS');
  assert.equal(asks, 2, 'the areas moved');
});
