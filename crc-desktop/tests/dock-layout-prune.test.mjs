/* A saved dock layout that names a panel this build no longer has (a cut panel: the FLIGHT STRIPS `efsp`, Squawk C/S
 * `calls`) keeps the rest of the layout (end review R4 M8): the unknown views go, a group left empty goes and gives its
 * size to a neighbour, and a layout with nothing left is null (the default layout applies).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { pruneDockLayout } from '../app/public/js/dock-layout-prune.js';

const KNOWN = new Set(['map', 'track', 'radars', 'radio2', 'settings']);
const leaf = (id, views, size, activeView = views[0]) => ({ type: 'leaf', data: { views, activeView, id }, size });
const panel = (id) => ({ id, contentComponent: id, title: id.toUpperCase() });
const layoutOf = (root, ids, extra = {}) => ({
  grid: { root, width: 1400, height: 868, orientation: 'VERTICAL' },
  panels: Object.fromEntries(ids.map(id => [id, panel(id)])),
  activeGroup: '2',
  ...extra,
});

test('a layout naming only known panels comes back unchanged', () => {
  const l = layoutOf({ type: 'branch', data: [leaf('1', ['map'], 900), leaf('2', ['track', 'radars'], 500)], size: 1400 }, ['map', 'track', 'radars']);
  const { layout, dropped } = pruneDockLayout(structuredClone(l), KNOWN);
  assert.deepEqual(layout, l);
  assert.deepEqual(dropped, []);
});

test('an unknown view leaves its group and the panels table; the active view moves to one that is left', () => {
  const l = layoutOf({ type: 'branch', data: [leaf('1', ['map'], 900), leaf('2', ['track', 'efsp', 'radars'], 500, 'efsp')], size: 1400 },
    ['map', 'track', 'efsp', 'radars']);
  const { layout, dropped } = pruneDockLayout(l, KNOWN);
  assert.deepEqual(dropped, ['efsp']);
  assert.deepEqual(layout.grid.root.data[1].data, { views: ['track', 'radars'], activeView: 'track', id: '2' });
  assert.deepEqual(Object.keys(layout.panels).sort(), ['map', 'radars', 'track']);
});

test('a group left empty goes, and its size goes to its neighbour, so the branch keeps its sizes summed', () => {
  const inner = { type: 'branch', data: [leaf('2', ['track'], 300), leaf('4', ['calls'], 200), leaf('1', ['map'], 900)], size: 700 };
  const l = layoutOf({ type: 'branch', data: [inner, leaf('3', ['radio2'], 200)], size: 1400 }, ['map', 'track', 'calls', 'radio2']);
  l.activeGroup = '4';
  const { layout, dropped } = pruneDockLayout(l, KNOWN);
  assert.deepEqual(dropped, ['calls']);
  const kept = layout.grid.root.data[0].data;
  assert.deepEqual(kept.map(n => [n.data.id, n.size]), [['2', 500], ['1', 900]]);
  assert.equal(layout.activeGroup, undefined, 'the active group was the removed one');
});

test('a floating group left empty goes; a floating group with a known view stays', () => {
  const l = layoutOf({ type: 'branch', data: [leaf('1', ['map'], 1400)], size: 868 }, ['map', 'efsp', 'settings'], {
    floatingGroups: [
      { data: { views: ['efsp'], activeView: 'efsp', id: '5' }, position: { top: 10, left: 10, width: 300, height: 300 } },
      { data: { views: ['settings', 'efsp'], activeView: 'settings', id: '6' }, position: { top: 20, left: 20, width: 300, height: 300 } },
    ],
  });
  const { layout } = pruneDockLayout(l, KNOWN);
  assert.deepEqual(layout.floatingGroups.map(g => [g.data.id, g.data.views]), [['6', ['settings']]]);
});

test('a layout with no known panel left is null, so the default layout applies', () => {
  const l = layoutOf({ type: 'branch', data: [leaf('1', ['efsp'], 1400)], size: 868 }, ['efsp']);
  assert.deepEqual(pruneDockLayout(l, KNOWN), { layout: null, dropped: ['efsp'] });
});

test('a layout that is not a dockview layout is handed back as it is (dockview refuses it, the default applies)', () => {
  assert.deepEqual(pruneDockLayout(null, KNOWN), { layout: null, dropped: [] });
  const odd = { grid: { root: { type: 'leaf' } } };
  assert.deepEqual(pruneDockLayout(odd, KNOWN), { layout: odd, dropped: [] });
});
