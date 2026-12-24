/* When the airport panels open and close by themselves (panels/airport/auto-open.js). */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';

const position = (positionId) => ({ positionId });
const TOPOLOGY = [
  { facilityId: 'TOWN', displayOrder: 1, positions: ['LC', 'AP', 'GC'].map(position), airports: [{ field: 'AAAA', positions: ['LC'] }] },
  { facilityId: 'CENTER', displayOrder: 2, positions: [position('S1')], airports: [] },
];
const RADAR = { LC: 'airport', AP: 'airport', GC: 'surface', S1: 'enroute' };

async function window_({ open = false } = {}) {
  const g = freshGraph();
  const dock = await g.import('dock-handle.js'), picture = await g.import('picture.js'), signed = await g.import('panels/efsp/signed-on-state.js');
  const topology = await g.import('panels/efsp/facility-topology.js'), bus = await g.import('panels/efsp/efsp-change-bus.js');
  const { openForNewRadars } = await g.import('panels/airport/auto-open.js');
  const w = { open };
  dock.registerDockActions({ isDockPanelOpen: () => w.open, toggleDockPanel: (id, on) => { assert.equal(id, 'airport'); w.open = on; } });
  topology.setFacilityTopology(TOPOLOGY);
  w.coverage = (...ids) => { picture._setCoverageRadars(ids.map(p => ({ id: p, type: RADAR[p], grantedBy: [p] }))); openForNewRadars(); };
  w.declare = (...ids) => {
    for (const f of TOPOLOGY) signed.setSignedOnAt(f.facilityId, f.positions.map(p => p.positionId).filter(p => ids.includes(p)));
    bus.markEfspChanged('positions');
    bus.flushEfspChanges();
  };
  w.hold = (...ids) => { w.declare(...ids); w.coverage(...ids); };
  return w;
}

test('taking Tower opens it, Ground keeps it, and it goes with the last airfield', async () => {
  const w = await window_();
  w.hold('GC');
  assert.equal(w.open, false, 'Ground has no airfield radar');
  w.hold('LC');
  assert.equal(w.open, true);
  w.hold('GC');
  assert.equal(w.open, true);
  w.hold('S1');
  assert.equal(w.open, false, 'a Center holds no field');
});

test('closed by hand it stays closed, also over a lost link, until another Position with the radar is taken', async () => {
  const w = await window_();
  w.hold('LC');
  w.open = false;
  w.coverage('LC');
  w.coverage(); // the link was gone: the server has not signed us on again yet
  w.coverage('LC');
  assert.equal(w.open, false);
  w.hold('LC', 'AP');
  assert.equal(w.open, true);
  w.open = false;
  w.hold('GC');
  w.hold('LC');
  assert.equal(w.open, true, 'given up and taken again');
});

test('a restart leaves it as it was: open with nothing held yet, closed with Tower still signed on', async () => {
  const opened = await window_({ open: true });
  opened.hold();
  opened.hold('GC');
  assert.equal(opened.open, true);
  const closed = await window_();
  closed.coverage('LC');
  closed.declare('LC'); // efsp-ws.js adoptSignedOn
  closed.coverage('LC');
  assert.equal(closed.open, false);
});
