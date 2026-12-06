'use strict';

// The Position role vocabulary (crc-sync docs/adr/0132 §2, docs/wip/DES-ROLES.md §4.1): the client mirror of crc-sync's
// src/efsp/authority/roles.js, held equal to it by tests/facility-topology-parity.test.mjs. A role is what a Position
// does; the snapshot's `facilityTopology` names each Position's role (facility-topology.js `roleOf`), and a client rule
// names ROLES.X, never a Position id. This is the one client place a role name is written as a string. A leaf: it
// imports nothing.

export const ROLES = Object.freeze({
  OPS: 'OPS',
  CD: 'CD',
  GC: 'GC',
  LC: 'LC',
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
  // Derived, never written in a file: every RANGES Position.
  RANGE: 'RANGE',
});

const ROLE_NAMES = Object.freeze(Object.values(ROLES));

/** @returns {boolean} true when `x` is a role of the vocabulary. */
export function isRole(x) { return typeof x === 'string' && ROLE_NAMES.includes(x); }
