// Coordination and TOFI targets come from the snapshot's topology (DES-ROLES §4.2a): a HANDOFF goes where the strip
// type's direction says, the other primitives to the 'BOTH' targets, TOFI to the owner's partners. Several targets are
// a choice: the picker preselects nothing and the send stays disabled until one is picked. Pure: no DOM.
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinationTargetsFor, hasCoordinationTargets, tofiTargetsFor } from '../app/public/js/panels/efsp/bay/authority-mirror.js';
import { targetPickerModel } from '../app/public/js/panels/efsp/bay/target-picker.js';
import { allFacilityIds, setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';
import { shippedTopology } from './helpers/topology-fixture.mjs';

const ids = (targets) => targets.map(t => `${t.facilityId}/${t.positionId}`);
const strip = (ownerPositionId, stripType, state) => ({ stripId: 'S1', ownerPositionId, stripType, state, bayId: 'b' });

test('shipped: AP hands a DEPARTURE to CTR', () => {
  setFacilityTopology(shippedTopology());
  assert.deepEqual(ids(coordinationTargetsFor(strip('AP', 'DEPARTURE', 'HANDED_OFF'), 'HANDOFF')), ['CENTER/CTR']);
});

test('shipped: CTR hands an INBOUND ARRIVAL to AP or the carrier\'s Marshal, a choice', () => {
  setFacilityTopology(shippedTopology());
  const targets = coordinationTargetsFor(strip('CTR', 'ARRIVAL', 'INBOUND'), 'HANDOFF');
  assert.deepEqual(ids(targets), ['INCIRLIK/AP', 'CARRIER/CV_MARSHAL']);
  const model = targetPickerModel(targets);
  assert.equal(model.selected, null, 'nothing preselected');
  assert.equal(model.sendEnabled, false);
  assert.equal(model.showPicker, true);
  const picked = targetPickerModel(targets, { facilityId: 'CARRIER' }, allFacilityIds());
  assert.deepEqual(picked.selected, { facilityId: 'CARRIER', positionId: 'CV_MARSHAL' });
  assert.equal(picked.sendEnabled, true);
  assert.equal(targetPickerModel(targets, { facilityId: 'TACTICAL' }, allFacilityIds()).selected, null, 'a choice not in the list is no choice');
});

// FAA 7110.65 ¶5-4-5: the handoff goes to whose airspace the aircraft enters next, either way (CENTER's arrivalFrom).
test('shipped: AP hands an ARRIVAL back to CTR or to the Marshal, a choice, CENTER before CARRIER', () => {
  setFacilityTopology(shippedTopology());
  const targets = coordinationTargetsFor(strip('AP', 'ARRIVAL', 'INBOUND'), 'HANDOFF');
  assert.deepEqual(ids(targets), ['CENTER/CTR', 'CARRIER/CV_MARSHAL']);
  const model = targetPickerModel(targets, {}, allFacilityIds());
  assert.equal(model.showPicker, true);
  assert.equal(model.showFacility, true, 'the Facility select');
  assert.deepEqual(model.facilities, ['CENTER', 'CARRIER']);
  assert.equal(model.selected, null, 'nothing preselected');
  assert.equal(model.sendEnabled, false);
  const center = targetPickerModel(targets, { facilityId: 'CENTER' }, allFacilityIds());
  assert.deepEqual(center.selected, { facilityId: 'CENTER', positionId: 'CTR' });
  assert.equal(center.receiverText, 'CTR');
  assert.equal(center.sendEnabled, true);
});

test('an OVERFLIGHT HANDOFF and the other primitives take the BOTH targets, departure first; the Marshal takes only a HANDOFF', () => {
  setFacilityTopology(shippedTopology());
  // The Marshal is an arrivalFrom target of AP but receives no OVERFLIGHT (its `receives`, receipt-bay.js).
  assert.deepEqual(ids(coordinationTargetsFor(strip('AP', 'OVERFLIGHT', 'IN_SECTOR'), 'HANDOFF')), ['CENTER/CTR']);
  assert.deepEqual(ids(coordinationTargetsFor(strip('AP', 'DEPARTURE', 'HANDED_OFF'), 'POINT_OUT')), ['CENTER/CTR']);
  assert.deepEqual(ids(coordinationTargetsFor(strip('CTR', 'ARRIVAL', 'INBOUND'), 'TRAFFIC')), ['INCIRLIK/AP']);
});

test('a HANDOFF target is offered only for a strip type its `receives` names: CTR\'s OVERFLIGHT goes to AP, not the Marshal', () => {
  setFacilityTopology(shippedTopology());
  assert.deepEqual(ids(coordinationTargetsFor(strip('CTR', 'OVERFLIGHT', 'IN_SECTOR'), 'HANDOFF')), ['INCIRLIK/AP']);
  assert.deepEqual(ids(coordinationTargetsFor(strip('CTR', 'ARRIVAL', 'INBOUND'), 'HANDOFF')), ['INCIRLIK/AP', 'CARRIER/CV_MARSHAL']);
  assert.deepEqual(ids(coordinationTargetsFor(strip('CTR', 'OVERFLIGHT', 'IN_SECTOR'), 'POINT_OUT')), ['INCIRLIK/AP'], 'the other primitives are not about receipt');
});

test('an entry with no `receives` is a wire error: that Position is offered no HANDOFF, with no fallback', () => {
  const topology = shippedTopology();
  for (const p of topology.find(e => e.facilityId === 'INCIRLIK').positions) delete p.receives;
  setFacilityTopology(topology);
  assert.deepEqual(ids(coordinationTargetsFor(strip('CTR', 'ARRIVAL', 'INBOUND'), 'HANDOFF')), ['CARRIER/CV_MARSHAL']);
  assert.deepEqual(ids(coordinationTargetsFor(strip('CTR', 'ARRIVAL', 'INBOUND'), 'TRAFFIC')), ['INCIRLIK/AP']);
});

test('a strip type with no handoff direction is no HANDOFF; a Position outside the topology coordinates nothing', () => {
  setFacilityTopology(shippedTopology());
  assert.deepEqual(coordinationTargetsFor(strip('AP', 'VFR', 'TRACKED'), 'HANDOFF'), []);
  assert.deepEqual(coordinationTargetsFor(strip('LC', 'ARRIVAL', 'INBOUND'), 'HANDOFF'), []);
  assert.equal(hasCoordinationTargets(strip('LC', 'ARRIVAL', 'INBOUND')), false);
  assert.equal(hasCoordinationTargets(strip('TAC_C2', 'MISSION', 'TASKED')), false, 'D12: an MRU has no coordination');
  assert.equal(hasCoordinationTargets(strip('CTR', 'ARRIVAL', 'INBOUND')), true);
  setFacilityTopology(null);
  assert.deepEqual(coordinationTargetsFor(strip('CTR', 'ARRIVAL', 'INBOUND'), 'HANDOFF'), [], 'no snapshot yet: no target');
});

test('Review Focus 2: two airfields\' APs both naming CTR are both offered, in display order, nothing preselected', () => {
  const topology = shippedTopology();
  topology.push({
    facilityId: 'KONYA', displayOrder: 0, positions: [{ positionId: 'KONYA_AP', role: 'AP', receives: ['DEPARTURE', 'ARRIVAL', 'OVERFLIGHT'] }],
    departureHandoff: {}, arrivalFrom: { KONYA_AP: ['CTR'] }, tofiPartners: {}, consolidation: {}, receivers: {},
  });
  setFacilityTopology(topology);
  const targets = coordinationTargetsFor(strip('CTR', 'ARRIVAL', 'INBOUND'), 'HANDOFF');
  assert.deepEqual(ids(targets), ['KONYA/KONYA_AP', 'INCIRLIK/AP', 'CARRIER/CV_MARSHAL']);
  const model = targetPickerModel(targets, {}, allFacilityIds());
  assert.deepEqual(model.facilities, ['KONYA', 'INCIRLIK', 'CARRIER'], 'the Facility select follows the display order');
  assert.equal(model.facilityId, null);
  assert.equal(model.selected, null);
  assert.equal(model.sendEnabled, false);
});

test('one target is selected and sendable, with no picker; none is neither', () => {
  setFacilityTopology(shippedTopology());
  const one = targetPickerModel(coordinationTargetsFor(strip('AP', 'DEPARTURE', 'HANDED_OFF'), 'HANDOFF'));
  assert.deepEqual(one.selected, { facilityId: 'CENTER', positionId: 'CTR' });
  assert.equal(one.sendEnabled, true);
  assert.equal(one.showPicker, false);
  const none = targetPickerModel([]);
  assert.equal(none.selected, null);
  assert.equal(none.sendEnabled, false);
  assert.equal(none.showPicker, false);
});

test('TOFI: a CTR-held Strip goes to TAC_C2 or GCI; TAC_C2 to CTR; AP to nobody', () => {
  setFacilityTopology(shippedTopology());
  assert.deepEqual(ids(tofiTargetsFor(strip('CTR', 'ARRIVAL', 'INBOUND'))), ['TACTICAL/TAC_C2', 'TACTICAL/GCI']);
  assert.equal(targetPickerModel(tofiTargetsFor(strip('CTR', 'ARRIVAL', 'INBOUND'))).selected, null);
  assert.deepEqual(ids(tofiTargetsFor(strip('TAC_C2', 'DEPARTURE', 'HANDED_OFF'))), ['CENTER/CTR']);
  assert.deepEqual(tofiTargetsFor(strip('AP', 'DEPARTURE', 'HANDED_OFF')), []);
});

test('the Coordinate menu title names the HANDOFF receivers for the Strip\'s type, and never ends in "to "', async () => {
  const { coordinationMenuTitle } = await import('../app/public/js/panels/efsp/bay/popovers/coordination.js');
  setFacilityTopology(shippedTopology());
  assert.equal(coordinationMenuTitle(strip('CTR', 'ARRIVAL', 'INBOUND')), 'Propose a cross-Facility coordination to AP or CV_MARSHAL');
  assert.equal(coordinationMenuTitle(strip('AP', 'DEPARTURE', 'HANDED_OFF')), 'Propose a cross-Facility coordination to CTR');
  assert.equal(coordinationMenuTitle(strip('CTR', 'DEPARTURE', 'HANDED_OFF')), 'Propose a cross-Facility coordination');
});
