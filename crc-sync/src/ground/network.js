'use strict';

// A field's taxiways as a network (docs/adr/0221): config/ground/<field>.json, made by hand with tools/taxiways/ and read once. Places are
// metres east (x) and north (y) of the field's first runway threshold, as alerts/runway-layout.js has them, so the runways fit in. A field
// without a file has no network: its aircraft taxi as DCS likes. Strict like the other shipped files: a broken one stops start-up.
//   nodes      { x, y, lat, lon }
//   edges      by node: [{ to, name, m }], each way in both directions; `name` null for a line without one
//   pads       last chance rows, last-chance.js's
//   spots      DCS's parking places { id, name, lat, lon, x, y, widthM, lengthM, isShelter, isLastChance }, `id` DCS's Term_Index, `name` the number on them

const fs = require('fs');
const path = require('path');
const { runwayLayout } = require('../alerts/runway-layout.js');
const { localM } = require('../flight-runtime/nav.js');
const { padsOf, isPad } = require('./last-chance.js');
const { isRunwayWord } = require('../flight/grammar/runway-token.js');

const DIR = path.join(__dirname, '..', '..', 'config', 'ground');
const NAME_RE = /^[A-Z][A-Z0-9]*$/;

const isPlace = (lat, lon) => Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180;
const isSpot = (s) => Number.isInteger(s?.id) && typeof s.name === 'string' && isPlace(s.lat, s.lon) && s.widthM > 0 && s.lengthM > 0 && [s.shelter, s.lastChance].every(v => v === undefined || v === true);

/** What is wrong with a file's content, or null. */
function problemOf(json, field) {
  if (json?.field !== field) return `is not the file of ${field}`;
  if (typeof json.source !== 'string' || !json.source) return 'names no source';
  if (!Array.isArray(json.nodes) || !json.nodes.every(n => Array.isArray(n) && n.length === 2 && isPlace(...n))) return 'nodes is not a list of [lat, lon]';
  const isNode = (i) => Number.isInteger(i) && i >= 0 && i < json.nodes.length;
  const isWay = (w) => (w?.name === null || (NAME_RE.test(w?.name) && !isRunwayWord(w.name))) && Array.isArray(w.at) && w.at.length >= 2 && w.at.every(isNode);
  if (!Array.isArray(json.ways)) return 'ways is not a list';
  const way = json.ways.findIndex(w => !isWay(w));
  if (way >= 0) return `ways[${way}] is not { name, at }`;
  if (!Array.isArray(json.spots) || !json.spots.every(isSpot)) return 'spots is not a list of { id, name, lat, lon, widthM, lengthM }';
  if (json.lastChance !== undefined && !(Array.isArray(json.lastChance) && json.lastChance.every(p => isPad(p, json.spots)))) return 'lastChance is not a list of last chance rows';
  return new Set(json.spots.map(s => s.id)).size === json.spots.length ? null : 'two spots have one id';
}

/** @param {object} json the file's @param {object} layout alerts/runway-layout.js's of the field */
function networkOf(json, layout) {
  const at = (lat, lon) => ({ lat, lon, ...localM(layout.origin, { lat, lon }) });
  const nodes = json.nodes.map(([lat, lon]) => at(lat, lon));
  const edges = nodes.map(() => []);
  for (const { name, at: ids } of json.ways) {
    for (let i = 1; i < ids.length; i += 1) {
      const [a, b] = [ids[i - 1], ids[i]];
      const m = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
      edges[a].push({ to: b, name, m });
      edges[b].push({ to: a, name, m });
    }
  }
  const names = [...new Set(json.ways.map(w => w.name).filter(n => n !== null))].sort();
  const spots = json.spots.map(({ id, name, lat, lon, widthM, lengthM, shelter = false, lastChance = false }) => ({ id, name, ...at(lat, lon), widthM, lengthM, isShelter: shelter, isLastChance: lastChance }));
  return { field: json.field, origin: layout.origin, runways: layout.runways, nodes, edges, names, spots, pads: padsOf(json.lastChance ?? [], spots) };
}

/**
 * @param {{ directory: { fieldLayout(field) }, dir?: string }} d
 * @returns {{ of(field: string): object|null, fields(): string[] }} the networks of the fields that have a file and are the directory's
 */
function loadNetworks({ directory, dir = DIR }) {
  const networks = new Map();
  for (const file of fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')) : []) {
    const field = file.slice(0, -'.json'.length);
    const data = directory.fieldLayout(field);
    if (!data) continue; // a field no facility file has
    const bad = (why) => new Error(`[ground] ${path.join(dir, file)}: ${why}`);
    let json;
    try { json = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); } catch (e) { throw bad(`unreadable: ${e.message}`); }
    const problem = problemOf(json, field);
    if (problem) throw bad(problem);
    networks.set(field, networkOf(json, runwayLayout(field, data)));
  }
  return { of: (field) => networks.get(field) ?? null, fields: () => [...networks.keys()] };
}

module.exports = { loadNetworks, networkOf, problemOf };
