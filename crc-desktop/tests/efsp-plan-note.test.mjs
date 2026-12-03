/* A posted Strip's plan marks (DES-V26 §3.3, docs/adr/0175): the filed plan changed or went after the Strip was
 * cleared, and the filed real-world time beside the Board's mission-time P-time. Rendered through the REAL
 * strip-element.js / strip-view.js / strip-expanded.js against the shared DOM stub.
 *
 * planNote lives on the Strip ('CHANGED' | 'CANCELLED' | null); planRef on the flight data, its realDepUtc
 * real-world epoch ms. A hand-made Strip has neither, and shows neither.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/client-env.mjs';
import domStub from './helpers/dom-stub.js';
import { freshGraph } from './helpers/fresh-graph.mjs';

const { descendants } = domStub;

const REAL_1930 = Date.UTC(2026, 11, 3, 19, 30);
const MISSION_1415 = Date.UTC(2016, 5, 21, 14, 15);

function strip(stripId, flightDataId, over = {}) {
  return {
    stripId, cid: '001', flightDataId, rev: 1, stripType: 'DEPARTURE', state: 'CLEARED', ownerPositionId: 'CD',
    facilityId: 'INCIRLIK', bayId: 'cd-cleared', rackId: 'main', orderKey: 'V',
    annotations: {}, flags: { offset: false, flipped: false, removeIndicator: false, highlight: null, attention: null },
    coordination: null, tofiCoordination: null, airspaceEntry: null, ...over,
  };
}

function flightData(flightDataId, callsign, planRef) {
  return {
    flightDataId, rev: 2, provenance: {},
    identity: { callsign, beaconAssigned: '4521', trackDegradationFlag: 'NONE' },
    filed: {}, assigned: {}, tofi: { separationRegime: null }, airspace: {}, comms: {},
    timeInputs: { flightPlanDepartureUtc: MISSION_1415 },
    military: { ordnanceState: 'CLEAN', hookRequired: false, alertStatus: 'NONE', mtr: {} },
    ...(planRef ? { planRef } : {}),
  };
}

const ref = (over = {}) => ({ planId: 'p1', aircraftId: 'VIPER11', realDepUtc: REAL_1930, stripId: 's-changed', pinned: false, lastEditWall: null, rerouted: false, ...over });

const FLIGHT_DATA_LIST = [
  flightData('f-changed', 'VIPER11', ref()),
  flightData('f-cancelled', 'VIPER12', ref({ planId: 'p2', aircraftId: 'VIPER12', stripId: 's-cancelled' })),
  flightData('f-posted', 'VIPER13', ref({ planId: 'p3', aircraftId: 'VIPER13', stripId: 's-posted' })),
  flightData('f-hand', 'HAND1', null),
];
const STRIPS = [
  strip('s-changed', 'f-changed', { planNote: 'CHANGED' }),
  strip('s-cancelled', 'f-cancelled', { planNote: 'CANCELLED' }),
  strip('s-posted', 'f-posted', { planNote: null }),
  strip('s-hand', 'f-hand'),
];

async function mount() {
  globalThis.document.getElementById = () => null;
  const g = freshGraph();
  const state = await g.import('panels/efsp/efsp-state.js');
  const ws = await g.import('panels/efsp/efsp-ws.js');
  const bay = await g.import('panels/efsp/bay-view.js');
  const stripEl = await g.import('panels/efsp/bay/strip-element.js');
  const expanded = await g.import('panels/efsp/bay/strip-expanded.js');
  const template = await g.import('panels/efsp/strip-template.js');
  ws.setEfspSender('_sendEfsp', () => {});
  ws.sendEfspSetPositions('INCIRLIK', ['CD']);
  bay._setRenderAllOpenEfspBaysForTest(() => {});
  state.applyEfspSnapshot({ strips: STRIPS, flightDataList: FLIGHT_DATA_LIST, positions: [], bays: [], airspaces: [], correlations: [], marsa: [] });
  const build = (stripId) => stripEl._buildStripEl(state.getEfspStrip(stripId));
  const buildExpanded = (stripId) => { expanded._setExpandedStripId(stripId); return build(stripId); };
  return { state, template, build, buildExpanded };
}

const slot = (el, key) => descendants(el).find(c => c.dataset && c.dataset.slot === key);
const allText = (el) => descendants(el).map(c => c.textContent || '').join(' | ');

test('planNote CHANGED is an amber PLAN CHANGED mark (--efsp-attn tone)', async () => {
  const m = await mount();
  const el = m.build('s-changed');
  const mark = slot(el, 'planNote');
  assert.ok(mark, 'a plan mark');
  assert.equal(mark.textContent, 'PLAN CHANGED');
  assert.match(mark.className, /efsp-ind-attn/, 'amber: the attn tone, which reads --efsp-attn');
  assert.ok(mark.title, 'the reason on hover');
  assert.ok(el.classList._set.has('efsp-strip-alert-attn'), 'the Strip edge goes amber, not red');
  assert.equal(el.classList._set.has('efsp-strip-alert'), false, 'never the red tier');
  assert.notEqual(mark.tagName && mark.tagName.toLowerCase(), 'button', 'a mark, not a button on the face');
});

test('planNote CANCELLED is PLAN CANCELLED', async () => {
  const m = await mount();
  const mark = slot(m.build('s-cancelled'), 'planNote');
  assert.equal(mark.textContent, 'PLAN CANCELLED');
  assert.match(mark.className, /efsp-ind-attn/);
});

test('planNote null, or no planNote at all, draws nothing', async () => {
  const m = await mount();
  assert.equal(slot(m.build('s-posted'), 'planNote'), undefined);
  assert.equal(slot(m.build('s-hand'), 'planNote'), undefined);
  assert.equal(m.build('s-posted').classList._set.has('efsp-strip-alert-attn'), false, 'a quiet posted Strip is grey');
});

test('a posted Strip shows FILED 1930Z REAL beside its P-time: Block 6 hover and the expanded view', async () => {
  const m = await mount();
  const s = m.state.getEfspStrip('s-posted');
  const fd = m.state.getEfspFlightData('f-posted');
  const title = m.template.timeChainTitleFor('6', fd, s);
  assert.match(title, /1415Z/, 'the P-time stays mission time');
  assert.match(title, /FILED 1930Z REAL/);
  assert.match(m.template.blockTitleFor('6', fd, s), /FILED 1930Z REAL/, 'the label hover too');
  assert.match(allText(m.buildExpanded('s-posted')), /FILED 1930Z REAL/, 'the detail view');
});

test('a hand-made Strip shows neither the mark nor the filed real time', async () => {
  const m = await mount();
  const s = m.state.getEfspStrip('s-hand');
  const fd = m.state.getEfspFlightData('f-hand');
  assert.doesNotMatch(m.template.timeChainTitleFor('6', fd, s), /FILED|REAL/);
  const el = m.buildExpanded('s-hand');
  assert.doesNotMatch(allText(el), /FILED|REAL|PLAN CHANGED|PLAN CANCELLED/);
});
