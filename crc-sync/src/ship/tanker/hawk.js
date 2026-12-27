'use strict';

// The hawk (CV NATOPS 6.10; design §5 rule 2): the tanker is at the jet's 2 o'clock, a mile off and on its course, as the jet passes the deck. Pure.
//   goalOf(frame, at)       that place and the moment: { lat, lon, courseDeg, at }
//   hawkWay({ from, goal, now, frameAt }) -> Way | null     from its real place and heading: straight on while DCS rolls in, left turn, line, left turn,
//                           straight run-in, at one speed. Spare time goes into wider turns and a longer run-in. Then straight on, and the racetrack.
//                           null: no way gets it there within missSec

const { projectPos } = require('../../geo.js');
const { planeAt } = require('../plane.js');
const { step } = require('../track.js');
const { leftPath } = require('./left-path.js');
const { onto } = require('./pattern.js');
const { TANKER } = require('./tuning.js');

const HOUR_MS = 3_600_000;
const H = TANKER.hawk;
const M_PER_NM = 1852;
const TIGHT_NM = 3;

const beyond = (p, courseDeg, nm) => { const [lat, lon] = projectPos(p.lat, p.lon, courseDeg, nm * M_PER_NM); return { lat, lon }; };

function goalOf(frame, at) {
  const ahead = beyond(frame, frame.courseDeg, H.aheadNm);
  return { ...beyond(ahead, frame.courseDeg + 90, H.rightNm), courseDeg: frame.courseDeg, at };
}

/** The best of all the speeds, turns and run-ins: { points, kt, missSec }. */
function bestPath(from, to, leftSec) {
  let best = null;
  for (const kt of H.kts) {
    const lagNm = kt * H.lagSec / 3600;
    const rolling = step(from, 'S', lagNm);
    for (const run of H.runsNm) {
      const runIn = step(to, 'S', -run);
      for (const r1 of H.turnsNm) {
        for (const r2 of H.turnsNm) {
          const path = leftPath(rolling, runIn, r1, r2);
          if (!path) continue;
          const missSec = Math.abs((lagNm + path.nm + run) / kt * 3600 - leftSec);
          const cost = missSec * 4 + Math.abs(kt - TANKER.kt) * 0.15 + (r2 < TIGHT_NM ? 2 : 0);
          if (!best || cost < best.cost) best = { cost, missSec, kt, points: [{ ...rolling, nm: lagNm }, ...path.points.map(p => ({ ...p, nm: p.nm + lagNm })), { ...to, nm: lagNm + path.nm + run }] };
        }
      }
    }
  }
  return best;
}

function hawkWay({ from, goal, now, frameAt }) {
  const plane = planeAt(from);
  const best = bestPath({ x: 0, y: 0, h: from.courseDeg }, { ...plane.toXY(goal), h: goal.courseDeg }, (goal.at - now) / 1000);
  if (!best || best.missSec > H.missSec) return null;
  const out = { ...beyond(goal, goal.courseDeg, H.beyondNm), courseDeg: goal.courseDeg };
  const outAt = goal.at + H.beyondNm / H.beyondKt * HOUR_MS;
  const to = [{ lat: from.lat, lon: from.lon, at: now, kt: best.kt }, ...best.points.map(p => ({ ...plane.toLatLon(p), at: now + p.nm / best.kt * HOUR_MS, kt: best.kt }))];
  return { kind: 'HAWK', goal: to.length - 1,
    points: [...to, { lat: out.lat, lon: out.lon, at: outAt, kt: H.beyondKt }, ...(onto({ kind: 'RACETRACK', from: out, now: outAt, frameAt, kt: H.beyondKt }) ?? [])] };
}

module.exports = { goalOf, hawkWay };
