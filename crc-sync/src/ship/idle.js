'use strict';

// Nothing to do: she laps in the middle of her area, along the wind (human: she must not wander off). Pure; poses on the chart's
// plane. Where the middle has no room for a lap, or no way leads there, it is the nearest place that has.

const { norm } = require('../flight-runtime/nav.js');
const { SHIP } = require('./tuning.js');
const { step } = require('./track.js');
const { staysIn, transit } = require('./ways.js');

const HALF_TURN_NM = Math.PI * SHIP.turnRadiusNm;
const LOOKED_AT = 40;

/** A lap round `spot`: where it starts, and its four parts. */
function lapRound(spot, legNm, h) {
  const side = step({ ...spot, h: norm(h - 90) }, 'S', SHIP.turnRadiusNm);
  const { x, y } = step({ ...side, h: norm(h + 180) }, 'S', legNm / 2);
  const parts = [['S', legNm, SHIP.idleKt], ['R', HALF_TURN_NM, SHIP.turnKt], ['S', legNm, SHIP.idleKt], ['R', HALF_TURN_NM, SHIP.turnKt]];
  return { start: { x, y, h }, parts };
}

/** Outside her area with land between: full turns where she is. A track, so the helm keeps her on it: by hand with BRIDGE empty she would go straight on, onto the coast. */
function circleHere(chart, from) {
  const side = ['R', 'L'].find(s => staysIn(from, [[s, 2 * HALF_TURN_NM]], chart.isWater));
  return side ? { way: [], lap: [[side, 2 * HALF_TURN_NM, SHIP.turnKt]] } : null;
}

/**
 * @param {Chart} chart @param {{ x, y, h }} from @param {number} fromDeg the wind's
 * @returns {{ way: Array<[kind, nm, kt]>, lap: Array<[kind, nm, kt]> }|null} the way there and one lap; null when there is none
 */
function lapsFrom(chart, from, fromDeg) {
  const isLost = !chart.isSea(from);
  const awayNm = (s) => Math.hypot(s.x - from.x, s.y - from.y);
  const spots = [{ x: 0, y: 0 }, ...[...chart.spots].sort((a, b) => awayNm(a) - awayNm(b))];
  for (const legNm of SHIP.idleLegNm) {
    let looked = 0;
    for (const spot of spots) {
      const { start, parts } = lapRound(spot, legNm, norm(fromDeg));
      if (!staysIn(start, parts, chart.isSea)) continue;
      const there = transit(from, start, 0, chart.isSea, isLost ? { isWater: chart.isWater } : {});
      if (there) return { way: there.parts.map(([kind, nm, kt]) => [kind, nm, kind === 'S' ? SHIP.idleKt : kt]), lap: parts };
      if ((looked += 1) >= LOOKED_AT) break;
    }
  }
  return isLost ? circleHere(chart, from) : null;
}

module.exports = { lapsFrom };
