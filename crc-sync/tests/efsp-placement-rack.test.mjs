// A Rack must be its Bay's (DES-ROLES slice 6, S6): a CreateStrip, MoveStrip or TransferStrip naming a Rack the Bay
// does not have is refused VALIDATION_ERROR, so no Strip sits on a Rack no panel draws.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const paths = withPaths('efsp-placement-rack-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES });
fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
paths.apply();
const { createEfsp } = await import('../src/efsp/index.js');
const { freshEfsp, act, mustAct, DEPARTURE_FLIGHT_DATA } = await import('./helpers/efsp-scenario.mjs');

const ATC = { OPS: 'INCIRLIK', CD: 'INCIRLIK', GC: 'INCIRLIK', LC: 'INCIRLIK', AP: 'INCIRLIK' };
const create = (efsp, c, rackId) => act(efsp, c.OPS, 'OPS', null, { kind: 'CreateStrip', bayId: 'ops-proposed', rackId, stripType: 'DEPARTURE', flightData: { ...DEPARTURE_FLIGHT_DATA, callsign: `R${Math.floor(Math.random() * 1e6)}` } });

test('CreateStrip on a Rack the Bay does not have is refused; its own Rack is fine', () => {
  const { efsp, c } = freshEfsp(createEfsp, ATC);
  for (const rackId of ['nope', 'rwy-05', undefined]) {
    const ack = create(efsp, c, rackId);
    assert.equal(ack.ok, false, String(rackId));
    assert.equal(ack.reason, 'VALIDATION_ERROR');
    assert.match(ack.detail, /is not a Rack of ops-proposed/);
  }
  assert.equal(create(efsp, c, 'main').ok, true);
});

test('MoveStrip and TransferStrip to a Rack the Bay does not have are refused', () => {
  const { efsp, c } = freshEfsp(createEfsp, ATC);
  const s = mustAct(efsp, c.OPS, 'OPS', null, { kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE', flightData: { ...DEPARTURE_FLIGHT_DATA, callsign: 'RACK1' } });
  const moved = act(efsp, c.OPS, 'OPS', s, { kind: 'MoveStrip', bayId: 'ops-proposed', rackId: 'other' });
  assert.equal(moved.ok, false);
  assert.equal(moved.reason, 'VALIDATION_ERROR');
  assert.match(moved.detail, /other is not a Rack of ops-proposed/);
  const handed = act(efsp, c.OPS, 'OPS', s, { kind: 'TransferStrip', toPositionId: 'CD', bayId: 'cd-pending-clearance', rackId: 'rwy-05' });
  assert.equal(handed.ok, false);
  assert.equal(handed.reason, 'VALIDATION_ERROR');
  assert.match(handed.detail, /rwy-05 is not a Rack of cd-pending-clearance/);
  assert.equal(mustAct(efsp, c.OPS, 'OPS', s, { kind: 'MoveStrip', bayId: 'ops-proposed', rackId: 'main' }).rackId, 'main');
});
