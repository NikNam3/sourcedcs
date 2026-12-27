'use strict';

// OpenStreetMap's ways of an airfield as a taxiway network (src/ground/network.js reads it). Pure.

const M_PER_DEG = 111_195;
const STRAIGHT_M = 0.25; // a node nearer than this to the line of its neighbours says nothing
const EDGE_M = Object.freeze([22, 40]); // from the middle of the runway: where a taxiway's own line ends
const FACING_M = 8;
const OFF = Object.freeze(['yes', 'true']);

/** A taxiway's name as a controller types it: one word (`GOLF` for "Golf Loop"), and no number, which is a runway's. */
const nameOf = (ref) => { const word = ref.toUpperCase().replace(/ LOOP$/, '').replace(/\s+/g, ''); return /^\d/.test(word) ? null : word; };

const round = (deg) => Number(deg.toFixed(7));

/** Distance in metres of `p` from the line a-b; places as `{ lat, lon }`. */
function offLineM(p, a, b) {
  const k = Math.cos(a.lat * Math.PI / 180);
  const at = (q) => [(q.lon - a.lon) * k * M_PER_DEG, (q.lat - a.lat) * M_PER_DEG];
  const [[px, py], [bx, by]] = [at(p), at(b)];
  const len2 = bx * bx + by * by;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len2));
  return Math.hypot(px - t * bx, py - t * by);
}

/** The nodes of a line worth keeping: its ends, the kept ones, and those that bend it (Douglas-Peucker). */
function simplified(ids, places, isKept) {
  const out = [ids[0]];
  const walk = (from, to) => {
    let far = -1; let most = STRAIGHT_M;
    for (let i = from + 1; i < to; i++) {
      const off = isKept(ids[i]) ? Infinity : offLineM(places.get(ids[i]), places.get(ids[from]), places.get(ids[to]));
      if (off > most) { most = off; far = i; }
    }
    if (far >= 0) { walk(from, far); walk(far, to); } else out.push(ids[to]);
  };
  walk(0, ids.length - 1);
  return out;
}

/**
 * Straight over a runway where a taxiway reaches it from both sides: OpenStreetMap draws only the curves onto it there.
 * @param {{ lat, lon }[][]} runways @param {Map<number, { lat, lon }>} places the taxiways' nodes
 * @returns {number[][]} pairs of nodes
 */
function crossingsOf(runways, places) {
  const pairs = [];
  for (const [a, b] of runways.map(r => [r[0], r.at(-1)])) {
    const k = Math.cos(a.lat * Math.PI / 180);
    const [ux, uy] = [(b.lon - a.lon) * k * M_PER_DEG, (b.lat - a.lat) * M_PER_DEG];
    const len = Math.hypot(ux, uy);
    const at = ([id, p]) => {
      const [x, y] = [(p.lon - a.lon) * k * M_PER_DEG, (p.lat - a.lat) * M_PER_DEG];
      return { id, along: (x * ux + y * uy) / len, across: (y * ux - x * uy) / len };
    };
    const beside = [...places].map(at).filter(p => p.along > -200 && p.along < len + 200 && Math.abs(p.across) > EDGE_M[0] && Math.abs(p.across) < EDGE_M[1]);
    for (const l of beside.filter(p => p.across > 0)) {
      const r = beside.filter(p => p.across < 0 && Math.abs(p.along - l.along) < FACING_M).sort((p, q) => Math.abs(p.along - l.along) - Math.abs(q.along - l.along))[0];
      if (r && !pairs.some(p => p[1] === r.id)) pairs.push([l.id, r.id]);
    }
  }
  return pairs;
}

/**
 * @param {{ field: string, elements: object[], spots: object[], shift: { northM: number, eastM: number } }} d
 * @returns {{ field, source, nodes: [number, number][], ways: { name: string|null, at: number[] }[], spots: object[] }}
 */
function networkOf({ field, elements, spots, shift }) {
  const ways = elements.filter(e => e.type === 'way' && ['taxiway', 'taxilane'].includes(e.tags?.aeroway) && !OFF.includes(e.tags.abandoned));
  const moved = ({ lat, lon }) => ({ lat: lat + shift.northM / M_PER_DEG, lon: lon + shift.eastM / (M_PER_DEG * Math.cos(lat * Math.PI / 180)) });
  const runways = elements.filter(e => e.type === 'way' && e.tags?.aeroway === 'runway').map(r => r.geometry.map(moved));
  const places = new Map();
  for (const w of ways) {
    w.nodes.forEach((id, i) => places.set(id, moved(w.geometry[i])));
  }
  const uses = new Map();
  for (const w of ways) for (const id of w.nodes) uses.set(id, (uses.get(id) ?? 0) + 1);
  const kept = ways.map(w => simplified(w.nodes, places, id => uses.get(id) > 1));
  const over = crossingsOf(runways, new Map([...places].filter(([id]) => kept.some(ids => ids.includes(id)))));
  const index = new Map([...new Set(kept.flat())].map((id, i) => [id, i]));
  return {
    field,
    source: 'Taxiways (c) OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright), moved to where DCS has them; parking places as DCS gives them',
    nodes: [...index.keys()].map(id => [round(places.get(id).lat), round(places.get(id).lon)]),
    ways: [...ways.map((w, i) => ({ name: w.tags.ref ? nameOf(w.tags.ref) : null, at: kept[i].map(id => index.get(id)) })), ...over.map(ids => ({ name: null, at: ids.map(id => index.get(id)) }))],
    spots: spots.filter(s => s.plane).map(({ id, name, lat, lon, widthM, lengthM, shelter, lastChance }) => ({ id, name, lat: round(lat), lon: round(lon), widthM, lengthM, ...(lastChance ? { lastChance } : {}), ...(shelter ? { shelter } : {}) })),
  };
}

module.exports = { networkOf };
