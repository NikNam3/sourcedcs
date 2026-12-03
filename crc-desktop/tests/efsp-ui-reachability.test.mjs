/* Can a controller actually DO the things the sorties test?
 *
 * The server-side scenario suite proves the ops work. It says nothing about
 * whether anything in the panel sends them — and twice now a Block has been
 * added to the Block Map, validated server-side, gated the state machine, and
 * been completely invisible because the compact Strip view renders a
 * hand-maintained list (docs/adr/0022 closed that for 5A/24A; §3.8's whole
 * release model shipped the same way and was found by asking this question).
 *
 * Two halves:
 *  1. Reachability — every writable Block is somewhere a controller can get
 *     at, or is on an explicit list saying why not.
 *  2. Dispatch — the real bay-view.js rendering a real Strip, against a DOM
 *     stub, asserting the controls a sortie needs exist and send the right
 *     op. Not a browser, so it proves the wiring rather than the pixels.
 */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { shippedCoordinationBays } from './helpers/coordination-bays.mjs';
import { BLOCK_MAPS, isBlockEditable, enumSelectOptionsFor, isBooleanToggleBlock } from '../app/public/js/panels/efsp/strip-template.js';
import { COMPACT_BLOCKS_BY_ROLE, compactBlocksFor as _compactBlocksFor } from '../app/public/js/panels/efsp/strip-fields.js';
import { INDICATOR_ORDER } from '../app/public/js/panels/efsp/strip-alerts.js';
import { HAND_BACK_TO, TOFI_ANSWERED_BY } from '../app/public/js/panels/efsp/bay/authority-mirror.js';
import * as domStub from './helpers/dom-stub.js';
import * as serverConfig from "./helpers/server-config.mjs";
import { shippedTopology } from './helpers/topology-fixture.mjs';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';

// The field lists and the mirrors read a Position's role from the snapshot's topology (DES-ROLES §4.2).
setFacilityTopology(shippedTopology());

const require = createRequire(import.meta.url);

/**
 * One fresh generation of the client module graph per render (tests/helpers/fresh-graph.mjs), the
 * module equivalent of the old per-render vm sandbox. `sandbox` is a facade over that generation's
 * module namespaces: a read finds the exported name in any of them, a write goes through the module's
 * explicit test setter (a module cannot have an imported function replaced from outside).
 */
const SANDBOX_MODULES = [
  'panels/efsp/bay-view.js', 'panels/efsp/strip-view.js', 'panels/efsp/strip-dom.js', 'panels/efsp/strip-exchanges.js', 'panels/efsp/strip-alerts.js', 'panels/efsp/strip-indicators.js', 'panels/efsp/strip-menu.js', 'panels/efsp/efsp-state.js', 'panels/efsp/efsp-arrivals.js',
  'panels/efsp/efsp-stereo-routes.js', 'panels/efsp/strip-template.js', 'panels/efsp/strip-fields.js', 'panels/efsp/efsp-ws.js',
  'panels/efsp/efsp-panel.js', 'panels/efsp/carrier-state.js', 'panels/efsp/carrier-panel.js', 'panels/efsp/scramble.js',
  'panels/efsp/airspace-panel.js', 'picture.js',
  // bay-view.js no longer re-exports the bay/* features: the facade finds them in their own modules.
  'panels/efsp/bay/strip-element.js', 'panels/efsp/bay/popovers/coordination.js', 'panels/efsp/bay/popovers/tofi.js',
  'panels/efsp/bay/popovers/airspace-entry.js', 'panels/efsp/bay/popovers/marsa.js', 'panels/efsp/bay/popovers/bind.js',
  'panels/efsp/panel/state.js', 'panels/efsp/panel/staleness.js', 'panels/efsp/panel/tabs.js', 'panels/efsp/panel/arrivals.js', 'panels/efsp/panel/create-strip.js', 'panels/efsp/panel/refusal.js', 'panels/efsp/panel/dot-commands.js',
  'panels/efsp/bay/dispatch.js', 'panels/efsp/bay/selection.js', 'panels/efsp/bay/strip-signature.js', 'panels/efsp/bay/coordination-rules.js',
  'panels/efsp/bay/popover-portal.js', 'panels/efsp/bay/block-edit.js', 'panels/efsp/bay/authority-mirror.js', 'panels/efsp/bay/open-bays.js',
];
async function loadSandbox() {
  const g = freshGraph();
  (await g.import('panels/efsp/facility-topology.js')).setFacilityTopology(shippedTopology()); // the snapshot's directory
  const namespaces = [];
  for (const m of SANDBOX_MODULES) namespaces.push(await g.import(m));
  // The snapshot's coordination Bays make a Strip's Bay visible to the metrics client, whose flush timer would then hold
  // the process open: the measurements are efsp-metrics-hooks.test.mjs's, so here they go nowhere.
  (await g.import('panels/efsp/efsp-metrics-client.js'))._setEfspMetricsClientForTest({ noteSearch() {}, noteBayVisible() {}, noteStripSelected() {}, noteGesture() {}, flush() { return 0; } });
  const bayView = namespaces[0];
  const find = (name) => namespaces.find(ns => name in ns);
  return new Proxy({}, {
    get(_, name) {
      if (name === 'document') return globalThis.document;
      const ns = find(name);
      return ns ? ns[name] : undefined;
    },
    set(_, name, value) {
      if (name === 'renderAllOpenEfspBays') bayView._setRenderAllOpenEfspBaysForTest(value);
      else throw new TypeError(`sandbox.${String(name)} has no test setter`);
      return true;
    },
  });
}

const CLIENT = path.join(import.meta.dirname, '../app/public/js/panels/efsp');

// ── 1. reachability ──────────────────────────────────────────────────────
//
// This half used to hold every writable Block to being in the compact view OR
// on a DELIBERATELY_NOT_IN_COMPACT_VIEW excuse list. That list is gone, and
// its absence is the point: most of its entries excused a Block with the
// reason "annotation editor" — a surface that was never built. An excuse list
// whose reasons name surfaces that do not exist is a test reporting green
// while covering nothing, and it hid the fact that five of six MARSA interlock
// Blocks, and several guide-REQUIRED Blocks including 9A-FUEL, could not be
// reached from the panel at all.
//
// So the check is behavioural now: render the Strip, render it expanded, and
// require every writable Block to actually appear in one of them. Nothing can
// be excused by assertion.

/** The compact Block list bay-view.js actually renders, read from the module rather than scraped out of its source. */
function compactBlocksFor(stripType, positionId, flightData, strip = null) {
  return _compactBlocksFor(stripType, positionId, flightData, strip);
}

// Every (strip type, owning Position) pair the field lists distinguish, plus one
// Position no list names, so the per-strip-type fallback is held to the same rule.
// strip-fields.js is a plain module; reading it directly is the source of truth.
function positionsFor(stripType) {
  if (stripType === 'MISSION') return ['TAC_C2'];
  return [...Object.keys(COMPACT_BLOCKS_BY_ROLE[stripType] || {}), 'NOLIST'];
}

/**
 * Every Block id the expanded view renders for a strip type — by pressing the real
 * toggle, not by poking module state.
 *
 * `_expandedStripId` is a `let`, and a `let` at the top level of a vm script
 * is a lexical binding rather than a property of the context, so assigning
 * `sandbox._expandedStripId` creates a different variable the module never
 * reads. Clicking the button is both the only thing that works and the more
 * honest test: it exercises the path a controller takes.
 */
async function expandedBlocksFor(stripType, positionId = 'OPS') {
  const strip = stripAt({ stripType, state: stripType === 'MISSION' ? 'TASKED' : 'PROPOSED', ownerPositionId: positionId });
  const r = await renderStrip({ strip, flightData: FDR, signedOn: [positionId] });
  // The toggle re-renders every open Bay, which needs a real DOM; the state
  // it sets is what matters, so the rebuild is stubbed and done by hand below.
  r.sandbox.renderAllOpenEfspBays = () => {};
  const toggle = descendants(r.el).find(c => (c.className || '').includes('efsp-expand-btn'));
  assert.ok(toggle, `${stripType}: no expand toggle on the Strip`);
  click(toggle);
  const expandedEl = r.sandbox._buildStripEl(strip);
  return descendants(expandedEl).filter(c => c.dataset && c.dataset.expandedBlock).map(c => c.dataset.expandedBlock);
}

// Per (strip type, Position) now that the field lists are per Position: trimming a
// Position's fields is only legal because the expanded view picks up the rest.
for (const stripType of Object.keys(BLOCK_MAPS)) {
  test(`every writable ${stripType} Block is somewhere a controller can reach`, async () => {
    for (const positionId of positionsFor(stripType)) {
      const compact = compactBlocksFor(stripType, positionId, FDR); // the flight the Strip is rendered with
      const expanded = await expandedBlocksFor(stripType, positionId);
      const unreachable = Object.keys(BLOCK_MAPS[stripType]).filter((blockId) => {
        const writable = isBlockEditable(blockId, stripType) || enumSelectOptionsFor(blockId) || isBooleanToggleBlock(blockId);
        if (!writable) return false;
        return !compact.includes(blockId) && !expanded.includes(blockId);
      });
      assert.deepEqual(unreachable, [], `${stripType} at ${positionId}: writable but nowhere a controller can reach`);
    }
  });
}

test('the expanded view shows what the chips do NOT, in Block Map order', async () => {
  // It listed every Block at first, which made it mostly a second copy of what
  // the controller was already looking at — 26 of ~30 rows saying nothing new,
  // with the few that mattered buried among them. The panel's job is reaching
  // what the chips cannot.
  //
  // Map order is deliberate: the order of the paper strip and of the guide's
  // own §6.2/§6.3 tables, so it is learnable and stable rather than derived
  // from a property that changes as the Strip is worked.
  for (const stripType of Object.keys(BLOCK_MAPS)) {
    for (const positionId of positionsFor(stripType)) {
      const compact = compactBlocksFor(stripType, positionId, FDR); // the flight the Strip is rendered with
      const expanded = await expandedBlocksFor(stripType, positionId);
      const expected = Object.keys(BLOCK_MAPS[stripType]).filter(id => !compact.includes(id));
      assert.deepEqual(expanded, expected, `${stripType} at ${positionId}`);
      assert.equal(expanded.some(id => compact.includes(id)), false, `${stripType} at ${positionId}: duplicates a field`);
    }
  }
});

test('a chip whose history is truncated stays in the expanded view, so the * has somewhere to land', async () => {
  // §3.7 rule 2's overflow indicator promises "full history on tap". Filtering
  // a Block out just because it has a chip would make that promise point at
  // nothing — so a Block the chip cannot fully show is the one exception to
  // "only what is not already on the Strip".
  const many = ['2000', '3000', '4000', '5000'].map(v => ({ value: v, status: 'SUPERSEDED', at: 1, by: 'c-OPS' }));
  const strip = stripAt({
    state: 'PROPOSED', ownerPositionId: 'OPS',
    annotations: { 21: { blockId: '21', entries: [...many, { value: '6000', status: 'ACTIVE', at: 2, by: 'c-OPS' }] } },
  });
  assert.ok(compactBlocksFor('DEPARTURE', 'OPS').includes('21') === false, 'precondition: OPS has no INIT ALT field');
  assert.ok(compactBlocksFor('DEPARTURE', 'CD').includes('21'), 'precondition: CD does');
  strip.ownerPositionId = 'CD';

  const r = await renderStrip({ strip, flightData: FDR, signedOn: ['CD'] });
  r.sandbox.renderAllOpenEfspBays = () => {};
  click(descendants(r.el).find(c => (c.className || '').includes('efsp-expand-btn')));
  const expandedEl = r.sandbox._buildStripEl(strip);
  const ids = descendants(expandedEl).filter(c => c.dataset && c.dataset.expandedBlock).map(c => c.dataset.expandedBlock);
  assert.ok(ids.includes('21'), 'a truncated field must still be reachable in full');
});

test('an expansion toggle makes the reconciler rebuild the Strip', async () => {
  // The bug this exists for: the toggle set its state and asked for a
  // re-render, but the reconciler reuses an element unless something marks it
  // dirty, and it only ever compared `rev` and selection. Expansion is
  // client-local and moves neither, so the button did nothing visible at all.
  //
  // Asserted against the RULE, not against a freshly-built element — a test
  // that only checks the `data-expanded` stamp passes whether or not the
  // reconciler ever reads it, which is exactly how the first version of this
  // test let the bug back through.
  const wanted = stripAt({ stripId: 's1' });
  const { sandbox, el } = await renderStrip({ strip: wanted, flightData: FDR, signedOn: ['AP'] });
  const needsRebuild = sandbox._stripElNeedsRebuild;

  assert.equal(el.dataset.expanded, '0', 'the element records what it was built as');
  assert.equal(needsRebuild(el, wanted, null, null), false, 'nothing changed');
  assert.equal(needsRebuild(el, wanted, null, 's1'), true, 'now expanded — must rebuild');
  assert.equal(needsRebuild(el, wanted, 's1', null), true, 'now selected — must rebuild');
  assert.equal(needsRebuild(el, { ...wanted, rev: wanted.rev + 1 }, null, null), true, 'rev moved — must rebuild');
});

test('a Strip rebuilds when something it RENDERS but does not own changes', async () => {
  // F-305. `rev` is the Strip's own concurrency counter and moves only when a
  // Mutation changes that Strip; _buildStripEl reads a great deal that lives
  // elsewhere and moves independently. Six surfaces were measured stale across
  // three lanes — a stuck TOFI exit gate, a missing +N, an OVERDUE obligation
  // that never appeared, a MARSA badge and participant highlight, and a
  // correlation badge whose absence took the Bind… button with it.
  //
  // Asserted against the RULE (_stripElNeedsRebuild), not against a rebuilt
  // element, for the same reason the expansion test above is: a test that only
  // checks the stamp passes whether or not the reconciler ever reads it.
  const strip = stripAt({ stripId: 's1', state: 'DEPARTED', ownerPositionId: 'LC' });
  const { sandbox, el } = await renderStrip({ strip, flightData: FDR, signedOn: ['LC'] });
  const needsRebuild = sandbox._stripElNeedsRebuild;
  const unchanged = () => assert.equal(needsRebuild(el, strip, null, null), false, 'precondition: nothing changed yet');

  unchanged();

  // strip.nla moves with Position staffing and with the clock, and crc-sync
  // deliberately does NOT bump rev to say so (bumping it outside a Mutation
  // would invalidate every controller's in-flight edit).
  assert.equal(
    needsRebuild(el, { ...strip, nla: { inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED' } }, null, null),
    true, 'the NLA became inhibited and the panel would never have redrawn');

  // A sibling Strip appearing — a mission line fragged against this flight.
  sandbox.applyEfspDelta({
    strips: { updated: [{ ...strip, stripId: 's2', stripType: 'MISSION', ownerPositionId: 'TAC_C2', facilityId: 'TACTICAL' }] },
  });
  assert.equal(needsRebuild(el, strip, null, null), true, '+1 would never have appeared');
  sandbox.applyEfspDelta({ strips: { updated: [{ ...strip, stripId: 's2', state: 'DROPPED' }] } });
  unchanged();

  // An obligation alert, which lands in its own store and touches no Strip.
  sandbox.applyEfspAlerts({ conformance: [], conflictAlert: [], obligations: [{ facilityId: 'INCIRLIK', stripId: 's1', obligationType: 'VOID_TIME_EXPIRED', severity: 'OVERDUE', dueAt: 1, since: 1 }] });
  assert.equal(needsRebuild(el, strip, null, null), true, 'an alarm nobody is shown is not an alarm');
  sandbox.applyEfspAlerts({ conformance: [], conflictAlert: [], obligations: [] });
  unchanged();

  // The flight-data record behind the Strip — every Block value, and the separation regime
  // the TOFI exit gate reads.
  sandbox.applyEfspDelta({ flightDataList: { updated: [{ ...FDR, rev: 2, tofi: { ifrActive: true, separationRegime: 'ATC' } }] } });
  assert.equal(needsRebuild(el, strip, null, null), true, 'the FDR moved under the Strip');
});

test('the clearance Blocks a controller edits on most Strips are chips, per strip type', () => {
  // The criterion is EDIT FREQUENCY, not interlock-ness — see
  // COMPACT_BLOCKS_BY_STRIP_TYPE's comment. A heading and an initial altitude are
  // issued with every departure clearance; a radar vector constantly.
  assert.ok(compactBlocksFor('DEPARTURE').includes('20'), 'DEPARTURE HDG');
  assert.ok(compactBlocksFor('DEPARTURE').includes('21'), 'DEPARTURE INIT ALT');
  assert.ok(compactBlocksFor('ARRIVAL').includes('9A-VECTOR'), 'ARRIVAL VECTOR');
  assert.ok(compactBlocksFor('OVERFLIGHT').includes('7A'), 'OVERFLIGHT ASGN ALT');
  assert.ok(compactBlocksFor('OVERFLIGHT').includes('9A-VECTOR'), 'OVERFLIGHT VECTOR');
  // And the strip-type-specific meanings do not leak: 20/21 are radar scratchpads on
  // the airborne strip types, which is why they could never live in a shared list.
  assert.equal(compactBlocksFor('ARRIVAL').includes('21'), false);
  assert.equal(compactBlocksFor('OVERFLIGHT').includes('20'), false);
});

test('the Blocks the release and airspace sorties depend on are on the Strips of the Positions that work them', () => {
  // Each of these gates a scenario: the release state and void time drive
  // §3.8's holds at the airfield, and 22 is the frequency a flight is approved
  // onto by AP or CTR, who also own the TOFI fields.
  // 14A and 5A only while they say something (strip-fields.js WHEN_SET_BLOCKS), so the flight here has a hold and a
  // degradation; a departure's FREQ is off AP's and CTR's face (human 2026-12-02).
  const want = {
    CD: ['14A', '14D'], GC: ['14A', '14D'], LC: ['14A', '14D'],
    AP: ['SREG', '5A'], CTR: ['24A', 'SREG', 'IFR', 'RSVC', '5A'], // 14A off AP/CTR: DES-RELEASE-2 §8.2
  };
  const held = { identity: { trackDegradationFlag: 'MODE_C_FAILED' }, filed: {}, assigned: { departureRelease: 'HOLD_FOR_RELEASE' } };
  const strip = { stripType: 'DEPARTURE', release: { state: 'HOLD_FOR_RELEASE', source: 'ANSWER' } };
  for (const [positionId, blocks] of Object.entries(want)) {
    const compact = compactBlocksFor('DEPARTURE', positionId, held, strip);
    for (const blockId of blocks) assert.ok(compact.includes(blockId), `Block ${blockId} is not on ${positionId}'s Strip`);
  }
});

test('the release cells are not edited on the Strip: only departure\'s answer writes them (docs/adr/0174)', () => {
  assert.equal(enumSelectOptionsFor('14A'), null);
  for (const id of ['14', '14A', '14D']) assert.equal(isBlockEditable(id, 'DEPARTURE'), false, id);
  assert.equal(isBlockEditable('14B', 'DEPARTURE'), true, 'EDCT stays CD\'s');
});

// ── 2. dispatch ──────────────────────────────────────────────────────────

// Which stub element has "focus". The stub used to drop focus() on the floor,
// which made a whole rule untestable: an open Block edit protects its Strip
// from reconciliation only WHILE the controller is in it (bay-view.js's
// _isProtectedStripEl — leaving that unconditional is what froze a Strip
// somebody clicked away from, lane 2's F-204). Reset per await renderStrip().
let _activeElement = null;

/** Move the stub's focus, the way clicking elsewhere or pressing Tab would. */
function focusStub(el) { _activeElement = el; }

/**
 * The shared DOM stub (tests/helpers/dom-stub.js, docs/adr/0054), plus the one
 * behaviour this harness needs that the shared one leaves out: focus() moves
 * _activeElement, which document.activeElement below reports. Without it the
 * _isProtectedStripEl tests further down cannot tell a focused edit from an
 * abandoned one.
 */
function makeElement(tag) {
  const el = domStub.makeElement(tag);
  el.focus = () => { _activeElement = el; };
  return el;
}

/** Every descendant, flattened — the rendered Strip is a small tree. */
function descendants(el) { return domStub.descendants(el); }

// Where a popover goes. F-001 portals all six out of the Strip to
// document.body, because `.efsp-strip`'s `contain: layout` creates a stacking
// context and turns everything that overflows a Strip into ink overflow — a
// popover inside one is painted underneath the panel and is unreachable by
// scrolling. Set per await renderStrip(), since each render builds its own sandbox.
let _portalRoot = null;

/**
 * Everything the controller can see and press for this Strip: the Strip, plus
 * whatever popover is open. Asserting on descendants(el) alone would say a
 * portalled popover does not exist.
 */
function visible(el) {
  return [...descendants(el), ...(_portalRoot ? descendants(_portalRoot) : [])];
}

function findByText(el, text) {
  return visible(el).find(c => c.textContent === text);
}

function click(el) {
  assert.ok(el, 'no such control on the Strip');
  assert.equal(el.disabled, false, `"${el.textContent}" is present but disabled`);
  for (const fn of el._listeners.click || []) fn({ stopPropagation() {}, preventDefault() {} });
}

/**
 * The ⋯ menu item reading `text`, opening the menu first if it is not open.
 * Layout C (docs/adr/0056) moved everything a controller STARTS — Coordinate,
 * TOFI, Airspace, MARSA, Bind, Convert, Offset — off the Strip's face and into
 * that menu, which is portalled like every popover. Undefined when the Strip
 * has no menu at all, or the menu has no such item.
 */
/** Picks a TOFI counterpart in the open popover's picker, as a controller would (nothing is preselected, DES-ROLES §4.2a). */
function pickTofiCounterpart(r, positionId) {
  const picker = visible(r.el).find(c => c.tagName === 'select' && c.dataset && c.dataset.testid === 'tofi-counterpart');
  assert.ok(picker, 'no TOFI counterpart picker');
  picker.value = positionId;
  for (const fn of picker._listeners.change || []) fn({ stopPropagation() {} });
}

function menuItem(el, text) {
  const isItem = (c) => c.textContent === text && (c.className || '').includes('efsp-strip-menu-item');
  const open = visible(el).find(isItem);
  if (open) return open;
  const more = descendants(el).find(c => (c.className || '').includes('efsp-strip-menu-btn'));
  if (!more) return undefined;
  click(more);
  return visible(el).find(isItem);
}

// The same move crc-sync's old clearance migration made (removed, BACKCOMPAT): the assigned altitude
// and heading used to be Strip annotations, and are the flight's now.
const _CLEARANCE_BLOCKS = {
  DEPARTURE: { '21': 'altitude', '20': 'heading' },
  ARRIVAL: { '7': 'altitude', '9A-VECTOR': 'heading' },
  OVERFLIGHT: { '7A': 'altitude', '9A-VECTOR': 'heading' },
};
function _clearanceFromAnnotations(strip, flightData) {
  const blocks = _CLEARANCE_BLOCKS[strip.stripType];
  if (!blocks || !strip.annotations) return { strip, flightData };
  const annotations = { ...strip.annotations };
  const clearance = { altitude: { entries: [] }, heading: { entries: [] }, ...(flightData.clearance || {}) };
  for (const [blockId, field] of Object.entries(blocks)) {
    if (!annotations[blockId]) continue;
    clearance[field] = { entries: annotations[blockId].entries };
    delete annotations[blockId];
  }
  return { strip: { ...strip, annotations }, flightData: { ...flightData, clearance } };
}

/**
 * Loads the real client modules into one sandbox and renders a Strip,
 * capturing whatever it would have sent. Returns the rendered element and the
 * captured dispatches.
 */
async function renderStrip({ strip, flightData, signedOn, airspaces = [], correlations = [], tracks = [], marsa = [], otherStrips = [], refusal = null }) {
  const sent = [];
  const docListeners = {};
  const winListeners = {};
  _activeElement = null; // every render starts with nothing focused
  // Document-level listeners are RECORDED, not dropped. The dismiss-on-
  // outside-click popovers register here in the capture phase, and a stub
  // that swallowed them made a whole class of bug — a popover that closes on
  // its own controls — structurally invisible to every test in this file.
  globalThis.document = {
    getElementById: () => null, createElement: makeElement, body: makeElement('body'),
    get activeElement() { return _activeElement; },
    addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener(type, fn) { docListeners[type] = (docListeners[type] || []).filter(f => f !== fn); },
  };
  // The viewport a portalled popover is placed against, and the scroll/resize
  // listeners it keeps itself in place with. The numbers are a viewport, not
  // a layout: this stub reports the same 10x10 rect for every element, so
  // nothing here can say where a popover ENDED UP — that is what the
  // Playwright specs are for. What these prove is the wiring: portalled,
  // owned by a Strip, and taken down again. (`window` is globalThis.)
  Object.assign(globalThis, {
    prompt: () => 'a note', getSelection: () => ({ removeAllRanges() {} }),
    innerWidth: 1600, innerHeight: 1000,
    addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
    removeEventListener(type, fn) { winListeners[type] = (winListeners[type] || []).filter(f => f !== fn); },
  });
  const sandbox = await loadSandbox();

  // Stand in for the pieces the Strip dispatches through: the real signed-on Positions, and the senders
  // replaced through efsp-ws.js's setEfspSender.
  const facilities = new Set(['INCIRLIK', 'TACTICAL', 'CENTER', 'CARRIER', strip.facilityId, ...otherStrips.map(s => s.facilityId)].filter(Boolean));
  sandbox.setEfspSender('_sendEfsp', () => {});
  for (const f of facilities) sandbox.sendEfspSetPositions(f, signedOn);
  // `strip` is recorded as well as the op: it carries the `rev` that
  // sendEfspMutation sends as the optimistic-concurrency base, which is the
  // whole of F-107.
  sandbox.setEfspSender('sendEfspMutation', (actingPositionId, s, op) => { sent.push({ actingPositionId, strip: s, op }); return 'mid'; });
  sandbox.setEfspSender('sendEfspAirspaceMutation', (actingPositionId, airspaceId, rev, op) => { sent.push({ actingPositionId, airspaceId, op }); });
  sandbox.setEfspSender('sendEfspCorrelationMutation', (actingPositionId, flightDataId, rev, op) => { sent.push({ actingPositionId, flightDataId, op }); });
  sandbox.setEfspSender('sendEfspMarsaMutation', (actingPositionId, marsaId, rev, op) => { sent.push({ actingPositionId, marsaId, op }); });
  // The real one walks the open Bays and needs requestAnimationFrame and a
  // document that has Bays in it. Stubbed by default rather than in each test
  // that happens to trigger a render — closing a popover now asks for one
  // (F-108), so that is most of them. Tests that care about the render count
  // replace this with their own counter.
  sandbox.renderAllOpenEfspBays = () => {};
  // efsp-panel.js owns the refusal record; bay-view.js only ever READS it — the panel populates it
  // before the render that follows a refusal and nulls it before the render that follows a dismissal.
  sandbox._setCurrentRefusalForTest(refusal);
  // The panel is showing the Strip's Bay: the old vm sandbox never loaded efsp-panel.js, so every Strip was "on screen"
  // (an arrival flashes only where the controller can see it).
  sandbox._setActiveBayId(strip.bayId);
  sandbox._setBayContentElForTest({ isConnected: true, offsetParent: {} });
  for (const t of tracks) sandbox.latestFromServer.set(String(t.id), t);

  // Fixtures written before docs/adr/0058 put the assigned altitude/heading
  // history on the Strip; crc-sync used to move such notes onto the flight
  // on restore (the old clearance migration, removed, BACKCOMPAT), and the harness does the same.
  ({ strip, flightData } = _clearanceFromAnnotations(strip, flightData));
  sandbox.applyEfspSnapshot({
    strips: [strip, ...otherStrips], flightDataList: [flightData, ...otherStrips.map(s => ({ ...FDR, flightDataId: s.flightDataId, identity: { ...FDR.identity, callsign: s._callsign || s.flightDataId } }))],
    positions: [], bays: shippedCoordinationBays(), airspaces, correlations, marsa, // the coordination Bays by their view (slice 6)
  });
  _portalRoot = sandbox.document.body;
  const el = sandbox._buildStripEl(strip);
  // Fires what a real pointer press fires first: the document capture-phase
  // listeners, before the event would reach the element itself.
  const pointerDownOn = (target) => {
    for (const fn of docListeners.pointerdown || []) fn({ target, stopPropagation() {}, preventDefault() {} });
  };
  // Same shape for the key a controller presses to back out (F-109) — the
  // popover's Escape listener is on `document` in the capture phase, because
  // focus may be on the opener <button>, on a field inside the popover, or
  // nowhere at all, and it must reach the popover from all three.
  const keyDownOnDocument = (key) => {
    const seen = { defaultPrevented: false, propagationStopped: false };
    for (const fn of docListeners.keydown || []) {
      fn({ key, preventDefault() { seen.defaultPrevented = true; }, stopPropagation() { seen.propagationStopped = true; } });
    }
    return seen;
  };
  const portal = sandbox.document.body;
  return { el, sent, sandbox, pointerDownOn, keyDownOnDocument, portal, winListeners, docListeners };
}

const FDR = {
  flightDataId: 'f1', rev: 1, provenance: {},
  identity: { callsign: 'VIPER1', beaconAssigned: '0001', trackDegradationFlag: 'NONE' },
  filed: {}, assigned: {}, tofi: { ifrActive: true }, airspace: {}, comms: {},
  // WP6, guide §6.4 (crc-sync's docs/adr/0052) — seeded the way createFlightData
  // seeds it, not left off, so the Strip renders what a real one would.
  military: { ordnanceState: 'CLEAN', hookRequired: false, alertStatus: 'NONE', mtr: {} },
};

// DEGR (5A) is on a departure face only once a degradation is flagged (strip-fields.js WHEN_SET_BLOCKS, human 2026-12-02).
const FDR_DEGR = { ...FDR, identity: { ...FDR.identity, trackDegradationFlag: 'MODE_C_FAILED' } };

/** The rendered cell for one Block, by its data-block attribute. */
function blockCell(el, blockId) {
  return descendants(el).find(c => c.dataset && c.dataset.block === blockId);
}

function stripAt(overrides) {
  return {
    stripId: 's1', cid: '001', flightDataId: 'f1', rev: 1, stripType: 'DEPARTURE', state: 'HANDED_OFF',
    ownerPositionId: 'AP', bayId: 'ap-departures', rackId: 'main', orderKey: 'V',
    annotations: {}, flags: { offset: false, flipped: false, removeIndicator: false, highlight: null, attention: null },
    correlation: { state: 'UNCORRELATED' }, coordination: null, tofiCoordination: null, airspaceEntry: null,
    ...overrides,
  };
}

test('a controller can advance a flight — the NLA button is there and sends InvokeNla', async () => {
  const { el, sent } = await renderStrip({ strip: stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' }), flightData: FDR, signedOn: ['OPS'] });
  click(findByText(el, 'Send to Clearance'));
  assert.deepEqual(sent.map(s => s.op.kind), ['InvokeNla']);
});

test('a controller can hand a flight to Center — the Coordinate button offers all five primitives', async () => {
  const { el, sent } = await renderStrip({ strip: stripAt(), flightData: FDR, signedOn: ['AP'] });
  click(menuItem(el, 'Coordinate…'));

  const select = visible(el).find(c => c.tagName === 'select');
  assert.ok(select, 'the popover has no primitive picker');
  const offered = select.children.map(o => o.value);
  assert.deepEqual(offered.sort(), ['AIT', 'HANDOFF', 'OPERATIONAL_REQUEST', 'POINT_OUT', 'TRAFFIC'].sort());

  // T20: the Send button names its target, with one candidate as with several.
  assert.ok(findByText(el, 'Hand off to CTR'), 'the button names the primitive and the target');
  select.value = 'POINT_OUT';
  for (const fn of select._listeners.change || []) fn({});
  click(findByText(el, 'Point out to CTR'));
  assert.equal(sent[0].op.kind, 'POINT_OUT');
  assert.equal(sent[0].op.action, 'PROPOSE');
  assert.equal(sent[0].op.toPositionId, 'CTR');
});

test('a HANDOFF carries the one switch: Released by default, unticked sends not released; other primitives never carry it (ADR 0122)', async () => {
  for (const tick of [true, false]) {
    const { el, sent } = await renderStrip({ strip: stripAt(), flightData: FDR, signedOn: ['AP'] });
    click(menuItem(el, 'Coordinate…'));
    const box = visible(el).find(c => c.tagName === 'input' && c.type === 'checkbox' && c.className.includes('efsp-coordinate-released-box'));
    assert.ok(box, 'the Released switch is in the popover');
    assert.equal(box.checked, true, 'released by default (H142)');
    box.checked = tick;
    click(findByText(el, 'Hand off to CTR'));
    assert.equal(sent[0].op.kind, 'HANDOFF');
    assert.equal(sent[0].op.released, tick);
  }
  const { el, sent } = await renderStrip({ strip: stripAt(), flightData: FDR, signedOn: ['AP'] });
  click(menuItem(el, 'Coordinate…'));
  const select = visible(el).find(c => c.tagName === 'select');
  select.value = 'POINT_OUT';
  for (const fn of select._listeners.change || []) fn({});
  const label = visible(el).find(c => c.tagName === 'label' && c.className.includes('efsp-coordinate-released'));
  assert.ok(!label || label.hidden, 'hidden for a Point Out');
  click(findByText(el, 'Point out to CTR'));
  assert.equal(sent[0].op.released, undefined);
});

test('CTR hands an ARRIVAL to AP or the Marshal: a Facility picker with nothing chosen, Send disabled until the receiver is known (DES-ROLES §4.2a)', async () => {
  const { el, sent } = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR', stripType: 'ARRIVAL', state: 'INBOUND', bayId: 'ctr-enroute' }), flightData: FDR, signedOn: ['CTR'] });
  click(menuItem(el, 'Coordinate…'));
  const byClass = (cls) => visible(el).find(c => (c.className || '').includes(cls));
  const facility = byClass('efsp-coordinate-facility-select');
  assert.ok(facility && !facility.hidden, 'two Facilities, so a Facility choice');
  assert.deepEqual(facility.children.map(o => o.value), ['', 'INCIRLIK', 'CARRIER']);
  assert.equal(facility.value, '');
  assert.equal(byClass('efsp-coordinate-target-select').hidden, true, 'no receiver choice before a Facility');
  assert.equal(findByText(el, 'Hand off to …').disabled, true);
  facility.value = 'CARRIER';
  for (const fn of facility._listeners.change || []) fn({});
  // CARRIER holds one target: it is the receiver, shown as text in the receiver select's place.
  assert.equal(byClass('efsp-coordinate-target-select').hidden, true);
  const receiver = byClass('efsp-coordinate-receiver');
  assert.equal(receiver.hidden, false);
  assert.equal(receiver.textContent, 'CV_MARSHAL');
  click(findByText(el, 'Hand off to CV_MARSHAL'));
  assert.equal(sent[0].op.kind, 'HANDOFF');
  assert.equal(sent[0].op.toFacilityId, 'CARRIER');
  assert.equal(sent[0].op.toPositionId, 'CV_MARSHAL');
});

test('the receiving controller can accept, reject or say stand by', async () => {
  const replica = stripAt({
    bayId: 'ctr-ap-coordination', ownerPositionId: 'CTR',
    coordination: { primitive: 'OPERATIONAL_REQUEST', state: 'INITIATED', mintedForCoordination: true, peerFacilityId: 'INCIRLIK', peerPositionId: 'AP' },
  });
  // A render each, because ACCEPT and REJECT now go through F-101's
  // board-wide double-tap window (bay-view.js's _swallowRepeatAdvance) and
  // three synchronous clicks are exactly what that window exists to discard.
  // Three renders is also the honest shape: these are three different answers
  // to one proposal, only one of which is ever actually given.
  const approve = await renderStrip({ strip: replica, flightData: FDR, signedOn: ['CTR'] });
  // An operational request is answered in the words a controller uses —
  // approve / unable / stand by (§4.6) — not generic accept/reject.
  click(findByText(approve.el, 'Approve'));
  assert.equal(approve.sent[0].op.action, 'ACCEPT');

  // An operational request's refusal is "Unable", not "Reject" — the word a
  // controller actually says.
  const unable = await renderStrip({ strip: replica, flightData: FDR, signedOn: ['CTR'] });
  click(findByText(unable.el, 'Unable'));
  assert.equal(unable.sent[0].op.action, 'REJECT');

  // Stand by is OPERATIONAL_REQUEST's alone — the sortie relies on it. It is
  // deliberately OUTSIDE the double-tap window: it moves nothing and takes no
  // control off the Strip, so it is not in F-101's class.
  const standBy = await renderStrip({ strip: replica, flightData: FDR, signedOn: ['CTR'] });
  click(findByText(standBy.el, 'Stand By'));
  assert.equal(standBy.sent[0].op.action, 'STAND_BY');
});

test('TOFI with one counterpart names it and sends at once (T20, S-ARCH-49)', async () => {
  const gci = await renderStrip({ strip: stripAt({ ownerPositionId: 'GCI', bayId: 'gci-main' }), flightData: FDR, signedOn: ['GCI'] });
  assert.equal(menuItem(gci.el, 'TOFI…'), undefined, 'no picker to open, so no ellipsis');
  click(menuItem(gci.el, 'TOFI to CTR'));
  assert.equal(gci.sent.length, 1);
  assert.equal(gci.sent[0].op.kind, 'TOFI');
  assert.equal(gci.sent[0].op.toPositionId, 'CTR');
});

test('a controller can open tactical control, and the MRU side can accept it', async () => {
  const ctr = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR, signedOn: ['CTR'] });
  click(menuItem(ctr.el, 'TOFI…'));
  const picker = visible(ctr.el).find(c => c.tagName === 'select' && c.dataset && c.dataset.testid === 'tofi-counterpart');
  assert.ok(picker && !picker.hidden, 'CTR has two counterparts, so it must offer a choice');
  // DES-ROLES §4.2a: a "pick a Position" placeholder, then the counterparts; nothing is preselected and Send waits.
  assert.deepEqual(picker.children.map(o => o.value), ['', 'TAC_C2', 'GCI']);
  assert.equal(picker.value, '');
  assert.equal(findByText(ctr.el, 'TOFI to …').disabled, true, 'no silent pick of the first counterpart');
  pickTofiCounterpart(ctr, 'TAC_C2');
  click(findByText(ctr.el, 'TOFI to TAC_C2'));
  assert.equal(ctr.sent[0].op.kind, 'TOFI');
  assert.equal(ctr.sent[0].op.direction, 'ENTRY');

  const mission = stripAt({
    stripType: 'MISSION', state: 'TASKED', ownerPositionId: 'TAC_C2', bayId: 'tac-c2-coordination',
    tofiCoordination: { direction: 'ENTRY', state: 'INITIATED', peerFacilityId: 'CENTER', peerPositionId: 'CTR' },
  });
  const mru = await renderStrip({ strip: mission, flightData: FDR, signedOn: ['TAC_C2'] });
  // Accepting an ENTRY now carries the separation regime (crc-sync's
  // docs/adr/0053) — the server refuses an accept without one, so a bare
  // button would render fine and fail on every click.
  const regime = descendants(mru.el).find(c => (c.className || '').includes('efsp-tofi-regime-select'));
  assert.ok(regime, 'no regime picker beside Accept — the accept would be refused');
  assert.deepEqual(regime.children.map(o => o.value), ['MARSA', 'ATC', 'USING_AGENCY', 'DUE_REGARD', 'SEE_AND_AVOID']);
  regime.value = 'USING_AGENCY';
  click(findByText(mru.el, 'Accept TOFI Entry'));
  assert.equal(mru.sent[0].op.action, 'ACCEPT');
  assert.equal(mru.sent[0].op.separationRegime, 'USING_AGENCY');
});

test('a pending TOFI regime shows beside SEP REG, the MRU can mark it entered, and the alert chip follows efsp-alerts (docs/adr/0102)', async () => {
  const pendingFdr = { ...FDR, tofi: { ifrActive: true, separationRegime: 'ATC', pendingSeparationRegime: 'USING_AGENCY', pendingSince: 1, pendingFacilityId: 'TACTICAL' } };
  const mission = stripAt({
    stripType: 'MISSION', state: 'TASKED', ownerPositionId: 'TAC_C2', bayId: 'tac-c2-coordination',
    tofiCoordination: { direction: 'ENTRY', state: 'ACTIVE', acceptedAt: 1, commsTransferred: true, peerFacilityId: 'CENTER', peerPositionId: 'CTR' },
  });
  const mru = await renderStrip({ strip: mission, flightData: pendingFdr, signedOn: ['TAC_C2'] });
  const waiting = descendants(mru.el).find(c => (c.className || '').includes('efsp-x-regime-pending'));
  assert.ok(waiting, 'the waiting regime must be visible on the MRU Strip');
  assert.equal(waiting.dataset.pendingRegime, 'USING_AGENCY');
  click(findByText(mru.el, 'Entered'));
  assert.deepEqual(mru.sent[0].op, { kind: 'TOFI', action: 'MARK_ENTERED' });

  // The ATC side has no button, and a settled regime shows no marker or button.
  const atc = await renderStrip({ strip: stripAt({ tofiCoordination: mission.tofiCoordination }), flightData: pendingFdr, signedOn: ['AP'] });
  assert.equal(findByText(atc.el, 'Entered'), undefined);
  const marker = descendants(atc.el).find(c => (c.className || '').includes('efsp-sreg-pending'));
  assert.ok(marker, 'the SEP REG block shows the waiting regime beside the effective one');
  assert.equal(marker.dataset.pendingRegime, 'USING_AGENCY');
  const settled = await renderStrip({ strip: mission, flightData: { ...FDR, tofi: { ifrActive: true, separationRegime: 'USING_AGENCY' } }, signedOn: ['TAC_C2'] });
  assert.equal(findByText(settled.el, 'Entered'), undefined);
  assert.equal(descendants(settled.el).find(c => (c.className || '').includes('efsp-sreg-pending')), undefined);

  const chip = (el) => descendants(el).find(c => (c.className || '').includes('efsp-tofi-regime-alert'));
  mru.sandbox.applyEfspAlerts({ tofiRegime: [{ flightDataId: 'f1', kind: 'REGIME_OUTSIDE_AIRSPACE', since: 5 }] });
  assert.equal(chip(mru.sandbox._buildStripEl(mission)).textContent, 'OUTSIDE AIRSPACE');
  mru.sandbox.applyEfspAlerts({ tofiRegime: [{ flightDataId: 'f1', kind: 'AWAITING_ENTRY_UNKNOWN', since: 5 }] });
  assert.equal(chip(mru.sandbox._buildStripEl(mission)).textContent, 'ENTRY UNKNOWN');
  mru.sandbox.applyEfspAlerts({});
  assert.equal(chip(mru.sandbox._buildStripEl(mission)), undefined);
});

test('a TOFI exit cannot be accepted early, and the Strip says whose job it is to fix', async () => {
  const mission = stripAt({
    stripType: 'MISSION', state: 'ON_STATION', ownerPositionId: 'TAC_C2', bayId: 'tac-c2-coordination',
    tofiCoordination: { direction: 'EXIT', state: 'INITIATED', peerFacilityId: 'CENTER', peerPositionId: 'CTR' },
  });
  const notYet = { ...FDR, tofi: { ifrActive: true, separationRegime: 'MARSA' } };
  const { el } = await renderStrip({ strip: mission, flightData: notYet, signedOn: ['TAC_C2'] });

  const accept = findByText(el, 'Accept TOFI Exit');
  assert.equal(accept.disabled, true, 'rule 3 — separation has to be back with ATC first');
  // One sentence for the precondition, shared with the badge (F-307). It names
  // the CURRENT regime as well as the required one — "SEP REG is MARSA" is
  // what tells the reader which Block to go and look at.
  assert.match(accept.title, /SEP REG is MARSA — CTR must set it back to ATC/);

  // And the proposer, who is the only one who can clear it, is told too — on
  // the badge, which renders on both sides. Before F-307 the reason existed
  // only in the `title` above, on the side that could do nothing about it.
  const ctrSide = stripAt({
    ownerPositionId: 'CTR', stripType: 'ARRIVAL', state: 'INBOUND',
    tofiCoordination: { direction: 'EXIT', state: 'INITIATED', peerFacilityId: 'TACTICAL', peerPositionId: 'TAC_C2' },
  });
  const proposer = await renderStrip({ strip: ctrSide, flightData: notYet, signedOn: ['CTR'] });
  const badge = descendants(proposer.el).find(c => (c.className || '').includes('efsp-tofi-badge'));
  assert.match(badge.title, /SEP REG is MARSA — set it back to ATC before TAC_C2 can accept/);
  const rendered = descendants(proposer.el).find(c => (c.className || '').includes('efsp-coordination-blocked-reason'));
  assert.ok(rendered, 'a reason that lives only in a hover title has no touch equivalent');
  assert.match(rendered.textContent, /SEP REG is MARSA/);

  const ready = { ...FDR, tofi: { ifrActive: true, separationRegime: 'ATC' } };
  const { el: el2, sent } = await renderStrip({ strip: mission, flightData: ready, signedOn: ['TAC_C2'] });
  click(findByText(el2, 'Accept TOFI Exit'));
  assert.equal(sent[0].op.action, 'ACCEPT');
});

test('a controller can put a flight into an airspace, and take it out again', async () => {
  const airspaces = [{
    airspaceId: 'MOA-EAST', state: 'ACTIVE', rev: 1, transitions: [],
    definition: { airspaceId: 'MOA-EAST', name: 'East MOA', type: 'MOA', controllingPositionId: 'CTR', workingFrequencyMhz: 134.25 },
  }];
  const { el, sent } = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR, signedOn: ['CTR'], airspaces });

  click(menuItem(el, 'Airspace…'));
  const picker = visible(el).find(c => c.tagName === 'select');
  assert.match(picker.children[0].textContent, /East MOA — ACTIVE/, 'the state is visible before committing');
  click(findByText(el, 'Approve entry'));
  assert.equal(sent[0].op.kind, 'ApproveAirspaceEntry');
  assert.equal(sent[0].op.airspaceId, 'MOA-EAST');

  const inside = stripAt({ ownerPositionId: 'CTR', airspaceEntry: { airspaceId: 'MOA-EAST', frequencyMhz: 134.25, altitudeBlock: null } });
  const out = await renderStrip({ strip: inside, flightData: FDR, signedOn: ['CTR'], airspaces });
  assert.ok(findByText(out.el, 'East MOA 134.250'), 'the Strip names where the flight is working');
  click(menuItem(out.el, 'Leave airspace'));
  assert.equal(out.sent[0].op.kind, 'ClearAirspaceEntry');
});

test('the using agency (OPS) approves entry on a Strip AP holds, as OPS, into the airspaces it uses only (crc-sync ADR 0119)', async () => {
  const airspaces = [
    { airspaceId: 'MOA-INC', state: 'ACTIVE', rev: 1, transitions: [],
      definition: { airspaceId: 'MOA-INC', name: 'Incirlik MOA', type: 'MOA', controllingFacilityId: 'CENTER', controllingPositionId: 'CTR', usingFacilityId: 'INCIRLIK', workingFrequencyMhz: 134.25 } },
    { airspaceId: 'MOA-CTR', state: 'ACTIVE', rev: 1, transitions: [],
      definition: { airspaceId: 'MOA-CTR', name: 'Center MOA', type: 'MOA', controllingFacilityId: 'CENTER', controllingPositionId: 'CTR', workingFrequencyMhz: 135.5 } },
  ];
  const strip = stripAt({ ownerPositionId: 'AP', facilityId: 'INCIRLIK' });
  const { el, sent } = await renderStrip({ strip, flightData: FDR, signedOn: ['OPS'], airspaces });
  click(menuItem(el, 'Airspace…'));
  const picker = visible(el).find(c => c.tagName === 'select');
  assert.deepEqual(picker.children.map(o => o.value), ['MOA-INC'], 'only what OPS is the using agency for');
  click(findByText(el, 'Approve entry'));
  assert.equal(sent[0].actingPositionId, 'OPS');
  assert.equal(sent[0].op.kind, 'ApproveAirspaceEntry');

  const inside = stripAt({ ownerPositionId: 'AP', facilityId: 'INCIRLIK', airspaceEntry: { airspaceId: 'MOA-INC', frequencyMhz: 134.25, altitudeBlock: null } });
  const out = await renderStrip({ strip: inside, flightData: FDR, signedOn: ['OPS'], airspaces });
  click(menuItem(out.el, 'Leave airspace'));
  assert.deepEqual([out.sent[0].actingPositionId, out.sent[0].op.kind], ['OPS', 'ClearAirspaceEntry']);

  const elsewhere = stripAt({ ownerPositionId: 'AP', facilityId: 'INCIRLIK', airspaceEntry: { airspaceId: 'MOA-CTR', frequencyMhz: 135.5, altitudeBlock: null } });
  const other = await renderStrip({ strip: elsewhere, flightData: FDR, signedOn: ['OPS'], airspaces });
  assert.equal(menuItem(other.el, 'Leave airspace'), undefined, 'OPS does not clear an entry it did not grant');
});

test('an airspace-entry alert on the flight is an amber chip on its Strip, gone when the alert is (crc-sync ADR 0119)', async () => {
  const strip = stripAt({ ownerPositionId: 'CTR' });
  const { sandbox } = await renderStrip({ strip, flightData: FDR, signedOn: ['CTR'] });
  sandbox.applyEfspAlerts({ airspaceEntry: [{ id: 'F:f1:R-1', kind: 'AIRSPACE_ENTRY', trackId: '7', flightDataId: 'f1', callsign: 'VIPER1', airspaceId: 'R-1', airspaceName: 'Restricted 1', airspaceType: 'RESTRICTED', since: 1 }] });
  const el = sandbox._buildStripEl(strip);
  const chip = findByText(el, 'Airspace conflict Restricted 1');
  assert.ok(chip, 'the chip names the airspace');
  sandbox.applyEfspAlerts({ airspaceEntry: [] });
  assert.equal(findByText(sandbox._buildStripEl(strip), 'Airspace conflict Restricted 1'), undefined);
});

test('a Strip working an airspace nobody activated says so on its face only while the flight is inside it (crc-sync ADR 0134)', async () => {
  const airspaces = [{
    airspaceId: 'MOA-COLD', state: 'RETURNED', rev: 1, transitions: [],
    definition: { airspaceId: 'MOA-COLD', name: 'Cold MOA', type: 'MOA', controllingPositionId: 'CTR' },
  }];
  const approved = stripAt({ ownerPositionId: 'CTR', facilityId: 'CENTER', airspaceEntry: { airspaceId: 'MOA-COLD', frequencyMhz: null, altitudeBlock: null } });
  const { el, sandbox } = await renderStrip({ strip: approved, flightData: FDR, signedOn: ['CTR'], airspaces });

  // Approved early (on the ground, en route): grey, no title.
  let badge = findByText(el, 'Cold MOA');
  assert.equal(badge.classList.contains('efsp-airspace-badge-unactivated'), false);
  assert.ok(badge.className.includes('efsp-ind-on'));
  assert.equal(badge.title || '', '');
  const outside = sandbox._stripRenderSignature(approved);

  // Airborne inside the cold block: amber, and the Strip re-renders.
  sandbox.applyEfspAlerts({ airspaceInside: [{ facilityId: 'CENTER', stripId: 's1', airspaceId: 'MOA-COLD' }] });
  assert.notEqual(sandbox._stripRenderSignature(approved), outside, 'the inside fact is part of the render signature');
  badge = findByText(sandbox._buildStripEl(approved), 'Cold MOA');
  assert.ok(badge.classList.contains('efsp-airspace-badge-unactivated'));
  assert.ok(badge.className.includes('efsp-ind-attn'));
  assert.match(badge.title, /Cold MOA is RETURNED, not active/);

  // A fact for another Strip, or for another airspace, says nothing about this one.
  sandbox.applyEfspAlerts({ airspaceInside: [{ facilityId: 'CENTER', stripId: 's2', airspaceId: 'MOA-COLD' }, { facilityId: 'CENTER', stripId: 's1', airspaceId: 'MOA-X' }] });
  assert.equal(findByText(sandbox._buildStripEl(approved), 'Cold MOA').classList.contains('efsp-airspace-badge-unactivated'), false);

  // Left the block (the fact is gone): grey again.
  sandbox.applyEfspAlerts({ airspaceInside: [] });
  assert.equal(findByText(sandbox._buildStripEl(approved), 'Cold MOA').classList.contains('efsp-airspace-badge-unactivated'), false);
  assert.equal(sandbox._stripRenderSignature(approved), outside);
});

test('a Strip filed through an active SUA with nothing coordinated shows a grey COORD mark, the server\'s fact (crc-sync ADR 0136)', async () => {
  const airspaces = [{
    airspaceId: 'MOA-HOT', state: 'ACTIVE', rev: 1, transitions: [], transits: [],
    definition: { airspaceId: 'MOA-HOT', name: 'Hot MOA', type: 'MOA', controllingPositionId: 'CTR' },
  }];
  const s = stripAt({ ownerPositionId: 'CTR', facilityId: 'CENTER' });
  const { el, sandbox } = await renderStrip({ strip: s, flightData: FDR, signedOn: ['CTR'], airspaces });
  assert.equal(findByText(el, 'COORD Hot MOA'), undefined, 'nothing said: no mark');
  const before = sandbox._stripRenderSignature(s);

  sandbox.applyEfspAlerts({ airspaceCoordinate: [{ facilityId: 'CENTER', stripId: 's1', airspaceId: 'MOA-HOT' }] });
  assert.notEqual(sandbox._stripRenderSignature(s), before, 'the coordinate fact is part of the render signature');
  const mark = findByText(sandbox._buildStripEl(s), 'COORD Hot MOA');
  assert.ok(mark, 'the grey mark');
  assert.ok(mark.className.includes('efsp-ind-on'), 'grey, never amber (dark cockpit)');
  assert.ok(mark.className.includes('efsp-coordinate-mark'));
  assert.match(mark.title, /Filed through Hot MOA \(ACTIVE\): no transit or entry approval/);

  sandbox.applyEfspAlerts({ airspaceCoordinate: [{ facilityId: 'CENTER', stripId: 's2', airspaceId: 'MOA-HOT' }] });
  assert.equal(findByText(sandbox._buildStripEl(s), 'COORD Hot MOA'), undefined, 'another Strip\'s fact');
  sandbox.applyEfspAlerts({});
  assert.equal(sandbox._stripRenderSignature(s), before);
});

test('the Drop button refuses while a flight is under tactical control', async () => {
  // The inhibit is the SERVER's answer now (F-408's `strip.nla`), not a rule
  // this file keeps a second copy of — `board/strip-ops.js`'s `nlaStatusFor` puts this
  // exact sentence on every Strip record it broadcasts. The fixture carries it
  // because a real Strip does.
  const underControl = stripAt({
    ownerPositionId: 'CTR',
    tofiCoordination: { direction: 'ENTRY', state: 'ACTIVE', peerFacilityId: 'TACTICAL', peerPositionId: 'TAC_C2' },
    nla: { inhibited: 'cannot drop a Strip under active tactical control — complete a TOFI exit first', reason: 'VALIDATION_ERROR' },
  });
  const { el } = await renderStrip({ strip: underControl, flightData: FDR, signedOn: ['CTR'] });
  const drop = findByText(el, 'Drop');
  assert.equal(drop.disabled, true, '§4.6.3 rule 2 — and the button must not look pressable');
  assert.match(drop.title, /active tactical control/);
  // §3.5 rule 2 — RENDERED, not merely greyed out. A `title` on a disabled
  // button is a hover tooltip with no touch equivalent.
  const why = descendants(el).find(c => (c.className || '').includes('efsp-nla-inhibit-reason'));
  assert.ok(why, 'the reason the server would refuse is nowhere on the Strip');
  assert.match(why.textContent, /active tactical control/);
});

test('an NLA the server will refuse says so before it is pressed, and cannot be pressed', async () => {
  // F-408: "before the press, button.efsp-nla-btn enabled, title=null, and the
  // Strip text contains no reason; after it, #efsp-mutation-error reads
  // NLA_INHIBITED: no receiving Position present and the state is unchanged."
  // A button the server will refuse looked exactly like one it will accept.
  const strip = stripAt({
    state: 'DEPARTED', ownerPositionId: 'LC',
    nla: { inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED', transferTargets: ['AP'] },
  });
  const { el, sent } = await renderStrip({ strip, flightData: FDR, signedOn: ['LC'] });
  const btn = findByText(el, 'Hand Off to AP'); // the would-be receiver the server names (transferTargets, DES-ROLES §4.7)
  assert.equal(btn.disabled, true);
  assert.equal(btn.dataset.nlaReason, 'NLA_INHIBITED', 'the machine code stays greppable against crc-sync');
  const why = descendants(el).find(c => (c.className || '').includes('efsp-nla-inhibit-reason'));
  assert.equal(why.textContent, 'no receiving Position present');
  for (const fn of btn._listeners.click || []) fn({ stopPropagation() {}, preventDefault() {} });
  assert.deepEqual(sent, [], 'a disabled NLA has no handler to fire at all');
});

test("F-303: a rejected coordination replica's NLA reports itself inert", async () => {
  // The server half landed in crc-sync (_applyInvokeNla and the drag route
  // both refuse a rejected replica); this is the whole of the client half.
  // Nothing here knows what a rejected replica is — rendering `strip.nla`
  // properly is all it takes, which is the point of having one source.
  const inert = 'this POINT_OUT was rejected — the replica is inert, and CTR still works the flight';
  const replica = stripAt({
    stripType: 'ARRIVAL', state: 'INBOUND', ownerPositionId: 'AP', bayId: 'ap-coordination',
    coordination: { primitive: 'POINT_OUT', state: 'REJECTED', mintedForCoordination: true, peerFacilityId: 'CENTER', peerPositionId: 'CTR', dataOwnerPositionRef: { facilityId: 'CENTER', positionId: 'CTR' }, separationResponsibilityRef: { facilityId: 'CENTER', positionId: 'CTR' } },
    nla: { inhibited: inert, reason: 'VALIDATION_ERROR' },
  });
  const { el, sent } = await renderStrip({ strip: replica, flightData: FDR, signedOn: ['AP'] });
  const btn = findByText(el, 'Hand to Tower');
  assert.equal(btn.disabled, true, 'APP declined this flight; its NLA must not now hand it to Tower');
  assert.ok(descendants(el).some(c => c.textContent === inert), 'and the reason is on the Strip, not only in a title');
  for (const fn of btn._listeners.click || []) fn({ stopPropagation() {}, preventDefault() {} });
  assert.deepEqual(sent, []);

  // Drop is how a controller clears a dead replica off their Board, so it stays.
  assert.ok(findByText(el, '✕'), 'Drop is the deliberate exception');
});

// The decision recorded above used to end "✕ / Airspace… / Bind… / MARSA… are
// flight-data-level facts … deliberately left alone". Live testing reversed it: CTR
// rejected AP's handoff and then opened a TOFI on the dead copy, minting a
// MISSION Strip for a flight AP still worked. crc-sync now refuses every op on
// a rejected replica except Drop / the Drop NLA / moving it aside, and the
// Strip stops offering what would only be refused.
test('F-303: a rejected replica offers nothing but Drop', async () => {
  const airspaces = [{
    airspaceId: 'MOA-EAST', state: 'ACTIVE', rev: 1, transitions: [],
    definition: { airspaceId: 'MOA-EAST', name: 'East MOA', type: 'MOA', controllingPositionId: 'CTR', workingFrequencyMhz: 134.25 },
  }];
  const replica = stripAt({
    ownerPositionId: 'CTR', bayId: 'ctr-ap-coordination',
    coordination: { primitive: 'HANDOFF', state: 'REJECTED', mintedForCoordination: true, peerFacilityId: 'INCIRLIK', peerPositionId: 'AP' },
    nla: { toState: 'DROPPED' },
  });
  const { el, sent } = await renderStrip({ strip: replica, flightData: FDR, signedOn: ['CTR'], airspaces, correlations: [correlationOf({ state: 'UNCORRELATED', trackId: null })] });
  for (const label of ['TOFI…', 'Airspace…', 'Convert to Arrival →', 'MARSA…', 'Bind…', 'Coordinate…', '⇥']) {
    assert.equal(findByText(el, label), undefined, `${label} is offered on a dead replica`);
  }
  assert.ok(findByText(el, 'Drop'), 'the Drop NLA stays');

  // Double-click flip and the other gestures would each come back refused.
  fire(el, 'dblclick', { target: { closest: () => null } });
  assert.deepEqual(sent, [], 'a gesture on a dead replica sent a Mutation');
});

test('TOFI is not offered from a handoff replica that has not been answered yet', async () => {
  const pending = stripAt({
    ownerPositionId: 'CTR', bayId: 'ctr-ap-coordination',
    coordination: { primitive: 'HANDOFF', state: 'INITIATED', mintedForCoordination: true, peerFacilityId: 'INCIRLIK', peerPositionId: 'AP' },
  });
  const { el } = await renderStrip({ strip: pending, flightData: FDR, signedOn: ['CTR'] });
  assert.ok(findByText(el, 'Accept Hand Off') || findByText(el, 'Accept HANDOFF') || findByText(el, 'Reject'), 'the answer buttons render');
  const tofi = menuItem(el, 'TOFI…');
  assert.ok(!tofi || tofi.disabled, 'APP still works this flight until CTR accepts');
});

// ── The TOFI regime picker keeps what the controller chose ────────────────

function pendingTofiEntry() {
  return stripAt({
    stripType: 'MISSION', state: 'TASKED', ownerPositionId: 'TAC_C2', bayId: 'tac-c2-coordination',
    tofiCoordination: { direction: 'ENTRY', state: 'INITIATED', peerFacilityId: 'CENTER', peerPositionId: 'CTR' },
  });
}
const regimeSelectOf = (el) => descendants(el).find(c => (c.className || '').includes('efsp-tofi-regime-select'));

test('clicking the regime picker does not select the Strip (the click that used to reset it to MARSA)', async () => {
  const { el, sandbox } = await renderStrip({ strip: pendingTofiEntry(), flightData: FDR, signedOn: ['TAC_C2'] });
  sandbox.renderAllOpenEfspBays = () => {};
  const select = regimeSelectOf(el);
  // The Strip's click handler sees a target inside a <select>. A real click on
  // the picker bubbles to it; the handler has to recognise the control.
  const insideSelect = { closest: (sel) => (sel.split(',').map(x => x.trim()).includes('select') ? select : null) };
  fire(el, 'click', { target: insideSelect });
  assert.equal(sandbox.getSelectedEfspStripId(), null, 'the Strip was selected, which rebuilds it and loses the choice');
});

test('the chosen regime survives a rebuild, and is what Accept sends', async () => {
  const strip = pendingTofiEntry();
  const { el, sandbox, sent } = await renderStrip({ strip, flightData: FDR, signedOn: ['TAC_C2'] });
  const select = regimeSelectOf(el);
  select.value = 'ATC';
  fire(select, 'change');

  const rebuilt = sandbox._buildStripEl(strip);
  assert.equal(regimeSelectOf(rebuilt).value, 'ATC', 'a rebuild put MARSA back');
  click(findByText(rebuilt, 'Accept TOFI Entry'));
  assert.equal(sent[0].op.separationRegime, 'ATC');
});

test('a Strip whose regime picker has focus is protected from a rebuild', async () => {
  const { el, sandbox } = await renderStrip({ strip: pendingTofiEntry(), flightData: FDR, signedOn: ['TAC_C2'] });
  assert.equal(sandbox._isProtectedStripEl(el), false);
  focusStub(regimeSelectOf(el));
  assert.equal(sandbox._isProtectedStripEl(el), true, 'the open dropdown would belong to a detached element');
  // A focused button is not: the NLA keeps focus after every press.
  focusStub(descendants(el).find(c => c.tagName === 'button'));
  assert.equal(sandbox._isProtectedStripEl(el), false);
});

test('Convert to Arrival is only offered to the Positions the server lets convert', async () => {
  // LC is signed on to a Position, which was all the old gate asked for. The server
  // refuses LC's press (no ConvertToArrival, no ARRIVAL creation).
  const { el } = await renderStrip({ strip: stripAt({ ownerPositionId: 'AP' }), flightData: FDR, signedOn: ['LC'] });
  assert.equal(menuItem(el, 'Convert to Arrival →'), undefined);
});

test('an arrival or overflight Strip draws no chip for a Block its strip type does not have', async () => {
  for (const [stripType, state, owner] of [['ARRIVAL', 'INBOUND', 'CTR'], ['OVERFLIGHT', 'IN_SECTOR', 'CTR']]) {
    const { el } = await renderStrip({ strip: stripAt({ stripType, state, ownerPositionId: owner, bayId: 'ctr-enroute' }), flightData: FDR, signedOn: [owner] });
    for (const blockId of ['9F', '14A', '14D']) {
      assert.equal(blockCell(el, blockId), undefined, `${stripType} rendered departure-only Block ${blockId}`);
    }
  }
  assert.equal(blockCell((await renderStrip({ strip: stripAt({ stripType: 'OVERFLIGHT', state: 'IN_SECTOR', ownerPositionId: 'CTR' }), flightData: FDR, signedOn: ['CTR'] })).el, '8A'), undefined);
});

test('Convert to Arrival is offered for the return leg, and refused mid-exchange', async () => {
  const ready = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR, signedOn: ['CTR'] });
  click(menuItem(ready.el, 'Convert to Arrival →'));
  assert.equal(ready.sent[0].op.kind, 'ConvertToArrival');

  const midExchange = stripAt({
    ownerPositionId: 'CTR',
    tofiCoordination: { direction: 'ENTRY', state: 'ACTIVE', peerFacilityId: 'TACTICAL', peerPositionId: 'TAC_C2' },
  });
  const blocked = await renderStrip({ strip: midExchange, flightData: FDR, signedOn: ['CTR'] });
  assert.equal(menuItem(blocked.el, 'Convert to Arrival →').disabled, true);
});

test('Convert to Arrival asks twice when it would clear annotations, and once when it would not', async () => {
  const clean = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR, signedOn: ['CTR'] });
  click(menuItem(clean.el, 'Convert to Arrival →'));
  assert.equal(clean.sent[0].op.kind, 'ConvertToArrival', 'nothing to lose, so no ceremony');

  const annotated = stripAt({
    ownerPositionId: 'CTR',
    annotations: { 24: { entries: [{ value: 'MIT 10', at: 1, by: 'AP' }] } },
  });
  const careful = await renderStrip({ strip: annotated, flightData: FDR, signedOn: ['CTR'] });
  const btn = menuItem(careful.el, 'Convert to Arrival →');
  assert.match(btn.title, /archived and cleared/);
  click(btn);
  assert.deepEqual(careful.sent, [], 'the first press only warns');
  click(menuItem(careful.el, 'Convert — press again'));
  assert.equal(careful.sent[0].op.kind, 'ConvertToArrival');
});

test('a return leg shows that it has a departure leg behind it', async () => {
  const returned = stripAt({
    stripType: 'ARRIVAL', state: 'INBOUND', ownerPositionId: 'CTR', bayId: 'ctr-enroute',
    previousLeg: { stripType: 'DEPARTURE', annotations: { 24: { entries: [{ value: 'MIT 10', at: 1, by: 'AP' }] } }, convertedAt: 1, convertedBy: 'CTR' },
  });
  const { el } = await renderStrip({ strip: returned, flightData: FDR, signedOn: ['CTR'] });
  const badge = findByText(el, 'DEPARTURE ×1');
  assert.ok(badge, 'the archived leg is not surfaced anywhere');
  assert.match(badge.title, /24: MIT 10/);
});

test('a flight sharing a block by altitude shows its restriction, not just the airspace', async () => {
  const airspaces = [{
    airspaceId: 'D-12', state: 'ACTIVE', rev: 1, transitions: [],
    definition: { airspaceId: 'D-12', name: 'Danger 12', type: 'RESTRICTED', controllingPositionId: 'CTR', workingFrequencyMhz: 135.5 },
  }];
  const restricted = stripAt({
    ownerPositionId: 'CTR',
    airspaceEntry: { airspaceId: 'D-12', frequencyMhz: 135.5, altitudeBlock: { lowerFt: 5000, upperFt: 15000 } },
  });
  const { el } = await renderStrip({ strip: restricted, flightData: FDR, signedOn: ['CTR'], airspaces });
  // Two aircraft in one block are only safe if you can see who is where.
  assert.ok(findByText(el, 'Danger 12 135.500 5000–15000 ft'),
    'the Strip must name the block, the frequency and the altitude restriction together');
});

// ── 3. the airspace board ────────────────────────────────────────────────

/** Renders the real airspace panel against the DOM stub, capturing dispatches. */
async function renderAirspaceBoard({ airspaces, signedOn, strips = [], flightDataList = [] }) {
  const sent = [];
  const nodes = { 'airspace-list': makeElement('div'), 'airspace-empty': makeElement('div') };
  globalThis.document = { getElementById: (id) => nodes[id] || null, createElement: makeElement, body: makeElement('body'), addEventListener() {}, removeEventListener() {} };
  const sandbox = await loadSandbox();
  sandbox.setEfspSender('_sendEfsp', () => {});
  for (const f of new Set(['INCIRLIK', ...strips.map(s => s.facilityId)].filter(Boolean))) sandbox.sendEfspSetPositions(f, signedOn);
  sandbox.setEfspSender('sendEfspAirspaceMutation', (actingPositionId, airspaceId, rev, op) => sent.push({ actingPositionId, airspaceId, op }));

  sandbox.applyEfspSnapshot({ strips, flightDataList, positions: [], bays: [], airspaces });
  sandbox.initAirspacePanel();
  return { list: nodes['airspace-list'], empty: nodes['airspace-empty'], sent };
}

function moa(state, extra = {}) {
  return {
    airspaceId: 'MOA-EAST', state, rev: 4, window: null, pendingRequest: null, transitions: [],
    definition: { airspaceId: 'MOA-EAST', name: 'East MOA', type: 'MOA', controllingPositionId: 'CTR', workingFrequencyMhz: 134.25 },
    ...extra,
  };
}

test('a controller can run a block through its whole life from the board', async () => {
  // RETURNED -> schedule.
  const available = await renderAirspaceBoard({ airspaces: [moa('RETURNED')], signedOn: ['CTR'] });
  click(findByText(available.list, 'Schedule'));
  assert.equal(available.sent[0].op.kind, 'ScheduleAirspace');
  assert.ok(available.sent[0].op.toUtc > available.sent[0].op.fromUtc, 'a booking needs a window');

  // SCHEDULED -> activate (a MOA has no second party, so no request step).
  const booked = await renderAirspaceBoard({ airspaces: [moa('SCHEDULED')], signedOn: ['CTR'] });
  click(findByText(booked.list, 'Approve activation'));
  assert.equal(booked.sent[0].op.kind, 'ApproveActivation');

  // ACTIVE -> release, RELEASED -> take back.
  const hot = await renderAirspaceBoard({ airspaces: [moa('ACTIVE')], signedOn: ['CTR'] });
  click(findByText(hot.list, 'Release'));
  assert.equal(hot.sent[0].op.kind, 'ReleaseAirspace');

  const given = await renderAirspaceBoard({ airspaces: [moa('RELEASED')], signedOn: ['CTR'] });
  click(findByText(given.list, 'Take back'));
  assert.equal(given.sent[0].op.kind, 'ReturnAirspace');
});

test('a range asks and the controlling Position answers, each seeing only their own half', async () => {
  const range = (state, extra = {}) => ({
    airspaceId: 'RANGE-SOUTH', state, rev: 2, window: null, pendingRequest: null, transitions: [],
    definition: {
      airspaceId: 'RANGE-SOUTH', name: 'South Range', type: 'RESTRICTED',
      controllingPositionId: 'AP', usingPositionId: 'SOUTH_RANGE', controlFrequencyMhz: 283.5,
    },
    ...extra,
  });

  const asking = await renderAirspaceBoard({ airspaces: [range('SCHEDULED')], signedOn: ['SOUTH_RANGE'] });
  click(findByText(asking.list, 'Request activation'));
  assert.equal(asking.sent[0].op.kind, 'RequestActivation');
  assert.equal(asking.sent[0].actingPositionId, 'SOUTH_RANGE');
  assert.equal(findByText(asking.list, 'Approve activation'), undefined, 'a range cannot activate its own airspace');

  const pending = range('SCHEDULED', { pendingRequest: { requestedPositionId: 'SOUTH_RANGE', requestedAt: Date.now() } });
  const answering = await renderAirspaceBoard({ airspaces: [pending], signedOn: ['AP'] });
  assert.ok(findByText(answering.list, 'activation requested by SOUTH_RANGE'), 'the asking is visible');
  click(findByText(answering.list, 'Deny'));
  assert.equal(answering.sent.length, 0, 'Deny opens the inline reason form (Electron has no window.prompt)');
  const reasonInput = visible(answering.list).find(c => c.tagName === 'input' && c.className === 'airspace-input');
  assert.ok(reasonInput, 'the reason form is shown');
  reasonInput.value = 'inbound traffic';
  click(findByText(answering.list, 'Send denial'));
  assert.equal(answering.sent[0].op.kind, 'DenyActivation');
  assert.equal(answering.sent[0].op.reason, 'inbound traffic', 'a refusal carries a reason');
});

test('the board shows who is in a block, and at what altitude', async () => {
  const strips = [{
    stripId: 's1', cid: '001', flightDataId: 'f1', state: 'HANDED_OFF', ownerPositionId: 'CTR',
    airspaceEntry: { airspaceId: 'MOA-EAST', frequencyMhz: 134.25, altitudeBlock: { lowerFt: 5000, upperFt: 15000 } },
  }];
  const { list } = await renderAirspaceBoard({ airspaces: [moa('ACTIVE')], signedOn: ['CTR'], strips, flightDataList: [FDR] });
  assert.ok(findByText(list, 'VIPER1 (134.250, 5000–15000 ft)'),
    'a range controller has to be able to see who is in their block and where');
});

test('with nothing configured the board says so rather than rendering blank', async () => {
  const { list, empty } = await renderAirspaceBoard({ airspaces: [], signedOn: ['CTR'] });
  assert.equal(list.children.length, 0);
  assert.equal(empty.hidden, false);
});

// ── 4. correlation (WP5, guide §6.6 rule 5) ──────────────────────────────
//
// Read-only state, so `isBlockEditable` is false and the reachability half
// above cannot see it — which is exactly why it is a Strip-level badge rather
// than a Block, and why it gets its own dispatch test instead. No entry in
// DELIBERATELY_NOT_IN_COMPACT_VIEW is needed: no Block was added.

function correlationOf(over = {}) {
  return {
    flightDataId: 'f1', rev: 2, state: 'CORRELATED', trackId: '101', matchedBy: 'BEACON',
    confidence: null, binding: null, warning: null, observedBeacon: '0041',
    transitions: [], ...over,
  };
}

test('a normally correlated Strip shows nothing — only a problem with its track is drawn (docs/adr/0058)', async () => {
  const { el } = await renderStrip({
    strip: stripAt(), flightData: FDR, signedOn: ['AP'],
    correlations: [correlationOf()],
    tracks: [{ id: '101', domain: 'AIR', label: { callsign: 'VIPER1', source: 'FLIGHT_DATA', trackNumber: 'TN00001' }, ssr: { code: '0041' } }],
  });
  assert.equal(findByText(el, 'TRK 0041'), undefined, 'correlated is the normal case, and draws nothing');
  assert.equal(descendants(el).some(c => (c.className || '').includes('efsp-strip-slots')), false,
    'a Strip with nothing to say has no indicator row at all');
});

test('conformance and conflict alerts appear on the Strip only while they apply', async () => {
  const strip = stripAt({ ownerPositionId: 'AP' });
  const r = await renderStrip({ strip, flightData: FDR, signedOn: ['AP'], correlations: [correlationOf()], tracks: [{ id: '101', domain: 'AIR', label: { callsign: 'VIPER1', source: 'FLIGHT_DATA', trackNumber: 'TN00001' }, ssr: { code: '0041' } }] });
  r.sandbox.applyEfspAlerts({
    conformance: [{ flightDataId: 'f1', alerts: [{ kind: 'HEADING', assigned: 50, actual: 72 }] }],
    conflictAlert: [{ id: '101|202', a: '101', b: '202', aCallsign: 'VIPER1', bCallsign: 'SNAKE21', timeToCpaSec: 55, minNm: 1.8, vertFt: 400 }],
  });
  const el = r.sandbox._buildStripEl(strip);
  assert.ok(findByText(el, 'HDG 072'));
  assert.ok(findByText(el, 'Conflict Alert SNAKE21 0:55'));
  assert.ok(findByText(el, 'Assigned heading 050, tracking 072.'));
  assert.ok(findByText(el, 'Conflict with SNAKE21 in 0:55: closest 1.8 NM / 400 ft.'));
  assert.ok(el.classList.contains('efsp-strip-alert'), 'a conflict gives the Strip its edge');
  const conflictAlertNode = findByText(el, 'Conflict Alert SNAKE21 0:55');
  const confNode = findByText(el, 'HDG 072');
  const row = descendants(el).find(c => (c.className || '').includes('efsp-strip-slots'));
  assert.ok(row.children.indexOf(conflictAlertNode) < row.children.indexOf(confNode), 'the conflict comes first');

  r.sandbox.applyEfspAlerts({ conformance: [], conflictAlert: [] });
  const quiet = r.sandbox._buildStripEl(strip);
  assert.equal(findByText(quiet, 'HDG 072'), undefined);
  assert.equal(quiet.classList.contains('efsp-strip-alert'), false);
});

// crc-sync's docs/adr/0118: an MCI is shown like a CA, named Mode C Intruder; a receiver's refueling-block alert names its tanker.
test('a Mode C intruder and a refueling-block alert read as what they are on the Strip', async () => {
  const strip = stripAt({ ownerPositionId: 'AP' });
  const r = await renderStrip({ strip, flightData: FDR, signedOn: ['AP'], correlations: [correlationOf()], tracks: [{ id: '101', domain: 'AIR', label: { callsign: 'VIPER1', source: 'FLIGHT_DATA', trackNumber: 'TN00001' }, ssr: { code: '0041' } }] });
  r.sandbox.applyEfspAlerts({
    conformance: [{ flightDataId: 'f1', alerts: [{ kind: 'WRONG_WAY', assigned: 21000, block: { lowFt: 21000, highFt: 23000 }, tanker: 'SHELL71', altFt: 19650, fpm: -800 }] }],
    conflictAlert: [{ id: '101|303', kind: 'MCI', intruder: '303', a: '101', b: '303', aCallsign: 'VIPER1', bCallsign: 'TN00303', timeToCpaSec: 40, minNm: 0.8, vertFt: 300 }],
  });
  const el = r.sandbox._buildStripEl(strip);
  assert.ok(findByText(el, 'Mode C Intruder TN00303 0:40'));
  assert.ok(findByText(el, 'Mode C intruder with TN00303 in 0:40: closest 0.8 NM / 300 ft.'));
  assert.ok(findByText(el, 'AR ↓'));
  assert.ok(findByText(el, '1,350 ft below the refueling block with SHELL71, descending away at 800 ft/min.'));
  r.sandbox.applyEfspAlerts({ conformance: [{ flightDataId: 'f1', alerts: [{ kind: 'TANKER_DISTANCE', tanker: 'SHELL71', nm: 3.8, limitNm: 3 }] }], conflictAlert: [] });
  const far = r.sandbox._buildStripEl(strip);
  assert.ok(findByText(far, '3.8 NM from the tanker SHELL71: outside the 3 NM refueling block.'));
});

test('an obligation badge shows while efsp-alerts lists it, and is gone after the next one does not (docs/adr/0067)', async () => {
  const strip = stripAt({ ownerPositionId: 'AP' });
  const r = await renderStrip({ strip, flightData: FDR, signedOn: ['AP'], correlations: [correlationOf()], tracks: [{ id: '101', domain: 'AIR', label: { callsign: 'VIPER1', source: 'FLIGHT_DATA', trackNumber: 'TN00001' }, ssr: { code: '0041' } }] });
  const badge = (el) => descendants(el).find(c => (c.className || '').includes('efsp-obligation-badge'));
  r.sandbox.applyEfspAlerts({ conformance: [], conflictAlert: [], obligations: [
    { facilityId: 'INCIRLIK', stripId: 's1', obligationType: 'VOID_TIME_EXPIRED', severity: 'OVERDUE', dueAt: 1, since: 1 },
  ] });
  const raised = badge(r.sandbox._buildStripEl(strip));
  assert.ok(raised, 'the badge is drawn while the obligation is due');
  assert.ok((raised.className || '').includes('efsp-obligation-badge-overdue'));

  r.sandbox.applyEfspAlerts({ conformance: [], conflictAlert: [], obligations: [] });
  assert.equal(badge(r.sandbox._buildStripEl(strip)), undefined, 'the next efsp-alerts without it clears it');
});

test('a Strip whose contact went away says so, and is marked', async () => {
  const { el } = await renderStrip({
    strip: stripAt(), flightData: FDR, signedOn: ['AP'],
    correlations: [correlationOf({
      state: 'UNCORRELATED', trackId: null, matchedBy: null,
      warning: { kind: 'TRACK_IDENTITY_LOST', lostTrackId: '101' },
    })],
  });
  assert.ok(findByText(el, 'NO TRK'));
  assert.ok(el.classList.contains('efsp-strip-correlation-warned'),
    'a binding that broke has to be visible without reading the badge');
});

test('an ambiguous correlation offers its candidates, and picking one binds it', async () => {
  // The server refuses to guess between two contacts that match equally well
  // (§3.10.2 rule 7 for codes), so the way out has to be reachable — this is
  // §6.6 rule 1's top rung becoming a control.
  const { el, sent } = await renderStrip({
    strip: stripAt(), flightData: FDR, signedOn: ['AP'],
    correlations: [correlationOf({
      state: 'UNCORRELATED', trackId: null, matchedBy: null,
      warning: { kind: 'AMBIGUOUS_BEACON', candidateTrackIds: ['101', '102'], detail: '2 contacts are squawking 0041 — bind one' },
    })],
    tracks: [{ id: '101', domain: 'AIR', label: { callsign: 'SOMEONE', source: 'TAG', trackNumber: 'TN00001' }, ssr: { code: '0041' } }, { id: '102', domain: 'AIR', label: { callsign: 'SOMEONEELSE', source: 'TAG', trackNumber: 'TN00002' }, ssr: { code: '0041' } }],
  });

  assert.ok(findByText(el, 'TRK ×2'), 'the ambiguity must be visible');
  // Layout C: the indicator is not a control; the tab carries the exchange.
  click(findByText(el, 'Pick…'));
  const choice = findByText(el, 'SOMEONEELSE · 0041 · TN00002');
  assert.ok(choice, 'both candidates must be offered, with enough to tell them apart');
  click(choice);

  assert.equal(sent[0].op.kind, 'BindTrack');
  assert.equal(sent[0].op.trackId, '102');
  assert.equal(sent[0].flightDataId, 'f1');
});

test('an uncorrelated Strip offers Bind, and a bound one offers Unbind', async () => {
  const uncorrelated = await renderStrip({
    strip: stripAt(), flightData: FDR, signedOn: ['AP'],
    correlations: [correlationOf({ state: 'UNCORRELATED', trackId: null, matchedBy: null })],
    tracks: [{ id: '303', domain: 'AIR', label: { callsign: 'MYSTERY', source: 'TAG', trackNumber: 'TN00303' }, ssr: null }],
  });
  const bindBtn = menuItem(uncorrelated.el, 'Bind…');
  assert.ok(bindBtn, 'an aircraft the controller can see but nothing matches needs a way in');
  click(bindBtn);
  click(findByText(uncorrelated.el, 'MYSTERY · TN00303'));
  assert.equal(uncorrelated.sent[0].op.kind, 'BindTrack');
  assert.equal(uncorrelated.sent[0].op.trackId, '303');

  const bound = await renderStrip({
    strip: stripAt(), flightData: FDR, signedOn: ['AP'],
    correlations: [correlationOf({ matchedBy: 'BINDING', binding: { trackId: '101', boundPositionId: 'AP' } })],
    tracks: [{ id: '101', domain: 'AIR', label: { callsign: 'VIPER1', source: 'FLIGHT_DATA', trackNumber: 'TN00001' }, ssr: { code: '0041' } }],
  });
  click(menuItem(bound.el, 'Unbind'));
  assert.equal(bound.sent[0].op.kind, 'UnbindTrack');
});

test('a controller holding no Position can see the correlation but not change it', async () => {
  const { el } = await renderStrip({
    strip: stripAt(), flightData: FDR, signedOn: [],
    correlations: [correlationOf({ state: 'UNCORRELATED', trackId: null, matchedBy: null })],
  });
  assert.ok(findByText(el, 'NO TRK'), 'still legible');
  assert.equal(menuItem(el, 'Bind…').disabled, true, 'but not actionable');
});


// ── 5. MARSA on the Strip (§9.2 rules 2 and 5, crc-sync's docs/adr/0051) ──
//
// The badge itself is a read-only indicator, and this file's own blind spot is
// that it holds only WRITABLE Blocks — so an indicator is invisible to the
// reachability half above. These tests are the other half: they render the
// real bay-view.js and assert the badge is there, the control is enabled when
// somebody can act, and the op that leaves is the right one.

function marsaRelation(over = {}) {
  return {
    marsaId: 'm-1', rev: 3, state: 'ACTIVE', declaringCallsign: 'SHELL71',
    participants: ['f1', 'f2'], startEvent: 'TANKER_ACCEPTED',
    endCondition: 'VERTICALLY_POSITIONED', startedAt: 1000, rendezvousAt: null,
    voidedBy: null, voidedDetail: null, endedAt: null, endedBy: null, transitions: [],
    ...over,
  };
}

const PEER_STRIP = { ...stripAt({}), stripId: 's2', flightDataId: 'f2', _callsign: 'SHELL71' };

test('a MARSA participant Strip carries the badge, and it says the interlock is armed', async () => {
  const { el } = await renderStrip({
    strip: stripAt({}), flightData: FDR, signedOn: ['AP'],
    marsa: [marsaRelation()], otherStrips: [PEER_STRIP],
  });
  assert.ok(findByText(el, 'MARSA ⚠'), 'the armed badge is on the Strip');
  assert.ok(el.classList._set.has('efsp-strip-marsa-armed'));
});

test('a VOIDED relation flags the whole Strip — rule 2 calls it an alert', async () => {
  const { el } = await renderStrip({
    strip: stripAt({}), flightData: FDR, signedOn: ['AP'],
    marsa: [marsaRelation({ state: 'VOIDED', voidedBy: 'CONTROLLER_COURSE_CHANGE', endedAt: 2000 })],
    otherStrips: [PEER_STRIP],
  });
  assert.ok(findByText(el, 'MARSA ✕'));
  // Not just a chip among six: an alert that reads as one more chip is not one.
  assert.ok(el.classList._set.has('efsp-strip-marsa-voided'));
});

test('a flight in no relation is offered the declaration', async () => {
  const { el } = await renderStrip({ strip: stripAt({}), flightData: FDR, signedOn: ['AP'], otherStrips: [PEER_STRIP] });
  assert.ok(menuItem(el, 'MARSA…'), 'a controller can start a relation from a Strip that has never been in one');
});

test('declaring MARSA sends DeclareMarsa with both flights and the declaring callsign', async () => {
  const { el, sent } = await renderStrip({
    strip: stripAt({}), flightData: FDR, signedOn: ['AP'], otherStrips: [PEER_STRIP],
  });
  click(menuItem(el, 'MARSA…'));
  click(findByText(el, 'Declare'));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].op.kind, 'DeclareMarsa');
  assert.deepEqual([...sent[0].op.participants].sort(), ['f1', 'f2']);
  assert.equal(sent[0].op.startEvent, 'TANKER_ACCEPTED');
  assert.equal(sent[0].op.endCondition, 'VERTICALLY_POSITIONED');
  assert.equal(sent[0].actingPositionId, 'AP');
});

test('an armed relation offers the rendezvous, and marking it sends MarkRendezvous', async () => {
  const { el, sent } = await renderStrip({
    strip: stripAt({}), flightData: FDR, signedOn: ['AP'],
    marsa: [marsaRelation()], otherStrips: [PEER_STRIP],
  });
  // Straight from the Strip's tab: the armed relation is an exchange in progress.
  click(findByText(el, 'Rendezvous'));
  assert.equal(sent[0].op.kind, 'MarkRendezvous');
  assert.equal(sent[0].marsaId, 'm-1');
  // And through the relation's own popover, from the ⋯ menu.
  click(menuItem(el, 'MARSA…'));
  click(findByText(el, 'Mark rendezvous'));
  assert.equal(sent[1].op.kind, 'MarkRendezvous');
});

test('ending and voiding are both reachable, and carry the relation id', async () => {
  for (const [label, kind] of [['End MARSA', 'EndMarsa'], ['Void MARSA', 'VoidMarsa']]) {
    const { el, sent } = await renderStrip({
      strip: stripAt({}), flightData: FDR, signedOn: ['AP'],
      marsa: [marsaRelation({ rendezvousAt: 2000 })], otherStrips: [PEER_STRIP],
    });
    click(menuItem(el, 'MARSA…'));
    click(findByText(el, label));
    assert.equal(sent[0].op.kind, kind, label);
    assert.equal(sent[0].marsaId, 'm-1', label);
  }
});

test('a receiver breaking off sends RemoveParticipant naming ITS OWN flight', async () => {
  const { el, sent } = await renderStrip({
    strip: stripAt({}), flightData: FDR, signedOn: ['AP'],
    marsa: [marsaRelation({ rendezvousAt: 2000 })], otherStrips: [PEER_STRIP],
  });
  click(menuItem(el, 'MARSA…'));
  click(findByText(el, 'Remove this flight'));
  assert.equal(sent[0].op.kind, 'RemoveParticipant');
  assert.equal(sent[0].op.flightDataId, 'f1', 'the Strip you pressed it on is the one leaving');
});

test('the popover names the other participants — rule 5\'s "visible as a link"', async () => {
  const { el } = await renderStrip({
    strip: stripAt({}), flightData: FDR, signedOn: ['AP'],
    marsa: [marsaRelation()], otherStrips: [PEER_STRIP],
  });
  click(menuItem(el, 'MARSA…'));
  assert.ok(findByText(el, 'SHELL71'), 'the other participant is named, not just counted');
});

test('the badge is disabled when the controller holds no Position that can act', async () => {
  const { el } = await renderStrip({
    strip: stripAt({}), flightData: FDR, signedOn: [],
    marsa: [marsaRelation()], otherStrips: [PEER_STRIP],
  });
  assert.ok(findByText(el, 'MARSA ⚠'), 'still rendered — the relation is a fact whoever is watching');
  assert.equal(menuItem(el, 'MARSA…'), undefined, 'but not actionable from the menu');
  assert.equal(findByText(el, 'Rendezvous').disabled, true, 'nor from the tab');
});

test('an ENDED relation leaves no badge and offers a fresh declaration', async () => {
  const { el } = await renderStrip({
    strip: stripAt({}), flightData: FDR, signedOn: ['AP'],
    marsa: [marsaRelation({ state: 'ENDED', endedBy: 'END_CONDITION', endedAt: 4000 })],
    otherStrips: [PEER_STRIP],
  });
  assert.equal(findByText(el, 'MARSA ⚠'), undefined);
  assert.ok(menuItem(el, 'MARSA…'), 'ready to declare a new one');
});

// ── the military extension namespace (crc-sync's docs/adr/0052) ───────────
//
// The server half is proved by efsp-scenario-military.test.mjs. This is the
// other half of the habit that keeps catching things: a green sortie says the
// server does the right thing and nothing about whether a controller can ask
// for it.

test('ordnance state is a picker on the Strip, and sends the Block the server routes', async () => {
  // Tower's Strip: HOOK and ORDNANCE are its fields alone (docs/adr/0056).
  const { el, sent } = await renderStrip({ strip: stripAt({ ownerPositionId: 'LC', state: 'RUNWAY_QUEUE' }), flightData: FDR, signedOn: ['LC'] });

  const cell = blockCell(el, '3G');
  assert.ok(cell, 'Block 3G (ordnance state) is not rendered on the Strip at all');
  click(cell);

  const select = descendants(el).find(c => c.tagName === 'select');
  assert.ok(select, '3G opened no picker — free text would let a controller type an invalid state');
  // No leading '' — 3G's cleared value is 'CLEAN', which is in the list
  // already, so the "—" that could never clear it is not offered on a Block
  // that has a value (F-206; strip-template.js's ENUM_CLEARABLE_BLOCKS).
  assert.deepEqual(select.children.map(o => o.value), ['CLEAN', 'LOADED', 'HUNG', 'EXPENDED']);

  select.value = 'HUNG';
  for (const fn of select._listeners.change || []) fn({ stopPropagation() {} });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].op.kind, 'SetBlock');
  assert.equal(sent[0].op.blockId, '3G');
  assert.equal(sent[0].op.value, 'HUNG');
});

test('the hook requirement toggles, and a blank cell sends true rather than clearing', async () => {
  // HOOK is on LC's ARRIVAL face (a departure's is in the expanded view, H164 FT-Q3 a).
  const { el, sent } = await renderStrip({ strip: stripAt({ stripType: 'ARRIVAL', ownerPositionId: 'LC', state: 'HANDED_TO_TOWER', bayId: 'lc-arrivals' }), flightData: FDR, signedOn: ['LC'] });

  const cell = blockCell(el, '3F');
  assert.ok(cell, 'Block 3F (hook requirement) is not rendered on the Strip at all');
  assert.equal(cell.textContent, '', 'hookRequired:false renders blank, like every other boolean Block');
  click(cell);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].op.kind, 'SetBlock');
  assert.equal(sent[0].op.blockId, '3F');
  assert.equal(sent[0].op.value, true, 'a blank hook cell must SET the requirement, not clear it');
});

test('flight data from before the military namespace existed still renders its Strip', async () => {
  // Nothing reseeds a flight-data record already in a connected client's cache, so a Strip
  // can legitimately arrive with `military: null` — the literal value this
  // field held until docs/adr/0052. Rendering must degrade to a blank cell,
  // not throw and take the whole Bay down with it.
  const legacy = { ...FDR, military: null };
  const { el } = await renderStrip({ strip: stripAt({ stripType: 'ARRIVAL', ownerPositionId: 'LC', state: 'HANDED_TO_TOWER', bayId: 'lc-arrivals' }), flightData: legacy, signedOn: ['LC'] });
  assert.equal(blockCell(el, '3G').textContent, '');
  assert.equal(blockCell(el, '3F').textContent, '');
});

test('LC\'s departure face has no P/S, OPT or HOOK; the expanded view has all three (H164 FT-Q3 a)', async () => {
  const face = compactBlocksFor('DEPARTURE', 'LC');
  for (const id of ['9J-ENTRY', '9J-OPTION', '3F']) assert.equal(face.includes(id), false, `${id} on the face`);
  const expanded = await expandedBlocksFor('DEPARTURE', 'LC');
  for (const id of ['9J-ENTRY', '9J-OPTION', '3F']) assert.ok(expanded.includes(id), `${id} not in the expanded view`);
  // Arrivals unchanged.
  const arrival = compactBlocksFor('ARRIVAL', 'LC');
  for (const id of ['9J-ENTRY', '9J-OPTION', '3F']) assert.ok(arrival.includes(id), `${id} left LC's arrival face`);
});

// ── popovers must not dismiss on their own controls ──────────────────────
//
// Found by hand in the running app: the MARSA menu closed the instant you
// pressed any of its selects. The cause was one missing target test in a
// document-level CAPTURE-phase pointerdown listener — so the popover was torn
// out between pointerdown and pointerup and its buttons never saw a click.
//
// Invisible to every other test here, because those call click handlers
// directly and a real pointer press fires pointerdown first. These tests fire
// it the way a browser does.

// The dismiss listener is registered in a deferred setTimeout(…, 0) — so every
// one of these has to let a real tick elapse first, or nothing is listening
// and the "still open" half passes for the wrong reason.
const tick = () => new Promise(r => setTimeout(r, 0));

/**
 * All six popovers, and how a controller opens each one.
 *
 * One fixture instead of one test per popover, because every defect these have
 * carried has been a CLASS defect discovered one instance at a time: the
 * dismiss-on-own-controls bug (four of them), _isProtectedStripEl's list
 * (found incomplete three separate times), and F-001's stacking/containment
 * fault (all six at once). The previous version of this section tested the
 * MARSA popover properly and then tested bind and airspace inside four nested
 * `if`s, so every assertion in that half was skipped and it reported green
 * while covering nothing. A seventh popover added without an entry here fails
 * the first of the tests below that iterates it.
 */
const POPOVER_CASES = [
  {
    label: 'coordinate',
    render: async () => await renderStrip({ strip: stripAt(), flightData: FDR, signedOn: ['AP'] }),
    open: (r) => click(menuItem(r.el, 'Coordinate…')),
  },
  {
    label: 'TOFI',
    render: async () => await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR, signedOn: ['CTR'] }),
    open: (r) => click(menuItem(r.el, 'TOFI…')),
  },
  {
    label: 'MARSA',
    render: async () => await renderStrip({ strip: stripAt(), flightData: FDR, signedOn: ['AP'], otherStrips: [PEER_STRIP] }),
    open: (r) => click(menuItem(r.el, 'MARSA…')),
  },
  {
    label: 'airspace',
    render: async () => await renderStrip({
      strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR, signedOn: ['CTR'],
      airspaces: [{
        airspaceId: 'MOA-EAST', state: 'ACTIVE', rev: 1, transitions: [],
        definition: { airspaceId: 'MOA-EAST', name: 'East MOA', type: 'MOA', controllingPositionId: 'CTR', workingFrequencyMhz: 134.25 },
      }],
    }),
    open: (r) => click(menuItem(r.el, 'Airspace…')),
  },
  {
    label: 'bind',
    render: async () => await renderStrip({
      strip: stripAt(), flightData: FDR, signedOn: ['AP'],
      correlations: [correlationOf({ state: 'UNCORRELATED', trackId: null, matchedBy: null })],
      tracks: [{ id: '303', domain: 'AIR', label: { callsign: 'MYSTERY', source: 'TAG', trackNumber: 'TN00303' }, ssr: null }],
    }),
    open: (r) => click(menuItem(r.el, 'Bind…')),
  },
  {
    // The only one not opened by a button: right-click on the Strip body
    // (guide §7.3). It has no anchor of its own, so it is also the case that
    // proves _mountPopover works from the Strip element itself.
    label: 'highlight',
    render: async () => await renderStrip({ strip: stripAt(), flightData: FDR, signedOn: ['AP'] }),
    open: (r) => fire(r.el, 'contextmenu', { target: r.el }),
  },
  {
    // Layout C's ⋯ menu is a popover too: portalled, owned by its Strip, and
    // holding it still while it is open (docs/adr/0056).
    label: 'strip menu',
    render: async () => await renderStrip({ strip: stripAt(), flightData: FDR, signedOn: ['AP'] }),
    open: (r) => click(descendants(r.el).find(c => (c.className || '').includes('efsp-strip-menu-btn'))),
  },
];

/** The popover currently open, wherever it was put. */
function openPopoverIn(r) {
  return descendants(r.portal).find(c => (c.className || '').includes('popover'));
}

test('every popover is portalled out of its Strip, and still knows which Strip it belongs to', async () => {
  // F-001. `.efsp-strip` carries `contain: layout style`, and `contain:
  // layout` creates a stacking context — so a popover inside a Strip is
  // painted underneath everything drawn after that Strip, and what overflows
  // the Strip is ink overflow the Bay cannot scroll to. Both are properties of
  // where the element IS, which is the part this stub can see; where it ends
  // up on screen it structurally cannot, and that half is proved in
  // e2e/l1-popovers.spec.js against a real browser.
  for (const c of POPOVER_CASES) {
    const r = await c.render();
    c.open(r);
    const popover = openPopoverIn(r);
    assert.ok(popover, `${c.label}: no popover opened`);
    assert.equal(descendants(r.el).includes(popover), false,
      `${c.label}: still inside the Strip — it will paint under the panel`);
    assert.equal(popover.style.position, 'fixed', `${c.label}: not positioned against the viewport`);
    assert.ok(popover.style.zIndex, `${c.label}: no stacking order of its own`);
    // And the reason the Strip-id protection below can exist at all.
    assert.equal(r.sandbox._stripHasOpenPopover('s1'), true, `${c.label}: nothing records whose popover this is`);
  }
});

test('every popover protects its Strip from reconciliation', async () => {
  // Enumerates the CLASS, not the instances. _isProtectedStripEl's list was
  // found incomplete three times after the same bug — a controller losing a
  // half-filled form to somebody else's board delta. It used to ask
  // `stripEl.contains(popoverEl)`, which a portalled popover answers false to
  // every time, so F-001 would have silently deleted the protection for all
  // six had it not been re-established by Strip id.
  for (const c of POPOVER_CASES) {
    const r = await c.render();
    assert.equal(r.sandbox._isProtectedStripEl(r.el), false, `${c.label}: protected before anything is open`);
    c.open(r);
    assert.equal(r.sandbox._isProtectedStripEl(r.el), true,
      `${c.label} is open but its Strip is not protected — a remote delta would destroy it mid-interaction`);
  }
});

test('Escape closes any popover, and does not reach the Strip behind it', async () => {
  // F-109. Not doctrine — no rule asks for Escape on a popover — but in this
  // same panel Escape reverts a Block edit and an enum <select> (§7.4 rule 2)
  // and collapses the expanded view, so a controller who has learned "Esc
  // backs out" found it worked on a Block and not on the popover beside it.
  for (const c of POPOVER_CASES) {
    const r = await c.render();
    c.open(r);
    assert.ok(openPopoverIn(r), `${c.label}: precondition — a popover is open`);

    const seen = r.keyDownOnDocument('Escape');
    assert.equal(openPopoverIn(r), undefined, `${c.label}: Escape left the popover open`);
    // The same keypress must not ALSO revert the Block edit or collapse the
    // Strip underneath, which is why the listener is capture-phase.
    assert.equal(seen.propagationStopped, true, `${c.label}: Escape carried on to the Strip behind the popover`);
  }
});

test('a key that is not Escape leaves the popover alone', async () => {
  const r = await POPOVER_CASES[0].render();
  POPOVER_CASES[0].open(r);
  r.keyDownOnDocument('a');
  assert.ok(openPopoverIn(r), 'typing into a popover closed it');
});

test('closing a popover without acting asks for the render its Strip has been waiting for', async () => {
  // F-108. _reconcileRackStrips skips a protected Strip because "it reconciles
  // on a later render once unprotected" — and nothing ever requested that
  // later render, so on a quiet Board a Strip whose popover was closed without
  // acting kept showing what it showed when the popover opened, indefinitely.
  // Acting hid the defect, because the ack's own render caught the Strip up.
  for (const c of POPOVER_CASES) {
    const r = await c.render();
    let renders = 0;
    r.sandbox.renderAllOpenEfspBays = () => { renders += 1; };
    c.open(r);
    await tick();
    assert.equal(renders, 0, `${c.label}: re-rendered while the popover was still open`);

    r.pointerDownOn(r.el); // clicked away without acting
    assert.equal(openPopoverIn(r), undefined, `${c.label}: the outside press did not close it`);
    await tick();
    assert.equal(renders, 1, `${c.label}: nothing asked for the render that reconciles the Strip`);
  }
});

test('re-opening a popover does not trigger the render that would tear out its anchor', async () => {
  // Every _open*Popover closes the previous one first, so the F-108 render has
  // to be deferred and then skipped when something is open again by the time
  // it runs — otherwise opening a popover re-renders the Strip mid-open and
  // destroys the very element the popover is anchored to.
  const r = await POPOVER_CASES[0].render();
  let renders = 0;
  r.sandbox.renderAllOpenEfspBays = () => { renders += 1; };
  POPOVER_CASES[0].open(r);
  POPOVER_CASES[0].open(r);
  await tick();
  assert.equal(renders, 0, 'a re-opened popover asked for a render that would have destroyed its anchor');
  assert.ok(openPopoverIn(r), 'and it is still open');
});

test('every popover survives a press on its own controls, and closes on one outside', async () => {
  // The dismiss listener is on `document` in the CAPTURE phase, so a popover
  // whose listener does not test the event target is torn out between
  // pointerdown and pointerup and its buttons never see a click at all. That
  // was true of four of the six, and it is invisible to every other test in
  // this file because those call click handlers directly.
  for (const c of POPOVER_CASES) {
    const r = await c.render();
    c.open(r);
    await tick(); // the listener is registered in a deferred setTimeout(…, 0)

    const popover = openPopoverIn(r);
    assert.ok(popover, `${c.label}: no popover opened`);
    const inner = descendants(popover)[0];
    assert.ok(inner, `${c.label}: the popover rendered no controls to press`);

    r.pointerDownOn(inner);
    assert.ok(openPopoverIn(r), `${c.label}: pressing a control inside the popover closed it`);

    r.pointerDownOn(r.el);
    assert.equal(openPopoverIn(r), undefined, `${c.label}: a press outside the popover must still dismiss it`);
  }
});

test('a click inside the MARSA popover does not rebuild it empty', async () => {
  // F-110. _openMarsaPopover appended the popover INTO the MARSA… <button>
  // whose click handler opens it, so a click anywhere inside — into the
  // declarer field, onto a candidate <select> — bubbled back to that button
  // and re-ran the opener, replacing every control with a fresh empty one. The
  // declarer is required (§9.2 rule 1), so Declare could never be reached.
  // Only Declare itself survived, because its own handler stopped propagation.
  //
  // The click handler is on the Strip element here rather than the button, but
  // the mechanism is the same one: what matters is that the popover is not a
  // descendant of anything that reopens it.
  const r = await renderStrip({ strip: stripAt(), flightData: FDR, signedOn: ['AP'], otherStrips: [PEER_STRIP] });
  click(menuItem(r.el, 'MARSA…'));
  const popover = openPopoverIn(r);
  const declaring = descendants(popover).find(c => c.tagName === 'input');
  assert.ok(declaring, 'no "who declared it" field — the declaration cannot be made');

  declaring.value = 'SHELL71';
  // Whatever the controller presses inside the popover, the field they already
  // filled in has to still be the same element with the same text in it.
  fire(declaring, 'click', { target: declaring });
  const stillThere = descendants(openPopoverIn(r)).find(c => c.tagName === 'input');
  assert.equal(stillThere, declaring, 'the popover was rebuilt — the field is a different element');
  assert.equal(stillThere.value, 'SHELL71', 'what the controller typed was thrown away');

  click(findByText(r.el, 'Declare'));
  assert.equal(r.sent[0].op.declaringCallsign, 'SHELL71');
});

test('acting from a popover uses the Strip as it is NOW, not as it was when the popover opened', async () => {
  // F-107. The four dispatch helpers below all passed the `strip` object
  // CAPTURED when the popover opened, and sendEfspMutation sends its `rev` as
  // the optimistic-concurrency base. _isProtectedStripEl deliberately stops
  // the Strip being rebuilt while a popover is open, so that captured object
  // is *guaranteed* stale the moment anybody else touches the same Strip:
  // pressing Send returned a bare STALE_REV and took the typed note with it.
  // Exactly the case the popover protection exists for, ending in a refusal.
  //
  // Not MARSA or bind: _dispatchMarsa and _dispatchCorrelation send their own
  // relation's and correlation record's current rev, never the Strip's.
  const cases = [
    { ...POPOVER_CASES[0], act: (r) => click(findByText(r.el, 'Hand off to CTR')) },
    { ...POPOVER_CASES[1], act: (r) => { pickTofiCounterpart(r, 'TAC_C2'); click(findByText(r.el, 'TOFI to TAC_C2')); } },
    { ...POPOVER_CASES[3], act: (r) => click(findByText(r.el, 'Approve entry')) },
    { ...POPOVER_CASES[5], act: (r) => click(descendants(openPopoverIn(r)).find(d => /efsp-highlight-swatch/.test(d.className || ''))) },
  ];
  for (const c of cases) {
    const r = await c.render();
    c.open(r);
    // Somebody else works the same Strip. The element is deliberately left
    // alone — it is protected — so only the store moves.
    r.sandbox.applyEfspDelta({ strips: { updated: [{ ...r.sandbox.getEfspStrip('s1'), rev: 7 }] } });
    c.act(r);
    assert.equal(r.sent.length, 1, `${c.label}: nothing was sent`);
    assert.equal(r.sent[0].strip.rev, 7,
      `${c.label}: sent the rev captured when the popover opened — the controller gets STALE_REV`);
  }
});

// ── ops, not just Blocks ─────────────────────────────────────────────────
//
// The reachability half above holds every writable BLOCK to being reachable.
// It says nothing about OPS, and that is how DropStrip stayed affordance-less:
// server-side it has never been state-gated and OPS has always held the
// permission, but the only way to ask was the `.drop` dot-command. The NLA
// button reads "Send to Clearance" at PROPOSED — "Drop" is every strip type's
// TERMINAL transition and appears nowhere else.

test('a Strip proposed in error can be dropped from the Strip itself, in two presses', async () => {
  const strip = stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS', bayId: 'ops-proposed' });
  const { el, sent } = await renderStrip({ strip, flightData: FDR, signedOn: ['OPS'] });

  const drop = descendants(el).find(c => (c.className || '').includes('efsp-drop-btn'));
  assert.ok(drop, 'no Drop affordance on a PROPOSED Strip — OPS would have to know `.drop` exists');

  // First press arms rather than drops: this is the one Strip action with no
  // Undo outside the terminal NLA's 30s window.
  click(drop);
  assert.deepEqual(sent, [], 'the first press must not drop anything');

  // It arms in place, so the label says what the next press does.
  assert.equal(drop.textContent, 'Drop?', 'the armed label must say what the next press does');
  assert.ok(drop.classList.contains('efsp-drop-btn-armed'));

  click(drop);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].op.kind, 'DropStrip');
  assert.equal(sent[0].actingPositionId, 'OPS');
});

test('Drop is not offered where the server would refuse it, or where the NLA already says Drop', async () => {
  const hasDrop = async (strip, signedOn) =>
    !!descendants((await renderStrip({ strip, flightData: FDR, signedOn })).el).find(c => (c.className || '').includes('efsp-drop-btn'));

  // The terminal state's own NLA is "Drop" — one question, one control.
  assert.equal(await hasDrop(stripAt({ state: 'HANDED_OFF', ownerPositionId: 'AP' }), ['AP']), false);

  // An open coordination proposal: _applyDropStrip refuses these outright, so
  // offering the control would be offering a button that always fails.
  assert.equal(await hasDrop(stripAt({
    state: 'INBOUND', ownerPositionId: 'CTR',
    coordination: { primitive: 'HANDOFF', state: 'INITIATED', peerFacilityId: 'INCIRLIK', peerPositionId: 'AP' },
  }), ['CTR']), false);

  // And a live TOFI — guide §4.6.3 rule 2, the Strip stays posted throughout
  // tactical control.
  assert.equal(await hasDrop(stripAt({
    state: 'INBOUND', ownerPositionId: 'CTR',
    tofiCoordination: { direction: 'ENTRY', state: 'ACTIVE', peerFacilityId: 'TACTICAL', peerPositionId: 'TAC_C2' },
  }), ['CTR']), false);

  // Nobody signed on to the Position means no control at all, not a disabled one —
  // a Strip nobody holds should not grow an affordance.
  assert.equal(await hasDrop(stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' }), []), false);
});

// ── §3.7 on the Strip itself ─────────────────────────────────────────────
//
// Rule 2 wants the superseded value "in the same Block", not one click away:
// the server has kept, persisted and broadcast every entry since Phase 1 and
// resolveBlockValue threw all but the ACTIVE one away before it reached the
// DOM. These assert the chip, which is where the rule points.

function cellWithHistory(entries) {
  return stripAt({
    state: 'PENDING_CLEARANCE', ownerPositionId: 'CD', bayId: 'cd-pending-clearance',
    annotations: { 21: { blockId: '21', entries } },
  });
}
const entry = (value, status) => ({ value, status, at: Date.now(), by: 'c-OPS' });
const historyIn = (el) => descendants(el).filter(c => (c.className || '').includes('efsp-annotation-entry'));

test('a Block written once shows no history at all', async () => {
  // The common case by far. It must not sprout an empty container on every
  // unamended Block of every Strip.
  const { el } = await renderStrip({ strip: cellWithHistory([entry('6000', 'ACTIVE')]), flightData: FDR, signedOn: ['CD'] });
  assert.deepEqual(historyIn(el), []);
  assert.equal(descendants(el).filter(c => (c.className || '').includes('efsp-annotation-history')).length, 0);
});

test('an amended Block shows the prior value struck through, on the Strip', async () => {
  const { el } = await renderStrip({
    strip: cellWithHistory([entry('4000', 'SUPERSEDED'), entry('6000', 'ACTIVE')]),
    flightData: FDR, signedOn: ['CD'],
  });
  const prior = historyIn(el);
  assert.equal(prior.length, 1);
  assert.equal(prior[0].textContent, '4000');
  assert.ok(prior[0].className.includes('efsp-annotation-entry-superseded'));
  // And the current value is still the cell's own.
  assert.equal(blockCell(el, '21').textContent, '6000');
});

test('a struck entry renders as struck, not as superseded', async () => {
  const { el } = await renderStrip({
    strip: cellWithHistory([entry('4000', 'STRUCK'), entry('6000', 'ACTIVE')]),
    flightData: FDR, signedOn: ['CD'],
  });
  assert.ok(historyIn(el)[0].className.includes('efsp-annotation-entry-struck'));
});

test('a much-amended Block shows its latest prior and counts the rest', async () => {
  // §3.7 rule 2's own escape hatch — "where space does not permit, the Block
  // MUST render an overflow indicator and expose full history on tap",
  // modelled on ATOP's `*`. History is append-only for the life of the Strip,
  // so without this a long sortie grows a chip without limit.
  const strip = cellWithHistory([
    entry('2000', 'SUPERSEDED'), entry('3000', 'SUPERSEDED'),
    entry('4000', 'SUPERSEDED'), entry('5000', 'SUPERSEDED'), entry('6000', 'ACTIVE'),
  ]);
  const { el } = await renderStrip({ strip, flightData: FDR, signedOn: ['CD'] });

  // One prior, beside the label, so the value in force keeps the field to
  // itself — two struck priors used to push a much-amended ALT out of view.
  const shown = historyIn(el).map(c => c.textContent);
  assert.deepEqual(shown, ['5000'], 'the value just replaced, and only that');
  assert.equal(blockCell(el, '21').textContent, '6000');

  const overflow = descendants(el).find(c => (c.className || '').includes('efsp-annotation-overflow'));
  assert.ok(overflow, 'no overflow indicator');
  assert.equal(overflow.textContent, '+3');
  assert.match(overflow.title, /3 earlier entries/);
});

test('the expanded view shows the whole chain, which is what makes capping the chip legal', async () => {
  const strip = cellWithHistory([
    entry('2000', 'SUPERSEDED'), entry('3000', 'SUPERSEDED'),
    entry('4000', 'SUPERSEDED'), entry('5000', 'SUPERSEDED'), entry('6000', 'ACTIVE'),
  ]);
  const r = await renderStrip({ strip, flightData: FDR, signedOn: ['CD'] });
  r.sandbox.renderAllOpenEfspBays = () => {};
  click(descendants(r.el).find(c => (c.className || '').includes('efsp-expand-btn')));

  const expanded = r.sandbox._buildStripEl(strip);
  const row = descendants(expanded).find(c => c.dataset && c.dataset.expandedBlock === '21');
  assert.ok(row);
  assert.deepEqual(descendants(row).filter(c => (c.className || '').includes('efsp-annotation-entry')).map(c => c.textContent),
    ['2000', '3000', '4000', '5000'], 'unbounded here');
});

test('confirm-vacated is reachable on DEPARTURE 21, and strikes rather than clears', async () => {
  // §3.7 rule 3's explicit action. The button has existed since Phase 2 and no
  // test has ever exercised it — stripAt() always set `annotations: {}`, and
  // Block 21 had no chip to render it on.
  const strip = cellWithHistory([entry('6000', 'ACTIVE')]);
  const { el, sent } = await renderStrip({ strip, flightData: FDR, signedOn: ['CD'] });
  const strike = descendants(el).find(c => (c.className || '').includes('efsp-confirm-vacated-btn'));
  assert.ok(strike, 'no confirm-vacated button on an ACTIVE altitude');
  click(strike);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].op.blockId, '21');
  assert.equal(sent[0].op.confirmVacated, true);
  assert.equal(sent[0].op.value, undefined, 'it marks the entry struck, it never amends');
});

// ── interactive state survives a remote re-render ────────────────────────

// The popover half of this section moved up to POPOVER_CASES, which
// enumerates all six rather than the three this used to name.

test('an open Block edit protects its Strip too — but only while it has focus', async () => {
  const { el, sandbox } = await renderStrip({ strip: stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' }), flightData: FDR, signedOn: ['OPS'] });
  assert.equal(sandbox._isProtectedStripEl(el), false, 'nothing open yet');
  click(blockCell(el, '9'));
  assert.equal(sandbox._isProtectedStripEl(el), true, 'somebody is typing into this Strip');

  // F-204. Unconditional protection froze the Strip for good the moment they
  // clicked away: nobody else's changes to it ever appeared again, and a
  // hand-off left it drawn in a Bay it no longer belonged to, offering an NLA
  // that came back STALE_REV. An abandoned edit must not block the rebuild.
  focusStub(null);
  assert.equal(sandbox._isProtectedStripEl(el), false, 'an abandoned edit still freezes its Strip');
});

// ── the one open Block edit (F-204) ──────────────────────────────────────

/** Fires one listener type on a stub element, with whatever event fields the handler reads. */
function fire(el, type, ev) {
  assert.ok(el, 'no element to fire on');
  for (const fn of el._listeners[type] || []) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
}

/** Every open free-text input on a rendered Strip. */
function openInputs(el) {
  // The route (9) edits in a <textarea> (U-STRIP-FACE); every other free-text Block in an <input>.
  return descendants(el).filter(c => (c.className || '').split(/\s+/).includes('efsp-block-input') && (c.tagName === 'input' || c.tagName === 'textarea'));
}

test('starting a second Block edit closes the first — one open input on the Board, not several', async () => {
  // _buildBlockCell's comment claimed this for a long time and nothing
  // implemented it: clicking ALT and then DEP left TWO open inputs on one
  // Strip, each of which froze it (F-204's second half).
  const { el } = await renderStrip({ strip: stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' }), flightData: FDR, signedOn: ['OPS'] });
  click(blockCell(el, '9'));
  click(blockCell(el, '8'));
  assert.equal(openInputs(el).length, 1, 'two Blocks are open for editing at once');
});

test('an abandoned Block edit survives a rebuild with what was typed still in it', async () => {
  const strip = stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' });
  const { el, sandbox } = await renderStrip({ strip, flightData: FDR, signedOn: ['OPS'] });
  click(blockCell(el, '9'));
  const input = openInputs(el)[0];
  input.value = 'DCT ALPHA DCT';
  fire(input, 'input');
  focusStub(null); // clicked away — blur neither commits nor reverts (§3.7 rule 5)

  // What the reconciler does to an unprotected Strip on the next board delta.
  const rebuilt = sandbox._buildStripEl(strip);
  const restored = openInputs(rebuilt);
  assert.equal(restored.length, 1, 'the rebuild lost the abandoned edit, or opened it twice');
  assert.equal(restored[0].value, 'DCT ALPHA DCT');
});

test('an abandoned edit is restored into exactly one cell, not into both the chip and the expanded row', async () => {
  // A Block with more history than its chip can show appears in BOTH surfaces
  // (see _expandedBlockIdsFor), which is the one way a single edit could come
  // back twice.
  const entries = ['1000', '2000', '3000'].map(v => ({ value: v, status: 'SUPERSEDED', at: 1, by: null }));
  entries.push({ value: '4000', status: 'ACTIVE', at: 2, by: null });
  const strip = stripAt({ ownerPositionId: 'OPS', annotations: { 21: { blockId: '21', entries } } });
  const { el, sandbox } = await renderStrip({ strip, flightData: FDR, signedOn: ['OPS'] });
  sandbox.renderAllOpenEfspBays = () => {};
  click(descendants(el).find(c => (c.className || '').includes('efsp-expand-btn')));
  const expanded = sandbox._buildStripEl(strip);
  click(blockCell(expanded, '21'));
  focusStub(null);

  assert.equal(openInputs(sandbox._buildStripEl(strip)).length, 1);
});

// ── Space and Enter belong to the control, not to the Strip (F-201/203/205) ─

/** The Strip element's own keydown handler, as the browser would reach it. */
function stripKeydown(el, key, target) {
  let defaultPrevented = false;
  for (const fn of el._listeners.keydown || []) {
    fn({ key, target, currentTarget: el, preventDefault() { defaultPrevented = true; }, stopPropagation() {} });
  }
  return defaultPrevented;
}

test('Space and Enter inside a Block input never reach the Strip\'s selection toggle', async () => {
  // One mechanism behind four findings: a Space typed into a Block was
  // preventDefault()ed and toggled selection instead of being typed (F-201),
  // and Enter committed the Block AND moved the selection that the Rack-header
  // move acts on (F-203). The enum <select> lost its picker to the same
  // handler (F-205).
  const { el, sandbox } = await renderStrip({ strip: stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' }), flightData: FDR, signedOn: ['OPS'] });
  sandbox.renderAllOpenEfspBays = () => {};
  click(blockCell(el, '9'));
  const input = openInputs(el)[0];

  for (const key of [' ', 'Enter']) {
    assert.equal(stripKeydown(el, key, input), false, `${key} was swallowed by the Strip`);
    assert.equal(sandbox.getSelectedEfspStripId(), null, `${key} toggled the Strip's selection`);
  }

  // The class, not the instance: anything focusable inside the Strip owns
  // these keys — a <select>, a <button>, and any popover field.
  for (const target of [{ tagName: 'SELECT' }, { tagName: 'BUTTON' }, { tagName: 'INPUT' }, { tagName: 'TEXTAREA' }]) {
    assert.equal(stripKeydown(el, ' ', target), false, `${target.tagName} did not keep its own Space`);
  }

  // And the Strip itself still claims them — this is the keyboard half of the
  // non-drag move path (§7.8.1, WCAG 2.2 SC 2.5.7) and must not be lost.
  assert.equal(stripKeydown(el, ' ', el), true);
  assert.equal(sandbox.getSelectedEfspStripId(), 's1');
});

test('Escape collapses the expanded view, which is otherwise only closable from above it', async () => {
  // F-208: 22 rows in a ~200px Bay, and the ▲ that closes them sits in the
  // actions row ABOVE them all.
  const strip = stripAt({ ownerPositionId: 'OPS' });
  const { el, sandbox } = await renderStrip({ strip, flightData: FDR, signedOn: ['OPS'] });
  sandbox.renderAllOpenEfspBays = () => {};
  click(descendants(el).find(c => (c.className || '').includes('efsp-expand-btn')));
  const expanded = sandbox._buildStripEl(strip);
  assert.ok(descendants(expanded).some(c => (c.className || '').includes('efsp-strip-expanded')), 'not expanded');

  // A second way out at the END of the rows, for a pointer.
  const bottom = descendants(expanded).find(c => (c.className || '').includes('efsp-expanded-collapse'));
  assert.ok(bottom, 'nothing collapses the view from the bottom of it');

  stripKeydown(expanded, 'Escape', expanded);
  assert.ok(!descendants(sandbox._buildStripEl(strip)).some(c => (c.className || '').includes('efsp-strip-expanded')),
    'Escape did not collapse the expanded view');
});

// ── the enum picker (F-205, F-206) ───────────────────────────────────────

/** Opens an enum Block's picker and returns the <select>. */
function openEnum(el, blockId) {
  click(blockCell(el, blockId));
  const select = descendants(el).find(c => (c.className || '').includes('efsp-block-enum-select'));
  assert.ok(select, `Block ${blockId} did not open a picker`);
  return select;
}

test('arrowing through an enum picker chooses nothing — Enter does', async () => {
  // Chromium fires 'change' for every arrow press on a closed <select>, so
  // committing on 'change' amended a clearance the instant a controller
  // pressed ↓ to see the options, and took the picker away with it (F-205).
  const { el, sent } = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR_DEGR, signedOn: ['CTR'] });
  const select = openEnum(el, '5A');

  fire(select, 'keydown', { key: 'ArrowDown' });
  select.value = 'CST';
  fire(select, 'change');
  assert.equal(sent.length, 0, 'an arrow key amended the Block');

  fire(select, 'keydown', { key: 'Enter' });
  assert.equal(sent.length, 1, 'Enter did not choose');
  assert.equal(sent[0].op.blockId, '5A');
  assert.equal(sent[0].op.value, 'CST');
});

test('a pointer pick still commits on change — that gesture IS the choice', async () => {
  const { el, sent } = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR_DEGR, signedOn: ['CTR'] });
  const select = openEnum(el, '5A');
  select.value = 'FAIL';
  fire(select, 'change');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].op.value, 'FAIL');
});

test('"—" is offered only where the server accepts a clear, and clears with ""', async () => {
  // F-206: "—" was offered on all six enum Blocks and did nothing on any of
  // them — the change handler returned early on an empty value. Only RSVC and
  // SREG accept a clear; flight-data-store.js's setTofi() normalizes the '' a <select>
  // sends to null, so "cleared" has one spelling server-side.
  // strip-template.js's ENUM_CLEARABLE_BLOCKS carries the per-Block answer.
  const signedOn = ['CTR'];
  const strip = stripAt({ ownerPositionId: 'CTR' });
  const blankOption = (select) => select.children.find(o => o.value === '');

  const set = await renderStrip({ strip, flightData: { ...FDR, tofi: { ifrActive: true, separationRegime: 'MARSA' } }, signedOn });
  const sreg = openEnum(set.el, 'SREG');
  assert.ok(blankOption(sreg), 'SREG can be cleared, so "—" must be there to clear it with');
  sreg.value = '';
  fire(sreg, 'change');
  assert.equal(set.sent.length, 1, 'choosing "—" on a clearable Block sent nothing');
  assert.equal(set.sent[0].op.blockId, 'SREG');
  assert.equal(set.sent[0].op.value, '', 'a clear is the "" the <select> holds, normalized server-side');

  // 5A's cleared value is 'NONE', already one of its own options, so there is
  // nothing for "—" to do once the Block is set.
  const fixed = await renderStrip({ strip, flightData: FDR_DEGR, signedOn });
  const degr = openEnum(fixed.el, '5A');
  assert.equal(blankOption(degr), undefined, '"—" is offered on a Block it can never clear');
  degr.value = '';
  fire(degr, 'change');
  assert.equal(fixed.sent.length, 0, 'a clear the server refuses was sent anyway');

  // T13 (LT-AIRSPACE-FIX): airspace ownership, once set, can be cleared back to undecided.
  const owned = await renderStrip({ strip, flightData: { ...FDR, airspace: { owner: 'USING_AGENCY', changedAt: null, changedBy: null, transitions: [] } }, signedOn });
  const arspc = openEnum(owned.el, '24A');
  assert.ok(blankOption(arspc), 'a set ARSPC must offer "—" to clear it (T13)');
  arspc.value = '';
  fire(arspc, 'change');
  assert.equal(owned.sent.length, 1, 'clearing ARSPC sent nothing');
  assert.equal(owned.sent[0].op.blockId, '24A');
  assert.equal(owned.sent[0].op.value, '');

  // But an UNSET Block keeps it: the picker has to be able to show "no value",
  // and without a blank the first real pick would not move selectedIndex and
  // so would fire no 'change' at all.
  const unset = await renderStrip({ strip, flightData: FDR, signedOn });
  assert.ok(blankOption(openEnum(unset.el, '24A')),
    'an unset Block with no "—" reads as its first option, and cannot be set to it');
});

// ── F-101: the double-tap that advances the NEXT Strip ───────────────────

test('a second advancing press inside the double-tap window is discarded, whichever Strip it lands on', async () => {
  // F-101, and the class lanes 3 and 4 widened it to. The first press
  // transfers the Strip away, the Rack reflows, and the NEIGHBOUR's button is
  // now exactly where the pointer is — so the second tap is an ordinary FIRST
  // click on a different Strip, which crc-sync's per-stripId guard is
  // structurally incapable of seeing. Lane 4's worst case: a double-tap on
  // "Hand Off to AP" pressed "Line Up and Wait" for the jet that slid up.
  //
  // Hence board-wide. Both Strips are rendered from ONE sandbox so they share
  // the module state a real page shares.
  const tapped = stripAt({ stripId: 's1', state: 'DEPARTED', ownerPositionId: 'LC', nla: { toState: 'HANDED_OFF', transferTo: 'AP' } });
  const neighbour = stripAt({ stripId: 's2', flightDataId: 'f2', state: 'RUNWAY_QUEUE', ownerPositionId: 'LC' });
  const r = await renderStrip({ strip: tapped, flightData: FDR, signedOn: ['LC'], otherStrips: [neighbour] });

  click(findByText(r.el, 'Hand Off to AP'));
  assert.deepEqual(r.sent.map(s => s.op.kind), ['InvokeNla']);

  const slidUp = r.sandbox._buildStripEl(neighbour);
  const luaw = findByText(slidUp, 'Line Up and Wait');
  for (const fn of luaw._listeners.click || []) fn({ stopPropagation() {}, preventDefault() {} });
  assert.deepEqual(r.sent.length, 1, 'a runway clearance nobody gave');
});

test('the double-tap window covers the Drop and the coordination/TOFI answers too', async () => {
  // "Any control whose success removes its Strip from the Bay you are looking
  // at" — lane 3's general rule. A Drop, an Accept and a TOFI Accept all do.
  const replica = stripAt({
    stripId: 's1', bayId: 'ap-coordination', ownerPositionId: 'AP', stripType: 'ARRIVAL', state: 'INBOUND',
    coordination: { primitive: 'HANDOFF', state: 'INITIATED', mintedForCoordination: true, peerFacilityId: 'CENTER', peerPositionId: 'CTR' },
  });
  const second = stripAt({ stripId: 's2', flightDataId: 'f2', bayId: 'ap-coordination', ownerPositionId: 'AP', stripType: 'ARRIVAL', state: 'INBOUND',
    coordination: { primitive: 'HANDOFF', state: 'INITIATED', mintedForCoordination: true, peerFacilityId: 'CENTER', peerPositionId: 'CTR' } });
  const r = await renderStrip({ strip: replica, flightData: FDR, signedOn: ['AP'], otherStrips: [second] });

  click(findByText(r.el, 'Accept Hand Off'));
  assert.equal(r.sent.length, 1);
  const other = r.sandbox._buildStripEl(second);
  const accept = findByText(other, 'Accept Hand Off');
  for (const fn of accept._listeners.click || []) fn({ stopPropagation() {}, preventDefault() {} });
  assert.equal(r.sent.length, 1, 'the second replica was accepted by a tap nobody meant');
});

test('the NLA button goes dead on the press, without waiting for the ack', async () => {
  // §7.9's "local input -> visual feedback < 50ms, never waiting on the
  // server" — the other half of what efsp-nla.js's double-tap exports were
  // written for, and never wired up either.
  const { el, sent } = await renderStrip({ strip: stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' }), flightData: FDR, signedOn: ['OPS'] });
  const btn = findByText(el, 'Send to Clearance');
  click(btn);
  assert.equal(sent.length, 1);
  assert.equal(btn.disabled, true);
});

// ── F-103 / F-207: a refusal, attributed ─────────────────────────────────

test('a refusal marks the Strip it was about, and only that Strip', async () => {
  // F-103: "BBB22's Strip className was plain efsp-strip." Two Strips on
  // screen and nothing said which one the banner was about.
  const refusal = { stripId: 's1', blockId: null, reason: 'NO_RECEIVING_POSITION', detail: null, value: null, message: 'RFB103 — Nobody is holding the Position this would go to', at: 1 };
  const marked = await renderStrip({ strip: stripAt({ stripId: 's1' }), flightData: FDR, signedOn: ['AP'], refusal });
  assert.equal(marked.el.classList.contains('efsp-strip-refused'), true);
  assert.equal(marked.el.dataset.refusedReason, 'NO_RECEIVING_POSITION');
  assert.equal(marked.el.title, refusal.message);

  const bystander = await renderStrip({ strip: stripAt({ stripId: 's2' }), flightData: FDR, signedOn: ['AP'], refusal });
  assert.equal(bystander.el.classList.contains('efsp-strip-refused'), false);
});

test('a refusal that named no Strip marks NOTHING — not whatever is selected', async () => {
  // The null-stripId case: a refused CreateStrip (there is no Strip yet), an
  // airspace op. getCurrentEfspRefusal's contract is explicit that this means
  // mark nothing, and marking the selection would be a false accusation.
  const refusal = { stripId: null, blockId: null, reason: 'VALIDATION_ERROR', detail: 'callsign already in use', value: null, message: 'callsign already in use', at: 1 };
  const { el } = await renderStrip({ strip: stripAt({ stripId: 's1' }), flightData: FDR, signedOn: ['AP'], refusal });
  assert.equal(el.classList.contains('efsp-strip-refused'), false);
});

test('a refused Block edit marks its cell and gives the typed text back', async () => {
  // F-207: the input closes on Enter, BEFORE the server replies, so the Block
  // reverts and the typed text exists nowhere on screen. "To correct a long
  // route, the controller retypes all of it from memory."
  const refusal = { stripId: 's1', blockId: '9', reason: 'VALIDATION_ERROR', detail: 'no such fix', value: 'LTAG DCT ELVAN DCT LTAF', message: 'VIPER1 RTE “LTAG DCT ELVAN DCT LTAF” — no such fix', at: 7 };
  const { el } = await renderStrip({ strip: stripAt({ stripId: 's1', ownerPositionId: 'OPS' }), flightData: FDR, signedOn: ['OPS'], refusal });

  const reopened = descendants(el).find(c => (c.className || '').includes('efsp-block-input'));
  assert.ok(reopened, 'the editor was not re-opened, so the text is gone');
  assert.equal(reopened.value, 'LTAG DCT ELVAN DCT LTAF', 're-opened empty is no better than not at all');

  // And exactly one editor: an open edit is restored into one cell only
  // (_shouldRestoreBlockEdit), the F-204 rule this reuses.
  assert.equal(descendants(el).filter(c => (c.className || '').includes('efsp-block-input')).length, 1);
});

test('a refused confirmVacated marks the cell and seeds nothing', async () => {
  // {blockId: '7', value: null} is a legitimate combination — which cell was
  // refused and whether there is text to put back are separate questions.
  const refusal = { stripId: 's1', blockId: '7', reason: 'STALE_REV', detail: null, value: null, message: 'VIPER1 — Somebody else changed this Strip', at: 3 };
  const { el } = await renderStrip({ strip: stripAt({ stripId: 's1', ownerPositionId: 'OPS' }), flightData: FDR, signedOn: ['OPS'], refusal });
  const cell = blockCell(el, '7');
  assert.equal(cell.classList.contains('efsp-block-refused'), true);
  assert.equal(descendants(el).some(c => (c.className || '').includes('efsp-block-input')), false, 'nothing to put back, so nothing opened');
});

test('the refused text is seeded once, not on every rebuild', async () => {
  // The banner stands for 30s and the Strip rebuilds repeatedly underneath it
  // — re-seeding would overwrite the correction being typed.
  const refusal = { stripId: 's1', blockId: '9', reason: 'VALIDATION_ERROR', detail: null, value: 'FIRST', message: 'x', at: 11 };
  const strip = stripAt({ stripId: 's1', ownerPositionId: 'OPS' });
  const r = await renderStrip({ strip, flightData: FDR, signedOn: ['OPS'], refusal });
  const input = descendants(r.el).find(c => (c.className || '').includes('efsp-block-input'));
  input.value = 'CORRECTED';
  for (const fn of input._listeners.input || []) fn({});

  const again = r.sandbox._buildStripEl(strip);
  const restored = descendants(again).find(c => (c.className || '').includes('efsp-block-input'));
  assert.equal(restored.value, 'CORRECTED', 'the rebuild threw the correction away and put the refused text back');
});

// ── F-302 / F-304: the coordination a controller cannot see ──────────────

test("the sender's Strip says a coordination is pending, and then what became of it", async () => {
  // F-302. TOFI has had "TOFI ENTRY: PROPOSED" since WP4A; the five
  // primitives had nothing on either side. "A refusal nobody sees is rule 2
  // exactly. A pending handoff nobody sees is how one gets forgotten."
  const sender = (state) => stripAt({
    ownerPositionId: 'CTR', stripType: 'ARRIVAL', state: 'INBOUND', bayId: 'ctr-arrivals',
    coordination: { primitive: 'HANDOFF', state, peerFacilityId: 'INCIRLIK', peerPositionId: 'AP' },
  });
  const badgeOf = (el) => descendants(el).find(c => (c.className || '').includes('efsp-coordination-state-badge'));
  // Layout C: a tab row — what and who on one line, the state under it.
  const stateOf = (el) => descendants(el).find(c => (c.className || '').includes('efsp-x-meta')).textContent;

  const pending = await renderStrip({ strip: sender('INITIATED'), flightData: FDR, signedOn: ['CTR'] });
  assert.equal(badgeOf(pending.el).textContent, 'HAND OFF → AP');
  assert.equal(stateOf(pending.el), 'INITIATED');
  const accepted = await renderStrip({ strip: sender('ACTIVE'), flightData: FDR, signedOn: ['CTR'] });
  assert.equal(stateOf(accepted.el), 'ACTIVE');
  // The rejection is the case that breaks rule 2: the server refused on the
  // controller's behalf and the only sign was the Coordinate button coming back.
  const rejected = await renderStrip({ strip: sender('REJECTED'), flightData: FDR, signedOn: ['CTR'] });
  assert.equal(stateOf(rejected.el), 'REJECTED by AP');
  // className, not classList: the badge sets its classes as one string.
  assert.match(badgeOf(rejected.el).className, /efsp-coordination-state-rejected/);
});

test('an operational request is reported in its own words, not accept/reject', async () => {
  // The buttons say Approve/Unable (§4.6, coordination.js's acceptPhrase); a
  // chip saying REJECTED beside a button saying Unable would be two names for
  // one outcome.
  const strip = stripAt({
    ownerPositionId: 'CTR', stripType: 'ARRIVAL', state: 'INBOUND',
    coordination: { primitive: 'OPERATIONAL_REQUEST', state: 'REJECTED', peerFacilityId: 'INCIRLIK', peerPositionId: 'AP' },
  });
  const { el } = await renderStrip({ strip, flightData: FDR, signedOn: ['CTR'] });
  const badge = descendants(el).find(c => (c.className || '').includes('efsp-coordination-state-badge'));
  assert.equal(badge.textContent, 'OPERATIONAL REQUEST → AP');
  assert.equal(descendants(el).find(c => (c.className || '').includes('efsp-x-meta')).textContent, 'UNABLE by AP');
});

test("the proposer's note, and who proposed, reach the receiver", async () => {
  // F-304: the note is sent, stored on the replica, and read by nothing —
  // bay-view.js had no reference to coordination.note anywhere except the two
  // popovers that WRITE one. On a degraded track the popover calls it
  // required and the server refuses without it.
  const note = 'climbing FL200 on request, verbal done';
  const replica = stripAt({
    stripType: 'ARRIVAL', state: 'INBOUND', ownerPositionId: 'AP', bayId: 'ap-coordination',
    coordination: { primitive: 'HANDOFF', state: 'INITIATED', mintedForCoordination: true, note, peerFacilityId: 'CENTER', peerPositionId: 'CTR' },
  });
  const { el } = await renderStrip({ strip: replica, flightData: FDR, signedOn: ['AP'] });
  const noteEl = descendants(el).find(c => (c.className || '').includes('efsp-coordination-note'));
  assert.ok(noteEl, 'the note is nowhere on the Strip it was written for');
  assert.match(noteEl.textContent, /CTR: “climbing FL200 on request, verbal done”/);
  // "Accept Hand Off does not say from CTR" — only POINT_OUT's DATA: chip has
  // ever named the peer.
  const badge = descendants(el).find(c => (c.className || '').includes('efsp-coordination-state-badge'));
  assert.equal(badge.textContent, 'HAND OFF ← CTR');
  assert.match(badge.title, /CTR proposed this/);
});

test("a TOFI note reaches the MRU controller, attributed", async () => {
  const note = 'MOA 3 hot, block FL180-FL220';
  const mission = stripAt({
    stripType: 'MISSION', state: 'TASKED', ownerPositionId: 'TAC_C2', bayId: 'tac-c2-coordination',
    tofiCoordination: { direction: 'ENTRY', state: 'INITIATED', note, peerFacilityId: 'CENTER', peerPositionId: 'CTR' },
  });
  const { el } = await renderStrip({ strip: mission, flightData: FDR, signedOn: ['TAC_C2'] });
  const noteEl = descendants(el).find(c => (c.className || '').includes('efsp-coordination-note'));
  assert.ok(noteEl, 'the TOFI note is rendered nowhere on the MRU side');
  assert.match(noteEl.textContent, /CTR: “MOA 3 hot, block FL180-FL220”/);
});

// ── §9.2 rule 2: the void, said out loud ─────────────────────────────────

test('a voided MARSA carries the alert as a sentence on every participant Strip', async () => {
  // docs/efsp-wp6-plan.md §13's acceptance line. Measured: after the interlock
  // fired on an INIT ALT edit, no message anywhere said a void had happened —
  // the explanation lived only in the badge's hover `title`, and the
  // controller who caused it is looking at the Block they just typed into.
  const marsa = [{
    marsaId: 'm1', rev: 2, state: 'VOIDED', participants: ['f1', 'f2'],
    declaringCallsign: 'TEXACO1', rendezvousAt: null, endedAt: 5,
    voidedBy: 'CONTROLLER_ALTITUDE_CHANGE', voidedDetail: null,
  }];
  const { el } = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR, signedOn: ['CTR'], marsa });
  assert.equal(el.classList.contains('efsp-strip-marsa-voided'), true);
  const why = descendants(el).find(c => (c.className || '').includes('efsp-marsa-void-reason'));
  assert.ok(why, 'the void is an ALERT, not a tooltip');
  assert.match(why.textContent, /MARSA VOIDED — an altitude was assigned before rendezvous\. ATC is separating these aircraft again\./);
});

// crc-sync's docs/adr/0118 (T14, H134 LT-RQ15 a): the void notice stands until a controller holding one of the Strips acknowledges it.
test('a voided MARSA offers Acknowledge to the controller holding the Strip, and an acknowledged one shows nothing', async () => {
  const voided = {
    marsaId: 'm1', rev: 2, state: 'VOIDED', participants: ['f1', 'f2'],
    declaringCallsign: 'TEXACO1', rendezvousAt: null, endedAt: 5,
    voidedBy: 'CONTROLLER_COURSE_CHANGE', voidedDetail: null, voidAcknowledgedAt: null,
  };
  const held = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR, signedOn: ['CTR'], marsa: [voided] });
  const ack = findByText(held.el, 'Acknowledge');
  assert.ok(ack, 'the answer is on the Strip');
  assert.equal(ack.disabled, false);
  click(ack);
  assert.equal(held.sent[0].op.kind, 'AcknowledgeVoid');
  assert.equal(held.sent[0].marsaId, 'm1');
  assert.equal(held.sent[0].actingPositionId, 'CTR');

  const notHeld = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR, signedOn: ['AP'], marsa: [voided] });
  assert.equal(findByText(notHeld.el, 'Acknowledge').disabled, true, 'only the controller holding it');

  const done = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR' }), flightData: FDR, signedOn: ['CTR'], marsa: [{ ...voided, rev: 3, voidAcknowledgedAt: 9, voidAcknowledgedBy: 'CTR' }] });
  assert.equal(findByText(done.el, 'MARSA ✕'), undefined, 'acknowledged: gone from the Strip');
  assert.equal(findByText(done.el, 'Acknowledge'), undefined);
  assert.equal(done.el.classList.contains('efsp-strip-marsa-voided'), false);
});

// ── Arrivals on the Strip (docs/adr/0057) ────────────────────────────────

test('a Strip that just arrived flashes on its first build only, and keeps its amber edge and "from" line', async () => {
  const strip = stripAt({ ownerPositionId: 'LC', state: 'RUNWAY_QUEUE', bayId: 'lc-runway-queue', updatedBy: 'c-gnd' });
  const r = await renderStrip({ strip, flightData: FDR, signedOn: ['LC'] });
  r.sandbox.noteEfspArrivals(new Map([['s1', { bayId: 'gc-taxi-out', ownerPositionId: 'GC' }]]), [strip],
    { signedOnPositions: ['LC'], myControllerIds: ['c-twr'], visibleBayId: 'lc-runway-queue', now: Date.now(), callsignOf: () => 'VIPER1' });

  const first = r.sandbox._buildStripEl(strip);
  assert.ok(first.classList.contains('efsp-strip-arrived'));
  assert.ok(first.classList.contains('efsp-strip-arrived-flash'), 'the arrival flashes when first seen');
  assert.ok(descendants(first).some(c => c.textContent === 'from GC'), 'and says who it came from');

  // Rebuilt while the flash still plays (l5-arrivals: a correlation warning lands ~0.5 s later): it carries on from
  // where it was, a negative delay, not cut short and not restarted.
  const during = r.sandbox._buildStripEl(strip);
  assert.ok(during.classList.contains('efsp-strip-arrived-flash'), 'a rebuild inside the flash cut it short');

  // Something else changes and the Strip is rebuilt after the flash: no replay.
  const realNow = Date.now;
  let second;
  try {
    const later = realNow() + r.sandbox.ARRIVAL_FLASH_MS + 1;
    Date.now = () => later;
    second = r.sandbox._buildStripEl(strip);
  } finally { Date.now = realNow; }
  assert.ok(second.classList.contains('efsp-strip-arrived'), 'still marked new');
  assert.equal(second.classList.contains('efsp-strip-arrived-flash'), false, 'the flash played again on an unrelated rebuild');

  // The controller touches it: noticed once the press ends, not while it is held (MARSHAL-FIX, below).
  fire(second, 'pointerdown', { target: second, currentTarget: second, button: 0, pointerType: 'mouse' });
  for (const fn of [...(r.docListeners.pointerup || [])]) fn({ target: second, stopPropagation() {}, preventDefault() {} });
  assert.equal(second.classList.contains('efsp-strip-arrived'), false);
  assert.equal(r.sandbox.efspArrivalFor('s1'), null);
});

test('pressing a button on a just-arrived Strip moves nothing until the press ends, so the press is a click (MARSHAL-FIX)', async () => {
  // Measured in control-release.spec.js (CTR to CV_MARSHAL): clearing the arrival at pointerdown took the "from" line
  // out of the tab, the step buttons moved up, and the pointerup landed on "Control to CV_MARSHAL" instead of the
  // "Comms to CV_MARSHAL" it went down on: no click, nothing sent. Clearing it also changed the render signature, so a
  // render during the press rebuilt the Strip under the button.
  const strip = stripAt({ ownerPositionId: 'LC', state: 'RUNWAY_QUEUE', bayId: 'lc-runway-queue', updatedBy: 'c-gnd' });
  const r = await renderStrip({ strip, flightData: FDR, signedOn: ['LC'] });
  r.sandbox.noteEfspArrivals(new Map([['s1', { bayId: 'gc-taxi-out', ownerPositionId: 'GC' }]]), [strip],
    { signedOnPositions: ['LC'], myControllerIds: ['c-twr'], visibleBayId: 'lc-runway-queue', now: Date.now(), callsignOf: () => 'VIPER1' });
  const el = r.sandbox._buildStripEl(strip);
  el.dataset.sig = r.sandbox._stripRenderSignature(strip);
  const button = descendants(el).find(c => c.tagName === 'button');
  assert.ok(button, 'the Strip has a button to press');
  const listenersBefore = [(r.docListeners.pointerup || []).length, (r.docListeners.pointercancel || []).length];

  fire(el, 'pointerdown', { target: button, currentTarget: el, button: 0, pointerType: 'mouse' });
  assert.ok(descendants(el).some(c => c.textContent === 'from GC'), 'the "from" line left the tab while the button was held');
  assert.ok(el.classList.contains('efsp-strip-arrived'));
  assert.equal(r.sandbox._stripElNeedsRebuild(el, strip, null, null), false, 'a render during the press would rebuild the Strip under the button');

  for (const fn of [...(r.docListeners.pointerup || [])]) fn({ target: button, stopPropagation() {}, preventDefault() {} });
  assert.equal(r.sandbox.efspArrivalFor('s1'), null, 'the press, once over, is the controller noticing the Strip');
  assert.equal(descendants(el).some(c => c.textContent === 'from GC'), false);
  assert.deepEqual([(r.docListeners.pointerup || []).length, (r.docListeners.pointercancel || []).length], listenersBefore,
    'the release listener outlived its press');
});

test('an arrival is part of the render signature, so it appears (and clears) without the Strip\'s rev moving', async () => {
  const strip = stripAt({ ownerPositionId: 'LC', bayId: 'lc-runway-queue', updatedBy: 'c-gnd' });
  const { sandbox, el } = await renderStrip({ strip, flightData: FDR, signedOn: ['LC'] });
  assert.equal(sandbox._stripElNeedsRebuild(el, strip, null, null), false);
  sandbox.noteEfspArrivals(new Map([['s1', { bayId: 'gc-taxi-out', ownerPositionId: 'GC' }]]), [strip],
    { signedOnPositions: ['LC'], myControllerIds: [], visibleBayId: 'lc-runway-queue', now: Date.now() });
  assert.equal(sandbox._stripElNeedsRebuild(el, strip, null, null), true);
});

// ── §9.4 MTR fields on the Strip (crc-sync's docs/adr/0062) ──────────────────
//
// Fixtures built here rather than in the shared flight-data record above: the MTR group is
// drawn only when the flight has MTR data, so most tests must keep seeing a
// flight without it.

const MTR_IDS = ['9G-MTR', '9G-ENTRY', '9G-TIME', '9H-EXIT', '9H-TIME', '9H-ALT'];
const mtrFlightDataWith = (mtr, extra = {}) => ({ ...FDR, military: { ...FDR.military, mtr }, ...extra });
const inFields = (el, blockId) => {
  const grid = descendants(el).find(c => (c.className || '').split(/\s+/).includes('efsp-strip-fields'));
  return !!grid && descendants(grid).some(c => c.dataset && c.dataset.block === blockId);
};
async function expandedWith(strip, flightData, signedOn) {
  const r = await renderStrip({ strip, flightData, signedOn });
  r.sandbox.renderAllOpenEfspBays = () => {};
  click(descendants(r.el).find(c => (c.className || '').includes('efsp-expand-btn')));
  return { ...r, expandedEl: r.sandbox._buildStripEl(strip) };
}

test('an AP ARRIVAL with an exit fix shows the M11 group as fields; without MTR data, none of them — all six in ▼', async () => {
  const strip = stripAt({ stripType: 'ARRIVAL', state: 'INBOUND', ownerPositionId: 'AP' });
  const withMtr = await renderStrip({ strip, flightData: mtrFlightDataWith({ exitFix: 'E' }), signedOn: ['AP'] });
  for (const id of ['9G-MTR', '9H-EXIT', '9H-TIME', '9H-ALT']) assert.ok(inFields(withMtr.el, id), `${id} is not a field`);
  for (const id of ['9G-ENTRY', '9G-TIME']) assert.equal(inFields(withMtr.el, id), false, `${id}: entry is history on an arrival`);

  const { el, expandedEl } = await expandedWith(strip, mtrFlightDataWith({}), ['AP']);
  for (const id of MTR_IDS) assert.equal(inFields(el, id), false, `${id} drawn on a flight with no MTR`);
  const rows = descendants(expandedEl).filter(c => c.dataset && c.dataset.expandedBlock).map(c => c.dataset.expandedBlock);
  for (const id of MTR_IDS) assert.ok(rows.includes(id), `${id} is not in the expanded view`);
});

test('with MTR data, the expanded view still shows exactly what the face does not, in Block Map order', async () => {
  // Proves bay-view.js's _expandedBlockIdsFor got the flight-data record too: had only the
  // face learned about the MTR group, its Blocks would be on both.
  const flightData = mtrFlightDataWith({ designator: 'IR107' });
  for (const [stripType, positionId, state] of [['DEPARTURE', 'CTR', 'HANDED_OFF'], ['ARRIVAL', 'AP', 'INBOUND'], ['OVERFLIGHT', 'CTR', 'IN_SECTOR'], ['DEPARTURE', 'OPS', 'PROPOSED']]) {
    const strip = stripAt({ stripType, state, ownerPositionId: positionId });
    const { expandedEl, sandbox } = await expandedWith(strip, flightData, [positionId]);
    const compact = Array.from(sandbox.compactBlocksFor(stripType, positionId, flightData));
    const expanded = descendants(expandedEl).filter(c => c.dataset && c.dataset.expandedBlock).map(c => c.dataset.expandedBlock);
    assert.ok(compact.includes('9G-MTR'), `${stripType} at ${positionId}: the MTR group is not on the face`);
    assert.deepEqual(expanded, Object.keys(BLOCK_MAPS[stripType]).filter(id => !compact.includes(id)), `${stripType} at ${positionId}`);
  }
});

test('the MTR times render as HHMM and edit through the ordinary click-to-edit cell', async () => {
  const strip = stripAt({ stripType: 'OVERFLIGHT', state: 'IN_SECTOR', ownerPositionId: 'CTR' });
  const flightData = mtrFlightDataWith({ designator: 'IR107', exitEstimateUtc: Date.UTC(2016, 5, 21, 14, 32) });
  const { el, sent } = await renderStrip({ strip, flightData, signedOn: ['CTR'] });
  assert.equal(blockCell(el, '9H-TIME').textContent, '1432');

  click(blockCell(el, '9H-EXIT'));
  const input = openInputs(el)[0];
  assert.ok(input, '9H-EXIT opened no editor');
  input.value = 'E';
  fire(input, 'keydown', { key: 'Enter' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].op.kind, 'SetBlock');
  assert.equal(sent[0].op.blockId, '9H-EXIT');
  assert.equal(sent[0].op.value, 'E');
});

test('the lost-comms advisory is a grey note in ▼ only — no reason line, no indicator on the face', async () => {
  const clearance = { altitude: { entries: [{ value: 'FL180', status: 'ACTIVE', at: 1, by: null }] }, heading: { entries: [] } };
  const strip = stripAt({ stripType: 'OVERFLIGHT', state: 'IN_SECTOR', ownerPositionId: 'CTR' });
  const cls = (c) => (c.className || '').split(/\s+/);

  const quiet = (await renderStrip({ strip, flightData: mtrFlightDataWith({}, { clearance }), signedOn: ['CTR'] })).el;
  const withMtr = await expandedWith(strip, mtrFlightDataWith({ exitFix: 'F', requestedAltitudeAfterExit: 'FL230' }, { clearance }), ['CTR']);
  const count = (el, c) => descendants(el).filter(n => cls(n).includes(c)).length;
  assert.equal(count(withMtr.el, 'efsp-strip-reason'), count(quiet, 'efsp-strip-reason'), 'MTR data added a reason line to the face');
  assert.equal(count(withMtr.el, 'efsp-ind'), count(quiet, 'efsp-ind'), 'MTR data added an indicator');
  assert.equal(count(withMtr.el, 'efsp-mtr-lostcomms'), 0, 'the advisory is on the collapsed face');

  const note = descendants(withMtr.expandedEl).find(n => cls(n).includes('efsp-mtr-lostcomms'));
  assert.ok(note, 'no lost-comms note in the expanded view');
  assert.equal(cls(note).includes('efsp-strip-reason'), false);
  assert.match(note.textContent, /FL180/);
  assert.match(note.textContent, /not available in this system/);
  assert.doesNotMatch(note.textContent, /FL230/, 'the pilot\'s request is not the last clearance');

  const none = (await expandedWith(strip, mtrFlightDataWith({}, { clearance }), ['CTR'])).expandedEl;
  assert.equal(count(none, 'efsp-mtr-lostcomms'), 0, 'a flight with no MTR gets no advisory');
});

test('EXIT ALT\'s label carries the lost-comms rule as its hover title', async () => {
  const strip = stripAt({ stripType: 'OVERFLIGHT', state: 'IN_SECTOR', ownerPositionId: 'CTR' });
  const { el } = await renderStrip({ strip, flightData: mtrFlightDataWith({ designator: 'IR107' }), signedOn: ['CTR'] });
  const chip = descendants(el).find(c => c.children && c.children.some(k => k.dataset && k.dataset.block === '9H-ALT'));
  const label = chip.children.find(k => (k.className || '').includes('efsp-block-label'));
  assert.match(label.title, /Lost comms \(§9\.4\)/);
});

test('an MTR write reaches the Strip through the flight data\'s rev — the group appears without the Strip\'s rev moving', async () => {
  const strip = stripAt({ stripType: 'OVERFLIGHT', state: 'IN_SECTOR', ownerPositionId: 'CTR' });
  const { sandbox, el } = await renderStrip({ strip, flightData: FDR, signedOn: ['CTR'] });
  assert.equal(sandbox._stripElNeedsRebuild(el, strip, null, null), false);
  sandbox.applyEfspDelta({ flightDataList: { updated: [mtrFlightDataWith({ exitFix: 'E' }, { rev: 2 })] } });
  assert.equal(sandbox._stripElNeedsRebuild(el, strip, null, null), true);
  assert.ok(inFields(sandbox._buildStripEl(strip), '9H-EXIT'));
});

// ── hung ordnance: every Position the pilot talks to records it (H55, S-L12) ──
//
// decisions.md H55 and S-L12 (crc-sync's docs/adr/0069). The server half — that
// 3G routes on every strip type — is efsp-block-map.test.mjs and the parity test; this
// is that each of those Positions can reach it from its own Strip: on the face
// at LC always, and at AP, CTR and the tactical Positions in ▼ while CLEAN and
// on the face once set.

const ORDNANCE_CASES = [
  ['DEPARTURE', 'LC', 'RUNWAY_QUEUE'], ['DEPARTURE', 'AP', 'HANDED_OFF'], ['DEPARTURE', 'CTR', 'HANDED_OFF'],
  ['ARRIVAL', 'LC', 'HANDED_TO_TOWER'], ['ARRIVAL', 'AP', 'INBOUND'], ['ARRIVAL', 'CTR', 'INBOUND'],
  ['OVERFLIGHT', 'AP', 'ACTIVE'], ['OVERFLIGHT', 'CTR', 'ACTIVE'],
  ['MISSION', 'TAC_C2', 'TASKED'], ['MISSION', 'AIC', 'ON_STATION'], ['MISSION', 'GCI', 'ON_STATION'], ['MISSION', 'JTAC', 'ON_STATION'],
];

function pickOrdnance(el, sent, value, where) {
  const select = descendants(el).find(c => c.tagName === 'select');
  assert.ok(select, `${where}: 3G opened no picker`);
  select.value = value;
  for (const fn of select._listeners.change || []) fn({ stopPropagation() {} });
  assert.equal(sent.length, 1, where);
  assert.deepEqual([sent[0].op.kind, sent[0].op.blockId, sent[0].op.value], ['SetBlock', '3G', value], where);
}

test('a CLEAN flight: ORDNANCE is on Tower\'s face, and in ▼ at APP, CTR and every tactical Position, which record HUNG from there', async () => {
  for (const [stripType, positionId, state] of ORDNANCE_CASES) {
    const where = `${stripType} at ${positionId}`;
    const strip = stripAt({ stripType, state, ownerPositionId: positionId });
    const r = await renderStrip({ strip, flightData: FDR, signedOn: [positionId] });
    const onFace = blockCell(r.el, '3G');
    if (positionId === 'LC') {
      assert.ok(onFace, `${where}: Tower keeps ORDNANCE on its face`);
      click(onFace);
      pickOrdnance(r.el, r.sent, 'HUNG', where);
      continue;
    }
    assert.equal(onFace, undefined, `${where}: a CLEAN ORDNANCE costs no Strip height (S-L12)`);
    r.sandbox.renderAllOpenEfspBays = () => {};
    click(descendants(r.el).find(c => (c.className || '').includes('efsp-expand-btn')));
    const expanded = r.sandbox._buildStripEl(strip);
    const row = descendants(expanded).find(c => c.dataset && c.dataset.expandedBlock === '3G');
    assert.ok(row, `${where}: ORDNANCE is not in the expanded view`);
    click(descendants(row).find(c => c.dataset && c.dataset.block === '3G'));
    pickOrdnance(expanded, r.sent, 'HUNG', where);
  }
});

test('a set ORDNANCE is on the face at AP, CTR and every tactical Position, and can be cleared from there', async () => {
  const hung = { ...FDR, rev: 2, military: { ...FDR.military, ordnanceState: 'HUNG' } };
  for (const [stripType, positionId, state] of ORDNANCE_CASES) {
    const where = `${stripType} at ${positionId}`;
    const { el, sent } = await renderStrip({ strip: stripAt({ stripType, state, ownerPositionId: positionId }), flightData: hung, signedOn: [positionId] });
    const cell = blockCell(el, '3G');
    assert.ok(cell, `${where}: a HUNG ORDNANCE is not on the face`);
    assert.equal(cell.textContent, 'HUNG', where);
    click(cell);
    pickOrdnance(el, sent, 'CLEAN', where);
  }
});

// ── §9.6 alert status (crc-sync's docs/adr/0070) ─────────────────────────

test('alert status is a NONE/ALERT/SCRAMBLE picker on a LC departure, and SCRAMBLE sends SetBlock 14E', async () => {
  const { el, sent } = await renderStrip({ strip: stripAt({ ownerPositionId: 'LC', state: 'RUNWAY_QUEUE' }), flightData: FDR, signedOn: ['LC'] });

  const cell = blockCell(el, '14E');
  assert.ok(cell, 'Block 14E (alert status) is not rendered on a TWR departure');
  click(cell);
  const select = descendants(el).find(c => c.tagName === 'select');
  assert.ok(select, '14E opened no picker');
  // 'NONE' is the cleared value and is in the list, as 3G's 'CLEAN' is.
  assert.deepEqual(select.children.map(o => o.value), ['NONE', 'ALERT', 'SCRAMBLE']);

  select.value = 'SCRAMBLE';
  for (const fn of select._listeners.change || []) fn({ stopPropagation() {} });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].op.kind, 'SetBlock');
  assert.equal(sent[0].op.blockId, '14E');
  assert.equal(sent[0].op.value, 'SCRAMBLE');
});

test('OPS, which orders the scramble, has the alert status on its grid (decisions.md H56)', async () => {
  const { el } = await renderStrip({ strip: stripAt({ ownerPositionId: 'OPS', state: 'PROPOSED', bayId: 'ops-proposed' }), flightData: FDR, signedOn: ['OPS'] });
  assert.ok(blockCell(el, '14E'), 'Block 14E is not on the OPS departure');
});

test('a scramble lights the Strip: a red SCRAMBLE chip in the alert slots and its reason line; a taxiing Strip gets the amber one', async () => {
  // T10: the reachability harness does not see indicators, so the wave-2 hook
  // in strip-view.js is proved here with scramble.js loaded beside it.
  const scrambler = stripAt({ ownerPositionId: 'CD', state: 'CLEARED', bayId: 'cd-cleared', facilityId: 'INCIRLIK' });
  const taxiing = { ...stripAt({ ownerPositionId: 'GC', state: 'TAXI', bayId: 'gc-taxi-out', facilityId: 'INCIRLIK' }), stripId: 's2', flightDataId: 'f2', _callsign: 'HAWK31' };
  const flightData = { ...FDR, identity: { ...FDR.identity, callsign: 'VIPER11' }, military: { ...FDR.military, alertStatus: 'SCRAMBLE' } };
  const r = await renderStrip({ strip: scrambler, flightData, signedOn: ['CD', 'GC'], otherStrips: [taxiing] });

  const el = r.sandbox._buildStripEl(scrambler);
  const chip = descendants(el).find(c => c.dataset && c.dataset.slot === 'scram');
  assert.ok(chip, 'no scram chip on the scrambling Strip');
  assert.equal(chip.textContent, 'SCRAMBLE');
  assert.match(chip.className, /efsp-ind-bad/);
  assert.ok(descendants(el).some(c => (c.className || '').includes('efsp-alert-reason') && /Alert scramble\. SOURCE practice/.test(c.textContent)));

  const other = r.sandbox._buildStripEl(r.sandbox.getEfspStrip('s2'));
  const amber = descendants(other).find(c => c.dataset && c.dataset.slot === 'scram');
  assert.ok(amber, 'no scram chip on the taxiing Strip');
  assert.match(amber.className, /efsp-ind-attn/);
  assert.ok(descendants(other).some(c => /VIPER11 is scrambling from INCIRLIK/.test(c.textContent || '')));
});

test('the wave-2 indicator order puts the alert-slot chips first (docs/adr/0068–0070)', () => {
  assert.deepEqual(INDICATOR_ORDER.slice(0, 6), ['conflictAlert', 'conf', 'rwy', 'gear', 'ord', 'scram']);
});

// ── Block 9F's picker and §10.5's times on a rendered Strip (docs/adr/0073) ─

/** Fills the sandbox's stereo cache the way efsp-panel.js's snapshot re-fetch does. */
async function withStereoRoutes(sandbox, routes) {
  const res = { ok: true, json: async () => ({ ok: true, routes }) };
  await sandbox.listStereoRoutesClient({ fetchImpl: async () => res, authHeaders: () => ({}) });
}
const PACKS = [{ name: 'PACK 1', route: 'LTAG DCT A' }, { name: 'PACK 2', route: 'LTAG DCT B' }];

test('9F is a select of the configured stereo routes, never free text', async () => {
  const strip = stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' });
  const r = await renderStrip({ strip, flightData: FDR, signedOn: ['OPS'] });
  await withStereoRoutes(r.sandbox, PACKS);
  const el = r.sandbox._buildStripEl(strip);
  const select = openEnum(el, '9F');
  assert.deepEqual(select.children.map(o => o.value), ['', 'PACK 1', 'PACK 2']);
  assert.equal(openInputs(el).length, 0, 'a free-text input opened as well');

  // Arrowing is looking (F-205).
  fire(select, 'keydown', { key: 'ArrowDown' });
  select.value = 'PACK 1';
  fire(select, 'change');
  assert.equal(r.sent.length, 0, 'an arrow key re-filed the flight');
  // A pick sends exactly one SetBlock with the canonical name.
  fire(select, 'keydown', { key: 'Enter' });
  assert.equal(r.sent.length, 1);
  assert.deepEqual({ ...r.sent[0].op }, { kind: 'SetBlock', blockId: '9F', value: 'PACK 1' });
});

test('9F: "—" cancels the stereo by sending \'\', and a retired route stays shown and selected (T2, T3)', async () => {
  const strip = stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' });
  const flightData = { ...FDR, filed: { stereoRouteName: 'PACK 9', route: 'LTAG DCT OLD' } };
  const r = await renderStrip({ strip, flightData, signedOn: ['OPS'] });
  await withStereoRoutes(r.sandbox, PACKS);
  const el = r.sandbox._buildStripEl(strip);
  const select = openEnum(el, '9F');
  assert.deepEqual(select.children.map(o => o.value), ['', 'PACK 1', 'PACK 2', 'PACK 9']);
  assert.equal(select.value, 'PACK 9');
  select.value = '';
  fire(select, 'change');
  assert.equal(r.sent.length, 1);
  assert.deepEqual({ ...r.sent[0].op }, { kind: 'SetBlock', blockId: '9F', value: '' }, 'never a write to Block 9');
});

test('9F with no route table is a plain cell with a reason, not a control that cannot act (T1)', async () => {
  const strip = stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' });
  const { el } = await renderStrip({ strip, flightData: FDR, signedOn: ['OPS'] });
  const cell = blockCell(el, '9F');
  assert.ok(cell, '9F is not on the OPS Strip');
  assert.equal(cell.classList.contains('efsp-block-editable'), false);
  assert.equal(cell.title, 'no stereo routes configured');
  click(cell);
  assert.equal(openInputs(el).length, 0);
  assert.equal(descendants(el).some(c => c.tagName === 'select'), false);
});

test('every writable DEPARTURE Block is reachable with a stereo table too — 9F included', async () => {
  for (const positionId of positionsFor('DEPARTURE')) {
    const strip = stripAt({ state: 'PROPOSED', ownerPositionId: positionId });
    const r = await renderStrip({ strip, flightData: FDR, signedOn: [positionId] });
    await withStereoRoutes(r.sandbox, PACKS);
    assert.ok(r.sandbox.enumSelectOptionsFor('9F', FDR), 'precondition: a table is cached');
    const compact = r.sandbox.compactBlocksFor('DEPARTURE', positionId);
    r.sandbox.renderAllOpenEfspBays = () => {};
    click(descendants(r.el).find(c => (c.className || '').includes('efsp-expand-btn')));
    const expanded = descendants(r.sandbox._buildStripEl(strip)).filter(c => c.dataset && c.dataset.expandedBlock).map(c => c.dataset.expandedBlock);
    assert.ok(compact.includes('9F') || expanded.includes('9F'), `9F unreachable at ${positionId}`);
    // Collapse again so the next Position's render starts closed.
    click(descendants(r.sandbox._buildStripEl(strip)).find(c => (c.className || '').includes('efsp-expanded-collapse')));
  }
});

test('§10.5: departure, off-block and takeoff time each follow an explicit ordered fallback, and the chosen source is visible on hover', async () => {
  const Z = (hh, mm) => Date.UTC(2016, 5, 21, hh, mm);
  const strip = stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' });
  const flightData = { ...FDR, filed: {}, assigned: {}, ato: { departure: { timeUtc: Z(13, 10) } } };
  const r = await renderStrip({ strip, flightData, signedOn: ['OPS'] });

  // P-time on the OPS face: the ATO's time, not italic, the source on the value.
  const p = blockCell(r.el, '6');
  assert.equal(p.textContent, '1310');
  assert.equal(p.classList.contains('efsp-block-estimated'), false);
  assert.match(p.title, /from the ATO/);

  // TAXI and TAKEOFF live in ▼: italic estimates, with the source on the
  // value AND on the row's label.
  r.sandbox.renderAllOpenEfspBays = () => {};
  click(descendants(r.el).find(c => (c.className || '').includes('efsp-expand-btn')));
  const expanded = r.sandbox._buildStripEl(strip);
  const row = (id) => descendants(expanded).find(c => c.dataset && c.dataset.expandedBlock === id);
  for (const id of ['17', '18']) {
    const cell = descendants(row(id)).find(c => c.dataset && c.dataset.block === id);
    assert.equal(cell.textContent, '1310', id);
    assert.equal(cell.classList.contains('efsp-block-estimated'), true, `${id} is an estimate and is not marked`);
    const label = descendants(row(id)).find(c => (c.className || '').includes('efsp-expanded-label'));
    assert.match(label.title, /estimate/, `${id}'s label has no source`);
  }
  assert.match(descendants(row('17')).find(c => c.dataset && c.dataset.block === '17').title, /~1310Z estimate: P-time, from the ATO/);

  // Typing TAKEOFF 1402 (the server stores it as epoch ms): no italics, and the hover says who.
  r.sandbox.applyEfspDelta({ flightDataList: { updated: [{ ...flightData, rev: 2, assigned: { takeoffTimeUtc: Z(14, 2) }, provenance: { 'assigned.takeoffTimeUtc': 'CONTROLLER_ENTERED' } }] } });
  const typed = descendants(r.sandbox._buildStripEl(strip)).find(c => c.dataset && c.dataset.block === '18');
  assert.equal(typed.textContent, '1402');
  assert.equal(typed.classList.contains('efsp-block-estimated'), false);
  assert.match(typed.title, /entered by a controller/);

  // Cleared: the estimate is back.
  r.sandbox.applyEfspDelta({ flightDataList: { updated: [{ ...flightData, rev: 3, assigned: { takeoffTimeUtc: null } }] } });
  const cleared = descendants(r.sandbox._buildStripEl(strip)).find(c => c.dataset && c.dataset.block === '18');
  assert.equal(cleared.textContent, '1310');
  assert.equal(cleared.classList.contains('efsp-block-estimated'), true);
});

test('a refusal title on a time Block is not overwritten by its source', async () => {
  const strip = stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' });
  const refusal = { stripId: 's1', blockId: '6', message: 'proposed departure time must be a UTC time as HHMM, e.g. 1432' };
  const { el } = await renderStrip({ strip, flightData: { ...FDR, ato: { departure: { timeUtc: 1 } } }, signedOn: ['OPS'], refusal });
  assert.equal(blockCell(el, '6').title, refusal.message);
});

test('a Strip drawn before the stereo list landed is rebuilt once it does — the first render always beats the fetch', async () => {
  const strip = stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' });
  const r = await renderStrip({ strip, flightData: FDR, signedOn: ['OPS'] });
  let renders = 0;
  r.sandbox.renderAllOpenEfspBays = () => { renders += 1; };
  assert.equal(r.sandbox._stripElNeedsRebuild(r.el, strip, null, null), false, 'precondition');
  await withStereoRoutes(r.sandbox, PACKS);
  assert.equal(renders, 1, 'the list landed and nothing asked for a render');
  assert.equal(r.sandbox._stripElNeedsRebuild(r.el, strip, null, null), true, '9F would stay "no stereo routes configured"');
  // The same list again changes nothing and asks for nothing.
  await withStereoRoutes(r.sandbox, PACKS);
  assert.equal(renders, 1);
});

// ── L23: the tactical hand-back and the proposer's way out (docs/adr/0080) ──

const _serverPermission = serverConfig.permission;
const _serverFacilityConfig = serverConfig.facilityConfig;

/** Renders a Strip with the real TACTICAL Bays loaded, the way the panel has them after a snapshot. */
async function renderTactical(strip, signedOn, flightData = FDR) {
  const r = await renderStrip({ strip, flightData, signedOn });
  const bays = _serverFacilityConfig.getAllBays('TACTICAL');
  r.sandbox.applyEfspSnapshot({ strips: [strip], flightDataList: [flightData], positions: [], bays, airspaces: [], correlations: [], marsa: [] });
  return { ...r, el: r.sandbox._buildStripEl(strip) };
}
const missionLine = (ownerPositionId, overrides = {}) => stripAt({
  stripType: 'MISSION', state: 'ON_STATION', ownerPositionId, facilityId: 'TACTICAL', bayId: 'aic-on-station', ...overrides,
});

test('the client HAND_BACK_TO mirror equals the capability table in permission.js', () => {
  const client = JSON.parse(JSON.stringify(HAND_BACK_TO));
  const server = {};
  for (const [id, row] of Object.entries(_serverPermission.TACTICAL_CAPABILITIES)) if (row.handBackTo) server[id] = row.handBackTo;
  assert.deepEqual(client, server);
});

for (const owner of ['AIC', 'JTAC']) {
  test(`an ${owner}-held line offers "Hand back to TAC_C2" in its menu and sends TransferStrip into TAC_C2's Bay for the state`, async () => {
    const r = await renderTactical(missionLine(owner, { bayId: owner === 'AIC' ? 'aic-on-station' : 'jtac-mission' }), [owner]);
    click(menuItem(r.el, 'Hand back to TAC_C2'));
    assert.equal(r.sent.length, 1);
    assert.equal(r.sent[0].actingPositionId, owner);
    assert.deepEqual(JSON.parse(JSON.stringify(r.sent[0].op)), { kind: 'TransferStrip', toPositionId: 'TAC_C2', bayId: 'tac-c2-on-station', rackId: 'main' });
  });

  test(`an ${owner}-held line offers no Coordinate and no TOFI item (D12)`, async () => {
    const r = await renderTactical(missionLine(owner), [owner]);
    for (const label of ['Coordinate…', 'TOFI…', 'TOFI Exit…']) assert.equal(menuItem(r.el, label), undefined, label);
  });
}

test('a state with no implying TAC_C2 Bay hands back into its first Bay implying none', async () => {
  const r = await renderTactical(missionLine('AIC', { state: 'OFF_STATION', bayId: 'aic-committed' }), ['AIC']);
  click(menuItem(r.el, 'Hand back to TAC_C2'));
  assert.equal(r.sent[0].op.bayId, 'tac-c2-tanker');
});

test('a Position with no hand-back row (TAC_C2, GCI) is offered no hand-back item; a controller not holding the owner gets a disabled one', async () => {
  for (const owner of ['TAC_C2', 'GCI']) {
    const r = await renderTactical(missionLine(owner, { bayId: 'tac-c2-on-station' }), [owner]);
    assert.equal(menuItem(r.el, 'Hand back to TAC_C2'), undefined, owner);
  }
  const r = await renderTactical(missionLine('AIC'), ['TAC_C2']);
  const item = menuItem(r.el, 'Hand back to TAC_C2');
  assert.ok(!item || item.disabled, 'holding TAC_C2 does not act as AIC');
});

test('the proposer\'s Strip offers Cancel proposal while open and End coordination once accepted; the receiver\'s replica offers neither', async () => {
  const co = (state, extra = {}) => ({ primitive: 'POINT_OUT', state, peerFacilityId: 'CENTER', peerStripId: 'p1', peerPositionId: 'CTR', ...extra });
  const open = await renderStrip({ strip: stripAt({ coordination: co('INITIATED') }), flightData: FDR, signedOn: ['AP'] });
  click(menuItem(open.el, 'Cancel proposal'));
  assert.deepEqual(JSON.parse(JSON.stringify(open.sent.map(s => s.op))), [{ kind: 'POINT_OUT', action: 'CANCEL' }]);

  const active = await renderStrip({ strip: stripAt({ coordination: co('ACTIVE') }), flightData: FDR, signedOn: ['AP'] });
  click(menuItem(active.el, 'End coordination'));
  assert.deepEqual(JSON.parse(JSON.stringify(active.sent.map(s => s.op))), [{ kind: 'POINT_OUT', action: 'CANCEL' }]);

  const replica = await renderStrip({ strip: stripAt({ ownerPositionId: 'CTR', coordination: co('ACTIVE', { mintedForCoordination: true }) }), flightData: FDR, signedOn: ['CTR'] });
  assert.equal(menuItem(replica.el, 'End coordination'), undefined);
  assert.equal(menuItem(replica.el, 'Cancel proposal'), undefined);
  const none = await renderStrip({ strip: stripAt(), flightData: FDR, signedOn: ['AP'] });
  assert.equal(menuItem(none.el, 'End coordination'), undefined);
});

test('the client TOFI_ANSWERED_BY mirror equals the capability table in permission.js', () => {
  const client = JSON.parse(JSON.stringify(TOFI_ANSWERED_BY));
  const server = {};
  for (const [id, row] of Object.entries(_serverPermission.TACTICAL_CAPABILITIES)) if (row.tofiAnsweredBy) server[id] = row.tofiAnsweredBy;
  assert.deepEqual(client, server);
});

test('a controller holding TAC_C2 and AIC answers a TOFI exit on an AIC-held line as TAC_C2 (B2); holding only AIC it answers as AIC', async () => {
  const tofi = { direction: 'EXIT', state: 'INITIATED', peerFacilityId: 'CENTER', peerStripId: 'c1', peerPositionId: 'CTR', initiatedAt: 1 };
  const line = missionLine('AIC', { tofiCoordination: tofi });
  const atc = { ...FDR, tofi: { ifrActive: true, separationRegime: 'ATC' } }; // CTR has set SEP REG back to ATC
  const both = await renderTactical(line, ['AIC', 'TAC_C2'], atc);
  click(findByText(both.el, 'Accept TOFI Exit'));
  assert.equal(both.sent.length, 1);
  assert.equal(both.sent[0].actingPositionId, 'TAC_C2');
  assert.deepEqual(JSON.parse(JSON.stringify(both.sent[0].op)), { kind: 'TOFI', action: 'ACCEPT' });
  const only = await renderTactical(line, ['AIC'], atc);
  click(findByText(only.el, 'Accept TOFI Exit'));
  assert.equal(only.sent[0].actingPositionId, 'AIC', 'the server refuses it, with a reason (AIC has no TOFI grant)');
});

// ── crc-sync's docs/adr/0074: the carrier ─────────────────────────────────
// Every carrier control a controller needs is on the Strip and sends the right op, and nothing
// derived is editable. The harness above loads no carrier scripts, so this test loads them into
// the sandbox it built.

async function carrierRender(strip, { signedOn, caseValue = 'II' }) {
  const r = await renderStrip({ strip, flightData: { ...FDR, military: { ...FDR.military, carrier: { eeatUtc: null, approachType: null, approachButton: null } } }, signedOn });
  const { CarrierStore } = require('../../crc-sync/src/efsp/carrier-store.js');
  const hullConfig = require('../../crc-sync/src/efsp/carrier/hull-config.js');
  const store = new CarrierStore({ hulls: hullConfig.loadHulls(), clock: { now: () => Date.UTC(2026, 5, 1, 9, 0), source: 'T' }, permission: _serverPermission });
  if (caseValue !== 'III') store.apply({ clientMutationId: 'c', op: { kind: 'SetCarrierState', field: 'case', value: caseValue } }, 'CV_PRIFLY', 'p');
  store.apply({ clientMutationId: 'a', op: { kind: 'Append', flightDataId: 'f1' } }, 'CV_MARSHAL', 'm');
  r.sandbox.applyEfspCarrierSnapshot({ carriers: [JSON.parse(JSON.stringify(store.view()))] });
  r.el = r.sandbox._buildStripEl(strip);
  return r;
}
const recoveryStrip = (extra = {}) => stripAt({
  stripType: 'CV_RECOVERY', state: 'STACK', ownerPositionId: 'CV_MARSHAL', bayId: 'cv-marshal-stack',
  nla: { toState: 'COMMENCED', carrierHandoff: 'COMMENCE' }, ...extra,
});

test('a CV_RECOVERY Strip (crc-sync docs/adr/0156): its button is its state, COMMENCE, the recorded carrier handoff', async () => {
  const r = await carrierRender(recoveryStrip(), { signedOn: ['CV_MARSHAL'] });
  const buttons = descendants(r.el).filter(c => c.dataset && c.dataset.carrierHandoff);
  assert.deepEqual(buttons.map(b => [b.textContent, b.dataset.carrierHandoff, b.dataset.carrierTrigger]), [['COMMENCE', 'COMMENCE', 'CONTROLLER_INITIATED']]);
  click(buttons[0]);
  assert.deepEqual(JSON.parse(JSON.stringify(r.sent[0].op)), { kind: 'InvokeNla' });
});

test('a launch at KILO: DROP is the NLA and TO MARSHAL its own button, for departure control only', async () => {
  const kilo = stripAt({ stripType: 'CV_LAUNCH', state: 'KILO', ownerPositionId: 'CV_DEP', bayId: 'cv-dep-departures',
    nla: { toState: 'DROPPED', also: [{ carrierHandoff: 'DEPARTURE_TO_MARSHAL', toState: 'STACK' }] } });
  const r = await carrierRender(kilo, { signedOn: ['CV_DEP'] });
  const extra = descendants(r.el).find(c => c.dataset && c.dataset.carrierHandoff === 'DEPARTURE_TO_MARSHAL');
  assert.equal(extra.textContent, 'TO MARSHAL');
  click(extra);
  assert.deepEqual(JSON.parse(JSON.stringify(r.sent.at(-1).op)), { kind: 'CarrierHandoff', transfer: 'DEPARTURE_TO_MARSHAL' });
  assert.ok(descendants(r.el).some(c => c.classList && c.classList.contains('efsp-nla-btn') && c.textContent === 'DROP'));
  const notMine = await carrierRender(kilo, { signedOn: ['CV_MARSHAL'] });
  assert.equal(descendants(notMine.el).filter(c => c.dataset && c.dataset.carrierHandoff === 'DEPARTURE_TO_MARSHAL').length, 0);
});

test('crc-sync docs/adr/0157: TRAPPED is the NLA and BOLTER its own button; BOLTER stays live when TRAPPED is inhibited', async () => {
  const at = (nla) => stripAt({ stripType: 'CV_RECOVERY', state: 'CV_PATTERN', ownerPositionId: 'CV_APP1', bayId: 'cv-app1-pattern', nla });
  const also = [{ carrierHandoff: 'BOLTER', toState: 'CV_PATTERN' }];
  const r = await carrierRender(at({ toState: 'ON_DECK', transferTo: 'CV_PRIFLY', carrierHandoff: 'TRAPPED', also }), { signedOn: ['CV_APP1'] });
  const buttons = descendants(r.el).filter(c => c.dataset && c.dataset.carrierHandoff);
  assert.deepEqual(buttons.map(b => b.textContent), ['TRAPPED', 'BOLTER']);
  click(buttons[1]);
  assert.deepEqual(JSON.parse(JSON.stringify(r.sent.at(-1).op)), { kind: 'CarrierHandoff', transfer: 'BOLTER' });
  const off = await carrierRender(at({ inhibited: 'no receiving Position present', reason: 'NLA_INHIBITED', also }), { signedOn: ['CV_APP1'] });
  const trapped = descendants(off.el).find(c => c.classList && c.classList.contains('efsp-nla-btn') && c.textContent === 'TRAPPED');
  const bolter = descendants(off.el).find(c => c.dataset && c.dataset.carrierHandoff === 'BOLTER');
  assert.deepEqual([trapped && trapped.disabled, trapped && trapped.title], [true, 'no receiving Position present']);
  assert.equal(bolter.disabled, false);
});

test('crc-sync docs/adr/0157: a trapped jet on deck in Case II/III has LAUNCHED and DROP; DROP sends DropStrip', async () => {
  const deck = stripAt({ stripType: 'CV_LAUNCH', state: 'ON_DECK', ownerPositionId: 'CV_PRIFLY', bayId: 'cv-prifly-launch',
    nla: { toState: 'CV_AIRBORNE', transferTo: 'CV_DEP', carrierHandoff: 'LAUNCH_TO_DEPARTURE', also: [{ toState: 'DROPPED' }] } });
  const r = await carrierRender(deck, { signedOn: ['CV_PRIFLY'] });
  const drop = descendants(r.el).find(c => c.dataset && c.dataset.nlaAlso === 'DROP');
  assert.equal(drop.textContent, 'DROP');
  click(drop);
  assert.equal(JSON.parse(JSON.stringify(r.sent.at(-1).op)).kind, 'DropStrip');
});

test('the carrier Strip\'s cells: angels read-only from the server, fuel and the assignments typed; the callsign leads only while there is no side number', async () => {
  const r = await carrierRender(recoveryStrip(), { signedOn: ['CV_MARSHAL'], caseValue: 'III' });
  assert.equal(blockCell(r.el, 'C7').classList.contains('efsp-block-editable'), false);
  assert.equal(blockCell(r.el, 'C7').textContent, '6');
  assert.equal(blockCell(r.el, 'C12').classList.contains('efsp-block-editable'), true);
  assert.equal(blockCell(r.el, '9A-VECTOR').classList.contains('efsp-block-editable'), true);
  assert.ok(blockCell(r.el, 'C1'), 'no side number yet (a flight handed in from CTR): the callsign leads');
  assert.equal(blockCell(r.el, 'C18'), undefined, 'and the empty side number is not drawn');
  for (const gone of ['C3', 'C4', 'C5', 'C6', 'C9', 'C10', 'C15']) assert.equal(blockCell(r.el, gone), undefined, gone);
});

test('an airfield FINAL Strip is the PAR controller\'s interface (H138 U10): HDG and ALT cells, Landed the NLA, the next call beside it, the rest in ⋯', async () => {
  const strip = stripAt({ stripType: 'FINAL', state: 'ON_FINAL', ownerPositionId: 'PAR', bayId: 'par-final', facilityId: 'INCIRLIK',
    nla: { toState: 'TAXI_IN', transferTo: 'GC', alsoLegal: ['BOLTER_WAVEOFF'] } });
  const r = await renderStrip({ strip, flightData: FDR, signedOn: ['PAR'] });
  const editable = descendants(r.el).filter(c => c.classList && c.classList.contains('efsp-block-editable')).map(c => c.dataset.block);
  assert.ok(editable.includes('7A') && editable.includes('9A-VECTOR'), `HDG and ALT are typed on the Strip (${editable})`);
  const nla = descendants(r.el).find(c => (c.className || '').includes('efsp-nla-btn') && !(c.dataset && c.dataset.parCall));
  assert.equal(nla.textContent, 'Landed');
  const next = descendants(r.el).find(c => c.dataset && c.dataset.parCall);
  assert.equal(next.textContent, 'Begin descent');
  click(next);
  assert.deepEqual(JSON.parse(JSON.stringify(r.sent.pop().op)), { kind: 'FinalCall', call: 'BEGIN_DESCENT' });
  click(menuItem(r.el, 'Missed approach'));
  assert.deepEqual(JSON.parse(JSON.stringify(r.sent.pop().op)), { kind: 'FinalCall', call: 'MISSED_APPROACH' });
  assert.ok(menuItem(r.el, 'Cleared to land'), 'Cleared to land is in the menu too');
  assert.ok(menuItem(r.el, 'Show in PAR panel'));
  assert.equal(menuItem(r.el, 'Landed'), undefined, 'Landed is the NLA, not repeated');

  const recorded = await renderStrip({ strip: { ...strip, finalCalls: { BEGIN_DESCENT: { at: 1, by: 'u' } } }, flightData: FDR, signedOn: ['PAR'] });
  assert.equal(descendants(recorded.el).find(c => c.dataset && c.dataset.parCall).textContent, 'Cleared to land');
  assert.equal(menuItem(recorded.el, 'Begin descent').disabled, true, 'a recorded call stays listed, greyed');

  const cv = await carrierRender(stripAt({ stripType: 'FINAL', state: 'ON_FINAL', ownerPositionId: 'CV_APP1', bayId: 'cv-app1-final', facilityId: 'CARRIER', nla: { toState: 'BALL', carrierHandoff: 'FINAL_TO_LSO' } }), { signedOn: ['CV_APP1'] });
  assert.equal(descendants(cv.el).filter(c => c.dataset && c.dataset.parCall).length, 0, 'the carrier final has Ball / Waveoff, not these calls');
  assert.equal(menuItem(cv.el, 'Missed approach'), undefined);
});

// ── docs/adr/0076: surveillance informs, the controller advances (§10.3, §10.4) ──

const SURV_HINT = { stripId: 's1', flightDataId: 'f1', facilityId: 'INCIRLIK', stripState: 'LUAW', contactPhase: 'AIRBORNE', since: 1000 };

function chipOf(el) { return descendants(el).find(c => c.dataset && c.dataset.slot === 'hint'); }
function staleOf(el) { return descendants(el).find(c => c.dataset && c.dataset.slot === 'stale'); }

test('the suggestion chip: one click sends the controller\'s own SetState to Airborne, and nothing moves by itself', async () => {
  const strip = stripAt({ state: 'LUAW', ownerPositionId: 'LC', bayId: 'lc-runway-queue' });
  const { sandbox, sent } = await renderStrip({ strip, flightData: FDR, signedOn: ['LC'] });
  const before = JSON.parse(JSON.stringify(strip));
  sandbox.applyEfspAlerts({ conformance: [], conflictAlert: [], obligations: [], surveillance: [{ ...SURV_HINT, kind: 'AIRBORNE_ADVANCE', toState: 'DEPARTED' }] });
  const el = sandbox._buildStripEl(strip);
  const chip = chipOf(el);
  assert.ok(chip, 'the chip is on the Strip');
  assert.match(chip.textContent, /AIRBORNE/);
  assert.deepEqual(sent, [], 'drawing the chip sends nothing: surveillance informs');
  for (const fn of chip._listeners.click || []) fn({ stopPropagation() {} });
  assert.equal(sent.length, 1, 'one input');
  assert.equal(sent[0].actingPositionId, 'LC');
  assert.deepEqual(JSON.parse(JSON.stringify(sent[0].op)), { kind: 'SetState', toState: 'DEPARTED', observedAirborne: true });
  assert.deepEqual(strip, before, 'the Strip record itself is untouched');
});

test('the chip is information, not a control, for a Position that does not hold the Strip', async () => {
  const strip = stripAt({ state: 'LUAW', ownerPositionId: 'LC', bayId: 'lc-runway-queue' });
  const { sandbox, sent } = await renderStrip({ strip, flightData: FDR, signedOn: ['OPS'] });
  sandbox.applyEfspAlerts({ surveillance: [{ ...SURV_HINT, kind: 'AIRBORNE_ADVANCE', toState: 'DEPARTED' }] });
  const chip = chipOf(sandbox._buildStripEl(strip));
  assert.ok(chip);
  assert.equal((chip._listeners.click || []).length, 0);
  assert.deepEqual(sent, []);
});

test('a hint written against a state the Strip has since left is not drawn', async () => {
  const strip = stripAt({ state: 'DEPARTED', ownerPositionId: 'LC', bayId: 'lc-airborne' });
  const { sandbox } = await renderStrip({ strip, flightData: FDR, signedOn: ['LC'] });
  sandbox.applyEfspAlerts({ surveillance: [{ ...SURV_HINT, kind: 'AIRBORNE_ADVANCE', toState: 'DEPARTED' }] });
  assert.equal(chipOf(sandbox._buildStripEl(strip)), undefined);
});

test('staleness is a quiet, low-severity badge that explains itself and does not mark the Strip as an alert', async () => {
  const strip = stripAt({ state: 'DEPARTED', ownerPositionId: 'AP' });
  const { sandbox } = await renderStrip({ strip, flightData: FDR, signedOn: ['AP'] });
  sandbox.applyEfspAlerts({ surveillance: [{ ...SURV_HINT, stripState: 'DEPARTED', contactPhase: 'ON_GROUND', kind: 'STALE', afterSec: 120 }] });
  const el = sandbox._buildStripEl(strip);
  const badge = staleOf(el);
  assert.ok(badge);
  assert.equal(badge.textContent, 'STALE');
  assert.match(badge.title, /DEPARTED.*on the ground.*2 min/);
  assert.doesNotMatch(el.className, /efsp-strip-alert/);
});

test('the render signature changes when a hint appears, so the Strip is rebuilt for it (S-L14)', async () => {
  const strip = stripAt({ state: 'LUAW', ownerPositionId: 'LC', bayId: 'lc-runway-queue' });
  const { sandbox } = await renderStrip({ strip, flightData: FDR, signedOn: ['LC'] });
  const sig = () => sandbox._stripRenderSignature(strip);
  const none = sig();
  sandbox.applyEfspAlerts({ surveillance: [{ ...SURV_HINT, kind: 'AIRBORNE_ADVANCE', toState: 'DEPARTED' }] });
  assert.notEqual(sig(), none);
  sandbox.applyEfspAlerts({ surveillance: [] });
  assert.equal(sig(), none);
});

// ── U-STRIP-FACE (SF-Q2 a, SF-Q3 a): the route is the Strip's last row ─────────────────────────────────────────────────
//
// Not a grid field: a full-width row at the bottom of the main column, under the remarks, the whole text (CSS wraps it).
// Its editor is a wrapping box: Enter commits, a pasted newline is folded to a space, and it types in capitals.

const LONG_RTE = 'DCT KEMER DCT ERGEP/D1+00 ERGEP DCT KEMER DCT DAN DCT MANAZ DCT MUT DCT TARSU DCT ADANA DCT LTAG';
const mainOf = (el) => descendants(el).find(c => (c.className || '').split(/\s+/).includes('efsp-strip-main'));

test('the route (9) is the last row of the face, under the remarks, never a grid field, on every face that shows it', async () => {
  const flightData = { ...FDR, filed: { route: LONG_RTE, remarks: 'EXPECT FL210' } };
  for (const [stripType, positionId, state] of [['DEPARTURE', 'OPS', 'PROPOSED'], ['DEPARTURE', 'CD', 'HANDED_OFF'], ['DEPARTURE', 'AP', 'HANDED_OFF'],
    ['DEPARTURE', 'CTR', 'HANDED_OFF'], ['OVERFLIGHT', 'AP', 'IN_SECTOR'], ['OVERFLIGHT', 'CTR', 'IN_SECTOR']]) {
    const { el } = await renderStrip({ strip: stripAt({ stripType, state, ownerPositionId: positionId }), flightData, signedOn: [positionId] });
    const where = `${stripType} at ${positionId}`;
    assert.equal(inFields(el, '9'), false, `${where}: the route is still a grid field`);
    const rows = mainOf(el).children;
    const last = rows[rows.length - 1];
    assert.ok((last.className || '').includes('efsp-strip-route'), `${where}: the last row is ${last.className}`);
    const cell = descendants(last).find(c => c.dataset && c.dataset.block === '9');
    assert.equal(cell.textContent, LONG_RTE, `${where}: the whole route`);
    assert.ok(cell.classList.contains('efsp-block-wrap'), `${where}: drawn to wrap`);
    const remarks = rows.findIndex(c => (c.className || '').includes('efsp-strip-remarks'));
    assert.equal(remarks, rows.length - 2, `${where}: the remarks row sits right above the route`);
  }
});

test('a face without the route (GC, LC, VFR) draws no route row', async () => {
  const flightData = { ...FDR, filed: { route: LONG_RTE } };
  for (const [stripType, positionId] of [['DEPARTURE', 'GC'], ['DEPARTURE', 'LC']]) {
    const { el } = await renderStrip({ strip: stripAt({ stripType, ownerPositionId: positionId }), flightData, signedOn: [positionId] });
    assert.equal(descendants(el).some(c => c.dataset && c.dataset.block === '9'), false, `${stripType} at ${positionId}: no filed route`);
  }
  // LC has no full-width row at all; GC's is its taxi route (next test).
  const { el } = await renderStrip({ strip: stripAt({ ownerPositionId: 'LC' }), flightData, signedOn: ['LC'] });
  assert.equal(descendants(el).some(c => (c.className || '').includes('efsp-strip-route')), false, 'DEPARTURE at LC');
});

test("GC's taxi route (9A-TAXI) is the bottom full-width row of GC's departure face, drawn to wrap", async () => {
  const taxi = 'A B1 HOLD SHORT RWY 23 AT A3';
  const strip = { ...stripAt({ ownerPositionId: 'GC' }), annotations: { '9A-TAXI': { blockId: '9A-TAXI', entries: [{ value: taxi, status: 'ACTIVE' }] } } };
  const { el } = await renderStrip({ strip, flightData: FDR, signedOn: ['GC'] });
  assert.equal(inFields(el, '9A-TAXI'), false, 'the taxi route is not a grid field');
  const rows = mainOf(el).children;
  const last = rows[rows.length - 1];
  assert.ok((last.className || '').includes('efsp-strip-route'), `the last row is ${last.className}`);
  const cell = descendants(last).find(c => c.dataset && c.dataset.block === '9A-TAXI');
  assert.equal(cell.textContent, taxi);
  assert.ok(cell.classList.contains('efsp-block-wrap'));
});

test('the route edits in a wrapping box: capitals as typed, a pasted newline folded, Enter sends one line', async () => {
  const { el, sent } = await renderStrip({ strip: stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' }), flightData: { ...FDR, filed: { route: 'DCT' } }, signedOn: ['OPS'] });
  click(blockCell(el, '9'));
  const box = descendants(el).find(c => (c.className || '').includes('efsp-block-input'));
  assert.equal(box.tagName, 'textarea');
  assert.ok(box.className.split(/\s+/).includes('efsp-block-input-wrap'));
  box.value = 'ltag dct\nergep';
  for (const fn of box._listeners.input || []) fn({});
  assert.equal(box.value, 'LTAG DCT ERGEP');
  for (const fn of box._listeners.keydown || []) fn({ key: 'Enter', preventDefault() {} });
  assert.deepEqual(sent.map(s => s.op), [{ kind: 'SetBlock', blockId: '9', value: 'LTAG DCT ERGEP' }]);
});

test('every other free-text cell still edits in a one-line input, in capitals', async () => {
  const { el } = await renderStrip({ strip: stripAt({ state: 'PROPOSED', ownerPositionId: 'OPS' }), flightData: FDR, signedOn: ['OPS'] });
  click(blockCell(el, '7'));
  const input = descendants(el).find(c => (c.className || '').includes('efsp-block-input'));
  assert.equal(input.tagName, 'input');
  input.value = 'fl350';
  for (const fn of input._listeners.input || []) fn({});
  assert.equal(input.value, 'FL350');
});

// ── DES-RELEASE-2 (crc-sync docs/adr/0174): the release on the tower's Strip ────────────────────────────────────

const queued = (release, nla) => stripAt({ state: 'RUNWAY_QUEUE', ownerPositionId: 'LC', bayId: 'lc-runway-queue', rackId: 'rwy-23', release, nla });
const AUTO = { state: 'RELEASED', source: 'AUTO', releaseTimeUtc: null, voidTimeUtc: null, expectDelayMin: null, by: null, requested: false, void: false, revoked: false };

test('release: on an AUTO runway LUAW and CTO stand side by side, CTO sends the takeoff sibling, and RELEASE is not on the face', async () => {
  const { el, sent } = await renderStrip({ strip: queued(AUTO, { toState: 'LUAW', also: [{ toState: 'DEPARTED' }], alsoLegal: ['DEPARTED'] }), flightData: FDR, signedOn: ['LC'] });
  assert.ok(findByText(el, 'LUAW'), 'LUAW');
  click(findByText(el, 'CTO'));
  assert.deepEqual(sent.map(s => s.op), [{ kind: 'InvokeNla', toState: 'DEPARTED' }]);
  assert.equal(blockCell(el, '14A'), undefined, 'a standing release needs nobody\'s attention');
  assert.equal(findByText(el, 'REQ REL'), undefined);
});

test('release: a hold disables CTO with the server\'s reason on the Strip, RELEASE reads HOLD +10, and REQ REL stays hidden while asked', async () => {
  const hold = { ...AUTO, state: 'HOLD_FOR_RELEASE', source: 'ANSWER', expectDelayMin: 10, by: { facilityId: 'INCIRLIK', positionId: 'AP' }, requested: true };
  const nla = { toState: 'LUAW', also: [{ toState: 'DEPARTED', inhibited: 'held for release by AP, expect 10 min', reason: 'RELEASE_REQUIRED' }] };
  const { el } = await renderStrip({ strip: queued(hold, nla), flightData: FDR, signedOn: ['LC'] });
  const cto = findByText(el, 'CTO');
  assert.equal(cto.disabled, true);
  assert.ok(findByText(el, 'held for release by AP, expect 10 min'), 'the reason is a line on the Strip');
  assert.equal(blockCell(el, '14A').textContent, 'HOLD +10');
  assert.equal(findByText(el, 'REQ REL'), undefined);
});

test('release: REQ REL asks departure when the runway needs a release and nothing was asked; a void release turns RELEASE amber', async () => {
  const required = { ...AUTO, state: 'RELEASE_REQUIRED', source: 'ON_REQ' };
  const r = await renderStrip({ strip: queued(required, { toState: 'LUAW', also: [{ toState: 'DEPARTED', inhibited: 'release required', reason: 'RELEASE_REQUIRED' }] }), flightData: FDR, signedOn: ['LC'] });
  const out = [];
  r.sandbox.setEfspSender('_sendEfsp', (m) => { out.push(m); return true; });
  click(findByText(r.el, 'REQ REL'));
  assert.equal(out.length, 1);
  assert.equal(out[0].type, 'efsp-release-mutation');
  assert.deepEqual([out[0].actingPositionId, out[0].op], ['LC', { kind: 'RequestRelease', flightDataId: 'f1' }]);
  assert.equal(blockCell(r.el, '14A').textContent, 'HOLD');

  const voided = { ...AUTO, state: 'RELEASED', source: 'ANSWER', voidTimeUtc: Date.UTC(2026, 0, 1, 14, 32), void: true };
  const v = await renderStrip({ strip: queued(voided, { toState: 'LUAW', also: [{ toState: 'DEPARTED', inhibited: 'release void, request a new one', reason: 'RELEASE_VOID' }] }), flightData: FDR, signedOn: ['LC'] });
  const cell = blockCell(v.el, '14A');
  assert.equal(cell.textContent, 'RELL 1432');
  assert.ok(cell.classList.contains('efsp-block-release-attn'));
  assert.ok(findByText(v.el, 'REQ REL'), 'a void release is asked for again');
});

test('release: one controller holding the whole stack sees nothing new (no RELEASE, no REQ REL), CTO as today', async () => {
  const self = { ...AUTO, source: 'SELF' };
  const { el } = await renderStrip({ strip: stripAt({ state: 'LUAW', ownerPositionId: 'LC', bayId: 'lc-runway-queue', rackId: 'rwy-23', release: self, nla: { toState: 'DEPARTED' } }), flightData: FDR, signedOn: ['LC', 'AP'] });
  assert.ok(findByText(el, 'Cleared for Takeoff'));
  assert.equal(blockCell(el, '14A'), undefined);
  assert.equal(findByText(el, 'REQ REL'), undefined);
});
