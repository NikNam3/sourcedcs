'use strict';

// The lines of the racetrack screen: the final bearing with its miles, the ship on it, the loop back to it with a short and a long turn. Not to
// scale across; the miles are even. A stretch is named; a place on it is a share of its length. Pure.

const X = 330, LEFT = 180, SHIP = 262, NM = 42, TOP = 118;
export const FAR_NM = 11.5;
const yOf = (nm) => SHIP + 40 + nm * NM;
const SHORT = yOf(4.3), LONG = yOf(6.6), INBOUND = X + 86;

const arc = (cx, cy, rx, ry, a, b) => Array.from({ length: 33 }, (_, i) => { const t = (a + (b - a) * i / 32) * Math.PI / 180; return [cx + rx * Math.cos(t), cy - ry * Math.sin(t)]; });
const text = (points) => points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L');

/** Stretches one after the other: `{ at(name, share) -> how far along, place(far) -> { x, y, turn, name, isLeft } }`. */
function trackOf(stretches) {
  let from = 0;
  const parts = stretches.map(([name, points, isLeft = false]) => {
    const ends = [0];
    for (let i = 1; i < points.length; i++) ends.push(ends[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const part = { name, points, ends, isLeft, from, length: ends.at(-1) };
    from += part.length;
    return part;
  });
  return {
    at: (name, share) => { const p = parts.find(q => q.name === name); return p.from + p.length * Math.max(0, Math.min(1, share)); },
    place(far) {
      const p = parts.find(q => far <= q.from + q.length) ?? parts.at(-1), d = Math.max(0, Math.min(p.length, far - p.from));
      const i = Math.max(1, p.ends.findIndex((end, k) => k > 0 && end >= d)), k = (d - p.ends[i - 1]) / (p.ends[i] - p.ends[i - 1] || 1);
      const [[ax, ay], [bx, by]] = [p.points[i - 1], p.points[i]];
      return { x: ax + (bx - ax) * k, y: ay + (by - ay) * k, turn: Math.atan2(bx - ax, ay - by) * 180 / Math.PI, name: p.name, isLeft: p.isLeft };
    },
  };
}

const loop = arc((X + LEFT) / 2, TOP, (X - LEFT) / 2, 62, 0, 180), bottomTurn = (y) => arc((X + LEFT) / 2, y, (X - LEFT) / 2, 46, 180, 360);

/** Case III. */
export const FINAL = trackOf([['FINAL', [[X, yOf(FAR_NM)], [X, yOf(0)]]]]);
/** The way round after a miss in Case III. */
export const AGAIN = trackOf([['UP', [[X, SHIP - 40], ...loop], true], ['DOWN', [[LEFT, TOP], [LEFT, LONG]], true], ['TURN', bottomTurn(LONG), true]]);
/** Case I and II: in along the starboard side, the break ahead of the ship, downwind, the short turn, the groove. */
export const VISUAL = trackOf([['INITIAL', [[INBOUND, yOf(FAR_NM)], [INBOUND, TOP]]], ['BREAK', [[INBOUND, TOP], ...loop], true], ['DOWNWIND', [[LEFT, TOP], [LEFT, SHORT]], true], ['180', bottomTurn(SHORT), true], ['GROOVE', [[X, SHORT], [X, yOf(0)]]]]);

export const LINES = `M${X} ${yOf(FAR_NM)}V${TOP}M${text(loop)}V${LONG}${[SHORT, LONG].map(y => `M${text(bottomTurn(y))}`).join('')}`;
/** The miles: `[x, y, number]`, those behind her and the four ahead. */
export const MILES = [...[2, 4, 6, 8, 10].map(n => [X, yOf(n), n]), [X, 145, 4]];
export const HULL = `M${X - 3} ${SHIP - 42}h6l4 16v40l-3 24h-9l-4-34 3-8z`;
