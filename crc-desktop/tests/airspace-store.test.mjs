/* What the client holds of the airspaces (panels/airspace/airspace-store.js): the server's last word, kept as it came. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { airspaceFrames, as, booked, LOW } from './helpers/airspace-frames.mjs';

async function load() {
  const g = freshGraph();
  const bus = await g.import('panels/efsp/efsp-change-bus.js');
  const { dispatchEfspMessage } = await g.import('panels/efsp/efsp-message-registry.js');
  await g.import('panels/airspace/airspace-messages.js');
  const heard = [];
  bus.onEfspChanged('airspace', () => heard.push('airspace'));
  return { store: await g.import('panels/airspace/airspace-store.js'), dispatch: dispatchEfspMessage, heard };
}

test('before the first snapshot nothing is known', async () => {
  const { store } = await load();
  assert.equal(store.airspaceState(), null);
  assert.deepEqual([store.airspaceAreas(), store.airspaceRows(), store.areaNamed('MOAE'), store.areaWords('MOAE')], [[], [], null, []]);
});

test('a snapshot brings the areas, the rows and the words; a delta replaces the rows and words and keeps the areas', async () => {
  const { store, dispatch, heard } = await load();
  const k = await airspaceFrames({ bookings: [booked(1, LOW, '1800', '1930')] });
  const ops = as('OPS');
  dispatch(k.wire.frameFor(ops));
  assert.equal(store.airspaceState(), 'OK');
  assert.equal(store.airspaceAreas().length, 12);
  assert.equal(store.areaNamed('MOAE').name, 'MOA EAST');
  assert.equal(store.areaNamed('MOA'), null);
  assert.deepEqual(store.airspaceRows().map(r => [r.key, r.hot]), [['1', true], ['P-7', null]], 'OPS uses P-7: always listed for it');
  assert.deepEqual([store.areaWords('MOAE'), store.areaWords('MOAN'), store.areaWords('P-7')], [['COLD'], ['HOT'], []]);
  await k.run(ops, { kind: 'cold', bookingId: '1' });
  const delta = k.wire.frameFor(ops);
  assert.equal(delta.type, 'airspace-delta');
  dispatch(delta);
  assert.deepEqual(store.airspaceRows().map(r => r.key), ['P-7']);
  assert.deepEqual(store.areaWords('MOAE'), ['HOT']);
  assert.equal(store.airspaceAreas().length, 12);
  assert.deepEqual(heard, ['airspace', 'airspace']);
});

test('without the SOT there are no areas, and that is known', async () => {
  const { store, dispatch } = await load();
  const k = await airspaceFrames({ sot: null });
  dispatch(k.frame('OPS'));
  assert.equal(store.airspaceState(), 'NONE');
  assert.deepEqual(store.airspaceAreas(), []);
});
