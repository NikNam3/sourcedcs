/* V26-PLAN-1 Task 2b (human, 2026-12-03): no button and no menu entry for a new code. Block 5 is edited as always;
 * emptied and committed with Enter, an IFR Strip sends NewCode (crc-sync draws a random code) and a VFR Strip still
 * sends CancelFlightFollowing (crc-sync docs/adr/0146). While the input is empty it shows what Enter will do: a grey
 * NEW CODE (IFR) or VFR (VFR) placeholder. A typed code another flight holds comes back CODE_IN_USE, in the field.
 *
 * The render harness is a small copy of efsp-ui-reachability.test.mjs's renderStrip: the real module graph, the DOM
 * stub, the mutation sender captured.
 */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';
import * as domStub from './helpers/dom-stub.js';
import { shippedCoordinationBays, shippedTopology } from './helpers/topology-fixture.mjs';
import { blockInputPlaceholderFor } from '../app/public/js/panels/efsp/strip-template.js';
import { MUTATION_ERROR_MESSAGES, refusalSentence } from '../app/public/js/panels/efsp/panel/refusal.js';

const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => { const t = realSetTimeout(fn, ms, ...args); if (t && t.unref) t.unref(); return t; };

const MODULES = [
  'panels/efsp/bay-view.js', 'panels/efsp/efsp-state.js', 'panels/efsp/efsp-ws.js', 'panels/efsp/panel/refusal.js',
  'panels/efsp/panel/state.js', 'panels/efsp/bay/block-edit.js', 'panels/efsp/bay/strip-element.js',
];

const FD = (overrides = {}) => ({
  flightDataId: 'f1', rev: 1, provenance: {},
  identity: { callsign: 'VIPER1', beaconAssigned: '2345', trackDegradationFlag: 'NONE' },
  filed: {}, assigned: {}, tofi: { ifrActive: true }, airspace: {}, comms: {},
  military: { ordnanceState: 'CLEAN', hookRequired: false, alertStatus: 'NONE', mtr: {} },
  ...overrides,
});

const STRIP = (overrides = {}) => ({
  stripId: 's1', cid: '001', flightDataId: 'f1', rev: 1, stripType: 'DEPARTURE', state: 'HANDED_OFF',
  ownerPositionId: 'AP', facilityId: 'INCIRLIK', bayId: 'ap-departures', rackId: 'main', orderKey: 'V',
  annotations: {}, flags: { offset: false, flipped: false, removeIndicator: false, highlight: null, attention: null },
  correlation: { state: 'UNCORRELATED' }, coordination: null, tofiCoordination: null, airspaceEntry: null,
  ...overrides,
});

const VFR_STRIP = () => STRIP({ stripType: 'VFR', state: 'TRACKED', ownerPositionId: 'CTR', facilityId: 'CENTER', bayId: 'ctr-overflight' });

async function render({ strip, flightData, signedOn, refusal = null }) {
  globalThis.document = {
    getElementById: () => null, createElement: domStub.makeElement, body: domStub.makeElement('body'),
    activeElement: null, addEventListener() {}, removeEventListener() {},
  };
  Object.assign(globalThis, { innerWidth: 1600, innerHeight: 1000, addEventListener() {}, removeEventListener() {} });
  const g = freshGraph();
  (await g.import('panels/efsp/facility-topology.js')).setFacilityTopology(shippedTopology());
  (await g.import('panels/efsp/efsp-metrics-client.js'))._setEfspMetricsClientForTest({ noteSearch() {}, noteBayVisible() {}, noteStripSelected() {}, noteGesture() {}, flush() { return 0; } });
  const ns = [];
  for (const m of MODULES) ns.push(await g.import(m));
  const m = new Proxy({}, { get: (_, name) => (ns.find(n => name in n) || {})[name] });
  const sent = [];
  m.setEfspSender('_sendEfsp', () => {});
  m.sendEfspSetPositions(strip.facilityId, signedOn);
  m.setEfspSender('sendEfspMutation', (actingPositionId, s, op) => { sent.push({ actingPositionId, op }); return 'mid'; });
  m._setRenderAllOpenEfspBaysForTest(() => {});
  m._setCurrentRefusalForTest(refusal);
  m._setActiveBayId(strip.bayId);
  m._setBayContentElForTest({ isConnected: true, offsetParent: {} });
  m.applyEfspSnapshot({ strips: [strip], flightDataList: [flightData], positions: [], bays: shippedCoordinationBays(), airspaces: [], correlations: [], marsa: [] });
  return { el: m._buildStripEl(strip), sent, m };
}

const descendants = (el) => domStub.descendants(el);
const cell = (el, blockId) => descendants(el).find(c => c.dataset && c.dataset.block === blockId);
const openInput = (el) => descendants(el).find(c => (c.className || '').split(/\s+/).includes('efsp-block-input'));
function fire(el, type, ev = {}) {
  assert.ok(el, 'no element to fire on');
  for (const fn of el._listeners[type] || []) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
}

/** Opens Block 5, empties it and presses Enter. */
function emptyBlock5AndEnter(el) {
  fire(cell(el, '5'), 'click');
  const input = openInput(el);
  assert.ok(input, 'Block 5 did not open for editing');
  input.value = '';
  fire(input, 'input');
  fire(input, 'keydown', { key: 'Enter' });
  return input;
}

test('the empty Block 5 input says what Enter will do: NEW CODE on an IFR Strip, VFR on a VFR Strip', () => {
  assert.equal(blockInputPlaceholderFor('5', STRIP()), 'NEW CODE');
  assert.equal(blockInputPlaceholderFor('5', STRIP({ stripType: 'ARRIVAL' })), 'NEW CODE');
  assert.equal(blockInputPlaceholderFor('5', VFR_STRIP()), 'VFR');
  assert.equal(blockInputPlaceholderFor('3', STRIP()), 'TYPE/WAKE', 'the other placeholders are unchanged');
  assert.equal(blockInputPlaceholderFor('9', STRIP()), null);
});

test('the opened Block 5 input carries the placeholder', async () => {
  const ifr = await render({ strip: STRIP(), flightData: FD(), signedOn: ['AP'] });
  fire(cell(ifr.el, '5'), 'click');
  assert.equal(openInput(ifr.el).placeholder, 'NEW CODE');
  assert.equal(openInput(ifr.el).value, '2345', 'it opens on the code, as always');
  const vfr = await render({ strip: VFR_STRIP(), flightData: FD(), signedOn: ['CTR'] });
  fire(cell(vfr.el, '5'), 'click');
  assert.equal(openInput(vfr.el).placeholder, 'VFR');
});

test('emptied Block 5 + Enter on an IFR Strip sends NewCode', async () => {
  const { el, sent } = await render({ strip: STRIP(), flightData: FD(), signedOn: ['AP'] });
  emptyBlock5AndEnter(el);
  assert.deepEqual(sent, [{ actingPositionId: 'AP', op: { kind: 'NewCode' } }]);
});

test('emptied Block 5 + Enter on a VFR Strip still sends CancelFlightFollowing', async () => {
  const { el, sent } = await render({ strip: VFR_STRIP(), flightData: FD(), signedOn: ['CTR'] });
  emptyBlock5AndEnter(el);
  assert.deepEqual(sent.map(s => s.op), [{ kind: 'CancelFlightFollowing' }]);
});

test('a typed code is still a SetBlock, and Escape still reverts', async () => {
  const { el, sent } = await render({ strip: STRIP(), flightData: FD(), signedOn: ['AP'] });
  fire(cell(el, '5'), 'click');
  const input = openInput(el);
  input.value = '3456';
  fire(input, 'keydown', { key: 'Enter' });
  assert.deepEqual(sent.map(s => s.op), [{ kind: 'SetBlock', blockId: '5', value: '3456' }]);
  fire(cell(el, '5'), 'click');
  const again = openInput(el);
  again.value = '';
  fire(again, 'keydown', { key: 'Escape' });
  assert.equal(sent.length, 1, 'Escape sends nothing');
});

test('CODE_IN_USE is worded, and names the flight holding the code', () => {
  assert.equal(typeof MUTATION_ERROR_MESSAGES.CODE_IN_USE, 'string');
  assert.match(refusalSentence('CODE_IN_USE', 'AAA1111'), /AAA1111/);
});

test('a typed taken code shows CODE_IN_USE in Block 5, with the typed code put back', async () => {
  const { m } = await render({ strip: STRIP(), flightData: FD(), signedOn: ['AP'] });
  m._showMutationError('CODE_IN_USE', 'AAA1111', { pending: { stripId: 's1', op: { kind: 'SetBlock', blockId: '5', value: '3456' } } });
  const refusal = m.getCurrentEfspRefusal();
  assert.equal(refusal.blockId, '5');
  assert.match(refusal.message, /AAA1111/);
  const { el } = await render({ strip: STRIP(), flightData: FD(), signedOn: ['AP'], refusal });
  const input = openInput(el);
  assert.ok(input && input.classList.contains('efsp-block-refused'), 'the field is marked refused');
  assert.equal(input.value, '3456');
});

test('a refused NewCode marks Block 5 too', async () => {
  const { m } = await render({ strip: STRIP(), flightData: FD(), signedOn: ['AP'] });
  m._showMutationError('VALIDATION_ERROR', 'no discrete beacon code is free', { pending: { stripId: 's1', op: { kind: 'NewCode' } } });
  assert.equal(m.getCurrentEfspRefusal().blockId, '5');
});
