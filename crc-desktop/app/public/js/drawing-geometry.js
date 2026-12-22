'use strict';
import { projectPos } from './geo.js';

/** The map geometry of one mission drawing (a circle as a 64-sided polygon), or null for a text box or a drawing with no shape. */
export function drawingGeometry(d) {
  if (!d || d.primitiveType === 'TextBox') return null;
  if (d.polygonMode === 'circle' && d.lat != null && d.radius) {
    const coords = [];
    for (let i = 0; i <= 64; i++) {
      const [lat, lon] = projectPos(d.lat, d.lon, (i / 64) * 360, d.radius);
      coords.push([lon, lat]);
    }
    return { type: 'Polygon', coordinates: [coords] };
  }
  if (!d.points || d.points.length < 2) return null;
  const coords = d.points.map(p => [p.lon, p.lat]);
  // Closed if explicitly flagged or it's a polygon primitive (not a plain line)
  if ((d.closed || d.primitiveType === 'Polygon') && coords.length >= 3) {
    const ring = [...coords];
    const a = ring[0], b = ring[ring.length - 1];
    if (a[0] !== b[0] || a[1] !== b[1]) ring.push(a);
    return { type: 'Polygon', coordinates: [ring] };
  }
  return { type: 'LineString', coordinates: coords };
}
