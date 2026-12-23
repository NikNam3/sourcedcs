'use strict';

// Whose airspace is a point in (docs/adr/0125, H142-H145; docs/wip/DES-AIRSPACE.md §5.1)? Over the SOT's JURISDICTION areas. An
// area may name others in `excludes`: their volume as drawn is cut out of it, an AGL limit at its real height over the
// ground. The SOT refuses two areas that share volume (H144), so at most one holds a point, but for a shared edge, where the
// first by id answers. Pure.

const { boxOf, insideOutline } = require('./containment.js');
const { inBand } = require('../limits.js');

/** Each area's box, by its record: a record is replaced as a whole when it changes. */
const BOXES = new WeakMap();

function inBox(area, { lat, lon }) {
  let box = BOXES.get(area);
  if (box === undefined) BOXES.set(area, box = boxOf(area.geometry));
  return box !== null && lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east;
}

const holds = (area, point, groundFt) => inBox(area, point) && inBand(point.altFt, area, groundFt)
  && insideOutline(area.geometry, [point.lat, point.lon]) === true;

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
  const near = areas.filter(a => a.kind === 'JURISDICTION' && inBox(a, point)).sort((a, b) => (a.airspaceId < b.airspaceId ? -1 : 1));
  return near.find(a => contains(a, point, groundFt, (id) => near.find(x => x.airspaceId === id))) ?? null;
}

module.exports = { areaAt, contains };
