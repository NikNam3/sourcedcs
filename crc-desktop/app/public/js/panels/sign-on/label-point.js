'use strict';

// Where a place's number stands: well inside its outline and clear of the airports. Pure.

const STEPS = 28;

const inside = (ring, x, y) => ring.reduce((in_, [ay, ax], i) => {
  const [by, bx] = ring[(i + 1) % ring.length];
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !in_ : in_;
}, false);

function edgeDistance(ring, x, y) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ay, ax] = ring[i]; const [by, bx] = ring[(i + 1) % ring.length];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
  }
  return best;
}

/**
 * @param {[number, number][]} ring `[lat, lon]`
 * @param {{ lat, lon }[]} [avoid] marks the text should stay away from
 * @returns {{ lat, lon }}
 */
export function labelPoint(ring, avoid = []) {
  const k = Math.cos((ring[0][0] * Math.PI) / 180);
  const flat = ring.map(([lat, lon]) => [lat, lon * k]);
  const marks = avoid.map(a => [a.lat, a.lon * k]);
  const [ys, xs] = [flat.map(p => p[0]), flat.map(p => p[1])];
  const [y0, y1, x0, x1] = [Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)];
  let best = { score: -1, y: ys[0], x: xs[0] };
  for (let i = 1; i < STEPS; i++) {
    for (let j = 1; j < STEPS; j++) {
      const y = y0 + ((y1 - y0) * i) / STEPS; const x = x0 + ((x1 - x0) * j) / STEPS;
      if (!inside(flat, x, y)) continue;
      const score = Math.min(edgeDistance(flat, x, y), ...marks.map(([my, mx]) => Math.hypot(my - y, mx - x)));
      if (score > best.score) best = { score, y, x };
    }
  }
  return { lat: best.y, lon: best.x / k };
}
