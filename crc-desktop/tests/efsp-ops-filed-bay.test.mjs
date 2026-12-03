/* The ops-filed Bay tells "no answer" from an empty queue, and marks an old answer with its time
   (docs/wip/DES-SSOT-P04.md §5.3). Grey text only: no extra warning (dark cockpit). */

import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/client-env.mjs';

import { _renderOpsFiledCards, _refreshOpsFiledIfStale } from '../app/public/js/panels/efsp/bay/ops-cards.js';

let now = Date.now();
Date.now = () => now;

async function fetchAndRender(body, status = 200) {
  now += 60_000; // past the refresh throttle
  globalThis.fetch = async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  await _refreshOpsFiledIfStale(document.createElement('div'));
  const el = document.createElement('div');
  _renderOpsFiledCards(el);
  return el.children;
}

test('no answer at crc-sync shows FLIGHT PLANS UNAVAILABLE, not an empty queue', async () => {
  const shown = await fetchAndRender({ ok: false, reason: 'flight plans unavailable' }, 503);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].className, 'efsp-empty');
  assert.equal(shown[0].textContent, 'FLIGHT PLANS UNAVAILABLE');
});

test('a current empty answer shows the empty queue, with no as-of line', async () => {
  const shown = await fetchAndRender({ ok: true, plans: [] });
  assert.deepEqual(shown.map((c) => c.textContent), ['No filed flight plans waiting.']);
});

test('an old answer shows a grey as-of line above the cards', async () => {
  const plans = [{ id: 'P1', callsign: 'VIPER1', seed: { route: 'DCT' } }];
  const shown = await fetchAndRender({ ok: true, plans, old: true, asOf: '2026-11-30T09:05:00.000Z' });
  assert.equal(shown[0].className, 'efsp-filed-plan-asof');
  assert.equal(shown[0].textContent, 'as of 09:05Z');
  assert.equal(shown[1].className, 'efsp-filed-plan-card');
});

test('an old empty answer still shows its as-of line', async () => {
  const shown = await fetchAndRender({ ok: true, plans: [], old: true, asOf: '2026-11-30T23:59:00.000Z' });
  assert.deepEqual(shown.map((c) => c.textContent), ['as of 23:59Z', 'No filed flight plans waiting.']);
});

// ── The filed-plan Bay is its view, not its id (DES-ROLES §4.3, ROLES-PLAN-S6 C2) ─────────────────────────────────
// The snapshot's Bay descriptors are written here with `view: 'filed-plans'`, as the server lane's S2 sends them; the
// Facility directory is the shipped one plus TESTFIELD (crc-sync's fixture file), whose OPS is TF_OPS.
import domStub from './helpers/dom-stub.js';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { panelFacade } from './helpers/panel-facade.mjs';
import { topologyWithFacilities } from './helpers/topology-fixture.mjs';
import { testfield, departureBays } from '../../crc-sync/tests/helpers/fixture-facilities.mjs';
import { isFiledPlansBay, isCoordinationBay, filedPlansBayIds } from '../app/public/js/panels/efsp/bay-kinds.js';
import { bayHasComponentView } from '../app/public/js/panels/efsp/bay-views.js';

const { makeElement } = domStub;
// Unref'd timers, so the mounted panel's timers never hold the test process open (as efsp-metrics-hooks.test.mjs does).
for (const name of ['setTimeout', 'setInterval']) {
  const real = globalThis[name];
  globalThis[name] = (fn, ms, ...args) => { const t = real(fn, ms, ...args); if (t && typeof t.unref === 'function') t.unref(); return t; };
}

test('bay-kinds reads the view: filed-plans and coordination, never an id', () => {
  assert.equal(isFiledPlansBay({ bayId: 'tf_ops-filed', view: 'filed-plans' }), true);
  assert.equal(isFiledPlansBay({ bayId: 'ops-filed' }), false, 'the id alone is not the queue');
  assert.equal(isCoordinationBay({ bayId: 'x', view: 'coordination' }), true);
  assert.equal(isCoordinationBay({ bayId: 'ops-coordination' }), false);
  assert.equal(isFiledPlansBay(null), false);
  assert.deepEqual([...filedPlansBayIds([{ bayId: 'a', view: 'filed-plans' }, { bayId: 'b' }, { bayId: 'c', view: 'final' }])], ['a']);
});

test('a filed-plan or coordination Bay mounts no component view', () => {
  assert.equal(bayHasComponentView({ bayId: 'a', view: 'filed-plans' }), false);
  assert.equal(bayHasComponentView({ bayId: 'b', view: 'coordination' }), false);
  assert.equal(bayHasComponentView({ bayId: 'c', view: 'final' }), false);
  assert.equal(bayHasComponentView({ bayId: 'd', view: 'sfa-freqs' }), true);
});

const PANEL_IDS = [
  'efsp-panel', 'efsp-position-tabs', 'efsp-bay-tabs', 'efsp-bay-content',
  'efsp-new-strip-callsign', 'efsp-create-strip-btn', 'efsp-create-strip-msg',
  'efsp-create-strip-type', 'efsp-create-strip-stereo', 'efsp-create-strip-bind',
  'efsp-dot-command-input', 'efsp-dot-command-preview',
  'efsp-mutation-error', 'efsp-mutation-warning', 'efsp-connection-banner',
];
const TF_BAYS = [
  { bayId: 'tf_ops-filed', positionId: 'TF_OPS', facilityId: 'TESTFIELD', rackIds: ['main'], view: 'filed-plans' },
  { bayId: 'tf-ops-proposed', positionId: 'TF_OPS', facilityId: 'TESTFIELD', rackIds: ['main'], impliesState: 'PROPOSED' },
  { bayId: 'ops-filed', positionId: 'OPS', facilityId: 'INCIRLIK', rackIds: ['main'], view: 'filed-plans' },
  { bayId: 'ops-proposed', positionId: 'OPS', facilityId: 'INCIRLIK', rackIds: ['main'], impliesState: 'PROPOSED' },
];
const stripIn = (stripId, bayId, ownerPositionId, facilityId) => ({
  stripId, cid: '001', flightDataId: `fd-${stripId}`, rev: 1, stripType: 'DEPARTURE', state: 'PROPOSED',
  ownerPositionId, facilityId, bayId, rackId: 'main', orderKey: 'V',
  annotations: {}, flags: { offset: false, flipped: false, removeIndicator: false, highlight: null, attention: null },
  correlation: { state: 'UNCORRELATED' }, coordination: null, tofiCoordination: null, airspaceEntry: null,
});

async function mountTwoOps({ held = { INCIRLIK: ['OPS'], TESTFIELD: ['TF_OPS'] } } = {}) {
  const els = {};
  for (const id of PANEL_IDS) els[id] = makeElement(id.endsWith('-btn') ? 'button' : /type|stereo|bind/.test(id) ? 'select' : 'input');
  const d = globalThis.document;
  d.getElementById = (id) => els[id] || null;
  d.createElement = makeElement;
  d.body = makeElement('body');
  const g = freshGraph();
  (await g.import('panels/efsp/facility-topology.js')).setFacilityTopology(
    topologyWithFacilities([testfield({ bays: departureBays('TF') })]));
  const state = await g.import('panels/efsp/efsp-state.js');
  const ws = await g.import('panels/efsp/efsp-ws.js');
  const bay = await g.import('panels/efsp/bay-view.js');
  const cards = await g.import('panels/efsp/bay/ops-cards.js');
  const panel = await panelFacade(g);
  const creates = [];
  ws.setEfspSender('_sendEfsp', () => {});
  for (const [f, ps] of Object.entries(held)) ws.sendEfspSetPositions(f, ps);
  ws.setEfspSender('sendEfspCreateStrip', (actingPositionId, op, facilityId) => { creates.push({ actingPositionId, bayId: op.bayId, facilityId, callsign: op.flightData.callsign }); return 'mid'; });
  state.applyEfspSnapshot({
    strips: [stripIn('s1', 'tf_ops-filed', 'TF_OPS', 'TESTFIELD'), stripIn('s2', 'tf-ops-proposed', 'TF_OPS', 'TESTFIELD')],
    flightDataList: [], positions: [], bays: TF_BAYS, airspaces: [], correlations: [], marsa: [],
  });
  now += 60_000;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, plans: [{ id: 'P1', callsign: 'VIPER1', seed: {} }] }) });
  await cards._refreshOpsFiledIfStale(makeElement('div'));
  return { els, bay, panel, creates };
}
const cardButtons = (el) => domStub.descendants(el).filter(c => c.className === 'efsp-filed-plan-create-btn');
const click = (el) => { for (const fn of el._listeners.click || []) fn({ preventDefault() {}, stopPropagation() {} }); };

test('a Bay with the filed-plans view, whatever its id, shows the filed-plan queue', async () => {
  const m = await mountTwoOps();
  const el = makeElement('div');
  m.bay.renderBay(el, 'tf_ops-filed');
  assert.equal(cardButtons(el).length, 1, 'one card for the one filed plan');
  assert.ok(el.children.some(c => c.className === 'efsp-filed-plan-card'));
});

test('two OPS held: each filed-plan card creates as its own Bay\'s Position', async () => {
  const m = await mountTwoOps();
  const tf = makeElement('div');
  m.bay.renderBay(tf, 'tf_ops-filed');
  click(cardButtons(tf)[0]);
  const inc = makeElement('div');
  m.bay.renderBay(inc, 'ops-filed');
  click(cardButtons(inc)[0]);
  assert.deepEqual(m.creates, [
    { actingPositionId: 'TF_OPS', bayId: 'tf-ops-proposed', facilityId: 'TESTFIELD', callsign: 'VIPER1' },
    { actingPositionId: 'OPS', bayId: 'ops-proposed', facilityId: 'INCIRLIK', callsign: 'VIPER1' },
  ]);
});

test('a filed-plan card whose Bay\'s Position is not held creates nothing', async () => {
  const m = await mountTwoOps({ held: { INCIRLIK: ['OPS'] } });
  const tf = makeElement('div');
  m.bay.renderBay(tf, 'tf_ops-filed');
  click(cardButtons(tf)[0]);
  assert.deepEqual(m.creates, []);
});

test('the filed-plan Bay\'s tab takes no drop and shows no count; a Strip in it counts toward no Position tab', async () => {
  const m = await mountTwoOps({ held: { TESTFIELD: ['TF_OPS'] } });
  m.panel.initEfspPanel();
  await new Promise(r => setImmediate(r));
  const tabs = m.els['efsp-bay-tabs'].children;
  const filedTab = tabs.find(c => c.dataset && c.dataset.bayId === 'tf_ops-filed');
  const proposedTab = tabs.find(c => c.dataset && c.dataset.bayId === 'tf-ops-proposed');
  assert.ok(filedTab && proposedTab, 'both of TF_OPS\'s Bay tabs are drawn');
  assert.equal(filedTab.dataset.efspDropBay, undefined, 'no drop onto the queue');
  assert.equal(proposedTab.dataset.efspDropBay, 'tf-ops-proposed');
  const countOf = (tab) => { const c = tab.children.find(x => x.className === 'efsp-tab-count'); return c ? c.textContent : null; };
  assert.equal(countOf(filedTab), null, 'no count on the queue tab');
  const posTab = m.els['efsp-position-tabs'].children.find(c => c.dataset && c.dataset.positionId === 'TF_OPS');
  assert.ok(posTab, 'TF_OPS has a Position tab');
  assert.equal(countOf(posTab), '1', 'the one Strip outside the queue; the Strip in the queue Bay is not counted');
});

// ROLES-PLAN-S6 C8: a coordination Bay is its view: a replica waits in one whatever the Bay's id.
test('the coordination rules read the Bay\'s view, not an id suffix', async () => {
  const g = freshGraph();
  const state = await g.import('panels/efsp/efsp-state.js');
  const rules = await g.import('panels/efsp/bay/coordination-rules.js');
  const kinds = await g.import('panels/efsp/bay-kinds.js');
  state.applyEfspSnapshot({ strips: [], flightDataList: [], positions: [], airspaces: [], bays: [
    { bayId: 'tf_handoffs', positionId: 'TF_LC', facilityId: 'TESTFIELD', rackIds: ['main'], view: 'coordination' },
    { bayId: 'lc-coordination', positionId: 'LC', facilityId: 'INCIRLIK', rackIds: ['main'] },
  ] });
  const replica = (bayId) => ({ stripId: 's', bayId, coordination: { state: 'INITIATED' } });
  assert.equal(rules._isPendingCoordinationReplica(replica('tf_handoffs')), true);
  assert.equal(rules._isPendingCoordinationReplica(replica('lc-coordination')), false, 'the suffix alone is no coordination Bay');
  assert.equal(rules._coordinationIsReplica(replica('tf_handoffs')), true);
  assert.equal(kinds.isCoordinationBayId('nope', state.getEfspBays()), false);
});
