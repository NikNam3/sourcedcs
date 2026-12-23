/* OPS files a stereo route (crc-sync docs/wip/DES-STEREO.md §5): FILE beside `+` in the STRIPS head where one of the
   session's hats may file (the topology's `mayFile`), a popup with the callsign and type typed and the route picked, sent
   as `efsp-plan-file`; the routes come in the snapshot's `stereoRoutes` and each `efsp-stereo-delta`. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripsPanel } from './helpers/strips-panel-kit.mjs';
import { shippedTopology } from './helpers/topology-fixture.mjs';

const tick = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };
const KEMER1 = { name: 'KEMER1', route: 'DCT KEMER DCT DAN LTAG', departure: 'LTAG', destination: 'LTAG', altitude: { unit: 'F', value: '220' } };
const MANAZ2 = { ...KEMER1, name: 'MANAZ2', route: 'DCT MANAZ DCT LTAG' };

async function ops(routes = [KEMER1, MANAZ2], hats = ['OPS'], opts = {}) {
  const p = await stripsPanel(hats, opts);
  p.dispatch({ version: 1, type: 'efsp-stereo-delta', stereoRoutes: routes });
  await tick();
  const file = () => p.all().find(e => e.className === 'strips-file');
  const sentFiles = () => p.sent.filter(m => m.type === 'efsp-plan-file');
  const enter = async (text) => { const f = p.popupField(); f.value = text; f.fire('input'); f.fire('keydown', { key: 'Enter' }); await tick(); };
  const ack = async (over) => { p.dispatch({ version: 1, type: 'efsp-plan-file-ack', clientMutationId: sentFiles().at(-1).clientMutationId, ...over }); await tick(); };
  return { ...p, file, sentFiles, enter, ack };
}

test('FILE is there only where a hat may file', async () => {
  assert.ok((await ops()).file());
  assert.ok((await ops(undefined, ['CD'])).file(), 'every Position of the shipped Facilities may');
  const topology = shippedTopology().map(f => ({ ...f, positions: f.positions.map(p => ({ ...p, mayFile: p.positionId === 'OPS' })) }));
  assert.equal((await ops(undefined, ['CD'], { topology })).file(), undefined);
});

test('the route picked and the line typed are the filing; its ack closes the popup', async () => {
  const p = await ops();
  p.file().fire('click');
  assert.deepEqual(p.popupButtons().filter(b => /\d$/.test(b)), ['KEMER1', 'MANAZ2']);
  p.press('KEMER1');
  await p.enter('viper11 2/f16');
  const m = p.sentFiles().at(-1);
  assert.deepEqual([m.actingPositionId, m.callsign, m.aircraft, m.stereo, m.at], ['OPS', 'VIPER11', '2/F16', 'KEMER1', undefined]);
  assert.ok(p.popup(), 'open until the answer');
  await p.ack({ ok: true, planId: 7 });
  assert.equal(p.popup(), null);
});

test('a time after the type is the departure time', async () => {
  const p = await ops();
  p.file().fire('click');
  p.press('MANAZ2');
  await p.enter('VIPER11 F16 1600');
  assert.deepEqual([p.sentFiles().at(-1).aircraft, p.sentFiles().at(-1).at], ['F16', '1600']);
});

test('no route picked: nothing sent, the popup asks', async () => {
  const p = await ops();
  p.file().fire('click');
  await p.enter('VIPER11 F16');
  assert.equal(p.sentFiles().length, 0);
  assert.match(p.text(p.popup()), /which stereo/);
});

test('a refusal stays in the popup with the server\'s words', async () => {
  const p = await ops();
  p.file().fire('click');
  p.press('KEMER1');
  await p.enter('VIPER11 F16');
  await p.ack({ ok: false, refusal: { code: 'VALIDATION_ERROR', detail: 'An open flight plan (submitted) already exists for callsign VIPER11 (FPL-3).' } });
  assert.ok(p.popup());
  assert.match(p.text(p.popup()), /already exists for callsign VIPER11/);
});

test('a route taken out while the popup is open goes from it, and is no longer picked', async () => {
  const p = await ops();
  p.file().fire('click');
  p.press('KEMER1');
  p.dispatch({ version: 1, type: 'efsp-stereo-delta', stereoRoutes: [MANAZ2] });
  await tick();
  assert.deepEqual(p.popupButtons().filter(b => /\d$/.test(b)), ['MANAZ2']);
  await p.enter('VIPER11 F16');
  assert.equal(p.sentFiles().length, 0);
});

test('no routes (the SOT away): the popup says so, and nothing can be sent', async () => {
  const p = await ops([]);
  p.file().fire('click');
  assert.match(p.text(p.popup()), /no stereo routes/);
  await p.enter('VIPER11 F16');
  assert.equal(p.sentFiles().length, 0);
});
