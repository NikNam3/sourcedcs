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

async function mount({ extra = {}, old = false, state, signedOn = { INCIRLIK: ['GC'] }, folded = false } = {}) {
  const server = serverFrequencyRows(extra, { old });
  const list = makeElement('div');
  const empty = makeElement('div');
  const find = makeElement('input');
  find.value = '';
  const els = { 'frequency-list': list, 'frequency-empty': empty, 'frequency-find': find };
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
    positions: [{ positionId: 'GC', facilityId: 'INCIRLIK', frequencies: [] }, { positionId: 'CTR', facilityId: 'ANKARA', frequencies: [] }],
    bays: server.bays,
    frequencies: answerState === 'NONE' ? [] : server.rows,
    frequencyState: answerState,
    frequencyOwnersByFacility: server.owners,
  });
  panel.initFrequencyPanel();
  if (!folded && facilityBox(list, 'INCIRLIK')) clickFold(list, 'INCIRLIK');
  return { list, empty, find, sent, panel, efsp, g };
}

test('the panel shows OTHER read-only and last', async () => {
  const { list } = await mount({ extra: { 'UGTB/ATIS': 270.1 } });
  clickFold(list, 'OTHER');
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

test('a row: service, MHz, its Positions (an SFA row its Rack and use), the grey note; no clock mark', async () => {
  const { list } = await mount();
  const gnd = rowOf(list, 'LTAG/GND');
  assert.deepEqual(texts(gnd, 'freq-name'), ['GND']);
  assert.equal(byClass(gnd, 'freq-value')[0].textContent, '275.800');
  assert.deepEqual(texts(gnd, 'freq-who'), ['GC']);
  assert.deepEqual(texts(gnd, 'freq-note'), ['test 1200Z']);
  assert.deepEqual(texts(rowOf(list, 'LTAG/SFA-2'), 'freq-who'), ['freq-2 ROTATION']);
  assert.deepEqual(all(list).filter(n => n.textContent === 'WALL'), [], 'setAt is always wall time: nothing to mark');
});

test('an ATIS row is read-only: no SET, no REMOVE (APRT is its editor)', async () => {
  const { list } = await mount({ extra: { 'LTAG/ATIS': 251.1, 'LTAG/ATIS-VHF': 121.1 } });
  for (const key of ['LTAG/ATIS', 'LTAG/ATIS-VHF']) {
    const r = rowOf(list, key);
    assert.ok(byClass(r, 'freq-value').every(n => n.tagName === 'span'), `${key}: value only read`);
    assert.deepEqual(byClass(r, 'freq-remove'), [], `${key}: no REMOVE`);
  }
  assert.equal(byClass(rowOf(list, 'LTAG/GND'), 'freq-value')[0].tagName, 'button', 'another row of the Facility is still set');
});

test('no RESET; REMOVE only on a service no Position works, SFA REMOVE only on SPARE', async () => {
  const { list, sent } = await mount({ extra: { 'LTAG/SFA-9': 238.1, 'LTAG/CLR': 251.65 } });
  assert.deepEqual(all(list).filter(n => n.textContent === 'RESET'), []);
  assert.deepEqual(byClass(list, 'freq-set-mark'), [], 'no SET mark');
  const removable = (key) => byClass(rowOf(list, key), 'freq-remove').length === 1;
  assert.equal(removable('LTAG/GND'), false, 'GC works it: changed, never removed');
  assert.equal(removable('LTAG/CLR'), true, 'no Position works it');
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
  registry.dispatchEfspMessage({ type: 'efsp-frequency-ack', clientMutationId: m.clientMutationId, ok: false, refusal: { code: 'SOT_UNAVAILABLE' } });
  assert.deepEqual(texts(rowOf(list, 'LTAG/GND'), 'freq-error'), ['no SOT answer, not changed']);
});

test('ADD: owner (the Facility\'s frequencyOwners) and service, or SFA where the Facility has a pool; then the MHz', async () => {
  const { list, sent } = await mount({ signedOn: { INCIRLIK: ['GC'], ANKARA: ['CTR'] } });
  const center = byClass(list, 'freq-facility').find(f => f.dataset.facilityId === 'ANKARA');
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
  const { list, empty } = await mount({ state: 'NONE', signedOn: { INCIRLIK: ['GC'], ANKARA: ['CTR'] } });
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

// DES-ROLES §8b (ROLES-PLAN-S6 C4a): an edit goes as a Position held at the row's Facility, never "the first held".
const typeInto = (list, key, text) => {
  byClass(rowOf(list, key), 'freq-value')[0]._listeners.click[0]();
  const input = byClass(rowOf(list, key), 'freq-input')[0];
  input.value = text;
  input._listeners.input[0]();
  input._listeners.keydown[0]({ key: 'Enter', preventDefault() {} });
};
const incirlikHead = (list) => byClass(list, 'freq-facility').find(f => f.dataset.facilityId === 'INCIRLIK');

test('one Position held at the Facility: no "as" select, the edit goes as it', async () => {
  const { list, sent } = await mount();
  assert.deepEqual(byClass(list, 'freq-as'), []);
  typeInto(list, 'LTAG/GND', '276.1');
  assert.equal(sent.find(x => x.type === 'efsp-frequency-mutation').actingPositionId, 'GC');
});

test('two held at the Facility and no tab clicked: a grey "as" select with nothing chosen; an edit is refused in its row until one is picked', async () => {
  const { list, sent } = await mount({ signedOn: { INCIRLIK: ['GC', 'LC'] } });
  const [sel] = byClass(incirlikHead(list), 'freq-as');
  assert.ok(sel, 'the "as" select is shown');
  assert.equal(sel.value, '', 'nothing preselected');
  typeInto(list, 'LTAG/GND', '276.1');
  assert.equal(sent.filter(x => x.type === 'efsp-frequency-mutation').length, 0, 'nothing sent');
  assert.match(texts(rowOf(list, 'LTAG/GND'), 'freq-error')[0], /GC and LC/);
  const [sel2] = byClass(incirlikHead(list), 'freq-as');
  sel2.value = 'LC';
  sel2._listeners.change[0]();
  const input = byClass(rowOf(list, 'LTAG/GND'), 'freq-input')[0]; // the typed value is kept, with the refusal
  assert.equal(input.value, '276.1');
  input._listeners.keydown[0]({ key: 'Enter', preventDefault() {} });
  assert.equal(sent.find(x => x.type === 'efsp-frequency-mutation').actingPositionId, 'LC');
});

const facilityBox = (list, id) => byClass(list, 'freq-facility').find(f => f.dataset.facilityId === id);
const clickFold = (list, id) => byClass(facilityBox(list, id), 'radio-fold-toggle')[0]._listeners.click[0]();

test('every Facility starts folded, one\'s own too; the arrow and ADD open one', async () => {
  const { list } = await mount({ extra: { 'UGTB/ATIS': 270.1 }, folded: true });
  assert.deepEqual(byClass(list, 'freq-row'), []);
  clickFold(list, 'OTHER');
  clickFold(list, 'INCIRLIK');
  assert.ok(rowOf(list, 'LTAG/GND'));
  clickFold(list, 'INCIRLIK');
  assert.equal(rowOf(list, 'LTAG/GND'), undefined);
  assert.deepEqual(texts(facilityBox(list, 'INCIRLIK'), 'freq-facility-id'), ['INCIRLIK']);
  assert.ok(rowOf(list, 'UGTB/ATIS'), 'the other stays open');
  byClass(facilityBox(list, 'INCIRLIK'), 'freq-add')[0]._listeners.click[0]();
  assert.ok(rowOf(list, 'LTAG/GND'));
  assert.equal(byClass(list, 'freq-add-line').length, 1);
});

test('a refusal that arrives after the Facility was folded opens it', async () => {
  const { list, sent, g } = await mount();
  typeInto(list, 'LTAG/GND', '276.1');
  clickFold(list, 'INCIRLIK');
  assert.equal(rowOf(list, 'LTAG/GND'), undefined);
  const m = sent.find(x => x.type === 'efsp-frequency-mutation');
  const registry = await g.import('panels/efsp/efsp-message-registry.js');
  registry.dispatchEfspMessage({ type: 'efsp-frequency-ack', clientMutationId: m.clientMutationId, ok: false, refusal: { code: 'SOT_UNAVAILABLE' } });
  assert.deepEqual(texts(rowOf(list, 'LTAG/GND'), 'freq-error'), ['no SOT answer, not changed']);
});

test('both selectors of the panel have the app\'s selector style', async () => {
  const { list } = await mount({ signedOn: { INCIRLIK: ['GC', 'LC'] } });
  byClass(facilityBox(list, 'INCIRLIK'), 'freq-add')[0]._listeners.click[0]();
  for (const c of ['freq-as', 'freq-add-where']) assert.ok(hasClass(byClass(list, c)[0], 'radio-select'), c);
});

test('FIND leaves the rows with every typed word, opens their Facility, and Escape brings all back', async () => {
  const { list, find } = await mount({ extra: { 'UGTB/ATIS': 270.1 } });
  const type = (text) => { find.value = text; find._listeners.input[0](); };
  const keys = () => byClass(list, 'freq-row').map(r => r.dataset.key);
  type('ugtb 270.1');
  assert.deepEqual(keys(), ['UGTB/ATIS'], 'a folded Facility opens');
  assert.deepEqual(byClass(list, 'freq-facility').map(f => f.dataset.facilityId), ['OTHER']);
  type('incirlik gnd');
  assert.deepEqual(keys(), ['LTAG/GND']);
  type('zzz');
  assert.deepEqual(texts(list, 'freq-unavailable'), ['NO MATCH']);
  find._listeners.keydown[0]({ key: 'Escape', stopPropagation() {} });
  assert.equal(find.value, '');
  assert.ok(rowOf(list, 'LTAG/GND'));
  assert.equal(rowOf(list, 'UGTB/ATIS'), undefined, 'folded as before');
});
