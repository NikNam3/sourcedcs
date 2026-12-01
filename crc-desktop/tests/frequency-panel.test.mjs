/* The FREQUENCIES panel (frequency-panel.js, crc-sync docs/adr/0131, 0171) rendered against the DOM stub, with the rows
 * crc-sync builds from an answer (serverFrequencyRows). Dark cockpit: grey unless refused; OLD greys, NONE is one line. */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import domStub from './helpers/dom-stub.js';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { serverFrequencyRows } from './helpers/server-config.mjs';

const { makeElement } = domStub;
const all = (n) => [n, ...(n.children || []).flatMap(all)];
const hasClass = (n, c) => String(n.className || '').split(/\s+/).includes(c);
const byClass = (root, c) => all(root).filter(n => hasClass(n, c));
const texts = (root, c) => byClass(root, c).map(n => n.textContent);
const rowOf = (root, key) => byClass(root, 'freq-row').find(n => n.dataset.key === key);

async function mount({ extra = {}, old = false, state, signedOn = { INCIRLIK: ['GC'] } } = {}) {
  const server = serverFrequencyRows(extra, { old });
  const list = makeElement('div');
  const empty = makeElement('div');
  const els = { 'frequency-list': list, 'frequency-empty': empty };
  document.getElementById = (id) => els[id] || null;
  document.createDocumentFragment = () => makeElement('#fragment');
  const g = freshGraph();
  const sync = await g.import('sync.js');
  const sent = [];
  sync.setIsSyncOpen(() => true);
  sync.setSendToSync((m) => sent.push(m));
  const signed = await g.import('panels/efsp/signed-on-state.js');
  for (const [f, ids] of Object.entries(signedOn)) signed.setSignedOnAt(f, ids);
  const efsp = await g.import('panels/efsp/efsp-state.js');
  const panel = await g.import('panels/efsp/frequency-panel.js');
  const answerState = state || server.state;
  efsp.applyEfspSnapshot({
    facilities: Object.keys(server.owners),
    positions: [{ positionId: 'GC', facilityId: 'INCIRLIK', frequencies: [] }, { positionId: 'CTR', facilityId: 'CENTER', frequencies: [] }],
    bays: server.bays,
    frequencies: answerState === 'NONE' ? [] : server.rows,
    frequencyState: answerState,
    frequencyOwnersByFacility: server.owners,
  });
  panel.initFrequencyPanel();
  return { list, empty, sent, panel, efsp, g };
}

test('the panel shows OTHER read-only and last', async () => {
  const { list } = await mount({ extra: { 'UGTB/ATIS': 270.1 } });
  const facilities = byClass(list, 'freq-facility');
  assert.deepEqual(facilities.map(f => f.dataset.facilityId), ['INCIRLIK', 'OTHER']);
  const other = facilities.at(-1);
  assert.deepEqual(texts(other, 'freq-facility-id'), ['OTHER']);
  assert.deepEqual(byClass(other, 'freq-add'), [], 'no ADD');
  assert.deepEqual(byClass(other, 'freq-remove'), [], 'no REMOVE');
  assert.ok(byClass(other, 'freq-value').every(n => n.tagName === 'span'), 'values only read');
  // Grouped by owner: the group head names it.
  assert.deepEqual(texts(other, 'freq-group-id'), ['UGTB']);
  assert.deepEqual(texts(facilities[0], 'freq-group-id'), ['LTAG']);
});

test('a row: service, MHz, its Positions (an SFA row its Rack and use), the grey note; WALL marked', async () => {
  const { list, g } = await mount();
  const gnd = rowOf(list, 'LTAG/GND');
  assert.deepEqual(texts(gnd, 'freq-name'), ['GND']);
  assert.equal(byClass(gnd, 'freq-value')[0].textContent, '275.800');
  assert.deepEqual(texts(gnd, 'freq-who'), ['GC']);
  assert.deepEqual(texts(gnd, 'freq-note'), ['test 1200Z']);
  assert.deepEqual(texts(rowOf(list, 'LTAG/SFA-2'), 'freq-who'), ['freq-2 ROTATION']);
  assert.deepEqual(byClass(list, 'freq-wall'), []);
  const rows = serverFrequencyRows().rows.filter(r => r.facilityId === 'INCIRLIK').map(r => (r.key === 'LTAG/GND' ? { ...r, setAtClock: 'WALL' } : r));
  (await g.import('panels/efsp/efsp-message-registry.js')).dispatchEfspMessage({ type: 'efsp-frequency-delta', facilityId: 'INCIRLIK', state: 'OK', frequencies: rows });
  assert.deepEqual(texts(rowOf(list, 'LTAG/GND'), 'freq-wall'), ['WALL']);
  assert.deepEqual(texts(rowOf(list, 'LTAG/GND'), 'freq-note'), ['test 1200Z'], 'the time stays, marked');
});

test('no RESET; SFA REMOVE only on SPARE', async () => {
  const { list, sent } = await mount({ extra: { 'LTAG/SFA-9': 238.1 } });
  assert.deepEqual(all(list).filter(n => n.textContent === 'RESET'), []);
  assert.deepEqual(byClass(list, 'freq-set-mark'), [], 'no SET mark');
  const removable = (key) => byClass(rowOf(list, key), 'freq-remove').length === 1;
  assert.equal(removable('LTAG/GND'), true);
  assert.equal(removable('LTAG/SFA-1'), false);
  assert.equal(removable('LTAG/SFA-2'), false);
  assert.equal(removable('LTAG/SFA-5'), true);
  assert.equal(removable('LTAG/SFA-9'), true);
  byClass(rowOf(list, 'LTAG/SFA-9'), 'freq-remove')[0]._listeners.click[0]();
  const m = sent.find(x => x.type === 'efsp-frequency-mutation');
  assert.deepEqual(m.op, { kind: 'RemoveFrequency', key: 'LTAG/SFA-9' });
  assert.equal(m.actingPositionId, 'GC');
  assert.equal(m.facilityId, 'INCIRLIK');
});

test('the ack is the outcome only: the value stays the delta\'s', async () => {
  const { list, sent, g } = await mount();
  byClass(rowOf(list, 'LTAG/GND'), 'freq-value')[0]._listeners.click[0]();
  const input = byClass(rowOf(list, 'LTAG/GND'), 'freq-input')[0];
  input.value = '276.1';
  input._listeners.input[0]();
  input._listeners.keydown[0]({ key: 'Enter', preventDefault() {} });
  const m = sent.find(x => x.type === 'efsp-frequency-mutation');
  assert.deepEqual(m.op, { kind: 'SetFrequency', key: 'LTAG/GND', mhz: 276.1 });
  const registry = await g.import('panels/efsp/efsp-message-registry.js');
  registry.dispatchEfspMessage({ type: 'efsp-frequency-ack', clientMutationId: m.clientMutationId, ok: true, key: 'LTAG/GND' });
  assert.equal(byClass(rowOf(list, 'LTAG/GND'), 'freq-value')[0].textContent, '275.800', 'no row from the ack');
  const rows = serverFrequencyRows({ 'LTAG/GND': 276.1 }).rows.filter(r => r.facilityId === 'INCIRLIK');
  registry.dispatchEfspMessage({ type: 'efsp-frequency-delta', facilityId: 'INCIRLIK', state: 'OK', frequencies: rows });
  assert.equal(byClass(rowOf(list, 'LTAG/GND'), 'freq-value')[0].textContent, '276.100');
});

test('a refusal stays in its row in amber', async () => {
  const { list, sent, g } = await mount();
  byClass(rowOf(list, 'LTAG/GND'), 'freq-value')[0]._listeners.click[0]();
  const input = byClass(rowOf(list, 'LTAG/GND'), 'freq-input')[0];
  input.value = '276.1';
  input._listeners.input[0]();
  input._listeners.keydown[0]({ key: 'Enter', preventDefault() {} });
  const m = sent.find(x => x.type === 'efsp-frequency-mutation');
  const registry = await g.import('panels/efsp/efsp-message-registry.js');
  registry.dispatchEfspMessage({ type: 'efsp-frequency-ack', clientMutationId: m.clientMutationId, ok: false, reason: 'SOT_UNAVAILABLE' });
  assert.deepEqual(texts(rowOf(list, 'LTAG/GND'), 'freq-error'), ['Frequencies unavailable: not sent.']);
});

test('ADD: owner (the Facility\'s frequencyOwners) and service, or SFA where the Facility has a pool; then the MHz', async () => {
  const { list, sent } = await mount({ signedOn: { INCIRLIK: ['GC'], CENTER: ['CTR'] } });
  const center = byClass(list, 'freq-facility').find(f => f.dataset.facilityId === 'CENTER');
  assert.ok(center, 'an own Facility with no rows still shows, for ADD');
  byClass(center, 'freq-add')[0]._listeners.click[0]();
  const where = byClass(list, 'freq-add-where')[0];
  assert.deepEqual(where.children.map(o => o.textContent), ['LTAA']);
  const incirlik = byClass(list, 'freq-facility').find(f => f.dataset.facilityId === 'INCIRLIK');
  byClass(incirlik, 'freq-add')[0]._listeners.click[0]();
  const line = byClass(list, 'freq-add-line')[0];
  assert.deepEqual(byClass(line, 'freq-add-where')[0].children.map(o => o.textContent), ['LTAG', 'SFA']);
  const service = byClass(line, 'freq-add-service')[0];
  const mhz = byClass(line, 'freq-add-mhz')[0];
  service.value = 'clr'; service._listeners.input[0]();
  mhz.value = '251.65'; mhz._listeners.input[0]();
  mhz._listeners.keydown[0]({ key: 'Enter', preventDefault() {} });
  assert.deepEqual(sent.find(x => x.type === 'efsp-frequency-mutation').op, { kind: 'AddFrequency', key: 'LTAG/CLR', mhz: 251.65 });
});

test('NONE shows FREQUENCIES UNAVAILABLE and no ADD', async () => {
  const { list, empty } = await mount({ state: 'NONE', signedOn: { INCIRLIK: ['GC'], CENTER: ['CTR'] } });
  assert.deepEqual(texts(list, 'freq-unavailable'), ['FREQUENCIES UNAVAILABLE']);
  assert.deepEqual(byClass(list, 'freq-add'), []);
  assert.deepEqual(byClass(list, 'freq-facility'), []);
  assert.equal(empty.hidden, true);
});

test('OLD greys the values', async () => {
  const { list } = await mount({ old: true, extra: { 'UGTB/ATIS': 270.1 } });
  const facilities = byClass(list, 'freq-facility');
  for (const f of facilities) assert.deepEqual(texts(f, 'freq-old'), ['OLD'], `one OLD for ${f.dataset.facilityId}`);
  assert.ok(byClass(list, 'freq-row').every(r => hasClass(r, 'freq-row-old')));
  assert.equal(rowOf(list, 'LTAG/GND') && byClass(rowOf(list, 'LTAG/GND'), 'freq-value')[0].textContent, '275.800', 'the values stay');
});
