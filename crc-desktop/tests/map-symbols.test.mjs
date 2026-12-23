/* The position symbols stand on the middle of their target (map-layers-tracks.js), measured on the bundled font itself: MapLibre puts a
 * glyph's top at -(top + 17) of 24 above the anchor. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { addTrackLayers } from '../app/public/js/map-layers-tracks.js';
import { STAR } from '../app/public/js/scope-constants.js';

function* fields(bytes) {
  let i = 0;
  const number = () => { let n = 0, shift = 0, b; do { b = bytes[i++]; n |= (b & 127) << shift; shift += 7; } while (b & 128); return n >>> 0; };
  while (i < bytes.length) {
    const key = number();
    if ((key & 7) === 0) yield [key >> 3, number()];
    else { const length = number(); yield [key >> 3, bytes.subarray(i, i += length)]; }
  }
}
const signed = (n) => (n >>> 1) ^ -(n & 1);

/** Each character's middle and height, in text heights; above the anchor is negative. */
function inkOf(font) {
  const ink = {};
  for (const [, stack] of fields(fs.readFileSync(path.join(import.meta.dirname, '../app/public/fonts', font, '0-255.pbf')))) {
    for (const [field, value] of fields(stack)) {
      if (field !== 3) continue;
      const g = Object.fromEntries(fields(value));
      ink[String.fromCodePoint(g[1])] = { middle: (-signed(g[6] ?? 0) - 17 + (g[4] ?? 0) / 2) / 24, height: (g[4] ?? 0) / 24 };
    }
  }
  return ink;
}
const ink = inkOf('Roboto Medium'); // what the glyph route answers for Roboto Mono Medium

const layers = [];
addTrackLayers({ addSource() {}, addLayer: (l) => layers.push(l), addImage() {}, hasImage: () => false });
const { layout } = layers.find(l => l.id === 'atc-symbols');
const chosen = ([, , star, forStar, others], c) => (c === star ? forStar : others);
const down = (c) => chosen(layout['text-offset'], c)[1][1];
const size = (c) => chosen(layout['text-size'], c);

test('the star, the plus and a letter are centred on the target', () => {
  for (const c of ['*', '+', 'A', 'S']) assert.ok(Math.abs(ink[c].middle + down(c)) * size(c) < 0.6, `${c} is ${(ink[c].middle + down(c)) * size(c)} px off`);
});

test('the star is at least twice what the font draws at a letter\'s size, and stays on the disc', () => {
  assert.ok(STAR.scale >= 2);
  const disc = 2 * layers.find(l => l.id === 'atc-targets').paint['circle-radius'];
  assert.ok(ink['*'].height * size('*') <= disc, `${ink['*'].height * size('*')} px on a disc of ${disc}`);
});
