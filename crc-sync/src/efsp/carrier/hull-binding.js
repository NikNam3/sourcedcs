'use strict';

// Which carrier Facility each hull is (docs/wip/DES-ROLES.md §4.3a, the human's ruling 2026-11-29 2a). Pure.
//
// Every hull in efsp-carriers.json names its Facility (`facility`), and the binding is one to one: a carrier Facility is
// a Facility a hull is bound to, and it has exactly that hull's state (Case, Marshal stack, ship). Start-up refuses
// (strict, docs/adr/0095): a hull's Facility that no facility file has, or that has no Marshal; two hulls naming one
// Facility; and a Facility holding a carrier role with no hull. So adding a carrier is two files: a facility file and a
// hull naming it (infra/RUNBOOK.md, "Adding a carrier").

const { ROLES } = require('../authority/roles');

// The roles only a carrier Facility has: a Facility holding any of them needs its hull.
const CARRIER_ROLES = Object.freeze([ROLES.CV_MARSHAL, ROLES.CV_PRIFLY, ROLES.CV_APP, ROLES.CV_DEP]);

/**
 * @param {object[]} hulls the configured hulls (hull-config.js loadHulls)
 * @param {{getFacilityIds:()=>string[], hasRole:(facilityId:string, role:string)=>boolean}} facilityConfig
 * @returns {string|null} the first problem, or null
 */
function checkHullBinding(hulls, facilityConfig) {
  const facilityIds = facilityConfig.getFacilityIds();
  const byFacility = new Map();
  for (const h of hulls || []) {
    if (!facilityIds.includes(h.facility)) return `hull ${h.hullId} names Facility ${h.facility}, which no facility file has`;
    if (!facilityConfig.hasRole(h.facility, ROLES.CV_MARSHAL)) return `hull ${h.hullId} names Facility ${h.facility}, which has no ${ROLES.CV_MARSHAL} Position`;
    if (byFacility.has(h.facility)) return `hulls ${byFacility.get(h.facility)} and ${h.hullId} both name Facility ${h.facility}: a carrier Facility is one hull`;
    byFacility.set(h.facility, h.hullId);
  }
  for (const facilityId of facilityIds) {
    if (byFacility.has(facilityId)) continue;
    const role = CARRIER_ROLES.find(r => facilityConfig.hasRole(facilityId, r));
    if (role) return `Facility ${facilityId} has a ${role} Position but no hull names it (efsp-carriers.json "facility")`;
  }
  return null;
}

/** `{ hullOfFacility(facilityId) -> hullId|null, facilityOfHull(hullId) -> facilityId|null }` over the hulls. */
function hullBinding(hulls) {
  const ofFacility = new Map();
  const ofHull = new Map();
  for (const h of hulls || []) {
    if (typeof h.facility !== 'string' || !h.facility) continue;
    ofFacility.set(h.facility, h.hullId);
    ofHull.set(h.hullId, h.facility);
  }
  return {
    hullOfFacility: (facilityId) => ofFacility.get(facilityId) || null,
    facilityOfHull: (hullId) => ofHull.get(hullId) || null,
  };
}

module.exports = { CARRIER_ROLES, checkHullBinding, hullBinding };
