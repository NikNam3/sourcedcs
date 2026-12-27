'use strict';

// The way of a departure (docs/adr/0221): from its field over up to three fixes out at a published exit point, and on to a fix in the Center out
// there where there is one. Pure but for the random numbers it is given; whatever else a way has to be is draw-route.js's.

const { haversineM } = require('../geo.js');
const { fixBefore, between, isStraight } = require('./draw-route.js');

const M_PER_NM = 1852;
const MIN_OUT_NM = 60; // it has to climb

/**
 * The fixes of one try.
 * @param {() => number} random @param {object} sorted draw-route.js sortPoints' @param {{ lat, lon }} from the field
 * @returns {{ fixes: string[], level: 'ODD'|'EVEN'|'ANY' }|null}
 */
function drawWayOut(random, { exits, outer, between: middle }, from) {
  const far = exits.filter(p => haversineM(p.lat, p.lon, from.lat, from.lon) >= MIN_OUT_NM * M_PER_NM);
  if (!far.length) return null;
  const exit = far[Math.floor(random() * far.length)];
  const inner = [from, ...between(random, from, exit, middle), exit];
  const after = fixBefore(random, exit, inner.at(-2), outer); // the same question from the other side
  if (after === undefined) return null;
  const fixes = [...inner, after].filter(Boolean);
  return isStraight(fixes) ? { fixes: fixes.slice(1).map(p => p.name), level: exit.exit } : null;
}

module.exports = { drawWayOut };
