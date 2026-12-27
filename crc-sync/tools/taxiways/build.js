#!/usr/bin/env node
'use strict';

// Builds a field's taxiway network, config/ground/<field>.json (docs/adr/0221), by hand:
//   node tools/taxiways/build.js --field LTAG --osm osm.json --spots spots.json --shift 0,15 --out config/ground/LTAG.json
// `--osm` an Overpass answer with the field's `aeroway` ways (`out geom`), `--spots` DCS's parking places as `[{ id, name, lat, lon,
// widthM, lengthM, plane, shelter, lastChance }]` (`id` its Term_Index, `name` the number painted there), `--shift` how far DCS's field lies from the real one, metres true north and east. OpenStreetMap's lines
// share their nodes where they meet, which is what makes them a network. A way tagged abandoned is left out. How the two files are
// made: infra/RUNBOOK.md, "A field's taxiways".

const fs = require('fs');
const { parseArgs } = require('util');
const { networkOf } = require('./network-of.js');

const { values } = parseArgs({ options: { field: { type: 'string' }, osm: { type: 'string' }, spots: { type: 'string' }, shift: { type: 'string' }, out: { type: 'string' } } });
const missing = ['field', 'osm', 'spots', 'shift', 'out'].find(k => !values[k]);
const shift = (values.shift ?? '').split(',').map(Number);
if (missing || shift.length !== 2 || !shift.every(Number.isFinite)) {
  console.error(`missing or wrong: --${missing ?? 'shift north,east'}`);
  process.exit(2);
}
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const network = networkOf({ field: values.field, elements: read(values.osm).elements, spots: read(values.spots), shift: { northM: shift[0], eastM: shift[1] } });
// its last chance rows are written by hand (src/ground/last-chance.js): a new build keeps them
const rows = fs.existsSync(values.out) ? read(values.out).lastChance : undefined;
const list = (rows) => `[\n${rows.map(r => `    ${JSON.stringify(r)}`).join(',\n')}\n  ]`;
fs.writeFileSync(values.out, `{\n  "field": ${JSON.stringify(network.field)},\n  "source": ${JSON.stringify(network.source)},\n  "nodes": ${list(network.nodes)},\n  "ways": ${list(network.ways)},\n${rows ? `  "lastChance": ${list(rows)},\n` : ''}  "spots": ${list(network.spots)}\n}\n`);
console.log(`${network.nodes.length} nodes, ${network.ways.length} ways, ${network.spots.length} spots`);
