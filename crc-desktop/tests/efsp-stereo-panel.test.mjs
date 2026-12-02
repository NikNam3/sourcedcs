/* The reachability half of §9.10 stereo routes (docs/adr/0050) — a green
   sortie in crc-sync proves the server does the right thing and says
   nothing about whether a controller can ask for it.
   efsp-scenario-stereo.test.mjs is the server half; this is the other one.

   efsp-ui-reachability.test.mjs's own harness renders a STRIP, with
   `document.getElementById: () => null`, so it cannot reach the toolbar at
   all. This needs a getElementById backed by real stub elements, which are
   the shared DOM stub's (tests/helpers/dom-stub.js, docs/adr/0054). */

import test from 'node:test';
import assert from 'node:assert/strict';


import './helpers/client-env.mjs';
import domStub from './helpers/dom-stub.js';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { panelFacade } from './helpers/panel-facade.mjs';
import { shippedTopology } from './helpers/topology-fixture.mjs';
import { shippedBays } from './helpers/server-config.mjs';

// Unref'd, so a panel timer — the refusal banner's 30 s auto-clear above all — never holds the test
// process open until it fires. That one timer kept `npm test` (and so `npm run dev-check`) waiting
// 30 s after the last assertion had passed.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => { const t = realSetTimeout(fn, ms, ...args); if (t && typeof t.unref === 'function') t.unref(); return t; };
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...args) => { const t = realSetInterval(fn, ms, ...args); if (t && typeof t.unref === 'function') t.unref(); return t; };

const ROUTES = [
  { name: 'PACK 1', description: 'north MOA', route: 'LTAG DCT ALPHA', requestedAltitude: '250' },
  { name: 'PACK 2', route: 'LTAG DCT BRAVO' },
];

const { makeElement } = domStub;

/**
 * Loads the real efsp-panel.js against a stubbed toolbar and returns handles
 * to the elements plus whatever CreateStrip it would have sent.
 *
 * `stereoRoutes` is what the (injected) client fetch resolves to, so the
 * empty-table case — which is the SHIPPED case — is just `[]`.
 */
async function mountPanel({ signedOn = ['OPS'], stereoRoutes = ROUTES, lookupSpy = null, liveStrips = [], bays = shippedBays({ racks: false }) } = {}) {
  const sent = [];
  const els = {};
  for (const id of ['efsp-panel', 'efsp-position-tabs', 'efsp-bay-tabs', 'efsp-bay-content',
    'efsp-new-strip-callsign', 'efsp-create-strip-btn', 'efsp-create-strip-msg',
    'efsp-create-strip-type', 'efsp-create-strip-stereo', 'efsp-dot-command-input',
    'efsp-dot-command-preview', 'efsp-mutation-error', 'efsp-mutation-warning',
    'efsp-connection-banner']) {
    els[id] = makeElement(id.endsWith('-btn') ? 'button' : id.includes('role') || id.includes('type') || id.includes('stereo') ? 'select' : 'input');
  }

  globalThis.document.getElementById = (id) => els[id] || null;
  globalThis.document.createElement = makeElement;

  // The DD1801 lookup and the route table are fetches: the stubbed fetch answers both, so a test can
  // assert the lookup was NOT consulted, and the table is "what the server returns" at the time.
  let fetches = 0;
  let currentRoutes = stereoRoutes;
  const lookup = lookupSpy || (async () => ({ found: false }));
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.startsWith('/api/stereo-routes')) { fetches += 1; return { ok: true, json: async () => ({ ok: true, routes: currentRoutes }) }; }
    if (u.startsWith('/api/flight-plan-lookup/')) {
      const result = await lookup(decodeURIComponent(u.slice('/api/flight-plan-lookup/'.length)));
      return { ok: true, json: async () => result };
    }
    return { ok: false, json: async () => ({}) };
  };

  const g = freshGraph();
  (await g.import('panels/efsp/facility-topology.js')).setFacilityTopology(shippedTopology()); // the snapshot's directory
  const state = await g.import('panels/efsp/efsp-state.js');
  const ws = await g.import('panels/efsp/efsp-ws.js');
  const panel = await panelFacade(g);
  ws.setEfspSender('_sendEfsp', () => {});
  for (const p of signedOn) ws.sendEfspSetPositions(p === 'CTR' ? 'CENTER' : p.startsWith('CV_') ? 'CARRIER' : 'INCIRLIK', [p]); // getActingPositions() = signedOn
  ws.setEfspSender('sendEfspCreateStrip', (actingPositionId, op, facilityId) => { sent.push({ actingPositionId, op, facilityId }); return 'mid'; });
  ws.setEfspSender('sendEfspMutation', () => 'mid');

  // §3.6's duplicate-origination guard reads the live Strips for a callsign; `liveStrips` lets a test
  // say "this callsign is already working somewhere" with real Strips of one real flight.
  const live = liveStrips.map((l, i) => ({
    stripId: `live-${i}`, cid: `00${i}`, flightDataId: 'f-live', rev: 1, stripType: 'DEPARTURE', state: 'PROPOSED', bayId: 'x', rackId: 'main', orderKey: 'V',
    annotations: {}, flags: {}, coordination: null, tofiCoordination: null, airspaceEntry: null, ...l,
  }));
  const liveFlightDataList = live.length ? [{ flightDataId: 'f-live', rev: 1, identity: { callsign: 'VIPER11' }, filed: {}, assigned: {}, military: {} }] : [];
  state.applyEfspSnapshot({ strips: live, flightDataList: liveFlightDataList, positions: [], bays, // the create-strip origins read their Bays (create-strip-origins.js)
    airspaces: [], correlations: [] });
  panel.initEfspPanel();
  return {
    els, sent, sandbox: panel,
    fetchCount: () => fetches,
    setServerRoutes: (next) => { currentRoutes = next; },
  };
}

/** Lets the fire-and-forget fetch in _loadStereoRoutes() land. */
async function mounted0(m) {
  const mm = await m;
  return new Promise(resolve => setImmediate(() => resolve(mm)));
}

/** The panel, after _loadStereoRoutes()'s fire-and-forget fetch has landed. */
function mounted(opts) {
  return mounted0(mountPanel(opts));
}

// ── the picker ───────────────────────────────────────────────────────────

test('with no table installed the picker stays in place, disabled and empty, with no text (H134, LT-Q2)', async () => {
  // The SHIPPED state: config/efsp-stereo-routes.json is empty. The toolbar keeps its shape; the picker says nothing.
  const { els } = await mounted({ stereoRoutes: [] });
  const select = els['efsp-create-strip-stereo'];
  assert.equal(select.hidden, false);
  assert.equal(select.disabled, true);
  assert.equal(select.children.length, 0);
});

test('with a table installed the picker appears, blank-first, one option per route', async () => {
  const { els } = await mounted();
  const select = els['efsp-create-strip-stereo'];
  assert.equal(select.hidden, false);
  assert.equal(select.disabled, false);
  assert.deepEqual(select.children.map(o => o.value), ['', 'PACK 1', 'PACK 2']);
  // The name only (decisions.md H138 U4): the description stays in the file and is never shown.
  assert.equal(select.children[1].textContent, 'PACK 1');
  assert.equal(select.children[2].textContent, 'PACK 2');
});

test('the picker is hidden for an origin that cannot use a canned route', async () => {
  // CTR originates ARRIVAL Strips, whose filed shape is originAirport/
  // arrivalFix/estimatedArrivalTimeUtc — nothing a departure route seeds.
  const { els } = await mounted({ signedOn: ['CTR'] });
  assert.equal(els['efsp-create-strip-stereo'].hidden, true);
});

// ── filing from the toolbar ──────────────────────────────────────────────

test('picking a stereo and pressing New Strip files by short name', async () => {
  const { els, sent } = await mounted();
  els['efsp-new-strip-callsign'].value = 'PACK11';
  els['efsp-create-strip-stereo'].value = 'PACK 1';
  for (const fn of els['efsp-create-strip-btn']._listeners.click) await fn({});

  assert.equal(sent.length, 1);
  assert.equal(sent[0].op.kind, 'CreateStrip');
  assert.equal(sent[0].op.flightData.callsign, 'PACK11');
  assert.equal(sent[0].op.flightData.stereoRouteName, 'PACK 1');
  // Route/altitude/airports are ABSENT, not blank — an empty string would
  // count as an explicit value server-side and beat the table's expansion.
  for (const key of ['route', 'requestedAltitude', 'departureAirport', 'destinationAirport']) {
    assert.equal(key in sent[0].op.flightData, false, `${key} should be left to the server`);
  }
});

test('a picked stereo skips the DD1801 lookup entirely rather than racing it', async () => {
  let lookups = 0;
  const { els, sent } = await mounted({ lookupSpy: async () => { lookups += 1; return { found: false }; } });
  els['efsp-new-strip-callsign'].value = 'PACK11';
  els['efsp-create-strip-stereo'].value = 'PACK 1';
  for (const fn of els['efsp-create-strip-btn']._listeners.click) await fn({});
  assert.equal(lookups, 0, 'the flight-plan lookup should not have been consulted');
  assert.equal(sent.length, 1);
});

test('with no stereo picked, the existing flight-plan pre-fill path is untouched', async () => {
  let lookups = 0;
  const { els, sent } = await mounted({
    lookupSpy: async () => { lookups += 1; return { found: true, seed: { route: 'DCT', requestedAltitude: '250' } }; },
  });
  els['efsp-new-strip-callsign'].value = 'VIPER1';
  els['efsp-create-strip-stereo'].value = '';
  for (const fn of els['efsp-create-strip-btn']._listeners.click) await fn({});
  assert.equal(lookups, 1);
  assert.equal(sent[0].op.flightData.route, 'DCT');
  assert.equal(sent[0].op.flightData.stereoRouteName, undefined);
});

test('a plan from an old SOT answer: CreateStrip says "filed plan as of hh:mmZ" (DES-SSOT-P04 §5.3)', async () => {
  const { els, sent } = await mounted({
    lookupSpy: async () => ({ found: true, seed: { route: 'DCT' }, old: true, asOf: '2026-11-30T12:05:00.000Z' }),
  });
  els['efsp-new-strip-callsign'].value = 'VIPER1';
  els['efsp-create-strip-stereo'].value = '';
  for (const fn of els['efsp-create-strip-btn']._listeners.click) await fn({});
  assert.equal(sent[0].op.flightData.route, 'DCT');
  assert.equal(els['efsp-create-strip-msg'].textContent, 'Creating (filed plan as of 12:05Z)…');
});

test('a plan from a fresh answer keeps today\'s note', async () => {
  const { els } = await mounted({ lookupSpy: async () => ({ found: true, seed: { route: 'DCT' } }) });
  els['efsp-new-strip-callsign'].value = 'VIPER1';
  els['efsp-create-strip-stereo'].value = '';
  for (const fn of els['efsp-create-strip-btn']._listeners.click) await fn({});
  assert.equal(els['efsp-create-strip-msg'].textContent, 'Creating (flight plan found)…');
});

test('the picker resets after a filing, so the next Strip is not silently on the same route', async () => {
  const { els } = await mounted();
  els['efsp-new-strip-callsign'].value = 'PACK11';
  els['efsp-create-strip-stereo'].value = 'PACK 1';
  for (const fn of els['efsp-create-strip-btn']._listeners.click) await fn({});
  assert.equal(els['efsp-create-strip-stereo'].value, '');
});

// ── .stereo ──────────────────────────────────────────────────────────────

async function runDotCommand(m, line) {
  m.els['efsp-dot-command-input'].value = line;
  for (const fn of m.els['efsp-dot-command-input']._listeners.keydown) await fn({ key: 'Enter' });
}

test('.stereo PACK1 VIPER11 files a Strip, resolving the name the controller actually typed', async () => {
  const m = await mounted();
  await runDotCommand(m, '.stereo pack1 VIPER11');
  assert.equal(m.sent.length, 1);
  assert.equal(m.sent[0].op.flightData.callsign, 'VIPER11');
  // The canonical spelling goes over the wire, not `pack1`.
  assert.equal(m.sent[0].op.flightData.stereoRouteName, 'PACK 1');
  // Byte-identical to what the button sends for the same origin, including
  // OPS's `stripType: undefined` (`board/ops/create-strip.js` defaults an absent stripType to
  // DEPARTURE). Two filing surfaces, one op — worth pinning, because the
  // easy mistake here is for the keyboard path to drift into sending
  // something subtly different from the pointer path.
  assert.equal(m.sent[0].op.stripType, undefined);
  assert.equal(m.sent[0].actingPositionId, 'OPS');
  assert.equal(m.sent[0].op.bayId, 'ops-proposed');
  assert.equal(m.sent[0].facilityId, 'INCIRLIK');
});

test('.stereo with an unknown route name says so in the preview and sends nothing', async () => {
  const m = await mounted();
  await runDotCommand(m, '.stereo PACK9 VIPER11');
  assert.equal(m.sent.length, 0);
  assert.match(m.els['efsp-dot-command-preview'].textContent, /PACK9 is not a configured stereo route/);
});

test('.stereo with a missing callsign explains the form instead of guessing one', async () => {
  const m = await mounted();
  await runDotCommand(m, '.stereo PACK1');
  assert.equal(m.sent.length, 0);
  assert.match(m.els['efsp-dot-command-preview'].textContent, /needs a route name and a callsign/);
});

test('.stereo refuses a malformed callsign client-side, same rule the button applies', async () => {
  const m = await mounted();
  await runDotCommand(m, '.stereo PACK1 TOOLONGCS');
  assert.equal(m.sent.length, 0);
  assert.match(m.els['efsp-dot-command-preview'].textContent, /not a valid callsign/);
});

test('.stereo refuses when the signed-on Position cannot originate a DEPARTURE Strip', async () => {
  const m = await mounted({ signedOn: ['CTR'] });
  await runDotCommand(m, '.stereo PACK1 VIPER11');
  assert.equal(m.sent.length, 0);
  assert.match(m.els['efsp-dot-command-preview'].textContent, /DEPARTURE/);
});

test('.stereo refuses when no origin Position is signed on at all', async () => {
  const m = await mounted({ signedOn: [] });
  await runDotCommand(m, '.stereo PACK1 VIPER11');
  assert.equal(m.sent.length, 0);
  assert.match(m.els['efsp-dot-command-preview'].textContent, /OPS, AP or CTR only/);
});

test('every other dot-command verb still works — .stereo did not shadow the selection guard', async () => {
  // .stereo returns early, above the selected-Strip guard, exactly as .find
  // does. A regression here would look like .drop/.undo silently doing
  // nothing, which is the failure mode this whole file exists to catch.
  const m = await mounted({ bays: [] }); // no Bays: .find draws no Position tab the DOM stub cannot hold
  await runDotCommand(m, '.find VIPER');
  await runDotCommand(m, '.drop no strip selected');
  assert.equal(m.sent.length, 0); // nothing selected, so nothing dispatched — and no throw
});

// ── the two defects the scenario walk turned up ──────────────────────────

test('.stereo honours §3.6\'s duplicate-origination guard — it used to skip it', async () => {
  // The original justification was that typing a verb, a route name and a
  // callsign is explicit enough. Wrong: the guard is not about how
  // deliberate the request was, it is about a replica already live at
  // another Facility that should be ACCEPTed, not re-originated.
  const m = await mounted({ liveStrips: [{ facilityId: 'CENTER', ownerPositionId: 'CTR' }] });
  return Promise.resolve().then(async () => {
    await runDotCommand(m, '.stereo PACK1 VIPER11');
    assert.equal(m.sent.length, 0, 'the first attempt warns instead of creating');
    assert.match(m.els['efsp-dot-command-preview'].textContent, /already has a live Strip at CENTER\/CTR/);

    // Repeating the command confirms, the same way a second button press does.
    await runDotCommand(m, '.stereo PACK1 VIPER11');
    assert.equal(m.sent.length, 1);
  });
});

test('the duplicate latch is shared with the button — confirming on one surface confirms on both', async () => {
  const m = await mounted({ liveStrips: [{ facilityId: 'INCIRLIK', ownerPositionId: 'OPS' }] });
  return Promise.resolve().then(async () => {
    await runDotCommand(m, '.stereo PACK1 VIPER11');   // warns, latches VIPER11
    assert.equal(m.sent.length, 0);
    m.els['efsp-new-strip-callsign'].value = 'VIPER11';
    m.els['efsp-create-strip-stereo'].value = 'PACK 1';
    for (const fn of m.els['efsp-create-strip-btn']._listeners.click) await fn({});
    assert.equal(m.sent.length, 1, 'the button honours the warning the dot-command already gave');
  });
});

test('a fresh snapshot refetches the route table — a crc-sync restart is the only way it changes', async () => {
  // Fetched once at panel init, the picker went stale after a squadron edited
  // the table and restarted the service, and stayed stale until the whole app
  // was reloaded. A snapshot is exactly the "the server may have restarted"
  // signal, so it is the right trigger.
  const m = await mounted();
  assert.equal(m.fetchCount(), 1);
  assert.deepEqual(m.els['efsp-create-strip-stereo'].children.map(o => o.value), ['', 'PACK 1', 'PACK 2']);

  m.setServerRoutes([{ name: 'PACK 3', route: 'LTAG DCT CHARLIE' }]);
  m.sandbox.reloadEfspStereoRoutes();
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(m.fetchCount(), 2);
  assert.deepEqual(m.els['efsp-create-strip-stereo'].children.map(o => o.value), ['', 'PACK 3']);
});

test('a burst of snapshots does not stack fetches — the in-flight latch holds', async () => {
  const m = await mounted();
  for (let i = 0; i < 5; i += 1) m.sandbox.reloadEfspStereoRoutes();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(m.fetchCount(), 2, 'one init fetch plus one for the burst');
});

// ── the carrier (live test U18, docs/adr/0137) ──────────────────────────

test('the Marshal creates a recovery and PriFly a launch by side number alone, no flight-plan lookup (crc-sync docs/adr/0156)', async () => {
  let lookups = 0;
  const sentAll = [];
  for (const pos of ['CV_MARSHAL', 'CV_PRIFLY']) {
    const { els, sent } = await mounted({ signedOn: [pos], lookupSpy: async () => { lookups += 1; return { found: false }; } });
    assert.equal(els['efsp-create-strip-btn'].disabled, false, pos);
    assert.equal(els['efsp-create-strip-type'].hidden, true, `${pos}: one origin, no choice`);
    assert.equal(els['efsp-create-strip-stereo'].hidden, true);
    assert.equal(els['efsp-new-strip-callsign'].placeholder, 'SIDE');
    els['efsp-new-strip-callsign'].value = '140';
    for (const fn of els['efsp-create-strip-btn']._listeners.click) await fn({});
    sentAll.push(...sent);
  }
  assert.equal(lookups, 0);
  assert.deepEqual(sentAll.map(x => [x.actingPositionId, x.facilityId, x.op.bayId, x.op.stripType, x.op.flightData]), [
    ['CV_MARSHAL', 'CARRIER', 'cv-marshal-stack', 'CV_RECOVERY', { sideNumber: '140' }],
    ['CV_PRIFLY', 'CARRIER', 'cv-prifly-launch', 'CV_LAUNCH', { sideNumber: '140' }],
  ]);
});

test('a carrier create without a side number is not sent, and says why', async () => {
  const { els, sent } = await mounted({ signedOn: ['CV_MARSHAL'] });
  els['efsp-new-strip-callsign'].value = '';
  for (const fn of els['efsp-create-strip-btn']._listeners.click) await fn({});
  assert.equal(sent.length, 0);
  assert.match(els['efsp-create-strip-msg'].textContent, /side number/);
});

test('departure control and the approach lanes originate no Strip', async () => {
  for (const p of ['CV_DEP', 'CV_APP1']) {
    const { els } = await mounted({ signedOn: [p] });
    assert.equal(els['efsp-create-strip-btn'].disabled, true, p);
  }
});
