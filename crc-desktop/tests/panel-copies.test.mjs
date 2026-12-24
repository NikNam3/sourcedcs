/* The numbers of panels that may be open several times (panel-copies.js), and opening one (dock-copies.js). */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyIds, copyNumbers, copyTitle, freeNumber } from '../app/public/js/panel-copies.js';
import { createDockCopies } from '../app/public/js/dock-copies.js';

test('the first keeps the plain id; the row offers every further copy and one more, the first only when it is closed', () => {
  assert.deepEqual(copyIds('par', 3), ['par', 'par-2', 'par-3']);
  assert.deepEqual(copyIds('par', 3).map(id => copyTitle('PAR', id)), ['PAR', 'PAR 2', 'PAR 3']);
  assert.equal(freeNumber([1, 3]), 2);
  assert.deepEqual(copyNumbers([], 8), []);
  assert.deepEqual(copyNumbers([1], 8), [{ copy: 2, open: false }]);
  assert.deepEqual(copyNumbers([2], 8), [{ copy: 1, open: false }, { copy: 2, open: true }, { copy: 3, open: false }]);
  assert.deepEqual(copyNumbers([1, 2], 2), [{ copy: 2, open: true }]);
});

function fakeDock() {
  const panels = new Map();
  return {
    panels,
    api: { getPanel: (id) => panels.get(id), removePanel: (p) => panels.delete(p.id) },
    addPanel(o) { panels.set(o.id, { id: o.id, options: o, api: { location: { type: 'grid' }, group: { api: { width: 300, height: 600 } } } }); },
  };
}

test('a second PAR stands beside the first on its longer side; closing the row closes all', () => {
  const dock = fakeDock();
  const par = createDockCopies(() => dock, 'par', { max: 8, first: () => ({ id: 'par', component: 'par', title: 'PAR', position: { direction: 'left' } }) });
  par.show(1, true); par.show(2, true); par.show(2, true);
  assert.deepEqual([...dock.panels.keys()], ['par', 'par-2']);
  const { title, component, position } = dock.panels.get('par-2').options;
  assert.deepEqual({ title, component, position }, { title: 'PAR 2', component: 'par', position: { referencePanel: 'par', direction: 'below' } });
  par.show(1, false);
  assert.deepEqual([par.isOpen(), par.numbers().map(n => n.copy)], [true, [1, 2, 3]]);
  par.closeAll();
  assert.equal(par.isOpen(), false);
});
