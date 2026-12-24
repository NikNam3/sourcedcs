/* The popped-out windows of a saved layout go back into the grid before dockview loads it (dock-layout-popouts.js), so a layout
 * always loads; the windows are handed on to be opened again. */
import test from 'node:test';
import assert from 'node:assert/strict';

import { cleanBox, dockPopouts } from '../app/public/js/dock-layout-popouts.js';
import { pruneDockLayout } from '../app/public/js/dock-layout-prune.js';

const BOX = { left: 2000, top: 40, width: 900, height: 700 };
const leaf = (id, views, over = {}) => ({ type: 'leaf', data: { views, activeView: views[0], id }, size: 400, ...over });
const layoutOf = (leaves, popoutGroups) => ({
  grid: { root: { type: 'branch', data: leaves, size: 868 }, width: 1400, height: 868, orientation: 'HORIZONTAL' },
  panels: Object.fromEntries(['map', 'track', 'strips', 'airport'].map(id => [id, { id, contentComponent: id }])),
  ...(popoutGroups && { popoutGroups }),
});
const popout = (views, gridReferenceGroup, over = {}) => ({ data: { views, activeView: views.at(-1), id: '9' }, position: BOX, gridReferenceGroup, ...over });

test('a group popped out whole comes back to the hidden group it left, which shows again', () => {
  const { layout, popouts } = dockPopouts(layoutOf([leaf('1', ['map']), leaf('2', [], { visible: false })], [popout(['track', 'airport'], '2')]));
  const [, back] = layout.grid.root.data;
  assert.deepEqual(back.data, { views: ['track', 'airport'], activeView: 'airport', id: '2' });
  assert.equal('visible' in back, false);
  assert.equal('popoutGroups' in layout, false);
  assert.deepEqual(popouts, [{ views: ['track', 'airport'], active: 'airport', box: BOX }]);
});

test('one tab popped out of a group comes back as a tab of it, not in front', () => {
  const { layout } = dockPopouts(layoutOf([leaf('1', ['map']), leaf('2', ['track'])], [popout(['airport'], '2')]));
  assert.deepEqual(layout.grid.root.data[1].data, { views: ['track', 'airport'], activeView: 'track', id: '2' });
});

test('a window whose group is not in the grid joins the first one', () => {
  for (const ref of [undefined, '77']) {
    const { layout, popouts } = dockPopouts(layoutOf([leaf('1', ['map'])], [popout(['strips'], ref)]));
    assert.deepEqual(layout.grid.root.data[0].data.views, ['map', 'strips']);
    assert.equal(popouts.length, 1);
  }
});

test('everything popped out: the layout still has its panels after the pruning', () => {
  const { layout: docked } = dockPopouts(layoutOf([leaf('1', [], { visible: false })], [popout(['map'], '1')]));
  const { layout } = pruneDockLayout(docked, new Set(['map', 'track', 'strips', 'airport']));
  assert.deepEqual(layout.grid.root.data[0].data.views, ['map']);
});

test('no windows, no layout, or rubbish: nothing to open', () => {
  const plain = layoutOf([leaf('1', ['map'])]);
  assert.deepEqual(dockPopouts(structuredClone(plain)), { layout: plain, popouts: [] });
  assert.deepEqual(dockPopouts(null), { layout: null, popouts: [] });
  assert.deepEqual(dockPopouts(layoutOf([leaf('1', ['map'])], [null, {}, { data: {} }])).popouts, []);
});

test('a box is four numbers with a size, or none', () => {
  assert.deepEqual(cleanBox({ ...BOX, extra: 1 }), BOX);
  for (const bad of [null, undefined, {}, { ...BOX, left: '1' }, { ...BOX, width: 0 }, { ...BOX, top: NaN }]) assert.equal(cleanBox(bad), null);
});
