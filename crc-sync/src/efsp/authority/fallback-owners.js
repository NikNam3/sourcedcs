'use strict';

// Which roles own the airspace no JURISDICTION area covers (docs/adr/0125 H142, DES-ROLES §4.3): the en-route roles of
// the fallback Facility the airspace config names (efsp-airspaces.json `fallbackFacility`, airspace/fallback-facility.js).
// No Position class predicate gives exactly this answer (CIVIL_ATC also holds the field's AP), so it is a role list.

const { ROLES } = require('./roles');

const FALLBACK_OWNER_ROLES = Object.freeze([ROLES.CTR]);

module.exports = { FALLBACK_OWNER_ROLES };
