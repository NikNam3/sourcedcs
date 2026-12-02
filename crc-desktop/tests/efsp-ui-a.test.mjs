// UI-A follow-up: the pure halves of the U1-U8 / S-L15 / S-L16 client fixes.

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import * as tpl from '../app/public/js/panels/efsp/strip-template.js';
import * as fields from '../app/public/js/panels/efsp/strip-fields.js';
import { tofiExitDueFor } from '../app/public/js/panels/efsp/efsp-nla.js';
import * as st from '../app/public/js/panels/efsp/efsp-state.js';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';
import { shippedTopology } from './helpers/topology-fixture.mjs';

// The field lists read a Position's role from the snapshot's topology (DES-ROLES §4.2).
setFacilityTopology(shippedTopology());

test('U4 / T7: TYPE (3) is edited as one field, opening on [count/]TYPE[/WAKE] without the suffix', () => {
  const flightData = { identity: { aircraftType: 'F16', wakeCategory: 'M', equipmentSuffix: 'G', flightSize: 2 } };
  assert.deepEqual(tpl.editRedirectFor('3', 'DEPARTURE', flightData), { blockId: '3', value: '2/F16/M' });
  assert.deepEqual(tpl.editRedirectFor('3', 'ARRIVAL', null), { blockId: '3', value: '' });
  assert.equal(tpl.editRedirectFor('3', 'MISSION', flightData), null, 'a mission line has no Block 3');
  assert.equal(tpl.editRedirectFor('5', 'DEPARTURE', flightData), null);
  assert.equal(tpl.isBlockEditable('3'), true, 'Block 3 is a write target (crc-sync parses it)');
});

test('U5, superseded at AP and CTR (DES-RELEASE-2 §8.2): RELEASE (14A) is off their departure faces, labelled RELEASE where shown', () => {
  const held = { stripType: 'DEPARTURE', release: { state: 'HOLD_FOR_RELEASE', source: 'ANSWER' } };
  for (const p of ['AP', 'CTR']) assert.equal(fields.compactBlocksFor('DEPARTURE', p, {}, held).includes('14A'), false, p);
  assert.ok(fields.compactBlocksFor('DEPARTURE', 'LC', {}, held).includes('14A'));
  assert.equal(tpl.blockLabelFor('14A', 'DEPARTURE'), 'RELEASE');
});

test('U3: the IFR field says what it is', () => {
  assert.equal(tpl.blockLabelFor('IFR', 'DEPARTURE'), 'KEEP IFR');
  assert.match(tpl.blockTitleFor('IFR', null), /TOFI/);
});

test('U8: TOFI Exit is due on the ATC Strip only while its TOFI is ACTIVE and the mission line is OFF_STATION or RTB', () => {
  const atc = (state) => ({ stripType: 'OVERFLIGHT', tofiCoordination: { state, direction: 'ENTRY', peerStripId: 'm1' } });
  const mission = (state) => ({ stripType: 'MISSION', state });
  for (const s of ['OFF_STATION', 'RTB']) assert.equal(tofiExitDueFor(atc('ACTIVE'), mission(s)), true, s);
  for (const s of ['TASKED', 'AIRBORNE', 'ON_STATION', 'DROPPED']) assert.equal(tofiExitDueFor(atc('ACTIVE'), mission(s)), false, s);
  assert.equal(tofiExitDueFor(atc('INITIATED'), mission('RTB')), false, 'an exit already proposed is not offered again');
  assert.equal(tofiExitDueFor(atc('ACTIVE'), null), false);
  assert.equal(tofiExitDueFor({ ...atc('ACTIVE'), stripType: 'MISSION' }, mission('RTB')), false, 'never on the mission side');
  assert.equal(tofiExitDueFor({ stripType: 'ARRIVAL', tofiCoordination: null }, mission('RTB')), false);
});

test('S-L16 W2: TAXI is on GC\'s face and TAKEOFF on LC\'s', () => {
  assert.ok(fields.compactBlocksFor('DEPARTURE', 'GC').includes('17'));
  assert.ok(fields.compactBlocksFor('DEPARTURE', 'LC').includes('18'));
});

test('S-L16 W3/W5: a typed TAXI behind a later P-time is flagged; an estimate says how to accept it', () => {
  const strip = { stripType: 'DEPARTURE' };
  const t = (h, m) => Date.UTC(2026, 3, 14, h, m);
  const typed = { filed: { proposedDepartureTimeUtc: t(14, 50) }, assigned: { taxiTimeUtc: t(14, 25) } };
  const behind = tpl.blockValueHintFor('17', typed, strip);
  assert.equal(behind.behindPlan, true);
  assert.match(behind.title, /1425Z was typed before the proposed departure moved to 1450Z/);
  const fresh = { filed: { proposedDepartureTimeUtc: t(14, 20) }, assigned: { taxiTimeUtc: t(14, 25) } };
  assert.equal(tpl.blockValueHintFor('17', fresh, strip).behindPlan, false, 'typed after the P-time is in order');
  const est = tpl.blockValueHintFor('17', { filed: { proposedDepartureTimeUtc: t(14, 50) }, assigned: {} }, strip);
  assert.equal(est.estimated, true);
  assert.match(est.title, /Type it again to accept it as the actual/);
  assert.equal(est.behindPlan, false, 'an estimate follows the P-time by construction');
});

test('S-L23 finding: TAC_C2 lists the live lines AIC and JTAC hold, and no one else gets the list', () => {
  st._resetEfspStateForTest();
  const mk = (stripId, over) => ({ stripId, flightDataId: stripId, stripType: 'MISSION', state: 'ON_STATION', ownerPositionId: 'AIC', bayId: 'aic-on-station', rackId: 'main', orderKey: stripId, updatedAt: 1, flags: {}, ...over });
  st.applyEfspSnapshot({ strips: [mk('a'), mk('b', { ownerPositionId: 'JTAC' }), mk('c', { ownerPositionId: 'TAC_C2' }), mk('d', { state: 'DROPPED' }), mk('e', { stripType: 'ARRIVAL' })], flightDataList: [], positions: [], bays: [], facilityTopology: shippedTopology() });
  assert.deepEqual(st.efspLinesWithOthers('TAC_C2').map(s => s.stripId).sort(), ['a', 'b']);
  assert.deepEqual(st.efspLinesWithOthers('CTR'), []);
  assert.equal(st.isWithOthersBayId(st.withOthersBayId('TAC_C2')), true);
  assert.equal(st.isWithOthersBayId('TAC_C2-search'), false);
});
