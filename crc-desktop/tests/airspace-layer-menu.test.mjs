/* The airspace layer menu's model (airspace-layer-menu.js): an airspace shows when its layer is on and its own switch says so; without
   one, when its kind is on and, where it can be hot or cold, its state. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../app/public/js/airspace-layer-menu.js';
import { airspaceFrames, booked, LOW } from './helpers/airspace-frames.mjs';

const T = 'Syria';
const { areas, rows } = (await airspaceFrames({ bookings: [booked(1, LOW, '1800', '1930')] })).frame('CTR');
const shown = (menu, theater = T) => areas.filter(a => m.decide(a, m.stateOf(a, rows), menu, theater).shown).map(a => a.id);
const D = m.defaultMenu();

test('the kinds and the two states', () => {
  assert.deepEqual(m.MENU_KINDS, ['MOA', 'RESTRICTED', 'PROHIBITED', 'WARNING', 'DANGER', 'ATCAA', 'ALERT', 'CFA', 'NSA', 'ROUTE', 'JURISDICTION']);
  assert.deepEqual(m.MENU_STATES, ['HOT', 'COLD']);
  assert.deepEqual(Object.fromEntries(areas.map(a => [a.id, m.stateOf(a, rows)])), { 'A-211': null, BULL: 'COLD', 'IR-107': null, 'LTAG-CZ': null, 'LTAG-RAPCON': null,
    'LTAN-B': null, MOAE: 'HOT', MOAN: 'COLD', 'P-7': 'HOT', 'R-101': 'COLD', 'SYRIA-CENTER': null, 'W-12': 'COLD' });
});

test('by default everything shows but the classes', () => {
  assert.deepEqual(shown(D), ['A-211', 'BULL', 'IR-107', 'MOAE', 'MOAN', 'P-7', 'R-101', 'W-12']);
  assert.equal(m.isDefaultMenu(m.resetMenu()), true);
});

test('a state or a kind switched off takes its areas away; one without a state goes by its kind', () => {
  assert.deepEqual(shown(m.setState(D, 'COLD', false)), ['A-211', 'IR-107', 'MOAE', 'P-7']);
  assert.deepEqual(shown(m.setState(m.setState(D, 'COLD', false), 'HOT', false)), ['A-211', 'IR-107']);
  assert.deepEqual(shown(m.setKind(D, 'MOA', false)), ['A-211', 'BULL', 'IR-107', 'P-7', 'R-101', 'W-12']);
  assert.ok(shown(m.setKind(D, 'JURISDICTION', true)).includes('LTAG-CZ'));
});

test('an area\'s own switch wins, in its theater only; its layer must still be on', () => {
  const menu = m.setOverride(m.setOverride(D, T, 'LTAG-CZ', 'on'), T, 'MOAE', 'off');
  assert.ok(shown(menu).includes('LTAG-CZ') && !shown(menu).includes('MOAE'));
  assert.ok(!shown(menu, 'Caucasus').includes('LTAG-CZ') && shown(menu, 'Caucasus').includes('MOAE'));
  assert.deepEqual(shown(m.setLayer(menu, 'outlines', false)), ['IR-107'], 'a route is drawn by its own layers');
  assert.deepEqual(m.setOverride(m.setOverride(D, T, 'X', 'on'), T, 'X', 'filter').overrides, {});
});

test('an area without an outline is never shown and says so', () => {
  const bare = { ...areas.find(a => a.id === 'MOAE'), geometry: null };
  assert.deepEqual([m.decide(bare, 'HOT', D, T).shown, m.decide(bare, 'HOT', D, T).word], [false, 'no outline']);
});

test('the switch of an area that is gone is dropped', () => {
  const menu = m.setOverride(m.setOverride(D, T, 'GONE', 'on'), T, 'MOAE', 'off');
  const pruned = m.pruneOverrides(menu, T, ['MOAE']);
  assert.deepEqual(pruned.overrides[T], { MOAE: 'off' });
  assert.equal(m.pruneOverrides(pruned, T, ['MOAE']), pruned);
});

test('a stored menu comes back; one with the four old states has both on; a damaged one falls back field by field', () => {
  const menu = m.setOverride(m.setState(m.setLayer(D, 'centrelines', true), 'COLD', false), T, 'A', 'off');
  assert.deepEqual(m.sanitizeMenu(JSON.parse(JSON.stringify(menu))), menu);
  assert.deepEqual(m.sanitizeMenu({ states: { SCHEDULED: false, ACTIVE: true, RELEASED: false, RETURNED: false } }).states, { HOT: true, COLD: true });
  assert.deepEqual(m.sanitizeMenu(null), D);
  const bad = m.sanitizeMenu({ layers: { outlines: 'yes', labels: false }, kinds: 5, states: { HOT: false }, overrides: { Syria: { A: 'maybe', B: 'on' }, X: 3 } });
  assert.deepEqual([bad.layers.outlines, bad.layers.labels, bad.kinds.MOA, bad.states, bad.overrides], [true, false, true, { HOT: false, COLD: true }, { Syria: { B: 'on' } }]);
});

test('the list is by kind, then code; the search finds code and name', () => {
  const groups = m.checklistGroups(areas, '');
  assert.deepEqual(groups.map(g => g.kind), ['MOA', 'RESTRICTED', 'PROHIBITED', 'WARNING', 'ATCAA', 'ALERT', 'ROUTE', 'JURISDICTION']);
  assert.deepEqual(groups[0].areas.map(a => a.id), ['MOAE', 'MOAN']);
  assert.deepEqual(m.checklistGroups(areas, 'east').flatMap(g => g.areas.map(a => a.id)), ['MOAE']);
});

test('Points is a layer, off by default', () => {
  assert.equal(m.MENU_LAYERS.at(-1), 'points');
  assert.equal(m.LAYER_LABELS.points, 'Points');
  assert.equal(D.layers.points, false);
});

test('a menu stored before Points existed has it off', () => {
  const stored = JSON.parse(JSON.stringify(m.setLayer(D, 'centrelines', true)));
  delete stored.layers.points;
  assert.deepEqual(m.sanitizeMenu(stored).layers, { ...D.layers, centrelines: true });
  assert.equal(m.sanitizeMenu(m.setLayer(D, 'points', true)).layers.points, true);
});

test('Points shows or hides no airspace', () => {
  assert.deepEqual(shown(m.setLayer(D, 'points', true)), shown(D));
});
