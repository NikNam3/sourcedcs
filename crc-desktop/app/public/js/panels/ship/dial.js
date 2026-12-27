'use strict';

// Lines and bands on a dial of a ship's panel: degrees clockwise from the top, y down. Pure text of SVG paths.

const RAD = Math.PI / 180;
export const fixed = (v) => v.toFixed(1);
/** Degrees from -180 to 180. */
export const turnOf = (d) => ((d % 360) + 540) % 360 - 180;
export const point = (cx, cy, r, deg) => ({ x: cx + r * Math.sin(deg * RAD), y: cy - r * Math.cos(deg * RAD) });
export function onDial(cx, cy, r, deg) {
  const { x, y } = point(cx, cy, r, deg);
  return `${fixed(x)} ${fixed(y)}`;
}
/** A band between two radii, from one angle on to the other. */
export function band(cx, cy, outer, inner, from, to) {
  const large = to - from > 180 ? 1 : 0;
  return `M${onDial(cx, cy, outer, from)}A${outer} ${outer} 0 ${large} 1 ${onDial(cx, cy, outer, to)}L${onDial(cx, cy, inner, to)}A${inner} ${inner} 0 ${large} 0 ${onDial(cx, cy, inner, from)}Z`;
}
