// Who releases a departure, and whether one controller holds both ends (docs/adr/0174, DES-RELEASE-2 §3.1, §3.3 rule 1).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { hold } from './helpers/efsp-scenario.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const paths = withPaths('efsp-release-position-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES });
fs.mkdirSync(paths.file('facilities'), { recursive: true });
fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));

const LETTERS = { OPS: 'O', CD: 'D', GC: 'G', LC: 'T', AP: 'A', PAR: 'P', CTR: 'C', TAC_C2: 'M', AIC: 'M', GCI: 'M', JTAC: 'M', CV_MARSHAL: 'V', CV_PRIFLY: 'P', CV_APP: 'A', CV_DEP: 'D' };
const base = (facility, displayOrder, roles, bays) => {
  const ids = Object.keys(roles);
  return {
    facility, displayOrder, positions: ids, positionClasses: Object.fromEntries(ids.map(id => [id, 'MILITARY_ATC'])),
    positionRoles: roles, positionLetters: Object.fromEntries(ids.map(id => [id, LETTERS[roles[id]] || 'X'])), consolidation: {}, handBack: {}, positionRadars: Object.fromEntries(ids.map(id => [id, []])),
    hiddenBlocks: {}, bays, dataOnly: false, aitAuthorized: false,
  };
};
// A tower with no departure Position of its own: its departures go to one of two Centers (`departureHandoff`).
const TOWERX = { ...base('TOWERX', 7, { TX_LC: 'LC' }, { TX_LC: [{ bayId: 'tx-lc-queue', rackIds: ['main'], impliesState: 'RUNWAY_QUEUE' }] }),
  departureHandoff: { TX_LC: ['CTR', 'C2_CTR'] } };
const CENTER2 = base('CENTER2', 8, { C2_CTR: 'CTR' }, { C2_CTR: [
  { bayId: 'c2-enroute', rackIds: ['main'], impliesState: 'INBOUND' }, { bayId: 'c2-departures', rackIds: ['main'], impliesState: 'HANDED_OFF' },
  { bayId: 'c2-coordination', rackIds: ['main'], view: 'coordination' }] });
for (const config of [TOWERX, CENTER2]) fs.writeFileSync(path.join(paths.file('facilities'), `efsp-facility-${config.facility.toLowerCase()}.json`), JSON.stringify(config));
paths.apply();

const { createEfsp } = await import('../src/efsp/index.js');
const efsp = createEfsp();
const rp = efsp.releasePositions;
const at = (facilityId, positionId) => ({ facilityId, positionId });
const lcStrip = (owner = 'LC') => ({ stripType: 'DEPARTURE', state: 'RUNWAY_QUEUE', ownerPositionId: owner });
const session = (id) => ({ controllerId: id, who: id });
const clear = () => { for (const f of efsp.facilityConfig.getFacilityIds()) for (const id of ['a', 'b', 'c']) hold(efsp, session(id), f, []); };

test('Incirlik: AP releases LC\'s departures; the field is LTAG with its runway ends', () => {
  assert.deepEqual(rp.releasePositionsOfStrip('INCIRLIK', lcStrip()), [at('INCIRLIK', 'AP')]);
  assert.deepEqual(rp.releasePositionsOfAirfield('INCIRLIK'), [at('INCIRLIK', 'AP')]);
  assert.deepEqual(rp.airfieldOf('INCIRLIK'), { airportIcao: 'LTAG', runwayEnds: ['05', '23'] });
  assert.deepEqual(rp.towerPositionsOf('INCIRLIK'), [at('INCIRLIK', 'LC')]);
  assert.equal(rp.airfieldOf('CENTER'), null, 'no tower, no field');
});

test('a tower whose departureHandoff names two Centers: both release, in the topology\'s order', () => {
  assert.deepEqual(rp.releasePositionsOfStrip('TOWERX', lcStrip('TX_LC')), [at('CENTER', 'CTR'), at('CENTER2', 'C2_CTR')]);
  assert.equal(rp.isReleasePositionOf(rp.releasePositionsOfStrip('TOWERX', lcStrip('TX_LC')), 'CENTER2', 'C2_CTR'), true);
  assert.equal(rp.isReleasePositionOf([at('CENTER', 'CTR')], 'INCIRLIK', 'CTR'), false, 'a Position is named with its Facility');
});

test('a Strip not yet at LC is released by the release Positions of every tower Position of its Facility', () => {
  assert.deepEqual(rp.releasePositionsOfStrip('INCIRLIK', { stripType: 'DEPARTURE', state: 'CLEARED', ownerPositionId: 'CD' }), [at('INCIRLIK', 'AP')]);
});

test('self-held: one controller Primary at LC and AP', () => {
  clear();
  hold(efsp, session('a'), 'INCIRLIK', ['LC', 'AP']);
  assert.equal(rp.selfHeld('INCIRLIK', lcStrip()), true);
  assert.equal(rp.controllerAt(at('INCIRLIK', 'LC')), 'a');
});

test('self-held: LC unstaffed, its hat with the controller at AP (consolidation)', () => {
  clear();
  hold(efsp, session('a'), 'INCIRLIK', ['AP']);
  assert.equal(rp.controllerAt(at('INCIRLIK', 'LC')), 'a');
  assert.equal(rp.selfHeld('INCIRLIK', lcStrip()), true);
  assert.equal(rp.isPresent(at('INCIRLIK', 'LC')), true);
});

test('not self-held: LC and AP held by two controllers, or nobody at all', () => {
  clear();
  assert.equal(rp.selfHeld('INCIRLIK', lcStrip()), false, 'nobody');
  assert.equal(rp.isPresent(at('INCIRLIK', 'AP')), false);
  hold(efsp, session('a'), 'INCIRLIK', ['LC']);
  hold(efsp, session('b'), 'INCIRLIK', ['AP']);
  assert.equal(rp.selfHeld('INCIRLIK', lcStrip()), false);
});

test('self-held across Facilities: one controller at the tower and at one of its two Centers', () => {
  clear();
  hold(efsp, session('c'), 'TOWERX', ['TX_LC']);
  assert.equal(rp.selfHeld('TOWERX', lcStrip('TX_LC')), false);
  hold(efsp, session('c'), 'CENTER2', ['C2_CTR']);
  assert.equal(rp.selfHeld('TOWERX', lcStrip('TX_LC')), true);
});
