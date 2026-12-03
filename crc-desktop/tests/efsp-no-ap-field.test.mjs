// A field with no AP (DES-ROLES §4.6): LC's DEPARTED press hands the departure to its `departureHandoff` Position in
// another Facility (crc-sync's nla-handoff.js). The press is labelled from the server's `strip.nla.handoffTo`; LC holds no
// coordination grant, so the topology entry that names it puts no Coordinate… on its menu. Over the topology crc-sync's
// own wireTopology() builds from the shipped files plus the TESTFIELD fixture (crc-sync tests/helpers/fixture-facilities.mjs).
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { nlaButtonLabel } from '../app/public/js/panels/efsp/efsp-nla.js';
import { nlaPress } from '../app/public/js/panels/efsp/bay/nla-press.js';
import { coordinationTargetsFor, hasCoordinationTargets } from '../app/public/js/panels/efsp/bay/authority-mirror.js';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';
import { topologyWithFacilities } from './helpers/topology-fixture.mjs';
import { testfield, departureBays } from '../../crc-sync/tests/helpers/fixture-facilities.mjs';

const noApField = () => topologyWithFacilities([testfield({ bays: departureBays('TF'), departureHandoff: { TF_LC: 'CTR' } })]);
const departed = (nla) => ({ stripId: 'S1', ownerPositionId: 'TF_LC', stripType: 'DEPARTURE', state: 'DEPARTED', bayId: 'tf-lc-airborne', nla });

test('one cross-Facility target: the DEPARTED press reads "Hand Off to CTR" and sends at once', () => {
  const nla = { toState: 'HANDED_OFF', handoffTo: [{ facilityId: 'CENTER', positionId: 'CTR' }] };
  assert.equal(nlaButtonLabel(departed(nla)), 'Hand Off to CTR');
  assert.deepEqual(nlaPress(nla), { send: { kind: 'InvokeNla' } });
});

// N1: an inhibited status keeps the topology targets (crc-sync nla-handoff.js, nla-common.js), so the disabled press
// names the Position the Strip would go to, never the in-Facility "Hand Off to AP".
test('an inhibited press (a degraded track, or CTR not present) still reads "Hand Off to CTR"', () => {
  const to = [{ facilityId: 'CENTER', positionId: 'CTR' }];
  const degraded = { inhibited: 'track degradation (CST) forces verbal coordination — a note is required', reason: 'VALIDATION_ERROR', handoffTo: to };
  assert.equal(nlaButtonLabel(departed(degraded)), 'Hand Off to CTR');
  assert.equal(nlaButtonLabel(departed({ inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED', handoffTo: to })), 'Hand Off to CTR');
});

test('several targets: the press reads "Hand Off…" and opens the picker, sending nothing', () => {
  const nla = {
    toState: 'HANDED_OFF', transferChoices: ['CTR', 'CTR2'],
    handoffTo: [{ facilityId: 'CENTER', positionId: 'CTR' }, { facilityId: 'CENTER2', positionId: 'CTR2' }],
  };
  assert.equal(nlaButtonLabel(departed(nla)), 'Hand Off…');
  assert.deepEqual(nlaPress(nla), { pick: ['CTR', 'CTR2'] });
});

test('an airfield with an AP is unchanged: the in-Facility transfer reads "Hand Off to AP"', () => {
  assert.equal(nlaButtonLabel({ ...departed({ toState: 'HANDED_OFF', transferTo: 'AP' }), ownerPositionId: 'LC' }), 'Hand Off to AP');
});

test('TF_LC has a departureHandoff but no coordination grant: no Coordinate… and no target for any primitive', () => {
  setFacilityTopology(noApField());
  const handedOff = { ...departed(null), state: 'HANDED_OFF' };
  assert.equal(hasCoordinationTargets(handedOff), false, 'the server refuses LC every primitive (canMutate)');
  for (const k of ['HANDOFF', 'POINT_OUT', 'TRAFFIC', 'OPERATIONAL_REQUEST', 'AIT']) assert.deepEqual(coordinationTargetsFor(handedOff, k), [], k);
  assert.equal(hasCoordinationTargets({ ...handedOff, ownerPositionId: 'AP' }), true, 'AP keeps its Coordinate…');
});

// DES-ROLES §4.7 (slice 6 C3): the in-Facility DEPARTED press names the Position it resolves to; inhibited, the server's
// `transferTargets` (whom it would go to) names it; several, none, or no `nla` read "Hand Off…", never a guessed AP.
test('the in-Facility press names its receiver: transferTo, else one transferTarget, else "Hand Off…"', () => {
  const lc = (nla) => ({ ...departed(nla), ownerPositionId: 'LC' });
  assert.equal(nlaButtonLabel(lc({ toState: 'HANDED_OFF', transferTo: 'AP2' })), 'Hand Off to AP2');
  assert.equal(nlaButtonLabel(lc({ inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED', transferTargets: ['AP'] })), 'Hand Off to AP');
  assert.equal(nlaButtonLabel(lc({ inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED', transferTargets: ['GC_N', 'GC_S'] })), 'Hand Off…');
  assert.equal(nlaButtonLabel(lc({ inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED', transferTargets: [] })), 'Hand Off…');
  assert.equal(nlaButtonLabel(lc({ inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED' })), 'Hand Off…');
  assert.equal(nlaButtonLabel(lc({ toState: 'HANDED_OFF', transferTo: null, transferChoices: ['AP', 'AP2'] })), 'Hand Off…');
  assert.equal(nlaButtonLabel(lc(undefined)), 'Hand Off…');
});
