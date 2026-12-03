/* WP4A (docs/adr/0015) — server/client drift guard for the coordination-
   primitive op-kind list, same template efsp-nla-client.test.mjs already
   uses for STATE_OWNERS_BY_STRIP_TYPE: import both sides, assert.deepEqual
   directly. A silent drift here would be misleading (a Coordinate button
   that offers a primitive the server doesn't grant, or omits one it does),
   not merely cosmetic. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as serverConfig from "./helpers/server-config.mjs";

import { COORDINATION_OP_KINDS, COORDINATION_ELIGIBLE_STATES, HANDOFF_DIRECTION, TOFI_OP_KINDS, TOFI_ELIGIBLE_STATES } from '../app/public/js/panels/efsp/efsp-nla.js';
const require = createRequire(import.meta.url);

const server = serverConfig.permission;
// The server's answers per shipped Position (its tables are keyed by role, DES-ROLES §4.2).
const SERVER_OPS = serverConfig.opsByPosition();
const serverCoordination = require('../../crc-sync/src/efsp/coordination.js');

test('the client mirror of the 5 coordination primitives stays in lockstep with permission.js\'s COORDINATION_OP_KINDS', () => {
  assert.deepEqual(COORDINATION_OP_KINDS, server.COORDINATION_OP_KINDS);
});

test('it is exactly the 5 primitives guide §4.6 names, nothing else', () => {
  assert.deepEqual([...COORDINATION_OP_KINDS].sort(), ['AIT', 'HANDOFF', 'OPERATIONAL_REQUEST', 'POINT_OUT', 'TRAFFIC'].sort());
});

test('none of the 5 collide with an ordinary op kind (OP_KINDS minus the coordination ones)', () => {
  const nonCoordination = server.OP_KINDS.filter(k => !server.COORDINATION_OP_KINDS.includes(k));
  for (const primitive of COORDINATION_OP_KINDS) {
    assert.equal(nonCoordination.includes(primitive), false, primitive);
  }
});

// WP4A gap-closure (docs/adr/0022) — the client's proactive Coordinate-
// button gate must stay in lockstep with the server's authoritative
// eligibility check (`_applyCoordinationPropose` in crc-sync's `board/coordination.js`), or the
// button will either offer something the server rejects, or hide something
// it would actually allow.
test('the client mirror of COORDINATION_ELIGIBLE_STATES stays in lockstep with coordination.js\'s server copy', () => {
  assert.deepEqual(COORDINATION_ELIGIBLE_STATES, serverCoordination.COORDINATION_ELIGIBLE_STATES);
});

// WP4A second slice — TOFI (guide §4.6.3), a 6th op kind but NOT a 6th
// coordination primitive (see coordination.js's own module comment for why
// it needs a structurally separate table). Same drift-guard template.

test('the client mirror of TOFI_OP_KINDS stays in lockstep with permission.js\'s server copy', () => {
  assert.deepEqual(TOFI_OP_KINDS, server.TOFI_OP_KINDS);
});

test('TOFI never collides with any of the 5 coordination primitives, or any ordinary op kind', () => {
  const nonTofi = server.OP_KINDS.filter(k => !server.TOFI_OP_KINDS.includes(k));
  for (const kind of TOFI_OP_KINDS) {
    assert.equal(COORDINATION_OP_KINDS.includes(kind), false, kind);
    assert.equal(nonTofi.includes(kind), false, kind);
  }
});

// WP4A second slice gap-closure — TOFI gained a (role, state) eligibility
// gate of its own; same drift-guard template as COORDINATION_ELIGIBLE_STATES
// above, since a client mirror that drifts either offers a TOFI button the
// server will reject or hides one it would allow.
test('the client mirror of TOFI_ELIGIBLE_STATES stays in lockstep with coordination.js\'s server copy', () => {
  assert.deepEqual(TOFI_ELIGIBLE_STATES, serverCoordination.TOFI_ELIGIBLE_STATES);
});

test('TOFI eligibility covers every airborne ATC-side strip type, and never MISSION — the strip type it creates', () => {
  assert.deepEqual(Object.keys(TOFI_ELIGIBLE_STATES).sort(), ['ARRIVAL', 'DEPARTURE', 'OVERFLIGHT']);
  assert.equal(TOFI_ELIGIBLE_STATES.MISSION, undefined);
});

/**
 * bay-view.js's own module values, read by running it — the same move
 * docs/adr/0055 made for the compact-Block list (efsp-ui-reachability.test.mjs's
 * clientSandbox). Top-level `const`s are lexical bindings, not properties of
 * the vm context, so they are read by evaluating the name in that context; and
 * the arrays come from the sandbox's realm, so they are copied before a
 * deepStrictEqual that compares prototypes.
 */
import * as mirror from '../app/public/js/panels/efsp/bay/authority-mirror.js'; // the coordination and TOFI targets come from the topology, so they are imported, not read as literals
import { shippedTopology } from './helpers/topology-fixture.mjs';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';

// The Facility directory is the snapshot's (DES-ROLES §4.7): the shipped one.
setFacilityTopology(shippedTopology());

// The RANGE slice — bay-view.js decides whether to offer the "Airspace…"
// button from a hard-coded list of Positions, mirroring permission.js's
// grant. Same drift risk as every other mirror here: a list that falls out
// of step either offers a button the server refuses or hides one it allows.
test('the roles the client offers airspace entry to are exactly the ones the server grants it to', () => {
  const granted = serverConfig.shippedRolesWhere(id => !!SERVER_OPS[id] && server.AIRSPACE_ENTRY_OP_KINDS.every(k => SERVER_OPS[id].has(k)));
  assert.deepEqual([...mirror.AIRSPACE_ENTRY_ROLES].sort(), granted);
});

// Convert to Arrival needs both the op and the right to create an ARRIVAL
// Strip. The client used to gate on "you hold any Position" alone, so LC saw
// the button on an AP-owned departure and the server refused every press.
test('the roles the client offers Convert to Arrival to are exactly the ones the server lets do it', () => {
  const granted = serverConfig.shippedRolesWhere(id => !!SERVER_OPS[id] && SERVER_OPS[id].has('ConvertToArrival') && server.canCreateStripType(id, 'ARRIVAL'));
  assert.deepEqual([...mirror.CONVERT_TO_ARRIVAL_ROLES].sort(), granted);
});

// D12, client side (guide §4.1 rule 1, §13 "audited in the UI"). tofi.js's
// D12 audit note and docs/adr/0025 both say this guard lives here. Having a
// coordination target in the topology is what makes the Coordinate menu render
// for a Position at all (hasCoordinationTargets).
test('D12: no MRU or non-ATC Position has a coordination target in the shipped topology', () => {
  const facilityConfig = serverConfig.facilityConfig;
  const coordinating = serverConfig.shippedPositionIds().filter(id => mirror.hasCoordinationTargets({ ownerPositionId: id }));
  assert.deepEqual(coordinating.sort(), ['AP', 'CTR']);
  for (const id of coordinating) {
    assert.ok(!['MRU', 'MRU_POSITION', 'NON_ATC'].includes(facilityConfig.getPositionClass(id)), id);
    for (const k of server.COORDINATION_OP_KINDS) assert.ok(SERVER_OPS[id].has(k), `${id} ${k}`);
  }
});

// The TOFI menu's counterparts (the topology's tofiPartners) are permission.js's. A drift offers
// a TOFI proposal the server refuses as "not a valid TOFI counterpart", or
// hides one it would accept.
test('the client TOFI targets of every shipped Position equal permission.js\'s', () => {
  const client = Object.fromEntries(serverConfig.shippedPositionIds().map(p => [p, mirror.tofiTargetsFor({ ownerPositionId: p })]).filter(([, c]) => c.length));
  assert.deepEqual(JSON.parse(JSON.stringify(client)), JSON.parse(JSON.stringify(serverConfig.tofiCounterpartsByPosition())));
});

// docs/adr/0101: a coordination target answers only the primitives its grant holds (the server refuses the rest), so the
// client offers a Position only those. Every Position the shipped topology makes a target is held to the server's grant.
test('the primitives each coordination target takes (PRIMITIVES_TAKEN) are the ones the server grants it', () => {
  const ids = serverConfig.shippedPositionIds();
  const targets = new Set(ids.flatMap(id => Object.keys(HANDOFF_DIRECTION)
    .flatMap(stripType => mirror.coordinationTargetsFor({ ownerPositionId: id, stripType }, 'HANDOFF')).map(t => t.positionId)));
  assert.ok(targets.has('CV_MARSHAL'));
  for (const t of targets) {
    const client = COORDINATION_OP_KINDS.filter(k => mirror.takesPrimitive(t, k));
    const granted = server.COORDINATION_OP_KINDS.filter(k => server.canMutateAction(t, k, 'ACCEPT'));
    assert.deepEqual(client, granted, t);
  }
});

// The human's ruling (2026-12-03): at a field without approach control the Center hands its arrival to the tower, so LC
// is a HANDOFF target wherever a file names CTR in its arrivalFrom (none shipped). It takes the HANDOFF and nothing else.
test('the tower (LC) takes a HANDOFF and no other primitive, as the server grants it', () => {
  const client = COORDINATION_OP_KINDS.filter(k => mirror.takesPrimitive('LC', k));
  const granted = server.COORDINATION_OP_KINDS.filter(k => server.canMutateAction('LC', k, 'ACCEPT'));
  assert.deepEqual(client, ['HANDOFF']);
  assert.deepEqual(client, granted);
});

// Final review (slice 4): a Position may propose a primitive only if the server grants it (canMutate, then the PROPOSE
// action, docs/adr/0101). The topology alone is not enough: a field with no AP names its LC in departureHandoff for the
// NLA's own handoff, and LC's HANDOFF is a receiver's (no PROPOSE, civil-atc.js COORDINATION_ACTIONS). PRIMITIVES_PROPOSED is keyed by role; every shipped Position's
// answer equals the server's.
test('the primitives each Position may propose (PRIMITIVES_PROPOSED, by role) are the ones the server grants it', () => {
  for (const id of serverConfig.shippedPositionIds()) {
    const client = COORDINATION_OP_KINDS.filter(k => mirror.proposesPrimitive(id, k));
    const granted = server.COORDINATION_OP_KINDS.filter(k => server.canMutate(id, k) && server.canMutateAction(id, k, 'PROPOSE'));
    assert.deepEqual(client, granted, id);
  }
  assert.deepEqual(COORDINATION_OP_KINDS.filter(k => mirror.proposesPrimitive('LC', k)), [], 'LC proposes nothing');
});

// DES-ROLES §4.2a: the direction a HANDOFF of each strip type follows. The parity with the server's families'
// `handoffDirection` is facility-topology-parity.test.mjs's.
test('HANDOFF_DIRECTION: DEPARTURE, ARRIVAL and OVERFLIGHT, every other strip type none', () => {
  assert.deepEqual({ ...HANDOFF_DIRECTION }, { DEPARTURE: 'DEPARTURE', ARRIVAL: 'ARRIVAL', OVERFLIGHT: 'BOTH' });
  for (const t of ['VFR', 'MISSION', 'CV_LAUNCH', 'CV_RECOVERY', 'FINAL']) assert.equal(HANDOFF_DIRECTION[t], undefined, t);
});

test('a range Position works no Strips — the class refusal is a rule, not an absent table entry', () => {
  assert.ok(server.NO_STRIP_OP_CLASSES.has('USING_AGENCY'));
});
