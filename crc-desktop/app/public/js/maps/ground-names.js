'use strict';

// Where the taxiways' and aprons' names stand on a Ground map (docs/adr/0201). MapLibre places a line's name at a fixed distance from the
// line's start, which is its far end when zoomed out, and an apron's in the middle of what one basemap tile holds of it. Here the pieces of
// the tiles are put together again: a name stands in the middle of its taxiway, a long one has several evenly, and an apron's in the middle.

import { AERODROME_SOURCE } from '../airport-surface.js';
import { haversineM } from '../geo.js';

const SPACING_PX = 300; // between the names along one taxiway
const CHAR_PX = 7;      // a taxiway shorter than its name has none
const JOINS_M = 4;      // two tiles round the point where a taxiway leaves one and enters the other

const metres = (a, b) => haversineM(a[1], a[0], b[1], b[0]);
const lonAt = (x, z) => (x / 2 ** z) * 360 - 180;
const latAt = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;

/** The sides of a tile: `[axis, limit, sign]`, a point being inside where (p[axis] - limit) * sign is not negative. */
const sidesOf = ({ z, x, y }) => [[0, lonAt(x, z), 1], [0, lonAt(x + 1, z), -1], [1, latAt(y + 1, z), 1], [1, latAt(y, z), -1]];

function crossing(p, q, axis, at) {
  const t = (at - p[axis]) / (q[axis] - p[axis]);
  const r = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  r[axis] = at; // the neighbouring tile's piece ends on the same value
  return r;
}

/** The parts of a line within the sides. A tile holds a little of its neighbours, which would count twice. */
function clipLine(line, sides) {
  return sides.reduce((lines, [axis, at, sign]) => lines.flatMap((l) => {
    const parts = [[]], inside = (p) => (p[axis] - at) * sign >= 0;
    l.forEach((p, i) => {
      if (i && inside(p) !== inside(l[i - 1])) parts.at(-1).push(crossing(l[i - 1], p, axis, at));
      if (inside(p)) parts.at(-1).push(p); else if (parts.at(-1).length) parts.push([]);
    });
    return parts.filter(part => part.length > 1);
  }), [line]);
}

/** A closed ring within the sides, closed again; empty when nothing of it is. */
function clipRing(ring, sides) {
  return sides.reduce((r, [axis, at, sign]) => {
    const out = [], inside = (p) => (p[axis] - at) * sign >= 0;
    r.forEach((p, i) => {
      if (i && inside(p) !== inside(r[i - 1])) out.push(crossing(r[i - 1], p, axis, at));
      if (i && inside(p)) out.push(p);
    });
    return out.length ? [...out, out[0]] : [];
  }, ring);
}

const joins = (a, b) => metres(a, b) <= JOINS_M;
/** `a` and `b` as one line, or null when no end of one is at an end of the other. */
function joined(a, b) {
  if (joins(a.at(-1), b[0])) return [...a, ...b.slice(1)];
  if (joins(a.at(-1), b.at(-1))) return [...a, ...[...b].reverse().slice(1)];
  if (joins(a[0], b.at(-1))) return [...b, ...a.slice(1)];
  if (joins(a[0], b[0])) return [...[...a].reverse(), ...b.slice(1)];
  return null;
}
function joinAll(lines) {
  const left = [...lines], whole = [];
  while (left.length) {
    let line = left.shift();
    for (let i = 0; i < left.length;) {
      const longer = joined(line, left[i]);
      if (longer) { line = longer; left.splice(i, 1); i = 0; } else i++;
    }
    whole.push(line);
  }
  return whole;
}

/** The points of one taxiway's names. */
function alongLine(line, name, mPerPx) {
  const lengths = line.slice(1).map((p, i) => metres(line[i], p)), whole = lengths.reduce((a, b) => a + b, 0);
  if (whole < name.length * CHAR_PX * mPerPx) return [];
  const n = Math.max(1, Math.round(whole / (SPACING_PX * mPerPx)));
  return Array.from({ length: n }, (_, k) => {
    let rest = ((k + 0.5) / n) * whole, i = 0;
    while (i < lengths.length - 1 && rest > lengths[i]) rest -= lengths[i++];
    const t = lengths[i] ? rest / lengths[i] : 0;
    return [0, 1].map(axis => line[i][axis] + (line[i + 1][axis] - line[i][axis]) * t);
  });
}

const boxOf = (ring) => [0, 1].map(axis => [Math.min(...ring.map(p => p[axis])), Math.max(...ring.map(p => p[axis]))]);
const touch = (a, b) => { const [p, q] = [boxOf(a), boxOf(b)]; return [0, 1].every(axis => p[axis][0] <= q[axis][1] && q[axis][0] <= p[axis][1]); };
/** The rings that belong to one apron, together: those of neighbouring tiles that meet. Two in one tile are two aprons of the same name. */
function aprons(pieces) {
  const out = [];
  for (const piece of pieces) {
    const mine = out.filter(g => g.some(p => p.tile !== piece.tile && touch(p.ring, piece.ring)));
    for (const g of mine) out.splice(out.indexOf(g), 1);
    out.push([...mine.flat(), piece]);
  }
  return out.map(g => g.map(p => p.ring));
}

/** Where a horizontal line at `lat` runs through a ring: `[from, to]` each. */
function spans(ring, lat) {
  const xs = ring.slice(1).flatMap((p, i) => ((p[1] > lat) !== (ring[i][1] > lat) ? [crossing(ring[i], p, 1, lat)[0]] : [])).sort((a, b) => a - b);
  return xs.flatMap((x, i) => (i % 2 ? [[xs[i - 1], x]] : []));
}

/** The middle of an apron; of one bent round its own middle, the middle of its widest part there. */
function middleOf(rings) {
  const [ox, oy] = rings[0][0];
  let area = 0, x = 0, y = 0;
  for (const ring of rings) {
    let a = 0, rx = 0, ry = 0;
    for (let i = 1; i < ring.length; i++) {
      const [px, py] = [ring[i - 1][0] - ox, ring[i - 1][1] - oy], [qx, qy] = [ring[i][0] - ox, ring[i][1] - oy], c = px * qy - qx * py;
      a += c; rx += (px + qx) * c; ry += (py + qy) * c;
    }
    const turn = Math.sign(a); // whichever way the ring runs
    area += a * turn; x += rx * turn; y += ry * turn;
  }
  if (!area) return null;
  const lon = ox + x / (3 * area), lat = oy + y / (3 * area);
  const across = rings.flatMap(r => spans(r, lat));
  if (!across.length || across.some(([from, to]) => from <= lon && lon <= to)) return [lon, lat];
  const [from, to] = across.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
  return [(from + to) / 2, lat];
}

/** The named taxiways and aprons of one tile's features, cut to the tile. */
export function piecesOf(features) {
  return features.flatMap((f) => {
    const { ref: name, class: is } = f.properties, { type, coordinates } = name && ['taxiway', 'apron'].includes(is) ? f.geometry : {};
    const sides = type && sidesOf(f.tile), each = type?.startsWith('Multi') ? coordinates : [coordinates];
    if (is === 'taxiway' && type?.endsWith('LineString')) return each.flatMap(l => clipLine(l, sides)).map(line => ({ name, line }));
    if (is === 'apron' && type?.endsWith('Polygon')) return each.map(p => clipRing(p[0], sides)).filter(r => r.length).map(ring => ({ name, ring, tile: `${f.tile.x}/${f.tile.y}` }));
    return [];
  });
}

/** @param {object[]} pieces of all tiles of one zoom @param {number} mPerPx metres to a pixel @returns {object} the names as GeoJSON points */
export function groundNames(pieces, mPerPx) {
  const of = (key, name) => pieces.filter(p => p.name === name && p[key]);
  const points = [...new Set(pieces.map(p => p.name))].flatMap(name => [
    ...joinAll(of('line', name).map(p => p.line)).flatMap(line => alongLine(line, name, mPerPx)),
    ...aprons(of('ring', name)).map(middleOf).filter(Boolean),
  ].map(at => ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: at } })));
  return { type: 'FeatureCollection', features: points };
}

const M_PER_PX_AT_0 = 78271.517;

/** Keeps a map's `ground-names` source as its basemap tiles come. A tile once seen is kept, so zooming in does not cut an apron. */
export function followGroundNames(map) {
  const seen = new Map(); // zoom -> tile -> its pieces
  let last = '';
  const draw = () => {
    const tiles = new Map();
    for (const f of map.querySourceFeatures(AERODROME_SOURCE, { sourceLayer: 'aeroway' })) {
      const key = `${f.tile.z}/${f.tile.x}/${f.tile.y}`;
      tiles.set(key, [...(tiles.get(key) ?? []), f]);
    }
    for (const [key, features] of tiles) {
      const { z } = features[0].tile;
      if (!seen.has(z)) seen.set(z, new Map());
      seen.get(z).set(key, piecesOf(features));
    }
    const zoom = Math.floor(map.getZoom()), known = [...seen.keys()].sort((a, b) => a - b);
    if (!known.length) return;
    const z = known.filter(k => k <= zoom).at(-1) ?? known[0];
    const mPerPx = (M_PER_PX_AT_0 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / 2 ** zoom;
    const names = groundNames([...seen.get(z).values()].flat(), mPerPx), now = JSON.stringify(names);
    if (now === last) return;
    last = now;
    map.getSource('ground-names').setData(names);
  };
  map.on('sourcedata', (e) => { if (e.sourceId === AERODROME_SOURCE && e.tile) draw(); });
  map.on('moveend', draw);
  draw();
}
