'use strict';

// How an aircraft leaves its parking place (docs/adr/0221): straight ahead the way its nose points, then onto the taxi line where that takes no sharp turn. Pure.
// The nearest place of the line may lie beside it: going there first is a turn so tight that DCS swings the aircraft round and drives it tail first (F-16 on
// Incirlik's 25, 2026-12-27: it cut down a light pole).

const { bearing, distance, lengths, pointAt, simpler, turnBetween } = require('./geometry.js');

const ROLLS_M = 8;       // straight ahead before anything else
const MOST_ROLLS_M = 60;
const JOINS_WITHIN_M = 90;
const LOOK_M = 60;       // so far along the line after it the turns count
const WIDE_M = 18;       // a turn so wide is as good as a wider one
const MOST_DEG = 120;
const STEP_M = 3;
const SIMPLER_M = 1.5;

const ahead = (p, hdg, m) => ({ x: p.x + Math.sin(hdg * Math.PI / 180) * m, y: p.y + Math.cos(hdg * Math.PI / 180) * m });

/** The radius of the tightest turn over the corners, each as wide as the straights beside it let it be; 0 where one is no turn an aircraft makes. */
function tightest(points) {
  let least = WIDE_M;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [a, p, b] = [points[i - 1], points[i], points[i + 1]];
    const turn = turnBetween(bearing(a, p), bearing(p, b));
    if (turn > MOST_DEG) return 0;
    if (turn > 5) least = Math.min(least, Math.min(distance(a, p), distance(p, b)) / 2 / Math.tan(turn / 2 * Math.PI / 180));
  }
  return least;
}

/** The corners of a way out of a parking place, its first one the aircraft: the one with the widest turns, of those as wide the shortest. */
function straightOut(raw, nose) {
  const line = raw.filter((p, i) => i === 0 || distance(p, raw[i - 1]) > 0.5);
  const at = lengths(line);
  let best = null;
  for (let rolls = ROLLS_M; rolls <= MOST_ROLLS_M; rolls += STEP_M) {
    const out = ahead(line[0], nose, rolls);
    for (let m = STEP_M; m <= Math.min(JOINS_WITHIN_M, at.at(-1) - STEP_M); m += STEP_M) {
      const joins = pointAt(line, m);
      const start = [line[0], out, joins];
      const near = simpler([...start, ...line.filter((_p, i) => at[i] > m + 1 && at[i] < m + LOOK_M), pointAt(line, Math.min(m + LOOK_M, at.at(-1)))], SIMPLER_M);
      const wideM = tightest(near);
      const farM = rolls + distance(out, joins) + at.at(-1) - m;
      if (wideM > 0 && (!best || wideM > best.wideM + 0.5 || (wideM > best.wideM - 0.5 && farM < best.farM))) best = { wideM, farM, points: [...start, ...line.filter((_p, i) => at[i] > m + 1)] };
    }
  }
  return best?.points ?? raw;
}

/** Whether a direction along the line beside it is behind its nose. */
const isBehind = (nose, dir) => turnBetween(nose, dir) > 100;

module.exports = { straightOut, isBehind };
