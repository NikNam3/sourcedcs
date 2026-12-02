'use strict';
import { getActingPositions, sendEfspCarrierMutation } from './efsp-ws.js';
import { getEfspCarrier } from './carrier-state.js';
import { roleOf } from './facility-topology.js';
import { ROLES } from './roles.js';

// Who may do what on the carrier, as this controller's signed-on Positions allow it, and the one way a carrier op is sent.
// Split out of carrier-panel.js so the Strip panel's carrier surfaces and the carrier management panel share it without
// importing each other.

// Client mirror of crc-sync's CARRIER_CAPABILITIES (authority/positions/carrier.js, read through permission.js) (drift-tested). A UX
// convenience: the server's predicates are the authority.
//   editsCarrierState  the carrier management panel (crc-sync docs/adr/0113, decisions H119): PriFly and the Marshal
//   sequencesStack     who lands in which slot: the Marshal
// Keyed by role (DES-ROLES §4.2): CV_APP is both approach lanes.
export const CARRIER_CAPABILITIES = {
  [ROLES.CV_MARSHAL]: { editsCarrierState: true,  sequencesStack: true },
  [ROLES.CV_PRIFLY]:  { editsCarrierState: true,  sequencesStack: false },
  [ROLES.CV_APP]:     { editsCarrierState: false, sequencesStack: false },
  [ROLES.CV_DEP]:     { editsCarrierState: false, sequencesStack: false },
};

const _capsOf = (id) => CARRIER_CAPABILITIES[roleOf(id)] || null;

/**
 * The signed-on CV Position that acts for this capability, or null. Pure over `signedOnIds` and the topology. Roles are
 * taken in the order of `signedOnIds`; within one role, the Position is taken only when exactly one holds it (two
 * Marshals is a choice this does not make: null). Across roles the first signed-on capable role still wins (Marshal vs
 * PriFly for editsCarrierState): that predates the roles redo and a test pins it.
 */
export function carrierActingFor(capability, signedOnIds) {
  const ids = signedOnIds || [];
  for (const id of ids) {
    const caps = _capsOf(id);
    if (!caps || !caps[capability]) continue;
    const sameRole = ids.filter(p => roleOf(p) === roleOf(id));
    return sameRole.length === 1 ? id : null;
  }
  return null;
}

/** This controller's signed-on Positions at the CARRIER Facility. */
export function signedOnCarrierIds() {
  return getActingPositions('CARRIER').filter(id => _capsOf(id));
}

/** Sends one carrier op as the signed-on Position that has the capability. False (nothing sent) when none does. */
export function sendCarrier(capability, op) {
  const acting = carrierActingFor(capability, signedOnCarrierIds());
  if (!acting) return false;
  const view = getEfspCarrier();
  sendEfspCarrierMutation(acting, view ? view.hullId : undefined, undefined, op);
  return true;
}

/** Types a value over the carrier state (`value: null` clears the override: "Use DCS" / "Use default"). */
export function sendCarrierState(field, value) {
  return sendCarrier('editsCarrierState', { kind: 'SetCarrierState', field, value });
}
