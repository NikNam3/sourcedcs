// FACSFAC, Nicosia's East and West Low, a Center north of them and the carrier: the real airspace reader over a fake SOT, the real
// Lookups over real position stores, and a ship that is where the test puts her. The outlines are boxes: the real ones are not in the
// repo (docs/adr/0222).
//   36..38 N  CTR (the fixture Center), surface up          33..36 N, 33..36 E  FACSFAC to FL305, LCCCE above
//   33..36 N, 30..33 E  LCCCWL from FL195, nobody's below
// facsfacKit({ files }) -> { directory, areas, t, put(ship, at|null), work(controller, ...positions), who(point), fly(view), routes(from, field) }
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { THEATER, fl } from './airspaces.mjs';
import { fakeAirspaceSot, settled } from './fake-airspace-sot.mjs';
import { carrierFile, SHIP } from './ship-kit.mjs';

const require = createRequire(import.meta.url);
const { createDirectory } = require('../../src/facility/directory.js');
const { createAirspace } = require('../../src/airspace/index.js');
const { createLookups } = require('../../src/flight-runtime/lookups.js');
const { createStaffing } = require('../../src/flight-runtime/staffing.js');
const { PositionStore } = require('../../src/positions/position-store.js');
const { emptyWorld } = require('../../src/flight/engine/world.js');
const { newFlight } = require('../../src/flight/record.js');

const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../fixtures', dir, `efsp-facility-${name}.json`), 'utf8'));
export const WITHIN = ['FACSFAC-E', 'FACSFAC-C'];

/**
 * The carrier's file with her area in FACSFAC's: everyone who may send a flight out of it owns it, STRIKE alone is given one, and
 * whoever is covered by MARSHAL is covered by PRIFLY behind him (a covering list is read by itself, it does not chain).
 */
export function carrierWithArea(file = carrierFile(), ship = SHIP, strike = 'CV_STRIKE') {
  file.ships[ship].area = { radiusNm: 50, owners: Object.keys(file.outbound), within: WITHIN };
  for (const by of Object.values(file.consolidation)) {
    const last = by.at(-1);
    if (last.startsWith('CV_MARSHAL')) by.push(last.replace('MARSHAL', 'PRIFLY'));
  }
  file.inbound = { [strike]: { controlAt: 'CHECK_IN' } };
  return file;
}
export const files = (...more) => [read('facility-s2', 'center'), read('facility-facsfac', 'nicosia'), read('facility-facsfac', 'facsfac'), ...more];

const box = (s, w, n, e) => ({ source: 'POLYGON', points: [[s, w], [n, w], [n, e], [s, e]] });
const area = (airspaceId, owner, airspaceClass, floor, ceiling, geometry) => ({ airspaceId, theater: THEATER, kind: 'JURISDICTION', name: airspaceId,
  controllingPositionId: owner, ownerPositionIds: owner ? [owner] : [], airspaceClass, vfrService: null, floor, ceiling, geometry, excludes: [],
  sourceText: null, origin: { from: 'HAND', id: null }, handSet: [] });
export const RECORDS = [
  area('CENTER-E', 'CTR', 'E', null, null, box(36, 30, 38, 36)),
  area('FACSFAC-E', 'FACSFAC', 'E', null, fl(195), box(33, 33, 36, 36)), area('FACSFAC-C', 'FACSFAC', 'C', fl(195), fl(305), box(33, 33, 36, 36)),
  area('LCCC-E-C', 'LCCCE', 'C', fl(305), fl(660), box(33, 33, 36, 36)), area('LCCC-WL-C', 'LCCCWL', 'C', fl(195), fl(660), box(33, 30, 36, 33)),
];

export async function facsfacKit({ files: given = files(carrierWithArea()), records = RECORDS, staffed: useStaffed = true } = {}) {
  const directory = createDirectory(given.map(config => ({ config })));
  const stores = new Map(directory.facilityIds().map((f) => {
    const positions = directory.positionsOf(f);
    return [f, new PositionStore(positions, { consolidation: Object.fromEntries(positions.map(p => [p, directory.consolidationOf(p)])) })];
  }));
  const staffing = createStaffing({ directory, positionStores: stores });
  const at = new Map();
  const warnings = [];
  let view = null;
  let lookupsFor = null;
  const airspace = createAirspace({ directory, theater: () => THEATER, wallClock: { now: () => 0 }, groundFt: () => null,
    ...(useStaffed ? { shipPosition: (ship) => lookupsFor.shipPosition(ship), staffed: staffing.staffed } : {}),
    log: { warn: (m, d) => warnings.push([m, d]), error: (m, d) => warnings.push([m, d]) } });
  lookupsFor = createLookups({ directory, positionStores: stores, trackStore: { get: () => view }, trackView: { viewOf: () => view }, pointIndex: () => null,
    airspaces: airspace.areas, planTargetOf: () => null, filedPlanOf: () => null, shipPositionOf: (ship) => at.get(ship) ?? null });
  airspace.start(fakeAirspaceSot({ areas: records }));
  await settled();
  const world = emptyWorld();
  world.flights.f1 = { ...newFlight({ id: 'f1', callsign: 'UNION11', rules: 'IFR', beacon: null, init: { surface: { airborne: true }, control: { holder: 'CTR' } } }), bindings: { track: '1' } };
  return {
    directory, areas: airspace.areas, lookupsFor, warnings, stop: airspace.stop,
    put: (ship, where) => at.set(ship, where && { headingDeg: 0, kt: 12, ...where }),
    /** One controller at every Position named, and at no other. */
    work: (controller, ...positions) => stores.forEach((s, f) => s.setSignedOnPositions(controller, controller, positions.filter(p => directory.facilityOf(p) === f))),
    who: (lat, lon, altFt = 5000) => airspace.areas.jurisdictionAt({ lat, lon, altFt })?.positionIds ?? null,
    fly: (lat, lon, courseDeg, altFt = 15000) => { view = { id: '1', lat, lon, altFt, courseDeg, verticalFpm: 0, groundSpeedKt: 300 }; },
    routes: (from) => lookupsFor(world).routes(from, 'f1', null).filter(r => !directory.transfersFrom(from).some(t => t.to === r.to)),
    lookups: () => lookupsFor(world),
  };
}
