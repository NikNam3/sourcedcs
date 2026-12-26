'use strict';

// A plan that departs from a ship (V26-PLAN-PICKUPS §11 Q5, ADR 0191 §8, 0222), and which ship it names. It posts at that ship
// (routing.js) and is never the catch-all's; a ship no facility file has posts nowhere. How a ship departure reads in a DD1801:
// field 13 holds an aerodrome location indicator, four letters at most (the website's form and the SOT both cut it to
// 4), and a ship has none, so the pilot files `ZZZZ` and names the ship in field 18 `DEP/` (ICAO Doc 4444 App 2, items
// 13 and 18). The test is that and nothing wider:
//   field 13 is ZZZZ, and field 18's DEP/ (up to the next `XXX/` indicator) names a ship:
//     - a hull number of an aviation ship (CV, CVN, LHA, LHD, LPH and its number: `CVN72`, `CVN-72`, `LHA 1`), or
//     - a ship crc-sync knows: a naval type of config/naval-types.json (its DCS type, its name with or without the
//       `USS`/`HMS` prefix: `CVN_72`, `USS ABRAHAM LINCOLN`, `ABRAHAM LINCOLN`), or a ship unit of the running mission
//       by its DCS unit name (`UNION`).
// The answer is what the ship may be called: the text itself, and the DCS types with that name (`USS ABRAHAM LINCOLN` is a CVN_72, and
// so the ship CVN72 of a facility file). A mission unit's name says no more than itself: which ship it is, is not known here.
// Compared without spaces, hyphens, dots and underscores. Anything else, ZZZZ with no DEP/ or an unknown DEP/ included, is
// not a ship: it routes like any field no file names (the catch-all for a field the mission does not have). Pure.

const NO_FIELD = 'ZZZZ';
const HULL = /^(CVN|CV|LHA|LHD|LPH)\d{1,3}$/;
const PREFIX = /^(USS|HMS)\s+/;

/** Upper case, letters and digits only. */
const squash = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Field 18's DEP/ text, up to the next indicator (`DOF/`, `RMK/`, …), or null. */
function depOf(otherInfo) {
  const m = /(?:^|\s)DEP\/(.*?)(?=\s+[A-Z]{3,4}\/|$)/.exec(String(otherInfo ?? '').toUpperCase());
  return m ? m[1].trim() : null;
}

/**
 * The DCS types a ship name may mean, by the squashed name: every naval type's DCS type and name (and its name without USS/HMS).
 * @param {{ types: Record<string, { name?: string }> }|null} navalTypes config/naval-types.json
 * @returns {Map<string, Set<string>>} the types squashed too
 */
function navalNames(navalTypes) {
  const out = new Map();
  const add = (name, type) => { if (name) out.set(name, (out.get(name) ?? new Set()).add(squash(type))); };
  for (const [type, entry] of Object.entries(navalTypes?.types ?? {})) {
    const name = String(entry?.name ?? '').toUpperCase().trim();
    for (const called of [type, name, name.replace(PREFIX, '')]) add(squash(called), type);
  }
  return out;
}

/**
 * @param {{ navalTypes: object|null, missionShips: () => string[] }} deps `missionShips` the DCS unit names of the
 *   running mission's ships (tracks of category 4)
 * @returns {(plan: object) => { names: string[] }|null} null: not from a ship; else what she may be called, squashed
 */
function createShipTest({ navalTypes, missionShips }) {
  const known = navalNames(navalTypes);
  return function fromShip(plan) {
    if (!plan || String(plan.depAerodrome ?? '').toUpperCase() !== NO_FIELD) return null;
    const dep = depOf(plan.otherInfo);
    if (!dep) return null;
    const key = squash(dep);
    if (!key) return null;
    const isShip = HULL.test(key) || known.has(key) || missionShips().some(name => squash(name) === key);
    return isShip ? { names: [...new Set([key, ...(known.get(key) ?? [])])] } : null;
  };
}

module.exports = { createShipTest, depOf, squash };
