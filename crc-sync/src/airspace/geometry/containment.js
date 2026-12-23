'use strict';

// Is a point inside an outline (docs/wip/DES-AIRSPACE.md §5.1)? The horizontal question only; limits.js answers the vertical
// one. Outlines are the SOT's: a POLYGON of `[lat, lon]` points, or a CIRCLE with an optional cut. Distances are nautical
// miles on a local equirectangular projection about the shape: at the size of a MOA or a route leg the error is far below
// anything a controller can read. An edge counts as inside. Pure.

const NM_PER_DEGREE = 60;           // one degree of latitude
const EDGE_NM = 1e-6;               // this close to an edge is on it

/** A projection about `[lat0, lon0]`: `[lat, lon]` to `{ x, y }`, NM east and north. */
function projector([lat0, lon0]) {
  const k = Math.cos((lat0 * Math.PI) / 180);
  return ([lat, lon]) => ({ x: (lon - lon0) * k * NM_PER_DEGREE, y: (lat - lat0) * NM_PER_DEGREE });
}

const mean = (points, i) => points.reduce((sum, p) => sum + p[i], 0) / points.length;

function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** An outline ready to ask, by its points: they are the SOT's record, replaced as a whole when it changes. */
const PREPARED = new WeakMap();

/** The projection about the outline, its ring in it, and the box round the ring, its edge included. */
function prepared(points) {
  let shape = PREPARED.get(points);
  if (!shape) {
    const to = projector([mean(points, 0), mean(points, 1)]);
    const ring = points.map(to);
    const [xs, ys] = [ring.map(q => q.x), ring.map(q => q.y)];
    shape = { to, ring, minX: Math.min(...xs) - EDGE_NM, maxX: Math.max(...xs) + EDGE_NM, minY: Math.min(...ys) - EDGE_NM, maxY: Math.max(...ys) + EDGE_NM };
    PREPARED.set(points, shape);
  }
  return shape;
}

function inPolygon(point, points) {
  const { to, ring, minX, maxX, minY, maxY } = prepared(points);
  const p = to(point);
  if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (distToSegment(p, a, b) <= EDGE_NM) return true;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** A circle without the part left of its cut's line. */
function inCircle(point, { centre, radiusNm, cut }) {
  const to = projector([centre.lat, centre.lon]);
  const p = to(point);
  if (Math.hypot(p.x, p.y) > radiusNm + EDGE_NM) return false;
  if (!cut) return true;
  const [a, b] = [to(cut.from), to(cut.to)];
  const left = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  return left / (Math.hypot(b.x - a.x, b.y - a.y) || 1) <= EDGE_NM;
}

/**
 * @param {object|null} geometry the SOT's
 * @param {[number, number]} point `[lat, lon]`
 * @returns {boolean|null} null when there is no outline to judge by
 */
function insideOutline(geometry, point) {
  if (geometry?.source === 'CIRCLE') return inCircle(point, geometry);
  if (geometry?.source !== 'POLYGON' || geometry.points.length < 3) return null;
  return inPolygon(point, geometry.points);
}

/**
 * The box round an outline in degrees, its edge included; null when there is no outline.
 * @returns {{ south: number, north: number, west: number, east: number }|null}
 */
function boxOf(geometry) {
  const edge = EDGE_NM / NM_PER_DEGREE * 2;
  if (geometry?.source === 'CIRCLE') {
    const { centre: { lat, lon }, radiusNm } = geometry;
    const up = radiusNm / NM_PER_DEGREE;
    const across = up / Math.cos((lat * Math.PI) / 180);
    return { south: lat - up - edge, north: lat + up + edge, west: lon - across - edge, east: lon + across + edge };
  }
  if (geometry?.source !== 'POLYGON' || geometry.points.length < 3) return null;
  const { points } = geometry;
  const [lats, lons] = [points.map(q => q[0]), points.map(q => q[1])];
  return { south: Math.min(...lats) - edge, north: Math.max(...lats) + edge, west: Math.min(...lons) - edge, east: Math.max(...lons) + edge };
}

/** The middle of an outline, `[lat, lon]`: a circle's centre, the mean of a polygon's points. */
const middleOf = (geometry) => (geometry.source === 'CIRCLE' ? [geometry.centre.lat, geometry.centre.lon] : [mean(geometry.points, 0), mean(geometry.points, 1)]);

/** The legs of a ROUTE area whose corridor holds `point`; the last entry is the exit fix and no leg. */
function legsHolding({ legs, defaultWidthNm }, point) {
  return legs.slice(0, -1).filter((leg, i) => {
    const [a, b] = [leg.fix, legs[i + 1].fix];
    const to = projector([(a.lat + b.lat) / 2, (a.lon + b.lon) / 2]);
    return distToSegment(to(point), to([a.lat, a.lon]), to([b.lat, b.lon])) <= (leg.widthNm ?? defaultWidthNm) / 2;
  });
}

module.exports = { boxOf, middleOf, insideOutline, legsHolding };
