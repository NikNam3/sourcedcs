// An NLA staffing context the way board/placement.js nlaCtx builds it, for a test that calls computeNla (or a strip-type
// family's own computeNla) without a Board: `receiverFor(role)` answers from the facility files' directory for the Strip's
// Facility and owner (docs/adr/0172 §3), `ownerRole` keeps a Strip whose owner has the role, and `facilityId` is set.
// Staffing and the rest come from `overrides` (`isStaffed`, `consolidatedAt`, `carrierCase`, ...), which win.
//
//   shippedNlaCtx('INCIRLIK', 'OPS', { isStaffed: () => true })
//   nlaCtxFrom(facilityConfig, 'TESTFIELD', 'TF_OPS', { isStaffed: () => true })   // a config with fixture Facilities
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

let _shipped = null;
/** The shipped facility config, built on first use (after the test set its env). */
function shipped() {
  if (!_shipped) _shipped = require('../../src/efsp/facility-config.js').createFacilityConfig();
  return _shipped;
}

/** @param {{receiverFor:Function, roleOf:Function}} facilityConfig */
export function nlaCtxFrom(facilityConfig, facilityId, ownerPositionId, overrides = {}) {
  return {
    facilityId,
    receiverFor: (role) => facilityConfig.receiverFor(facilityId, ownerPositionId, role),
    ownerPositionId,
    ownerRole: facilityConfig.roleOf(ownerPositionId),
    ...overrides,
  };
}

export function shippedNlaCtx(facilityId, ownerPositionId, overrides = {}) {
  return nlaCtxFrom(shipped(), facilityId, ownerPositionId, overrides);
}
