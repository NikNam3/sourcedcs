'use strict';

// The receiver choice of a coordination or TOFI proposal (DES-ROLES §4.2a; the human's ruling on the picker's shape).
// Pure, a leaf module: given the targets, the topology's Facility order and the controller's choices so far, it says
// what to show and which receiver that resolves to. bay/target-picker-view.js renders it.
//
// - One target overall: it is the receiver, no picker.
// - Several in more than one Facility: a Facility select first, nothing preselected ("Choose a Facility…").
// - Once the Facility is known (chosen, or the only one): a Position select only if it holds several targets, nothing
//   preselected ("Choose a receiver…"); if it holds one, that is the receiver, shown as text.
// Never the first of several. Changing the Facility clears the Position (chooseFacility).

/** The Facilities holding a target, in the topology's display order (one not in it goes last, in target order). */
function _facilitiesOf(targets, facilityOrder) {
  const ids = [...new Set(targets.map(t => t.facilityId))];
  const rank = (f) => { const i = facilityOrder.indexOf(f); return i < 0 ? facilityOrder.length : i; };
  return ids.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map(x => x.f);
}

/**
 * `{ targets, showPicker, facilities, showFacility, facilityId, positions, showPosition, receiverText, selected,
 * sendEnabled }` for `targets` (`{ facilityId, positionId }[]`), the choices `{ facilityId, positionId }` (either null)
 * and the topology's Facility order. A choice that is not among the targets is no choice.
 */
export function targetPickerModel(targets, chosen = {}, facilityOrder = []) {
  const list = Array.isArray(targets) ? targets : [];
  const choice = chosen || {};
  const facilities = _facilitiesOf(list, Array.isArray(facilityOrder) ? facilityOrder : []);
  const showFacility = facilities.length > 1;
  let facilityId = null;
  if (facilities.length === 1) [facilityId] = facilities;
  else if (facilities.includes(choice.facilityId)) facilityId = choice.facilityId;
  const positions = facilityId ? list.filter(t => t.facilityId === facilityId) : [];
  let selected = null;
  if (positions.length === 1) [selected] = positions;
  else if (choice.positionId) selected = positions.find(t => t.positionId === choice.positionId) || null;
  return {
    targets: list,
    showPicker: list.length > 1,
    facilities,
    showFacility,
    facilityId,
    positions,
    showPosition: positions.length > 1,
    receiverText: list.length > 1 && positions.length === 1 ? positions[0].positionId : null,
    selected,
    sendEnabled: selected !== null,
  };
}

/** The choices after the controller picks a Facility: the Position choice is cleared. */
export function chooseFacility(chosen, facilityId) { return { ...(chosen || {}), facilityId: facilityId || null, positionId: null }; }

/** The choices after the controller picks a Position. */
export function choosePosition(chosen, positionId) { return { ...(chosen || {}), positionId: positionId || null }; }
