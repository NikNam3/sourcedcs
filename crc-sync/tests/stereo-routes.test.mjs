// The stereo routes crc-sync files from (docs/wip/DES-STEREO.md §5): the SOT's routes.stereo, followed and kept in memory.
// crc-sync keeps no table of its own; without an answer there are none, and an answer the sot-client marks old still serves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeSot } from './helpers/fake-sot.mjs';

const { createStereoRoutes } = await import('../src/flight-runtime/plans/stereo-routes.js');

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const KEMER1 = { route: 'DCT KEMER DCT DAN LTAG', departure: 'LTAG', destination: 'LTAG', altitude: { unit: 'F', value: '220' }, active: true, description: 'note' };
const TARSU4 = { ...KEMER1, route: 'DCT TARSU DCT MUT', active: false };
const answer = (records, extra = {}) => ({ 'routes.stereo': { state: 'OK', asOf: 'test', value: records, ...extra } });

async function started(answers) {
  const changes = [];
  const routes = createStereoRoutes({ onChange: () => changes.push(1) });
  routes.start(fakeSot('Syria', { answers }));
  await settle();
  return { routes, changes };
}

test('the active routes are offered by name, in key order, without the description', async () => {
  const { routes, changes } = await started(answer([{ key: 'KEMER1', record: KEMER1 }, { key: 'TARSU4', record: TARSU4 }]));
  assert.equal(routes.answered(), true);
  assert.deepEqual(routes.active(), [{ name: 'KEMER1', route: 'DCT KEMER DCT DAN LTAG', departure: 'LTAG', destination: 'LTAG', altitude: { unit: 'F', value: '220' } }]);
  assert.ok(changes.length >= 1, 'an answer is announced');
});

test('byName finds an inactive route too, so the caller can say it is inactive; an unknown name is null', async () => {
  const { routes } = await started(answer([{ key: 'KEMER1', record: KEMER1 }, { key: 'TARSU4', record: TARSU4 }]));
  assert.equal(routes.byName('TARSU4').active, false);
  assert.equal(routes.byName('KEMER1').route, 'DCT KEMER DCT DAN LTAG');
  assert.equal(routes.byName('NOPE1'), null);
});

test('an old answer still serves', async () => {
  const { routes } = await started(answer([{ key: 'KEMER1', record: KEMER1 }], { old: true }));
  assert.equal(routes.answered(), true);
  assert.equal(routes.active().length, 1);
});

test('no answer: nothing offered, nothing found, not answered', async () => {
  const { routes } = await started({});
  assert.equal(routes.answered(), false);
  assert.deepEqual(routes.active(), []);
  assert.equal(routes.byName('KEMER1'), null);
});

test('before start and after stop there are no routes', async () => {
  const routes = createStereoRoutes({ onChange: () => {} });
  assert.equal(routes.answered(), false);
  const { routes: r2 } = await started(answer([{ key: 'KEMER1', record: KEMER1 }]));
  r2.stop();
  assert.equal(r2.answered(), false);
  assert.deepEqual(r2.active(), []);
});
