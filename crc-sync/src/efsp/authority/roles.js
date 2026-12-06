'use strict';

// The Position role vocabulary (docs/adr/0132 §2, docs/wip/DES-ROLES.md §4.1). Closed: a facility file's
// `positionRoles` names one of FILE_ROLES for every Position, and start-up refuses any other.
//
// A role is what a Position does (the tower, the approach, the carrier's Marshal). Its class (docs/adr/0025) stays
// what kind of agency it is, and its id is unique across every Facility and belongs in the facility file only
// (docs/adr/0132 §1). Incirlik's roles equal its ids (LC is the tower's role and Incirlik's tower's id), which is
// exactly why a rule must say ROLES.LC and look the acting Position's role up, never compare an id.
//
// This is the one place a role name is written as a string. The crc-desktop mirror
// (app/public/js/panels/efsp/roles.js) comes with the client rules (DES-ROLES slice 4).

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
  // Derived, never written in a file: every RANGES Position (facility-config.js).
  RANGE: 'RANGE',
});

const ROLE_NAMES = Object.freeze(Object.values(ROLES));

/** The roles a facility file may give a Position: all but the derived RANGE. */
const FILE_ROLES = Object.freeze(ROLE_NAMES.filter(r => r !== ROLES.RANGE));

/** @returns {boolean} true when `x` is a role of the vocabulary. */
function isRole(x) { return typeof x === 'string' && ROLE_NAMES.includes(x); }

/** @returns {boolean} true when `x` is a role a facility file may give. */
function isFileRole(x) { return typeof x === 'string' && FILE_ROLES.includes(x); }

module.exports = { ROLES, ROLE_NAMES, FILE_ROLES, isRole, isFileRole };
