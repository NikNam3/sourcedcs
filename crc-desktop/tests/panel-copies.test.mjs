/* The numbers of panels that may be open several times (panel-copies.js), and opening one (dock-copies.js). */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyIds, copyTitle, freeNumber } from '../app/public/js/panel-copies.js';
import { createDockCopies } from '../app/public/js/dock-copies.js';

test('the first keeps the plain id and name; a new one takes the lowest free number', () => {
  assert.deepEqual(copyIds('par', 3), ['par', 'par-2', 'par-3']);
  assert.deepEqual(copyIds('par', 3).map(id => copyTitle('PAR', id)), ['PAR', 'PAR 2', 'PAR 3']);
  assert.equal(freeNumber([1, 3]), 2);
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
  const par = createDockCopies(() => dock, 'par', { max: 3, first: () => ({ id: 'par', component: 'par', title: 'PAR', position: { direction: 'left' } }) });
  par.add(); par.add();
  assert.deepEqual([...dock.panels.keys()], ['par', 'par-2']);
  const { title, component, position } = dock.panels.get('par-2').options;
  assert.deepEqual({ title, component, position }, { title: 'PAR 2', component: 'par', position: { referencePanel: 'par', direction: 'below' } });
  dock.panels.delete('par');
  assert.equal(par.isOpen(), true);
  par.add();
  assert.deepEqual([...dock.panels.keys()], ['par-2', 'par'], 'the first one\'s number is free again');
  assert.equal(par.hasRoom(), true);
  par.add(); par.add();
  assert.deepEqual([dock.panels.size, par.hasRoom()], [3, false]);
  par.closeAll();
  assert.equal(par.isOpen(), false);
});
