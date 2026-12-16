'use strict';

// Whose airspace is a point in (docs/adr/0125, H142-H145; docs/wip/DES-AIRSPACE.md §5.1)? Over the SOT's JURISDICTION areas. An
// area may name others in `excludes`: their volume as drawn is cut out of it, an AGL limit at its real height over the
// ground. The SOT refuses two areas that share volume (H144), so at most one holds a point, but for a shared edge, where the
// first by id answers. Pure.

const { insideOutline } = require('./containment.js');
const { inBand } = require('../limits.js');

const holds = (area, { lat, lon, altFt }, groundFt) => inBand(altFt, area, groundFt) && insideOutline(area.geometry, [lat, lon]) === true;

/** Does the area hold the point, what it excludes cut out? `byId` answers an area or undefined. */
function contains(area, point, groundFt, byId) {
  if (!holds(area, point, groundFt)) return false;
  return !area.excludes.some(id => { const cut = byId(id); return cut !== undefined && holds(cut, point, groundFt); });
}

/**
 * @param {Area[]} areas one theater's, of any kind
 * @param {Point} point
 * @param {number|null} groundFt the ground at the point; null when not known
 * @returns {Area|null} null when no area holds it
 */
function areaAt(areas, point, groundFt) {
  const zones = new Map(areas.filter(a => a.kind === 'JURISDICTION').map(a => [a.airspaceId, a]));
  const ids = [...zones.keys()].sort();
  const id = ids.find(i => contains(zones.get(i), point, groundFt, (x) => zones.get(x)));
  return id === undefined ? null : zones.get(id);
}

module.exports = { areaAt, contains };
