import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withPaths, FACILITIES, AIRSPACES } from './helpers/with-paths.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

/* Coverage follows the Positions you hold (docs/adr/0042, docs/adr/0043).
 *
 * The load-bearing cases: a Position with no radar gives you nothing and says
 * so; an Observer sees the picture as well as a Primary; and selectors resolve
 * against whatever radars the loaded mission produced, so the same config
 * survives a theater change — which is the whole reason they are selectors and
 * not the radar ids docs/adr/0041 would have caught us writing down.
 */

const paths = withPaths('crcsync-poscov-', { ...FACILITIES, ...AIRSPACES }).apply();
const tmpDir = paths.dir;
// Point every facility config at files that do not exist, so _loadOne falls
// back to the defaults — the pattern every other EFSP test file uses.
fs.writeFileSync(process.env.CRCSYNC_EFSP_AIRSPACES_PATH, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} })); // no code default for the empty table (DATA-2)

const { loadFacilities } = await import('../src/facility/load.js');
const { createKeptFacility } = await import('../src/efsp/kept-facility.js');
const { checkKept } = await import('../src/facility/schema-kept.js');
// The kept facility getters over the shipped files (STATE-MODEL-PLAN-S2 Task 14, P3).
const facilityConfig = createKeptFacility({ directory: loadFacilities({ env: process.env }).directory });
const { PositionStore } = await import('../src/efsp/position-store.js');
const { PositionCoverage, selectorMatches, resolveSelectors } = await import('../src/efsp/position-coverage.js');
const HULLS = (await import('../src/efsp/carrier/hull-config.js')).loadHulls();
const { DEFAULT_OWN_COALITION: USER_COALITION } = await import('../src/surveillance/iff.js');

const ENEMY_COALITION = USER_COALITION === 3 ? 2 : 3;

const RADARS = [
  { id: 'apt:Incirlik', type: 'airport', airport: 'Incirlik', airportIcao: 'LTAG', lat: 37, lon: 35 },
  { id: 'app:Incirlik', type: 'approach', airport: 'Incirlik', airportIcao: 'LTAG', lat: 37, lon: 35 },
  { id: 'apt:Adana', type: 'airport', airport: 'Adana', airportIcao: 'LTAF', lat: 36.9, lon: 35.2 },
  { id: 'app:Adana', type: 'approach', airport: 'Adana', airportIcao: 'LTAF', lat: 36.9, lon: 35.2 },
  { id: 'crc:11', type: 'awacs', coalition: USER_COALITION },
  { id: 'crc:12', type: 'fighter', coalition: USER_COALITION },
  { id: 'crc:13', type: 'awacs', coalition: ENEMY_COALITION },
  { id: 'carrier:30', type: 'carrier', coalition: USER_COALITION },
];

/** A PositionCoverage over fresh PositionStores, plus the stores to drive them. */
function build(radars = RADARS) {
  const radarsNow = typeof radars === 'function' ? radars : () => radars;
  const stores = new Map();
  for (const facilityId of facilityConfig.getFacilityIds()) {
    stores.set(facilityId, new PositionStore(
      facilityConfig.getPositionSet(facilityId),
      facilityConfig.getConsolidation(facilityId),
    ));
  }
  const coverage = new PositionCoverage({
    facilityConfig,
    positionStoreFor: (facilityId) => stores.get(facilityId) || null,
    radars: radarsNow,
  });
  return { coverage, stores };
}

function hold(stores, facilityId, controllerId, signedOn) {
  stores.get(facilityId).setSignedOnPositions(controllerId, controllerId, signedOn);
}

// ── selector matching ──────────────────────────────────────────────────────

test('a selector matches on kind, and never on a radar id', () => {
  assert.equal(selectorMatches({ kind: 'approach' }, RADARS[1]), true);
  assert.equal(selectorMatches({ kind: 'airport' }, RADARS[1]), false);
});

test('an airport selector matches by ICAO or by raw mission name', () => {
  assert.equal(selectorMatches({ kind: 'approach', airport: 'LTAG' }, RADARS[1]), true);
  assert.equal(selectorMatches({ kind: 'approach', airport: 'ltag' }, RADARS[1]), true, 'case does not matter');
  assert.equal(selectorMatches({ kind: 'approach', airport: 'Incirlik' }, RADARS[1]), true);
  assert.equal(selectorMatches({ kind: 'approach', airport: 'LTAF' }, RADARS[1]), false);
});

test('airport "*" matches every airfield radar and no airborne one', () => {
  assert.equal(selectorMatches({ kind: 'approach', airport: '*' }, RADARS[1]), true);
  assert.equal(selectorMatches({ kind: 'approach', airport: '*' }, RADARS[3]), true);
  assert.equal(selectorMatches({ kind: 'awacs', airport: '*' }, RADARS[4]), false, 'an AWACS has no airfield');
});

test('coalition "own" narrows an airborne radar to CRCSYNC_COALITION', () => {
  assert.equal(selectorMatches({ kind: 'awacs', coalition: 'own' }, RADARS[4]), true);
  assert.equal(selectorMatches({ kind: 'awacs', coalition: 'own' }, RADARS[6]), false);
  assert.equal(selectorMatches({ kind: 'awacs' }, RADARS[6]), true, 'without the narrowing, either side matches');
});

test('resolveSelectors returns ids, de-duplicated across overlapping selectors', () => {
  const ids = resolveSelectors(
    [{ kind: 'approach', airport: '*' }, { kind: 'approach', airport: 'LTAG' }],
    RADARS,
  );
  assert.deepEqual([...ids].sort(), ['app:Adana', 'app:Incirlik']);
});

test('a selector that resolves to nothing in this theater is simply empty, not an error', () => {
  const ids = resolveSelectors([{ kind: 'approach', airport: 'EGLL' }], RADARS);
  assert.equal(ids.size, 0);
});

// ── the shipped defaults ───────────────────────────────────────────────────

test('AP at INCIRLIK is the RAPCON: it gets the approach radar and the field surveillance radar', () => {
  const { coverage, stores } = build();
  hold(stores, 'INCIRLIK', 'c1', ['AP']);
  const result = coverage.forController('c1');
  assert.deepEqual(result.radars.map(r => r.id), ['app:Incirlik', 'apt:Incirlik']);
  assert.deepEqual(result.radars[0].grantedBy, ['AP'], 'a radar says which Position put it there');
});

test('LC gets the field surveillance radar only — the 80nm approach picture is not its job', () => {
  const { coverage, stores } = build();
  hold(stores, 'INCIRLIK', 'c1', ['LC']);
  assert.deepEqual(coverage.forController('c1').radars.map(r => r.id), ['apt:Incirlik']);
});

test('Ground, Clearance Delivery and Operations have no scope, and the answer is empty rather than everything', () => {
  for (const positionId of ['GC', 'CD', 'OPS']) {
    const { coverage, stores } = build();
    hold(stores, 'INCIRLIK', 'c1', [positionId]);
    const result = coverage.forController('c1');
    assert.equal(result.radars.length, 0, `${positionId} should have no coverage`);
    assert.deepEqual(result.radarBearingPositions, [], `${positionId} is not a radar Position`);
    assert.equal(result.signedOnPositions.length, 1, 'but they are still holding it');
  }
});

test('a controller holding nothing at all sees nothing', () => {
  const { coverage } = build();
  const result = coverage.forController('nobody');
  assert.equal(result.radars.length, 0);
  assert.equal(result.signedOnPositions.length, 0);
});

test('CTR gets every airfield approach radar in the theater — an en-route picture with no per-theater editing', () => {
  const { coverage, stores } = build();
  hold(stores, 'CENTER', 'c1', ['CTR']);
  assert.deepEqual(coverage.forController('c1').radars.map(r => r.id).sort(), ['app:Adana', 'app:Incirlik']);
});

// ── combination, across Facilities ─────────────────────────────────────────

test('holding Positions at two Facilities unions their coverage, and records both grantors', () => {
  const { coverage, stores } = build();
  hold(stores, 'INCIRLIK', 'c1', ['AP']);
  hold(stores, 'CENTER', 'c1', ['CTR']);
  const result = coverage.forController('c1');
  assert.deepEqual(result.radars.map(r => r.id).sort(), ['app:Adana', 'app:Incirlik', 'apt:Incirlik']);
  const incirlikApproach = result.radars.find(r => r.id === 'app:Incirlik');
  assert.deepEqual(incirlikApproach.grantedBy.sort(), ['AP', 'CTR'], 'both hats grant it');
});

test('a radar-bearing Position signed on alongside a scopeless one still gives its picture', () => {
  const { coverage, stores } = build();
  hold(stores, 'INCIRLIK', 'c1', ['GC', 'LC']);
  assert.deepEqual(coverage.forController('c1').radars.map(r => r.id), ['apt:Incirlik']);
  assert.deepEqual(coverage.forController('c1').radarBearingPositions, ['LC']);
});

test('releasing a Position takes its coverage away on the next ask', () => {
  const { coverage, stores } = build();
  hold(stores, 'INCIRLIK', 'c1', ['AP']);
  assert.equal(coverage.forController('c1').radars.length, 2);
  hold(stores, 'INCIRLIK', 'c1', []);
  assert.equal(coverage.forController('c1').radars.length, 0);
});

// ── Primary versus Observer ────────────────────────────────────────────────

test('an Observer sees the picture too — holding a Position is what grants it, not being Primary', () => {
  const { coverage, stores } = build();
  hold(stores, 'INCIRLIK', 'first', ['AP']);
  hold(stores, 'INCIRLIK', 'second', ['AP']);
  const primary = coverage.forController('first');
  const observer = coverage.forController('second');
  assert.equal(primary.signedOnPositions[0].isPrimary, true);
  assert.equal(observer.signedOnPositions[0].isPrimary, false, 'the second controller is an Observer');
  assert.deepEqual(
    observer.radars.map(r => r.id), primary.radars.map(r => r.id),
    'and sees exactly the same radars',
  );
});

// ── the union the sweep actually runs over ─────────────────────────────────

test('activeRadars is only what somebody is looking through, so an unattended airfield costs nothing', () => {
  const { coverage, stores } = build();
  assert.deepEqual(coverage.activeRadars(), [], 'nobody on position, nothing to sweep');
  hold(stores, 'INCIRLIK', 'c1', ['LC']);
  assert.deepEqual(coverage.activeRadars().map(r => r.id), ['apt:Incirlik']);
  hold(stores, 'CENTER', 'c2', ['CTR']);
  assert.deepEqual(
    coverage.activeRadars().map(r => r.id).sort(),
    ['app:Adana', 'app:Incirlik', 'apt:Incirlik'],
  );
});

test('the radar list is read live, so an approach radar that comes up appears without rebuilding anything', () => {
  let radars = RADARS.filter(r => r.id !== 'app:Incirlik');
  const { coverage, stores } = build(() => radars);
  hold(stores, 'INCIRLIK', 'c1', ['AP']);
  assert.deepEqual(coverage.forController('c1').radars.map(r => r.id), ['apt:Incirlik']);
  radars = RADARS;
  assert.deepEqual(coverage.forController('c1').radars.map(r => r.id).sort(), ['app:Incirlik', 'apt:Incirlik']);
});

test('the ATC Positions are not on the datalink (docs/adr/0059; the tactical Facility that was went with H204)', () => {
  const { coverage, stores } = build();
  hold(stores, 'INCIRLIK', 'c2', ['AP']);
  assert.equal(coverage.forController('c2').datalink, false);
  assert.equal(coverage.forController('nobody').datalink, false);
});

// ── config validation ──────────────────────────────────────────────────────

// The selectors are checked when the facility files load (src/facility/schema-kept.js checkKept).
const SHIPPED_INCIRLIK = JSON.parse(fs.readFileSync(new URL('../config/efsp-facility-incirlik.json', import.meta.url), 'utf8'));
const checkRadars = (positionRadars) => checkKept({ ...SHIPPED_INCIRLIK, positionRadars }, { surfaceOwners: SHIPPED_INCIRLIK.airportSurfacePositions ?? [] });

test('the shipped Incirlik file passes the kept-key check', () => {
  assert.equal(checkRadars(SHIPPED_INCIRLIK.positionRadars), null);
});

test('positionRadars naming an unknown Position is refused', () => {
  assert.match(checkRadars({ ...SHIPPED_INCIRLIK.positionRadars, NOPE: [{ kind: 'airport', airport: 'LTAG' }] }), /unknown Position NOPE/);
});

test('a malformed selector is refused, because it can never resolve in any theater', () => {
  const cases = [
    [{ kind: 'sideways' }, /unknown radar kind/],
    [{ kind: 'airport', airport: 42 }, /must be an ICAO/],
    [{ kind: 'approach', coalition: 'blue' }, /coalition must be/],
    [{ kind: 'fighter', airport: 'LTAG' }, /fighter cannot match an airport selector/],
    [{ kind: 'datalink', airport: 'LTAG' }, /datalink cannot match an airport selector/],
    ['app:Incirlik', /must be an object/],
  ];
  for (const [selector, pattern] of cases) {
    const problem = checkRadars({ ...SHIPPED_INCIRLIK.positionRadars, AP: [selector] });
    assert.ok(problem, `${JSON.stringify(selector)} should have been refused`);
    assert.match(problem, pattern);
  }
});

test('positionRadars that is not a list is refused', () => {
  assert.match(checkRadars({ ...SHIPPED_INCIRLIK.positionRadars, AP: 'app:Incirlik' }), /must be a list of selectors/);
});

test('an unresolvable-but-well-formed selector is accepted — the same config has to work across theaters', () => {
  assert.equal(checkRadars({ ...SHIPPED_INCIRLIK.positionRadars, AP: [{ kind: 'approach', airport: 'EGLL' }] }), null);
});

test('radarBearingPositionIds names the Positions that have a scope at all', () => {
  const ids = facilityConfig.radarBearingPositionIds();
  for (const positionId of ['LC', 'AP', 'CTR']) {
    assert.ok(ids.includes(positionId), `${positionId} should be a radar Position`);
  }
  for (const positionId of ['OPS', 'CD', 'GC']) {
    assert.ok(!ids.includes(positionId), `${positionId} should not be a radar Position`);
  }
});

test('conflict alerting is for the ATC Positions only (docs/adr/0059)', () => {
  const { coverage, stores } = build();
  hold(stores, 'INCIRLIK', 'c2', ['LC']);
  hold(stores, 'CENTER', 'c3', ['CTR']);
  assert.equal(coverage.forController('c2').conflictAlert, true);
  assert.equal(coverage.forController('c3').conflictAlert, true);
});

// The carrier Positions' radars are the hull's ship as the carrier panel finds it (ship-state.js matchHullTrack): by unit name,
// else the one ship of the hull's type. Before, a CVN-72 not named UNION had a carrier panel and no radar at any CV Position.
test('a hull selector finds the carrier the panel finds: unit name first, else the one ship of its type', () => {
  const cv = (id, unitName, shipType, coalition = USER_COALITION) => [
    { id: `carrier:${id}`, type: 'carrier', carrierRadar: 'search', unitName, shipType, coalition },
    { id: `cvapp:${id}`, type: 'carrier', carrierRadar: 'approach', unitName, shipType, coalition },
  ];
  const sel = [{ kind: 'carrier', coalition: 'own', hull: 'CVN-72' }];
  const ids = (radars, selectors = sel) => [...resolveSelectors(selectors, radars, { ownCoalition: USER_COALITION, hulls: HULLS })].sort();

  assert.deepEqual(ids(cv(5, 'CVN-72 Harry S. Truman', 'CVN_72')), ['carrier:5', 'cvapp:5'], 'not named UNION: matched by type');
  assert.deepEqual(ids(cv(5, 'UNION', 'CVN_72')), ['carrier:5', 'cvapp:5']);
  assert.deepEqual(ids([...cv(6, 'UNION', 'CVN_72'), ...cv(7, 'Other', 'CVN_72')]), ['carrier:6', 'cvapp:6'], 'the named one of two');
  assert.deepEqual(ids([...cv(6, 'A', 'CVN_72'), ...cv(7, 'B', 'CVN_72')]), [], 'two of the type and neither named: ambiguous');
  assert.deepEqual(ids(cv(8, 'UNION', 'CVN_72', ENEMY_COALITION)), [], 'not our coalition');
  assert.deepEqual(ids(cv(9, 'Lincoln', 'CVN_72'), [{ kind: 'carrier', coalition: 'own', hull: 'CVN-72', radar: 'search' }]), ['carrier:9']);
});
