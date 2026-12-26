'use strict';
// For the mockup only: flights that are not the ship's, so that FACSFAC's map has somebody else on it. Straight lines over and over, places in NM as the ship's.
const OVERFLIGHTS = (() => {
  const LIST = [ // [callsign, type, level, from, to, knots, minute it starts, who has it, who it is offered to]
    ['MEA264', 'A321', 340, [-70, 70], [70, -75], 445, 0, 'EAST'], ['CYP733', 'A320', 240, [-75, -25], [75, -60], 430, 9, 'FACSFAC'],
    ['WEASEL11', 'F16', 210, [62, 95], [30, 34], 410, 4, 'S15', 'FACSFAC'], ['RJA132', 'E190', 280, [80, -40], [-60, 75], 420, 16, 'FACSFAC']], took = new Map();
  const at = (t) => LIST.map(([side, type, fl, a, b, kt, t0, own, offer], i) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]), every = d / kt * 60 + 6, n = Math.floor((t - 840 - t0 + 40 * every) / every), k = ((t - 840 - t0 + 40 * every) % every) * kt / 60 / d, key = `o${i}/${n}`; if (k > 1) return null;
    return { key, side, type, x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, alt: fl * 100, h: Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI, kt, own: took.get(key) ?? own, offer: took.has(key) || k < 0.45 ? null : offer ?? null };
  }).filter(Boolean);
  return { at, take: (key, who) => took.set(key, who) };
})();
