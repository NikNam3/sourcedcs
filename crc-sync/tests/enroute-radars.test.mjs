// The Centers' long-range radars (docs/superpowers/specs/2026-12-22-center-overflights-design.md §7): sites named in the
// facility files, on or off the map, each seen through by its own Facility's Positions only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildRadars, loadSensorSpecs } = require('../src/radars.js');
const { CoverageEngine } = require('../src/coverage.js');
const { loadFacilities, FacilityFileError } = require('../src/facility/load.js');
const { PositionStore } = require('../src/positions/position-store.js');
const { PositionCoverage, selectorMatches } = require('../src/positions/position-coverage.js');
const { projectPos } = require('../src/geo.js');
const { ROLES } = require('../src/facility/roles.js');

const FIXTURES = path.join(import.meta.dirname, 'fixtures/facility-s2');
const M_PER_NM = 1852;
const SITE = Object.freeze({ facilityId: 'CENTER', id: 'TEST-1', name: 'TEST ONE', lat: 41, lon: 33, elevM: 1000 });
const SPECS = loadSensorSpecs();
const radarsOf = (sites) => buildRadars({ missionData: null, tracks: [], radarSpecs: SPECS, sites });

/** The ids of `tracks` one rotation of `radars` returns, over a terrain that knows nothing out there. */
function seenBy(radars, tracks) {
  const engine = new CoverageEngine({ terrain: { hasLineOfSight: () => 'unknown' } });
  const seen = new Set();
  for (let t = 0; t <= SPECS.fieldRadar.enroute.sweepMs + 250; t += 250) {
    for (const c of engine.tick(radars, tracks, null, 1_000_000 + t).changed) seen.add(c.trackId);
  }
  return [...seen];
}

function at(id, nm, category = 1) {
  const [lat, lon] = projectPos(SITE.lat, SITE.lon, 100, nm * M_PER_NM);
  return { id, category, type: 'B738', lat, lon, alt: 9000, heading: 0 };
}

test('a Center sees a target 200 NM from its site, outside the map', () => {
  const [radar] = radarsOf([SITE]);
  assert.deepEqual([radar.type, radar.label, radar.facilityId, radar.elevM], ['enroute', 'TEST ONE', 'CENTER', 1000 + SPECS.fieldRadar.enroute.heightM]);
  assert.deepEqual(radar.caps, { height: true, ssr: true, mode4: true });
  assert.equal(radar.presentation, 'ATC');
  assert.deepEqual(seenBy([radar], [at('a', 200)]), ['a']);
});

test('it does not see one 260 NM away, nor a ground vehicle', () => {
  assert.deepEqual(seenBy(radarsOf([SITE]), [at('far', 260), at('truck', 5, 3), at('ship', 5, 4)]), []);
});

test('the selector matches the own Facility\'s sites only', () => {
  const [own, other] = radarsOf([SITE, { ...SITE, facilityId: 'KONYA', id: 'TEST-2' }]);
  const selector = { kind: 'enroute' };
  assert.equal(selectorMatches(selector, own, { facilityId: 'CENTER' }), true);
  assert.equal(selectorMatches(selector, other, { facilityId: 'CENTER' }), false);
  assert.equal(selectorMatches(selector, own), false, 'nobody asks: nobody\'s');
  assert.equal(selectorMatches({ kind: 'approach', airport: '*' }, own, { facilityId: 'CENTER' }), false);
});

test('a controller at a shipped Center looks through its sites, and no other Center\'s', () => {
  const { directory } = loadFacilities({ env: { ...process.env, CRCSYNC_EFSP_FACILITY_DIR: os.tmpdir() + '/no-such-dir' } });
  const stores = new Map(directory.facilityIds().map(f => [f, new PositionStore(directory.positionsOf(f))]));
  const coverage = new PositionCoverage({ directory, positionStoreFor: (f) => stores.get(f), radars: () => radarsOf(directory.radarSites()) });
  for (const pos of directory.positionsWithRole(ROLES.CTR)) {
    const facilityId = directory.facilityOf(pos);
    stores.get(facilityId).setSignedOnPositions('c1', 'c1', [pos]);
    const want = directory.radarSites().filter(s => s.facilityId === facilityId).map(s => `enr:${s.id}`).sort();
    assert.deepEqual(coverage.forController('c1').radars.map(r => r.id), want);
    assert.deepEqual(coverage.activeRadars().map(r => r.id).sort(), want);
    stores.get(facilityId).setSignedOnPositions('c1', 'c1', []);
  }
});

test('a site with a wrong latitude, a double id or an unknown key stops start-up, naming the file', () => {
  const site = { id: 'TEST-1', name: 'TEST ONE', lat: 41, lon: 33, elevM: 1000 };
  /** Start-up over the two fixture files, the Center with these sites and Incirlik with those. */
  const start = (center, incirlik) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enroute-radars-'));
    for (const [name, radarSites] of [['center', center], ['incirlik', incirlik]]) {
      const config = JSON.parse(fs.readFileSync(path.join(FIXTURES, `efsp-facility-${name}.json`), 'utf8'));
      fs.writeFileSync(path.join(dir, `efsp-facility-${name}.json`), JSON.stringify(radarSites ? { ...config, radarSites } : config));
    }
    return () => loadFacilities({ env: { CRCSYNC_CONFIG_DIR: dir, CRCSYNC_STATE_DIR: path.join(dir, 'state') } });
  };
  assert.equal(start([site])().directory.radarSites().length, 1);
  const cases = [
    [[{ ...site, lat: 91 }], undefined, /efsp-facility-center\.json: radarSites\[0\]\.lat: must be degrees/],
    [[{ ...site, elevM: '1000' }], undefined, /efsp-facility-center\.json: radarSites\[0\]\.elevM/],
    [[site, site], undefined, /efsp-facility-center\.json: radarSites\[1\]\.id: TEST-1 is named twice/],
    [[{ ...site, rangeNm: 300 }], undefined, /efsp-facility-center\.json: radarSites\[0\]: unknown key rangeNm/],
    [[site], [site], /radar site TEST-1 is in both .*efsp-facility-.*\.json and .*efsp-facility-.*\.json/],
  ];
  for (const [center, incirlik, want] of cases) {
    assert.throws(start(center, incirlik), (e) => { assert.ok(e instanceof FacilityFileError, e.message); assert.match(e.message, want); return true; });
  }
});

test('every shipped Center file has 1 to 5 sites', () => {
  const dir = path.join(import.meta.dirname, '../config');
  const centers = fs.readdirSync(dir).filter(n => n.startsWith('efsp-facility-')).map(n => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')))
    .filter(c => Object.values(c.positionRoles).includes(ROLES.CTR));
  assert.equal(centers.length, 10, 'the Centers and the ship\'s FACSFAC');
  for (const c of centers) {
    assert.ok(c.radarSites.length >= 1 && c.radarSites.length <= 5, c.facility);
    for (const p of c.positions.filter(q => c.positionRoles[q] === ROLES.CTR)) assert.ok(c.positionRadars[p].some(s => s.kind === 'enroute'), c.facility);
  }
});
