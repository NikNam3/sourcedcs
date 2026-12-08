// Airspace without the fallback Facility (STATE-MODEL-PLAN-S2 Task 16; DES-STATE-MODEL §6.5): outside every
// JURISDICTION area the airspace is nobody's (Class G, uncontrolled: AIM 3-3-1), so the old top-level
// `fallbackFacility` of efsp-airspaces.json is refused, and the Center owns only the area the shipped file draws for it
// (a hand-drawn polygon over the Syria map, outside the Incirlik areas, until the openAIP round, DES §6.5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const schema = require('../src/efsp/airspace-schema.js');
const { AirspaceStore } = require('../src/efsp/airspace-store.js');
import { SYRIA as SYRIA_THEATER, pointsInsideEdges } from './helpers/dcs-tm.mjs';

const SHIPPED = path.join(import.meta.dirname, '..', 'config', 'efsp-airspaces.json');
const SYRIA = schema.loadStandingList({ paths: { read: SHIPPED } }).Syria;
const FACILITIES = { INCIRLIK: ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR'], CENTER: ['CTR'] };
const lookup = {
  hasFacility: (id) => id in FACILITIES,
  positionsOf: (id) => FACILITIES[id] || [],
  facilityOfPosition: (p) => Object.keys(FACILITIES).find(f => FACILITIES[f].includes(p)) || null,
  hasHull: () => false,
};

function registry(defs = SYRIA, theater = 'Syria') {
  const store = new AirspaceStore({ currentTheater: () => theater, facilityLookup: lookup });
  if (theater) {
    const r = store.apply({ op: { kind: 'ImportAirspaces', theater, source: 'STANDING', definitions: defs } },
      { service: 'SEED', via: 'SEED', controllerId: 'system', positionId: null });
    if (!r.ok) throw new Error(r.detail);
  }
  return store;
}

const FIELD = { lat: 37.0019, lon: 35.4258 };      // Incirlik, inside the control zone
const EAST_OF_RAPCON = { lat: 37.0, lon: 37.0 };    // ~75 NM east of RAPCON's centre, outside its 50 NM circle
const NORTH_OF_MAP = { lat: 39.5, lon: 35.4 };      // north of the Syria map, outside every shipped area

test('outside every area nobody owns it', () => {
  const store = registry();
  assert.equal(store.jurisdictionAt({ ...NORTH_OF_MAP, altFt: 10000 }), null, 'Class G: nobody\'s, no fallback Facility');
  assert.equal(store.isInsideJurisdictionOf('CTR', { ...NORTH_OF_MAP, altFt: 10000 }), false);
  const bare = registry([], 'Syria');
  assert.equal(bare.jurisdictionAt({ ...EAST_OF_RAPCON, altFt: 10000 }), null, 'a theater with no areas is nobody\'s');
  const noMission = registry([], null);
  assert.equal(noMission.jurisdictionAt({ ...FIELD, altFt: 500 }), null, 'no mission loaded: no areas, nobody\'s');
  assert.equal('fallbackFacilityId' in noMission, false, 'the store has no fallback Facility any more');
});

test('fallbackFacility is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'airspace-no-fallback-'));
  try {
    const file = path.join(dir, 'efsp-airspaces.json');
    for (const value of ['CENTER', null]) {
      fs.writeFileSync(file, JSON.stringify({ fallbackFacility: value, Syria: [] }));
      assert.throws(() => schema.loadStandingList({ paths: { read: file } }),
        (e) => e.message.includes(file) && /fallbackFacility/.test(e.message) && /Class G/.test(e.message));
    }
    const shipped = JSON.parse(fs.readFileSync(SHIPPED, 'utf8'));
    assert.equal('fallbackFacility' in shipped, false, 'the shipped file names none');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the Center area owns a point east of RAPCON', () => {
  const store = registry();
  assert.equal(SYRIA.some(d => d.airspaceId === 'CVN-72-CCA'), false, 'no carrier circle is shipped (H204)');
  const east = store.jurisdictionAt({ ...EAST_OF_RAPCON, altFt: 10000 });
  assert.equal(east.airspaceId, 'SYRIA-CENTER');
  assert.equal(east.facilityId, 'CENTER');
  assert.deepEqual(east.positionIds, ['CTR']);
  assert.deepEqual([east.airspaceClass, east.vfrService], [null, 'ADVISORY'], 'unclassified, VFR advisories (H166, H173 VQ-B)');
  assert.equal(store.isInsideJurisdictionOf('CTR', { ...EAST_OF_RAPCON, altFt: 10000 }), true);
  assert.equal(store.isInsideJurisdictionOf('AP', { ...EAST_OF_RAPCON, altFt: 10000 }), false);
  // The Incirlik areas stay theirs; above RAPCON's FL280 ceiling the Center owns the field.
  assert.equal(store.jurisdictionAt({ ...FIELD, altFt: 500 }).airspaceId, 'LTAG-CZ');
  assert.equal(store.jurisdictionAt({ ...FIELD, altFt: 10000 }).airspaceId, 'LTAG-RAPCON');
  assert.equal(store.jurisdictionAt({ ...FIELD, altFt: 28001 }).airspaceId, 'SYRIA-CENTER');
});

test('every point 2 km inside the DCS Syria map is in an area (end review R3b I2: the map edge is a curve in lat/lon)', () => {
  const store = registry();
  const points = pointsInsideEdges(SYRIA_THEATER, 2000, 10000);
  assert.ok(points.length > 300 && ['N', 'E', 'S', 'W'].every(e => points.some(p => p.edge === e)), 'every edge is sampled');
  for (const altFt of [500, 10000, 40000]) {
    const nobodys = points.filter(p => store.jurisdictionAt({ lat: p.lat, lon: p.lon, altFt }) === null);
    assert.deepEqual(nobodys, [], `in no area at ${altFt} ft`);
  }
  // the probe's points: 2 km inside the north edge, and north-east of RAPCON, are the Center's
  assert.equal(store.jurisdictionAt({ lat: 37.539, lon: 31.978, altFt: 10000 }).airspaceId, 'SYRIA-CENTER');
  assert.equal(store.jurisdictionAt({ lat: 37.734, lon: 37.152, altFt: 10000 }).airspaceId, 'SYRIA-CENTER');
  const center = SYRIA.find(d => d.airspaceId === 'SYRIA-CENTER').geometry.points;
  assert.ok(center.length <= require('../src/efsp/airspace/containment.js').MAX_POLYGON_VERTICES, 'under the vertex cap');
});
