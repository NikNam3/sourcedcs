'use strict';

// The way of an arrival (docs/superpowers/specs/2026-12-25-ifr-arrivals-design.md §7): in at a published entry point of the Center its
// field lies in, up to three fixes, last the fix its approach starts at. Pure but for the random numbers it is given. Whatever else
// a way has to be is draw-route.js's, here with another end.

const { haversineM, bearingDeg } = require('../geo.js');
const { legsOver } = require('../flight/along.js');
const { stretches } = require('./stretches.js');
const { MIN_SECTOR_NM, PASSED_NM, fixBefore, between, isStraight, startOf, placeAt } = require('./draw-route.js');

const M_PER_NM = 1852;
const MIN_IN_NM = 100; // from cruise it needs that to come down

const nmTo = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / M_PER_NM;

/**
 * The fixes of one try.
 * @param {() => number} random @param {object} sorted draw-route.js sortPoints'
 * @param {{ name, lat, lon }} to the fix the approach starts at
 * @returns {{ fixes: object[], level: 'ODD'|'EVEN'|'ANY' }|null}
 */
function drawWayIn(random, { entries, outer, between: middle }, to) {
  const far = entries.filter(p => nmTo(p, to) >= MIN_IN_NM);
  if (!far.length) return null;
  const entry = far[Math.floor(random() * far.length)];
  const inner = [entry, ...between(random, entry, to, middle.filter(p => p.name !== to.name)), to];
  const before = fixBefore(random, entry, inner[1], outer);
  const fixes = [before, ...inner].filter(Boolean);
  return before === undefined || !isStraight(fixes) ? null : { fixes, level: entry.entry };
}

/**
 * What an arrival over the fixes crosses, from the outer edge to the last of them; null where the way leaves the Centers' airspace or
 * cuts a corner.
 * @param {object[]} fixes drawWayIn's @param {number} altFt the flight's level @param {Function} ownersAt lookupsFor.areas.areaAt
 * @returns {{ start: { lat, lon }, startHdg: number, fixes: string[], sectors: object[] }|null}
 */
function wayInOver(fixes, altFt, ownersAt) {
  const legs = legsOver(startOf(fixes, altFt, ownersAt), fixes);
  const endNm = legs.at(-2).toNm;
  const walked = [...stretches(legs, altFt, ownersAt, endNm)];
  if (walked[0]?.facilityId === null) walked.shift();
  if (!walked.length || walked.some(s => s.facilityId === null) || walked.slice(0, -1).some(s => s.toNm - s.fromNm < MIN_SECTOR_NM)) return null;
  const startNm = walked[0].fromNm;
  const ahead = legs.filter(l => l.to !== null && l.toNm > startNm + PASSED_NM);
  if (!ahead.length || endNm - startNm < MIN_IN_NM) return null;
  const start = placeAt(legs, startNm);
  return { start, startHdg: bearingDeg(start.lat, start.lon, ahead[0].to.lat, ahead[0].to.lon), fixes: ahead.map(l => l.to.name), sectors: walked };
}

module.exports = { drawWayIn, wayInOver };
