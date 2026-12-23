'use strict';

// The next point of a flight for its Center label: the fix it was sent direct to, else the end of the route leg it is nearest to. Pure.

const flat = (at, p) => [(p.lon - at.lon) * Math.cos((at.lat * Math.PI) / 180), p.lat - at.lat];

/** How far the aircraft (the origin) is from the leg a-b, in degrees of latitude. */
function offLeg([ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const along = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + dx * along, ay + dy * along);
}

/**
 * @param {{ lat: number, lon: number }} at @param {{ name: string, lat: number, lon: number }[]} points the route's known points in order
 * @returns {string} '' when fewer than two points are known
 */
export function nextPoint(at, points) {
  let best = { off: Infinity, name: '' };
  for (let i = 1; i < points.length; i++) {
    const off = offLeg(flat(at, points[i - 1]), flat(at, points[i]));
    if (off < best.off) best = { off, name: points[i].name };
  }
  return best.name;
}
