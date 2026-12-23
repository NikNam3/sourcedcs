/* The airport panel of a controller who works two fields (panels/airport/index.js): which one shows, and what happens to it
   when that field is no longer held. */
import './helpers/client-env.mjs';
import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';

const { makeElement, descendants } = createRequire(import.meta.url)('./helpers/dom-stub.js');

async function panel() {
  const g = freshGraph();
  const root = makeElement('div');
  document.getElementById = (id) => (id === 'airport-panel' ? root : null);
  document.createElement = makeElement;
  document.activeElement = null;
  const flights = await g.import('panels/flight/flight-store.js');
  const { markEfspChanged } = await g.import('panels/efsp/efsp-change-bus.js');
  const { initAirportPanel } = await g.import('panels/airport/index.js');
  initAirportPanel();
  let seq = 0;
  const hold = (...fields) => {
    flights.applyFlightSnapshot({ flightSeq: ++seq, flightEpoch: 'e', hats: [], records: [], relations: [], requests: [], items: [], views: {}, sections: {}, options: {},
      places: fields.map(id => ({ id, placeKind: 'field', facts: {} })) });
    markEfspChanged('flights');
  };
  const byClass = (name) => descendants(root).filter(n => n.className.split(' ').includes(name));
  return { hold, shown: () => byClass('ap-id')[0]?.textContent ?? null, tabs: () => byClass('ap-tab'),
    input() { const n = byClass('ap-freq')[0]; n.tagName = 'INPUT'; return n; } }; // the stub keeps the tag as written
}

test('the field shown stays while others come and go; it changes by its tab only, or when it is no longer held', async () => {
  const p = await panel();
  p.hold('LTAN');
  assert.deepEqual([p.shown(), p.tabs().length], ['LTAN', 0]);
  p.hold('LTAG', 'LTAN');
  assert.deepEqual([p.shown(), p.tabs().map(t => t.textContent)], ['LTAN', ['LTAG', 'LTAN']]);
  p.tabs()[0].fire('click');
  assert.equal(p.shown(), 'LTAG');
  p.hold('LTAN');
  assert.equal(p.shown(), 'LTAN');
  p.hold();
  assert.equal(p.shown(), null);
});

test('typing holds the panel still, but not on a field signed off: what was typed is dropped, not sent', async () => {
  const p = await panel();
  p.hold('LTAG', 'LTAN');
  const input = p.input();
  input.focus();
  input.value = '25';
  p.hold('LTAG', 'LTAN');
  assert.deepEqual([p.shown(), input.value], ['LTAG', '25']);
  p.hold('LTAN');
  assert.deepEqual([p.shown(), input.value], ['LTAN', '']);
});
