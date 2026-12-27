/* The airport panel of a controller who works two fields (panels/airport/index.js): which one shows, and what happens to it
   when that field is no longer held. */
import './helpers/client-env.mjs';
import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';

const { makeElement, descendants } = createRequire(import.meta.url)('./helpers/dom-stub.js');

async function setup() {
  const g = freshGraph();
  document.createElement = makeElement;
  document.activeElement = null;
  const flights = await g.import('panels/flight/flight-store.js');
  const { markEfspChanged } = await g.import('panels/efsp/efsp-change-bus.js');
  const { airportPanels } = await g.import('panels/airport/index.js');
  let seq = 0;
  const hold = (...fields) => {
    flights.applyFlightSnapshot({ flightSeq: ++seq, flightEpoch: 'e', hats: [], records: [], relations: [], requests: [], shipAircraft: [], ways: [], items: [], views: {}, sections: {}, options: {},
      places: fields.map(id => ({ id, placeKind: 'field', facts: {} })) });
    markEfspChanged('flights');
  };
  const open = async (id) => {
    const content = airportPanels.create(id), root = content.element, api = { title: '', setTitle(t) { api.title = t; } };
    content.init({ api });
    await null;
    const byClass = (name) => descendants(root).filter(n => n.className.split(' ').includes(name));
    const select = byClass('station-select')[0], head = byClass('ap-hdr')[0];
    return {
      shown: () => (head.hidden ? null : byClass('ap-id')[0].textContent), title: () => api.title, close: () => content.dispose(),
      choice: () => (select.hidden ? [] : select.children.map(o => o.value)), select,
      pick(field) { select.value = field; select.fire('change'); },
    };
  };
  return { hold, open };
}
const panel = async () => { const { hold, open } = await setup(); return { hold, ...await open('airport') }; };

test('the field shown stays while others come and go; it changes by its dropdown only, or when it is no longer held', async () => {
  const p = await panel();
  assert.equal(p.title(), 'AIRPORT');
  p.hold('LTAN');
  assert.deepEqual([p.shown(), p.choice(), p.title()], ['LTAN', [], 'AIRPORT LTAN']);
  p.hold('LTAG', 'LTAN');
  assert.deepEqual([p.shown(), p.choice(), p.select.value], ['LTAN', ['LTAG', 'LTAN'], 'LTAN']);
  p.pick('LTAG');
  assert.deepEqual([p.shown(), p.title()], ['LTAG', 'AIRPORT LTAG']);
  p.hold();
  assert.deepEqual([p.shown(), p.title()], [null, 'AIRPORT']);
  p.hold('LTAG', 'LTAN');
  assert.equal(p.shown(), 'LTAG', 'the link was gone: the same field again');
  p.hold('LTAN');
  assert.equal(p.shown(), 'LTAN');
});

test('several panels: a new one shows a field no other does, each keeps its own', async () => {
  const { hold, open } = await setup();
  hold('LTAG', 'LTAN', 'LTAF');
  const a = await open('airport'), b = await open('airport-2'), c = await open('airport-3'), d = await open('airport-4');
  assert.deepEqual([a, b, c, d].map(p => p.shown()), ['LTAF', 'LTAG', 'LTAN', 'LTAF'], 'with none left, the first');
  b.pick('LTAF');
  assert.deepEqual([a, b, c].map(p => p.title()), ['AIRPORT LTAF', 'AIRPORT LTAF', 'AIRPORT LTAN']);
  hold('LTAF', 'LTAG');
  assert.equal(c.shown(), 'LTAG');
  c.close();
  hold('LTAF');
  assert.equal(c.shown(), 'LTAG', 'a closed one is drawn no more');
});

test('two panels keep their fields over a sign-off and a sign-on one field at a time, in either order', async () => {
  for (const first of ['LTAG', 'LTAN']) {
    const { hold, open } = await setup();
    hold('LTAG', 'LTAN');
    const a = await open('airport'), b = await open('airport-2');
    hold(first);
    assert.deepEqual([a, b].map(p => p.shown()), [first, first], 'one field held: both show it');
    hold();
    hold(first);
    hold('LTAG', 'LTAN');
    assert.deepEqual([a, b].map(p => p.title()), ['AIRPORT LTAG', 'AIRPORT LTAN'], `${first} first`);
  }
});

test('two new panels with one field held: the second takes the next field that comes', async () => {
  const { hold, open } = await setup();
  hold('LTAG');
  const a = await open('airport'), b = await open('airport-2');
  assert.deepEqual([a, b].map(p => p.shown()), ['LTAG', 'LTAG']);
  hold('LTAG', 'LTAN');
  assert.deepEqual([a, b].map(p => p.shown()), ['LTAG', 'LTAN']);
});
