'use strict';

// The outlines the map draws airspaces with, as rings of `[lat, lon]`: a polygon, a circle with its cut, the corridor round a
// route. The server alone says what lies inside (crc-sync src/airspace/geometry/); tests/airspace-shapes.test.mjs holds the two together. Pure.

const NM_PER_DEGREE = 60;
const CIRCLE_POINTS = 128;
const ROUND = 12; // arc points per join or cap

/** NM east and north of `origin`, and back. */
function projector(origin) {
  const k = Math.cos((origin[0] * Math.PI) / 180);
  return { to: ([lat, lon]) => [(lon - origin[1]) * k * NM_PER_DEGREE, (lat - origin[0]) * NM_PER_DEGREE],
    from: ([x, y]) => [origin[0] + y / NM_PER_DEGREE, origin[1] + x / (k * NM_PER_DEGREE)] };
}
function arc(c, from, to, steps, ccw) {
  const a0 = Math.atan2(from[1] - c[1], from[0] - c[0]); let a1 = Math.atan2(to[1] - c[1], to[0] - c[0]);
  const r0 = Math.hypot(from[0] - c[0], from[1] - c[1]); const r1 = Math.hypot(to[0] - c[0], to[1] - c[1]);
  let d = a1 - a0; if (ccw && d < 0) d += 2 * Math.PI; if (!ccw && d > 0) d -= 2 * Math.PI;
  const out = [];
  for (let i = 1; i < steps; i++) { const a = a0 + (d * i) / steps; const r = r0 + ((r1 - r0) * i) / steps; out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); }
  return out;
}

/**
 * The corridor around a route as one closed ring of `[lat, lon]` (width per leg, total width; round caps and outer joins,
 * the inner side of a turn meets at the crossing). `rows` are `{lat, lon, widthNm}` (the last row's width is unused).
 */
export function corridorRing(rows, defaultWidthNm) {
  const pts = rows.filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  if (pts.length < 2) return null;
  const { to, from } = projector([pts[0].lat, pts[0].lon]);
  const P = pts.map(r => to([r.lat, r.lon]));
  const half = pts.map((r, i) => ((i < pts.length - 1 ? (r.widthNm ?? defaultWidthNm) : (pts[i - 1].widthNm ?? defaultWidthNm))) / 2);
  const legs = [];
  for (let i = 0; i < P.length - 1; i++) {
    const dx = P[i + 1][0] - P[i][0]; const dy = P[i + 1][1] - P[i][1]; const len = Math.hypot(dx, dy) || 1;
    const u = [dx / len, dy / len]; const nL = [-u[1], u[0]]; const h = half[i];
    legs.push({ u, nL, h, a: P[i], b: P[i + 1] });
  }
  const side = (sign) => { // sign +1 = left of travel, -1 = right
    const out = [];
    legs.forEach((leg, i) => {
      const s0 = [leg.a[0] + sign * leg.nL[0] * leg.h, leg.a[1] + sign * leg.nL[1] * leg.h];
      const s1 = [leg.b[0] + sign * leg.nL[0] * leg.h, leg.b[1] + sign * leg.nL[1] * leg.h];
      if (i === 0) out.push(s0);
      const next = legs[i + 1];
      if (!next) { out.push(s1); return; }
      const t0 = [next.a[0] + sign * next.nL[0] * next.h, next.a[1] + sign * next.nL[1] * next.h];
      const cross = leg.u[0] * next.u[1] - leg.u[1] * next.u[0]; // >0 = left turn
      const outer = sign > 0 ? cross < 0 : cross > 0;
      if (outer || Math.abs(cross) < 1e-9) {
        out.push(s1);
        if (Math.abs(cross) > 1e-9) out.push(...arc(leg.b, s1, t0, ROUND, sign > 0 ? false : true));
        out.push(t0);
      } else { // inner: the offset lines cross
        const t1 = [next.b[0] + sign * next.nL[0] * next.h, next.b[1] + sign * next.nL[1] * next.h];
        const d1 = [s1[0] - s0[0], s1[1] - s0[1]]; const d2 = [t1[0] - t0[0], t1[1] - t0[1]];
        const den = d1[0] * d2[1] - d1[1] * d2[0];
        if (Math.abs(den) < 1e-9) { out.push(s1, t0); return; }
        const tt = ((t0[0] - s0[0]) * d2[1] - (t0[1] - s0[1]) * d2[0]) / den;
        const uu = ((t0[0] - s0[0]) * d1[1] - (t0[1] - s0[1]) * d1[0]) / den; // the same crossing along the next offset line
        if (tt >= 0 && tt <= 1 && uu >= 0 && uu <= 1) out.push([s0[0] + d1[0] * tt, s0[1] + d1[1] * tt]);
        else out.push(s1, t0); // the offsets do not meet inside the legs (a width step on a straight run): step across
      }
    });
    return out;
  };
  const left = side(1); const right = side(-1).reverse();
  const first = legs[0]; const last = legs[legs.length - 1];
  const endCap = arc(last.b, left[left.length - 1], right[0], ROUND, false);
  const startCap = arc(first.a, right[right.length - 1], left[0], ROUND, false);
  return [...left, ...endCap, ...right, ...startCap].map(from);
}

/** The part of `ring` not left of the line from `a` to `b`. */
function cutOff(ring, a, b) {
  const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  return ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const [sp, sq] = [side(p), side(q)];
    const t = sp / (sp - sq);
    return [...(sp <= 0 ? [p] : []), ...(sp * sq < 0 ? [[p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]] : [])];
  });
}

function circleRing({ centre, radiusNm, cut }) {
  const { to, from } = projector([centre.lat, centre.lon]);
  const round = Array.from({ length: CIRCLE_POINTS }, (_, i) => {
    const t = (2 * Math.PI * i) / CIRCLE_POINTS;
    return [radiusNm * Math.sin(t), radiusNm * Math.cos(t)];
  });
  return (cut ? cutOff(round, to(cut.from), to(cut.to)) : round).map(from);
}

/** An area's outline, or null when it has none to draw. */
export function ringOf(geometry) {
  const ring = geometry?.source === 'CIRCLE' ? circleRing(geometry) : geometry?.source === 'POLYGON' ? geometry.points : [];
  return ring.length >= 3 ? ring : null;
}
