'use strict';

// What an airspace's kind, type and class mean here (docs/wip/DES-AIRSPACE.md §3.1, §3.3). Pure.

/** Special use airspace with scheduled hours, and an ATCAA, which the Center hands over the same way: booked, hot or cold. */
const BOOKABLE = Object.freeze(['RESTRICTED', 'WARNING', 'DANGER', 'MOA', 'ATCAA']);

/** Why an airspace needs no permission, by its type. */
const NO_ENTRY_RULE = Object.freeze({ ALERT: 'alert area', CFA: 'firing area', NSA: 'national security area' });
/** Two-way contact is the permission (14 CFR 91.129 (c), 91.130 (c)). */
const CONTACT_ONLY = Object.freeze(['C', 'D']);

const takesBlocks = (area) => area.kind === 'AREA' && BOOKABLE.includes(area.type);
const isBookable = (area) => takesBlocks(area) && !area.permanent;

/** A prohibited area is always in force (14 CFR 73.83; JO 7400.2 22-1-4), and so is one published as active at all times (docs/adr/0202). */
const isAlwaysHot = (area) => area.kind === 'AREA' && (area.type === 'PROHIBITED' || area.permanent === true);

function classRule(airspaceClass) {
  if (airspaceClass === 'B') return 'CLASS_B';                 // 7-9-2; 14 CFR 91.131 (a)
  if (!airspaceClass) return { none: 'no class' };
  return { none: CONTACT_ONLY.includes(airspaceClass) ? `class ${airspaceClass}: the call is enough` : `class ${airspaceClass}` };
}

/**
 * What a permission to enter needs.
 * @returns {'BLOCK'|'PROHIBITED'|'IR'|'CLASS_B'|{ none: string }} `BLOCK`: a hot block of it; `none`: it takes no permission,
 *   with the reason a controller reads
 */
function entryRule(area) {
  if (area.kind === 'JURISDICTION') return classRule(area.airspaceClass);
  if (area.kind === 'ROUTE') return area.type === 'IR' ? 'IR' : { none: `${area.type} route` };   // 9-2-6
  if (takesBlocks(area)) return 'BLOCK';                       // 9-3-1; 14 CFR 73.13. One active at all times has no block, and is only drawn
  return area.type === 'PROHIBITED' ? 'PROHIBITED' : { none: NO_ENTRY_RULE[area.type] ?? 'no permission needed' };
}

module.exports = { isBookable, isAlwaysHot, entryRule };
