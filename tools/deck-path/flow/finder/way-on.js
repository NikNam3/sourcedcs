'use strict';

// On to the line from beside it. Pure.
//   isBeside(p, on, way)       so near the line, and so nearly along it, that a turn towards it and one back may get it there
//   onTo(p, on, way, radius)   { places, long, deg, onM }: one turn towards it and one back, of that radius; where it is on the line comes out of that. onM: so far past `on`. null: no such way
// p: a jet's place. on { f, r, h }: a point of the line and which way it goes there. way: 1 ahead, -1 back.

const { swingM } = require('./way-tug.js');

const NEAR_M = 14, NEAR_DEG = 75, ARC_M = 1.5, MOST_DEG = 90;
const rad = (d) => d * Math.PI / 180, mod = (d) => ((d % 360) + 360) % 360;

/** Where it is, seen from the line: ahead, to the right, turned to the right. */
function seen(p, on, way) {
  const u = Math.cos(rad(on.h)), v = Math.sin(rad(on.h)), f = p.f - on.f, r = p.r - on.r;
  return { x: f * u + r * v, y: r * u - f * v, e: mod(p.h + (way > 0 ? 0 : 180) - on.h + 180) - 180 };
}

const isBeside = (p, on, way) => { const { y, e } = seen(p, on, way); return Math.abs(y) <= NEAR_M && Math.abs(e) <= NEAR_DEG; };

function onTo(p, on, way, radius) {
  const { x, y, e } = seen(p, on, way), u = Math.cos(rad(on.h)), v = Math.sin(rad(on.h)); let best = null;
  for (const s of [1, -1]) { // first to the right, or to the left
    const across = y + s * radius * (1 + Math.cos(rad(e))), between = swingM(1 / radius, -1 / radius), far = Math.hypot(2 * radius, between); if (Math.abs(across) > far) continue; // a straight between the two, for the tug to get to the other side
    const c = { x: x - s * radius * Math.sin(rad(e)), y: y + s * radius * Math.cos(rad(e)) }, along = Math.sqrt(far * far - across * across);
    const g = (Math.atan2(-across, along) + s * Math.atan2(2 * radius, between)) * 180 / Math.PI, turns = [mod(s * (g - e)), mod(s * g)].map(d => (d > 359.999 ? 0 : d)); if (turns.some(d => d > MOST_DEG)) continue;
    if (!best || turns[0] + turns[1] < best.deg) best = { s, c, g, turns, between, deg: turns[0] + turns[1], endX: c.x + along };
  }
  if (!best) return null;
  const { s, c, turns, endX, between } = best, places = [], at = (px, py, h, side) => places.push({ k: way * side / radius, f: on.f + px * u - py * v, r: on.r + px * v + py * u, h: on.h + h + (way > 0 ? 0 : 180) });
  const arc = (cx, cy, side, from, deg) => { const n = Math.ceil(rad(deg) * radius / ARC_M); for (let i = 1; i <= n; i += 1) { const h = from + side * deg * i / n; at(cx + side * radius * Math.sin(rad(h)), cy - side * radius * Math.cos(rad(h)), h, side); } };
  arc(c.x, c.y, s, e, turns[0]);
  { const h = e + s * turns[0], a = c.x + s * radius * Math.sin(rad(h)), b = c.y - s * radius * Math.cos(rad(h)), n = Math.ceil(between / ARC_M); for (let i = 1; i <= n; i += 1) at(a + between * i / n * Math.cos(rad(h)), b + between * i / n * Math.sin(rad(h)), h, 0); }
  arc(endX, -s * radius, -s, e + s * turns[0], turns[1]);
  return { places, long: rad(best.deg) * radius + between, deg: best.deg, onM: endX };
}

module.exports = { isBeside, onTo };
