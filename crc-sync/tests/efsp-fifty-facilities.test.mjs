// Fifty facility files through createEfsp (DES-ROLES §7, H156): a Facility's place is its file's `displayOrder`, never
// its file name or the order the files were written in. The orders are a seeded permutation of 10..59 (clear of the
// shipped 1-4 and TESTFIELD's 5), the file names seeded hex, the writes in another seeded order.
// CRCSYNC_FIFTY_SEED replays one seed; the failure message names it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import {
  generatedFacilities, departureBays, writeFacility, walkToDeparted, handOffAndDrop,
  seededRandom, seededShuffle, seededHex,
} from './helpers/fixture-facilities.mjs';
import { crew, steppedWallClock } from './helpers/efsp-scenario.mjs';
import { giveFrequencies } from './helpers/frequency-answer.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const require = createRequire(import.meta.url);
const { createEfsp } = require('../src/efsp/index.js');
const { createFacilityConfig } = require('../src/efsp/facility-config.js');

const N = 50;
const SEED = process.env.CRCSYNC_FIFTY_SEED ? Number(process.env.CRCSYNC_FIFTY_SEED) : (Date.now() % 1e9);
const SHIPPED_ORDER = ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER']; // displayOrder 1-4 in config/

function fiftyWorld(seed) {
  const random = seededRandom(seed);
  const orders = seededShuffle(Array.from({ length: N }, (_, k) => 10 + k), random);
  const fields = generatedFacilities(N, { orders }).map((f, k) => ({
    ...f, bays: departureBays(`G${k + 1}`), departureHandoff: { [`G${k + 1}_LC`]: 'CTR' },
  }));
  const names = new Set();
  while (names.size < N) names.add(seededHex(random));
  const fileNames = [...names];
  const paths = withPaths('efsp-fifty-facilities-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES });
  fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
  const writeOrder = seededShuffle(fields.map((_, k) => k), random);
  for (const k of writeOrder) writeFacility(paths.file('facilities'), fields[k], { name: fileNames[k] });
  const wallClock = steppedWallClock();
  const efsp = createEfsp({ env: paths.env, facilityConfig: createFacilityConfig({ env: paths.env }), wallClock });
  giveFrequencies(efsp);
  return { efsp, fields, fileNames, wallClock };
}

test(`fifty facility files with seeded names and write order start up in displayOrder (seed ${SEED})`, () => {
  const { efsp, fields, fileNames } = fiftyWorld(SEED);
  const why = `seed ${SEED} (CRCSYNC_FIFTY_SEED=${SEED} replays it)`;
  const byOrder = [...fields].sort((a, b) => a.displayOrder - b.displayOrder).map(f => f.facility);
  const byName = fields.map((f, k) => [fileNames[k], f.facility]).sort(([a], [b]) => a.localeCompare(b)).map(([, id]) => id);
  assert.notDeepEqual(byName, byOrder, `${why}: the names sort differently from displayOrder, or the test proves nothing`);

  const topology = efsp.snapshotFor().facilityTopology;
  assert.deepEqual(topology.map(t => t.facilityId), [...SHIPPED_ORDER, ...byOrder, 'RANGES'], `${why}: displayOrder, RANGES last`);
  assert.equal(topology[topology.length - 1].displayOrder, null, 'RANGES has no file, so no displayOrder');
  const orders = topology.slice(0, -1).map(t => t.displayOrder);
  assert.deepEqual(orders, [...orders].sort((a, b) => a - b), `${why}: ascending`);
  assert.deepEqual(efsp.snapshotFor().facilities, topology.map(t => t.facilityId), 'the snapshot\'s facilities in the same order');

  for (const f of fields) {
    assert.ok(efsp.boardStoreFor(f.facility), `${why}: ${f.facility} has its Board`);
    const ps = efsp.positionStoreFor(f.facility);
    assert.ok(ps, `${why}: ${f.facility} has its Position store`);
    const entry = topology.find(t => t.facilityId === f.facility);
    assert.deepEqual(entry.positions.map(p => p.positionId), f.positions, `${why}: ${f.facility}'s Positions`);
    assert.deepEqual(entry.departureHandoff, { [`${f.positions[0].replace(/_OPS$/, '')}_LC`]: ['CTR'] }, `${why}: ${f.facility}'s departureHandoff`);
  }
});

test(`fifty Facilities: departures on the first, middle and last (by displayOrder) walk OPS → CD → GC → LC and hand to CTR (seed ${SEED})`, async () => {
  const { efsp, fields, wallClock } = fiftyWorld(SEED);
  const byOrder = [...fields].sort((a, b) => a.displayOrder - b.displayOrder);
  const picked = [byOrder[0], byOrder[Math.floor(N / 2)], byOrder[N - 1]];
  const staffed = { CTR: 'CENTER' };
  for (const f of picked) for (const id of f.positions) staffed[id] = f.facility;
  const w = { efsp, c: crew(efsp, staffed), wallClock };
  for (const f of picked) {
    const prefix = f.positions[0].replace(/_OPS$/, '');
    const s = await walkToDeparted(w, f.facility, prefix, f.facility);
    await handOffAndDrop(w, f.facility, `${prefix}_LC`, s);
  }
  assert.equal(efsp.boardStoreFor('CENTER').getAll().length, 3, `seed ${SEED}: three replicas at CENTER`);
});
