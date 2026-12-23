// The open maps and what is saved of them (docs/superpowers/plans/2026-12-23-map-panels-1-several-maps.md, Task 1).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as views from '../app/public/js/maps/views.js';
import { MAX_MAPS, cleanPlace, isMapId, mapTitle, migrateMapPanels, nextMapId } from '../app/public/js/maps/saved-maps.js';

const stubMap = () => { const given = {}; return { given, getSource: (id) => (id === 'gone' ? undefined : { setData: (d) => { given[id] = d; } }) }; };
const open = (id, ready = true) => { const v = views.createView({ id, container: null, map: stubMap() }); v.ready = ready; views.addView(v); return v; };

test('a new map takes the lowest free id, and there are at most eight', () => {
  assert.equal(nextMapId([]), 'map');
  assert.equal(nextMapId(['map', 'map-3']), 'map-2');
  const all = [];
  for (let id; (id = nextMapId(all));) all.push(id);
  assert.equal(all.length, MAX_MAPS);
  assert.ok(all.every(isMapId));
  assert.ok(!isMapId('map-9') && !isMapId('track'));
  assert.deepEqual([mapTitle('map'), mapTitle('map-2')], ['MAP', 'MAP 2']);
});

test('a saved place that is none is refused', () => {
  assert.deepEqual(cleanPlace({ center: [35.4, 37], zoom: 7.5, other: 1 }), { center: [35.4, 37], zoom: 7.5 });
  for (const bad of [null, undefined, 'x', {}, { center: [35, 37] }, { center: ['35', 37], zoom: 7 }, { center: [35, NaN], zoom: 7 },
    { center: [35, 91], zoom: 7 }, { center: [35, 37], zoom: 99 }, { center: [35, 37], zoom: -1 }]) assert.equal(cleanPlace(bad), null);
});

test('a layout saved with the map that could not be closed gets a normal tab, and nothing else changes', () => {
  const track = { id: 'track', contentComponent: 'track', title: 'TRACK INFO' };
  const layout = { grid: { root: 1 }, panels: { map: { id: 'map', contentComponent: 'map', tabComponent: 'no-close', title: 'map' }, track: { ...track } } };
  assert.deepEqual(migrateMapPanels(layout), { grid: { root: 1 }, panels: { map: { id: 'map', contentComponent: 'map', title: 'MAP' }, track } });
  assert.equal(migrateMapPanels(null), null);
});

test('data goes to every map that is ready and has the source', () => {
  const a = open('map'), b = open('map-2'), loading = open('map-3', false);
  views.setSourceData('units', 1); views.setSourceData('gone', 2);
  assert.deepEqual([a.map.given, b.map.given, loading.map.given], [{ units: 1 }, { units: 1 }, {}]);
  for (const v of [a, b, loading]) views.removeView(v);
  views.setSourceData('units', 3);
  assert.deepEqual(a.map.given, { units: 1 }, 'a closed map is not drawn on');
});

test('the last used map is one that is still open', () => {
  assert.equal(views.lastUsedView(), null);
  const a = open('map'), b = open('map-2');
  assert.equal(views.lastUsedView(), a);
  views.useView(b);
  assert.equal(views.lastUsedView(), b);
  views.removeView(b);
  assert.equal(views.lastUsedView(), a);
  views.removeView(a);
});

test('a track that is gone is forgotten on every map', () => {
  const a = open('map'), b = open('map-2');
  for (const v of [a, b]) { v.labelOffsets.set('7', [1, 1]); v.labelOffsets.set('8', [1, 1]); }
  views.forgetLabel('7');
  assert.deepEqual([[...a.labelOffsets.keys()], [...b.labelOffsets.keys()]], [['8'], ['8']]);
  views.forgetLabels();
  assert.equal(a.labelOffsets.size + b.labelOffsets.size, 0);
  views.removeView(a); views.removeView(b);
});
