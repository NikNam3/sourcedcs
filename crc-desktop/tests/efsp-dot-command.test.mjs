
/* Unit tests for the dot-command parser (dot-command.js) — the guide's
   §7.1 rule 5 persistent `.verb args` input surface. */

import test from 'node:test';
import assert from 'node:assert/strict';

import { parseDotCommand } from '../app/public/js/panels/efsp/dot-command.js';

test('parses a bare verb with no arguments', () => {
  assert.deepEqual(parseDotCommand('.drop'), { verb: 'drop', args: [] });
});

test('parses a verb with a single argument', () => {
  assert.deepEqual(parseDotCommand('.hold 1400'), { verb: 'hold', args: ['1400'] });
});

test('parses a verb with multiple whitespace-separated arguments', () => {
  assert.deepEqual(parseDotCommand('.release 1400 void'), { verb: 'release', args: ['1400', 'void'] });
});

test('collapses multiple spaces between arguments', () => {
  assert.deepEqual(parseDotCommand('.hold   1400    now'), { verb: 'hold', args: ['1400', 'now'] });
});

test('normalizes the verb to lowercase', () => {
  assert.deepEqual(parseDotCommand('.DROP'), { verb: 'drop', args: [] });
});

test('trims leading/trailing whitespace on the whole input', () => {
  assert.deepEqual(parseDotCommand('   .drop   '), { verb: 'drop', args: [] });
});

test('returns null for input not starting with a dot', () => {
  assert.equal(parseDotCommand('drop'), null);
});

test('returns null for empty or whitespace-only input', () => {
  assert.equal(parseDotCommand(''), null);
  assert.equal(parseDotCommand('   '), null);
});

test('returns null for a lone dot with nothing after it', () => {
  assert.equal(parseDotCommand('.'), null);
});

test('returns null/handles undefined input without throwing', () => {
  assert.equal(parseDotCommand(undefined), null);
  assert.equal(parseDotCommand(null), null);
});

// ── WP5: .bind / .unbind (guide §6.6 rule 1, §7.1 rules 4-5) ─────────────
// The badge's candidate picker is a pointer affordance. The guide is explicit
// that the dot-command surface is "a primary feature, not a power-user extra",
// and that data-entry positions need an efficient keyboard path.

test('parseDotCommand reads .bind with a track id', () => {
  assert.deepEqual(parseDotCommand('.bind 101'), { verb: 'bind', args: ['101'] });
});

test('parseDotCommand reads .unbind with no argument', () => {
  assert.deepEqual(parseDotCommand('.unbind'), { verb: 'unbind', args: [] });
});

test('parseDotCommand is case-insensitive on the verb, as it is for every other one', () => {
  assert.deepEqual(parseDotCommand('.BIND 101'), { verb: 'bind', args: ['101'] });
});

test('parseDotCommand keeps a track id that is not numeric — DCS ids are opaque strings', () => {
  assert.deepEqual(parseDotCommand('.bind unit-42'), { verb: 'bind', args: ['unit-42'] });
});

// ── .stereo (§9.10, docs/adr/0050) ───────────────────────────────────────
// Characterisation, not new behaviour: .stereo needed NO parser change at
// all. These pin that — if someone later "improves" the parser (quoted
// arguments, say), the single-token route-name rule efsp-panel.js's
// _fileStereoByName depends on would break here first.

test('.stereo parses as an ordinary two-argument verb', () => {
  assert.deepEqual(parseDotCommand('.stereo PACK1 VIPER11'), { verb: 'stereo', args: ['PACK1', 'VIPER11'] });
});

test('.stereo with a missing callsign parses fine — arity is the dispatcher\'s business, not the parser\'s', () => {
  assert.deepEqual(parseDotCommand('.stereo PACK1'), { verb: 'stereo', args: ['PACK1'] });
  assert.deepEqual(parseDotCommand('.stereo'), { verb: 'stereo', args: [] });
});

test('a spaced route name splits into two arguments — which is why the name must be one token', () => {
  // `.stereo PACK 1 VIPER11` is indistinguishable from a two-token name
  // followed by a callsign. The dispatcher takes args[0] as the name, and
  // stereo-routes.js's normaliser is what makes `PACK1` reach a route the
  // squadron spelled "PACK 1".
  assert.deepEqual(parseDotCommand('.stereo PACK 1 VIPER11'), { verb: 'stereo', args: ['PACK', '1', 'VIPER11'] });
});

test('the verb lowercases, so .STEREO works from a caps-lock console', () => {
  assert.deepEqual(parseDotCommand('.STEREO PACK1 VIPER11'), { verb: 'stereo', args: ['PACK1', 'VIPER11'] });
});

// ── Whom a dot command acts as (DES-ROLES §8b, ROLES-PLAN-S6 C4a) ───────────────────────────────────────────────────
// The Strip's owner when held; else the Position tab the controller CLICKED (the panel's auto-selected first tab is not a
// click), held at the Strip's Facility; else the only one held there; else refused, nothing sent.
import './helpers/client-env.mjs';
import domStub from './helpers/dom-stub.js';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { panelFacade } from './helpers/panel-facade.mjs';
import { shippedTopology } from './helpers/topology-fixture.mjs';

for (const name of ['setTimeout', 'setInterval']) {
  const real = globalThis[name];
  globalThis[name] = (fn, ms, ...args) => { const t = real(fn, ms, ...args); if (t && typeof t.unref === 'function') t.unref(); return t; };
}
const PANEL_IDS = [
  'efsp-panel', 'efsp-position-tabs', 'efsp-bay-tabs', 'efsp-bay-content',
  'efsp-new-strip-callsign', 'efsp-create-strip-btn', 'efsp-create-strip-msg',
  'efsp-create-strip-type', 'efsp-create-strip-stereo', 'efsp-create-strip-bind',
  'efsp-dot-command-input', 'efsp-dot-command-preview',
  'efsp-mutation-error', 'efsp-mutation-warning', 'efsp-connection-banner',
];
const BAYS = [
  { bayId: 'cd-pending', positionId: 'CD', facilityId: 'INCIRLIK', rackIds: ['main'] },
  { bayId: 'gc-taxi-out', positionId: 'GC', facilityId: 'INCIRLIK', rackIds: ['main'] },
  { bayId: 'lc-queue', positionId: 'LC', facilityId: 'INCIRLIK', rackIds: ['main'] },
];
const stripOf = (stripId, ownerPositionId, bayId) => ({
  stripId, cid: '001', flightDataId: `fd-${stripId}`, rev: 1, stripType: 'DEPARTURE', state: 'PENDING_CLEARANCE',
  ownerPositionId, facilityId: 'INCIRLIK', bayId, rackId: 'main', orderKey: 'V',
  annotations: {}, flags: { offset: false, flipped: false, removeIndicator: false, highlight: null, attention: null },
  correlation: { state: 'UNCORRELATED' }, coordination: null, tofiCoordination: null, airspaceEntry: null,
});

async function mountHeld(held) {
  const els = {};
  for (const id of PANEL_IDS) els[id] = domStub.makeElement(id.endsWith('-btn') ? 'button' : /type|stereo|bind/.test(id) ? 'select' : 'input');
  const d = globalThis.document;
  d.getElementById = (id) => els[id] || null;
  d.createElement = domStub.makeElement;
  d.body = domStub.makeElement('body');
  const g = freshGraph();
  (await g.import('panels/efsp/facility-topology.js')).setFacilityTopology(shippedTopology());
  const state = await g.import('panels/efsp/efsp-state.js');
  const ws = await g.import('panels/efsp/efsp-ws.js');
  const bay = await g.import('panels/efsp/bay-view.js');
  const selection = await g.import('panels/efsp/bay/selection.js');
  const panel = await panelFacade(g);
  const sent = [];
  ws.setEfspSender('_sendEfsp', () => {});
  ws.sendEfspSetPositions('INCIRLIK', held);
  ws.setEfspSender('sendEfspMutation', (actingPositionId, s, op) => { sent.push({ actingPositionId, stripId: s.stripId, kind: op.kind }); return 'mid'; });
  bay._setRenderBayForTest(() => {});
  bay._setRenderAllOpenEfspBaysForTest(() => {});
  state.applyEfspSnapshot({
    strips: [stripOf('cd1', 'CD', 'cd-pending'), stripOf('lc1', 'LC', 'lc-queue')],
    flightDataList: [], positions: [], bays: BAYS, airspaces: [], correlations: [], marsa: [],
  });
  panel.initEfspPanel();
  await new Promise(r => setImmediate(r));
  const drop = (stripId) => { selection._setSelectedStripIdForTest(stripId); panel._dispatchDotCommand({ verb: 'drop', args: [] }); };
  const posTab = (id) => els['efsp-position-tabs'].children.find(c => c.dataset && c.dataset.positionId === id);
  return { els, sent, drop, posTab };
}

test('a dot command on a held Strip acts as its owner', async () => {
  const m = await mountHeld(['GC', 'LC']);
  m.drop('lc1');
  assert.deepEqual(m.sent, [{ actingPositionId: 'LC', stripId: 'lc1', kind: 'DropStrip' }]);
});

test('two held, a Strip neither owns, no tab clicked: refused (the auto-selected first tab does not count)', async () => {
  const m = await mountHeld(['GC', 'LC']);
  m.drop('cd1');
  assert.deepEqual(m.sent, []);
  assert.match(m.els['efsp-dot-command-preview'].textContent, /GC and LC/);
});

test('two held, the controller clicked a Position tab: the command acts as it', async () => {
  const m = await mountHeld(['GC', 'LC']);
  for (const fn of m.posTab('LC')._listeners.click) fn({});
  m.drop('cd1');
  assert.deepEqual(m.sent, [{ actingPositionId: 'LC', stripId: 'cd1', kind: 'DropStrip' }]);
});

test('one held: the command acts as it', async () => {
  const m = await mountHeld(['GC']);
  m.drop('cd1');
  assert.deepEqual(m.sent, [{ actingPositionId: 'GC', stripId: 'cd1', kind: 'DropStrip' }]);
});
