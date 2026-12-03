/* The client's role vocabulary (efsp/roles.js) is crc-sync's (authority/roles.js), and the topology fixture the client
   tests use (helpers/topology-fixture.mjs, built by crc-sync's own wireTopology()) carries what
   crc-sync/config/efsp-facility-*.json say: Facilities, display order, Positions, roles, consolidation and receivers.
   Every client table that names a Facility looks it up in the directory. */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as topo from '../app/public/js/panels/efsp/facility-topology.js';
import * as roles from '../app/public/js/panels/efsp/roles.js';
import { coordinationTargetsFor, tofiTargetsFor } from '../app/public/js/panels/efsp/bay/authority-mirror.js';
import { HANDOFF_DIRECTION } from '../app/public/js/panels/efsp/efsp-nla.js';
import { facilityConfigWith, shippedFacilityConfig, shippedTopology } from './helpers/topology-fixture.mjs';
import { groundFacility } from '../../crc-sync/tests/helpers/fixture-facilities.mjs';
import { readClient } from './helpers/mirror-source.mjs';

const require = createRequire(import.meta.url);
const serverRoles = require('../../crc-sync/src/efsp/authority/roles.js');
const authority = require('../../crc-sync/src/efsp/authority');
const CONFIG = path.join(import.meta.dirname, '../../crc-sync/config');
const shipped = fs.readdirSync(CONFIG).filter(f => /^efsp-facility-.*\.json$/.test(f))
  .map(f => JSON.parse(fs.readFileSync(path.join(CONFIG, f), 'utf8')))
  .sort((a, b) => a.displayOrder - b.displayOrder);

test('roles.js is crc-sync\'s role vocabulary', () => {
  assert.deepEqual({ ...roles.ROLES }, { ...serverRoles.ROLES });
  for (const r of serverRoles.ROLE_NAMES) assert.equal(roles.isRole(r), true, r);
  assert.equal(roles.isRole('NOPE'), false);
  assert.equal(roles.isRole(undefined), false);
});

test('the fixture is the shipped Facility configs, in display order, RANGES last', () => {
  const fixture = shippedTopology();
  assert.deepEqual(fixture.map(e => e.facilityId), [...shipped.map(c => c.facility), 'RANGES']);
  for (const c of shipped) {
    const e = fixture.find(x => x.facilityId === c.facility);
    assert.equal(e.displayOrder, c.displayOrder, c.facility);
    assert.deepEqual(e.positions.map(({ positionId, role }) => ({ positionId, role })),
      c.positions.map(p => ({ positionId: p, role: c.positionRoles[p] })), c.facility);
    for (const p of e.positions) assert.ok(Array.isArray(p.receives), `${p.positionId} receives`);
    assert.deepEqual(e.consolidation, c.consolidation || {}, c.facility);
    assert.deepEqual(e.receivers, c.receivers || {}, c.facility);
  }
  const ranges = fixture.at(-1);
  assert.equal(ranges.displayOrder, null);
  assert.deepEqual(ranges.positions, []);
  for (const e of fixture) for (const p of e.positions) assert.equal(roles.isRole(p.role), true, p.positionId);
});

test('HANDOFF_DIRECTION is the server strip types\' handoffDirection, for every strip type', () => {
  for (const stripType of authority.stripTypeNames()) {
    assert.equal(HANDOFF_DIRECTION[stripType] ?? null, authority.handoffDirectionOf(stripType), stripType);
  }
  for (const stripType of Object.keys(HANDOFF_DIRECTION)) assert.ok(authority.stripTypeNames().includes(stripType), stripType);
});

test('handoffTargetsFor and tofiPartnersOf answer as the server topology, for every shipped Position and direction', () => {
  const server = shippedFacilityConfig().topology;
  topo.setFacilityTopology(shippedTopology());
  const ids = shippedTopology().flatMap(e => e.positions.map(p => p.positionId));
  assert.ok(ids.length >= 15);
  let nonEmpty = 0;
  for (const id of ids) {
    for (const direction of authority.HANDOFF_DIRECTIONS) {
      const want = server.handoffTargetsFor(id, direction);
      nonEmpty += want.length;
      assert.deepEqual(topo.handoffTargetsFor(id, direction), want, `${id} ${direction}`);
    }
    assert.deepEqual(topo.tofiPartnersOf(id), server.tofiPartnersOf(id), `${id} TOFI`);
  }
  assert.ok(nonEmpty > 0);
  topo.setFacilityTopology(null);
});

test('every coordination, carrier and TOFI target names the Facility its Position really belongs to', () => {
  topo.setFacilityTopology(shippedTopology());
  const home = Object.fromEntries(shipped.flatMap(c => c.positions.map(p => [p, c.facility])));
  const owners = Object.keys(home).map(ownerPositionId => ({ ownerPositionId, stripType: 'OVERFLIGHT' }));
  const all = owners.flatMap(s => [...coordinationTargetsFor(s, 'HANDOFF'), ...tofiTargetsFor(s)]);
  assert.ok(all.length >= 5);
  for (const t of all) assert.equal(t.facilityId, home[t.positionId], `${t.positionId}`);
  topo.setFacilityTopology([]);
});

test('no client module outside the topology hard-codes a Facility id for a default or a fallback', () => {
  const strip = (f) => readClient(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const f of ['panels/radar-panel.js', 'panels/metrics-panel.js', 'panels/efsp/efsp-ws.js', 'panels/efsp/ato-import.js']) {
    assert.doesNotMatch(strip(f), /'(INCIRLIK|TACTICAL|CENTER)'/, f);
  }
  // The directory and the acting-as list name no Facility at all: every one comes from the snapshot.
  for (const f of ['panels/efsp/facility-topology.js', 'panels/efsp/acting-as-model.js', 'panels/efsp/signed-on-state.js']) {
    assert.doesNotMatch(strip(f), /'(INCIRLIK|TACTICAL|CENTER|CARRIER|RANGES)'/, f);
  }
});

// Final review (slice 4): the ARRIVAL targets of one Facility are listed in its `positions` order on both sides, never in
// the order of the file's `arrivalFrom` keys (the server walks `positions`, topology.js _arrivalTargets).
test('arrivalFrom keys out of order: both sides list a Facility\'s arrival targets in its positions order', () => {
  const twoAp = {
    ...groundFacility('XX', 'TWOAP', 7), positions: ['XA_AP', 'XB_AP'],
    positionClasses: { XA_AP: 'MILITARY_ATC', XB_AP: 'MILITARY_ATC' }, positionRoles: { XA_AP: 'AP', XB_AP: 'AP' }, positionLetters: { XA_AP: 'A', XB_AP: 'A' },
    positionRadars: { XA_AP: [], XB_AP: [] },
    bays: Object.fromEntries(['XA_AP', 'XB_AP'].map(id => [id, [{ bayId: `${id.toLowerCase()}-inbound`, rackIds: ['main'], impliesState: 'INBOUND' }, { bayId: `${id.toLowerCase()}-coordination`, rackIds: ['main'], view: 'coordination' }]])),
    arrivalFrom: { XB_AP: ['CTR'], XA_AP: ['CTR'] },
  };
  const config = facilityConfigWith([twoAp]);
  const wire = config.topology.wireTopology();
  assert.deepEqual(Object.keys(wire.find(e => e.facilityId === 'TWOAP').arrivalFrom), ['XB_AP', 'XA_AP'], 'the wire keeps the file\'s key order');
  topo.setFacilityTopology(wire);
  const ids = (targets) => targets.filter(t => t.facilityId === 'TWOAP').map(t => t.positionId);
  assert.deepEqual(ids(topo.handoffTargetsFor('CTR', 'ARRIVAL')), ['XA_AP', 'XB_AP'], 'the client walks positions');
  assert.deepEqual(topo.handoffTargetsFor('CTR', 'ARRIVAL'), config.topology.handoffTargetsFor('CTR', 'ARRIVAL'), 'as the server does');
});
