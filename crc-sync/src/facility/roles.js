'use strict';

// The Position role vocabulary (docs/adr/0132 §2, docs/wip/DES-ROLES.md §4.1). Closed: a facility file's
// `positionRoles` names one of them for every Position, and start-up refuses any other.
//
// A role is what a Position does (the tower, the approach, the carrier's Marshal). Its class (docs/adr/0025) stays
// what kind of agency it is, and its id is unique across every Facility and belongs in the facility file only
// (docs/adr/0132 §1). Incirlik's roles equal its ids (LC is the tower's role and Incirlik's tower's id), which is
// exactly why a rule must say ROLES.LC and look the acting Position's role up, never compare an id.
//
// This is the one place a role name is written as a string; crc-desktop holds no rule and names no role.

const ROLES = Object.freeze({
  OPS: 'OPS',
  CD: 'CD',
  GC: 'GC',
  LC: 'LC',
  // 7210.3 local assist / local monitor: a second LUAW on one runway by day only while it is staffed (7110.65 3-9-4).
  LOCAL_ASSIST: 'LOCAL_ASSIST',
  AP: 'AP',
  PAR: 'PAR',
  CTR: 'CTR',
  TAC_C2: 'TAC_C2',
  AIC: 'AIC',
  GCI: 'GCI',
  JTAC: 'JTAC',
  CV_MARSHAL: 'CV_MARSHAL',
  CV_PRIFLY: 'CV_PRIFLY',
  CV_APP: 'CV_APP',
  CV_DEP: 'CV_DEP',
  // the ship herself and her air plan; the flight deck; returning flights before Marshal (CV NATOPS 6.1.1)
  CV_BRIDGE: 'CV_BRIDGE',
  CV_HANDLER: 'CV_HANDLER',
  CV_STRIKE: 'CV_STRIKE',
});

const ROLE_NAMES = Object.freeze(Object.values(ROLES));

/** @returns {boolean} true when `x` is a role of the vocabulary. */
function isRole(x) { return typeof x === 'string' && ROLE_NAMES.includes(x); }

module.exports = { ROLES, ROLE_NAMES, isRole };
