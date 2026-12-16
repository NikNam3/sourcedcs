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
