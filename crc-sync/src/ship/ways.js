'use strict';

// The ways of a ship from one pose to another: a turn, straight on, a turn (Dubins: the shortest way with a given radius is one of
// these four, or one of three turns, which is only shorter close by and is left out). Pure; poses and parts as in track.js.
//
// `transit` picks the way that arrives in time and sets her speed so that she comes on the minute. Turns take the measured speed.
// Far too early she sails full circles first; what is then still left is `earlyMin`, and she comes onto her course that much
// sooner: she never drifts below steerage way.

const { SHIP } = require('./tuning.js');
const { RAD, FULL_TURN_NM, step, minutesOf, alongPart } = require('./track.js');

const FULL = 2 * Math.PI;
const TINY_NM = 1e-6;
const CHECK_NM = 0.7;       // how far apart a way is looked at: under one cell of the sea chart
const LATE_COST = 5;        // minutes of way that a minute late is worth (local)
const angle = (a) => ((a % FULL) + FULL) % FULL;

/** An arc of nearly a full turn is a rounding error of none. */
const arc = (kind, a) => { const nm = angle(a) * SHIP.turnRadiusNm; return [kind, nm > FULL_TURN_NM - TINY_NM ? 0 : nm]; };

/** @returns {Array<Array<[kind, nm]>>} the up to four ways, three parts each, some of them 0 long */
function waysTo(from, to) {
  const r = SHIP.turnRadiusNm;
  const [dx, dy] = [(to.x - from.x) / r, (to.y - from.y) / r];
  const d = Math.hypot(dx, dy);
  const bearing = Math.atan2(dy, dx);
  const a = angle((90 - from.h) * RAD - bearing);
  const b = angle((90 - to.h) * RAD - bearing);
  const [sa, sb, ca, cb, cab] = [Math.sin(a), Math.sin(b), Math.cos(a), Math.cos(b), Math.cos(a - b)];
  const out = [];
  const add = (first, t, s, last, q) => out.push([arc(first, t), ['S', s * r], arc(last, q)]);

  const ll = 2 + d * d - 2 * cab + 2 * d * (sa - sb);
  if (ll >= 0) { const m = Math.atan2(cb - ca, d + sa - sb); add('L', m - a, Math.sqrt(ll), 'L', b - m); }
  const rr = 2 + d * d - 2 * cab + 2 * d * (sb - sa);
  if (rr >= 0) { const m = Math.atan2(ca - cb, d - sa + sb); add('R', a - m, Math.sqrt(rr), 'R', m - b); }
  const lr = d * d - 2 + 2 * cab + 2 * d * (sa + sb);
  if (lr >= 0) { const s = Math.sqrt(lr); const m = Math.atan2(-ca - cb, d + sa + sb) - Math.atan2(-2, s); add('L', m - a, s, 'R', m - b); }
  const rl = d * d - 2 + 2 * cab - 2 * d * (sa + sb);
  if (rl >= 0) { const s = Math.sqrt(rl); const m = Math.atan2(ca + cb, d - sa - sb) - Math.atan2(2, s); add('R', a - m, s, 'L', b - m); }
  return out;
}

/** Does every look along the parts find her in her sea? */
function staysIn(from, parts, isSea) {
  let at = from;
  for (const [kind, nm] of parts) {
    if (nm <= TINY_NM) continue;
    for (const pose of alongPart(at, kind, nm, CHECK_NM)) if (!isSea(pose)) return false;
    at = step(at, kind, nm);
  }
  return true;
}

/** The side on which a full circle stays in her sea, or null. */
const circleAt = (from, isSea) => ['R', 'L'].find(side => staysIn(from, [[side, FULL_TURN_NM]], isSea)) ?? null;

/**
 * The best way there in `availMin` minutes.
 * @param {{ x, y, h }} from @param {{ x, y, h }} to @param {number} availMin
 * @param {(pose) => boolean} isSea
 * @param {{ isWater?: (pose) => boolean }} [how] `isWater`: she is outside her sea already, so a way in may lead over any open water
 * @returns {{ parts: Array<[kind, nm, kt]>, lateMin: number, earlyMin: number }|null} null when every way leaves her sea
 */
function transit(from, to, availMin, isSea, { isWater = null } = {}) {
  const all = waysTo(from, to).map((way) => {
    const turnMin = minutesOf(way[0][1] + way[2][1], SHIP.turnKt);
    const lateMin = Math.max(0, turnMin + minutesOf(way[1][1], SHIP.maxKt) - availMin);
    return { way, turnMin, lateMin, cost: lateMin * LATE_COST + turnMin + way[1][1] };
  }).sort((p, q) => p.cost - q.cost);
  const best = all.find(o => staysIn(from, o.way, isSea)) ?? (isWater ? all.find(o => staysIn(from, o.way, isWater)) : undefined);
  if (!best) return null;

  const straightNm = best.way[1][1];
  const parts = [];
  let spare = availMin - best.turnMin;
  const circleMin = minutesOf(FULL_TURN_NM, SHIP.turnKt);
  const side = best.lateMin === 0 && spare - minutesOf(straightNm, SHIP.steerageKt) >= circleMin ? circleAt(from, isSea) : null;
  while (side && spare - minutesOf(straightNm, SHIP.steerageKt) >= circleMin) { parts.push([side, FULL_TURN_NM, SHIP.turnKt]); spare -= circleMin; }
  const kt = best.lateMin > 0 ? SHIP.maxKt : Math.min(SHIP.maxKt, Math.max(SHIP.steerageKt, spare > 0 ? minutesOf(straightNm, 1) / spare : SHIP.maxKt));
  for (const [kind, nm] of best.way) if (nm > TINY_NM) parts.push([kind, nm, kind === 'S' ? kt : SHIP.turnKt]);
  const earlyMin = best.lateMin > 0 ? 0 : Math.max(0, spare - minutesOf(straightNm, kt));
  return { parts, lateMin: best.lateMin, earlyMin };
}

module.exports = { waysTo, transit, staysIn };
