'use strict';

// Which carrier the carrier panels are for (crc-sync DES-ROLES §4.3a: any number of carrier Facilities). The Marshal
// board, the carrier banner and management panel, the carrier map and a check-in from the scope each show one carrier.
//
// The choices are the carriers whose Facility this controller acts at (signed on, Primary); acting at none, every carrier
// (a controller elsewhere still reads a ship). The focus is the one picked (carrier-picker.js) while it is still a choice,
// else the only choice, else none: with two choices and no pick the panels say "pick a carrier", never the first.
// A Strip never reads this: it reads its own carrier (carrier-state.js carrierOfStrip).

import { carrierViews, getEfspCarrier } from './carrier-state.js';
import { getActingPositions } from './signed-on-state.js';
import { markEfspChanged } from './efsp-change-bus.js';

let _picked = null; // hullId

/** The hull views the panels may show, in the server's order. */
export function carrierChoices() {
  const all = carrierViews();
  const acting = all.filter(v => v.facilityId && getActingPositions(v.facilityId).length > 0);
  return acting.length ? acting : all;
}

/** The hull view the carrier panels are for, or null (no carrier, or several and none picked). */
export function focusedCarrier() {
  const choices = carrierChoices();
  if (_picked) {
    const v = choices.find(c => c.hullId === _picked);
    if (v) return getEfspCarrier(v.hullId);
  }
  return choices.length === 1 ? choices[0] : null;
}

/** Picks the carrier the panels are for (a hullId among carrierChoices(); null clears the pick). */
export function setCarrierFocus(hullId) {
  if (_picked === (hullId || null)) return;
  _picked = hullId || null;
  markEfspChanged('carrierFocus');
}

/** This controller's acting Positions at a carrier (the focused one by default); [] for none. */
export function actingAtCarrier(view = focusedCarrier()) {
  return view && view.facilityId ? getActingPositions(view.facilityId) : [];
}

export function _resetCarrierFocusForTest() { _picked = null; }
