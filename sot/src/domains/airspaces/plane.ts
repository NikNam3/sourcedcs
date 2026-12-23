// Flat geometry for outlines: nautical miles on a local projection about a point, good to far below what a controller
// can read at the size of a training area. Ported from crc-sync's airspace/containment.js and jurisdiction.js.

export type Point = [number, number]; // [lat, lon], WGS84 decimal degrees
export type Xy = { x: number; y: number }; // NM east and north

const NM_PER_DEGREE = 60;

export type Projection = { to: (point: Point) => Xy; from: (at: Xy) => Point };

export function projectionAt([lat0, lon0]: Point): Projection {
  const shrink = Math.cos((lat0 * Math.PI) / 180);
  return {
    to: ([lat, lon]) => ({ x: (lon - lon0) * shrink * NM_PER_DEGREE, y: (lat - lat0) * NM_PER_DEGREE }),
    from: ({ x, y }) => [lat0 + y / NM_PER_DEGREE, lon0 + x / (shrink * NM_PER_DEGREE)],
  };
}

/** Above 0 when `p` is left of the line a to b, below 0 when it is right of it. */
export function cross(a: Xy, b: Xy, p: Xy): number {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

/** The edges of a ring, which closes itself. */
export function edgesOf(ring: readonly Xy[]): [Xy, Xy][] {
  return ring.map((a, i): [Xy, Xy] => [a, ring[(i + 1) % ring.length] ?? a]);
}

function inBox(a: Xy, b: Xy, p: Xy): boolean {
  return (
    Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y)
  );
}

function segmentsMeet([a, b]: [Xy, Xy], [c, d]: [Xy, Xy]): boolean {
  const [o1, o2, o3, o4] = [cross(a, b, c), cross(a, b, d), cross(c, d, a), cross(c, d, b)];
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  return (
    (o1 === 0 && inBox(a, b, c)) ||
    (o2 === 0 && inBox(a, b, d)) ||
    (o3 === 0 && inBox(c, d, a)) ||
    (o4 === 0 && inBox(c, d, b))
  );
}

/** Do two edges that are not neighbours cross or touch? */
export function crossesItself(points: readonly Point[]): boolean {
  const middle: Point = [
    points.reduce((sum, [lat]) => sum + lat, 0) / points.length,
    points.reduce((sum, [, lon]) => sum + lon, 0) / points.length,
  ];
  const edges = edgesOf(points.map(projectionAt(middle).to));
  return edges.some((edge, i) =>
    edges.some((other, j) => {
      const neighbours = j === i + 1 || (i === 0 && j === edges.length - 1);
      return j > i && !neighbours && segmentsMeet(edge, other);
    }),
  );
}

/** A plane region: an outline minus its holes. */
export type Region = { outer: readonly Xy[]; holes: readonly (readonly Xy[])[] };

const ON_EDGE_NM = 1e-6; // this close to an edge is on it
const PROBE_NM = 1e-3; // how far from a corner a region is probed

function distanceToSegment(p: Xy, [a, b]: [Xy, Xy]): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length2 = dx * dx + dy * dy;
  const along = length2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2;
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function isInRing(p: Xy, ring: readonly Xy[]): boolean {
  const crossings = edgesOf(ring).filter(
    ([a, b]) => a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x,
  );
  return crossings.length % 2 === 1;
}

function isOnRing(p: Xy, ring: readonly Xy[]): boolean {
  return edgesOf(ring).some((edge) => distanceToSegment(p, edge) <= ON_EDGE_NM);
}

/** Inside the outline, in no hole, and on no edge. */
function isStrictlyInside(p: Xy, { outer, holes }: Region): boolean {
  if (!isInRing(p, outer) || isOnRing(p, outer)) return false;
  return !holes.some((hole) => isInRing(p, hole) || isOnRing(p, hole));
}

function crossingOf([a, b]: [Xy, Xy], [c, d]: [Xy, Xy]): Xy | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t < 0 || t > 1 || u < 0 || u > 1 ? null : { x: a.x + r.x * t, y: a.y + r.y * t };
}

type Box = { x0: number; x1: number; y0: number; y1: number };

function boxOf(points: readonly Xy[]): Box {
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

function boxesMeet(p: Box, q: Box): boolean {
  return p.x0 <= q.x1 && q.x0 <= p.x1 && p.y0 <= q.y1 && q.y0 <= p.y1;
}

/** What two outlines' boxes have in common, a hair wider; null when nothing. */
function commonBox(a: Box, b: Box): Box | null {
  if (!boxesMeet(a, b)) return null;
  return {
    x0: Math.max(a.x0, b.x0) - PROBE_NM,
    x1: Math.min(a.x1, b.x1) + PROBE_NM,
    y0: Math.max(a.y0, b.y0) - PROBE_NM,
    y1: Math.min(a.y1, b.y1) + PROBE_NM,
  };
}

function crossingsOf(edges: readonly [Xy, Xy][]): Xy[] {
  const boxes = edges.map((edge) => ({ edge, box: boxOf(edge) }));
  return boxes.flatMap((p, i) =>
    boxes.slice(i + 1).flatMap((q) => (boxesMeet(p.box, q.box) ? (crossingOf(p.edge, q.edge) ?? []) : [])),
  );
}

/** The directions in which edges leave the corner `c`, in order. */
function directionsFrom(c: Xy, edges: readonly [Xy, Xy][]): number[] {
  const near = ON_EDGE_NM * 10;
  const towards = (p: Xy, q: Xy): number => Math.atan2(q.y - p.y, q.x - p.x);
  return edges
    .flatMap(([a, b]) => {
      if (Math.hypot(c.x - a.x, c.y - a.y) <= near) return [towards(a, b)];
      if (Math.hypot(c.x - b.x, c.y - b.y) <= near) return [towards(b, a)];
      return distanceToSegment(c, [a, b]) <= near ? [towards(a, b), towards(b, a)] : [];
    })
    .sort((x, y) => x - y);
}

/**
 * Do two regions share any area? Every face the edges cut the plane into has a corner, a ring's own or a crossing. So
 * probing a hair into each wedge around every corner finds a point inside both regions whenever there is one. Touching
 * along an edge or at a point is not sharing. Such a face lies in both outlines' boxes, so only what is there is looked at.
 */
export function shareArea(a: Region, b: Region): boolean {
  const rings = [a.outer, ...a.holes, b.outer, ...b.holes];
  const common = commonBox(boxOf(a.outer), boxOf(b.outer));
  if (common === null) return false;
  const edges = rings.flatMap(edgesOf).filter((edge) => boxesMeet(boxOf(edge), common));
  const corners = rings.flat().filter((p) => boxesMeet(boxOf([p]), common));
  return [...corners, ...crossingsOf(edges)].some((corner) => {
    const directions = directionsFrom(corner, edges);
    return directions.some((from, i) => {
      const to = directions[i + 1] ?? (directions[0] ?? 0) + 2 * Math.PI;
      if (to - from < 1e-9) return false;
      const middle = (from + to) / 2;
      const probe = { x: corner.x + PROBE_NM * Math.cos(middle), y: corner.y + PROBE_NM * Math.sin(middle) };
      return isStrictlyInside(probe, a) && isStrictlyInside(probe, b);
    });
  });
}
