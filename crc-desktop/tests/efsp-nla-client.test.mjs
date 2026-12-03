/* Unit tests for the client-side NLA label table and the 400ms double-tap /
   30s Undo window logic (efsp-nla.js), using an injected fake `now` rather
   than real timers — same discipline as los-math.test.mjs. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as serverConfig from "./helpers/server-config.mjs";
import { shippedTopology } from './helpers/topology-fixture.mjs';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';

import * as c from '../app/public/js/panels/efsp/efsp-nla.js';
import {
  NLA_LABELS, nlaLabelFor, DOUBLE_TAP_MS,
  isWithinDoubleTapWindow,
  DEFAULT_STALE_THRESHOLD_SECONDS, isEfspBoardStale,
  STATE_OWNERS_BY_STRIP_TYPE, DEPARTURE_STATE_OWNERS, ARRIVAL_STATE_OWNERS, OVERFLIGHT_STATE_OWNERS, MISSION_STATE_OWNERS, canActOnState,
} from '../app/public/js/panels/efsp/efsp-nla.js';

const require = createRequire(import.meta.url);
// canActOnState reads the acting Position's role from the snapshot's topology (DES-ROLES §4.2).
setFacilityTopology(shippedTopology());


test('every DEPARTURE lifecycle state except DROPPED has a label', () => {
  for (const state of ['PROPOSED', 'PENDING_CLEARANCE', 'CLEARED', 'READY', 'TAXI', 'RUNWAY_QUEUE', 'LUAW', 'DEPARTED', 'HANDED_OFF']) {
    assert.ok(nlaLabelFor(state), state);
  }
  assert.equal(nlaLabelFor('DROPPED'), null); // terminal, no NLA
});

test('nlaLabelFor returns null for an unknown state rather than throwing', () => {
  assert.equal(nlaLabelFor('NOT_A_STATE'), null);
});

test('DEPARTED\'s table label names no receiver: the press names the one the server resolves (DES-ROLES §4.7)', () => {
  assert.equal(NLA_LABELS.DEPARTURE.DEPARTED, 'Hand Off…');
});

// ── ARRIVAL lifecycle (Phase 2, docs/adr/0008) ──────────────────────────

test('every ARRIVAL lifecycle state except DROPPED has a label', () => {
  for (const state of ['INBOUND', 'HANDED_TO_TOWER', 'FINAL', 'LANDED', 'TAXI_IN']) {
    assert.ok(nlaLabelFor(state, 'ARRIVAL'), state);
  }
  assert.equal(nlaLabelFor('DROPPED', 'ARRIVAL'), null);
});

test('nlaLabelFor defaults to the DEPARTURE table when no role is given', () => {
  assert.equal(nlaLabelFor('PROPOSED'), nlaLabelFor('PROPOSED', 'DEPARTURE'));
});

test('nlaLabelFor keeps DEPARTURE and ARRIVAL labels for the same state string entirely separate — e.g. neither role leaks the other\'s label for a state name they happen to share, like DROPPED', () => {
  assert.equal(nlaLabelFor('DROPPED', 'DEPARTURE'), null);
  assert.equal(nlaLabelFor('DROPPED', 'ARRIVAL'), null);
});

test('nlaLabelFor returns null for an unknown role rather than throwing', () => {
  assert.equal(nlaLabelFor('PROPOSED', 'NOT_A_STRIP_TYPE'), null);
});

// ── MISSION lifecycle (WP4A second slice) ────────────────────────────────

test('every MISSION lifecycle state except DROPPED has a label', () => {
  for (const state of ['TASKED', 'AIRBORNE', 'ON_STATION', 'OFF_STATION', 'RTB']) {
    assert.ok(nlaLabelFor(state, 'MISSION'), state);
  }
  assert.equal(nlaLabelFor('DROPPED', 'MISSION'), null);
});

// ── Double-tap guard ─────────────────────────────────────────────────────

test('isWithinDoubleTapWindow is true just under 400ms after the last invoke', () => {
  assert.equal(isWithinDoubleTapWindow(1000, 1000 + DOUBLE_TAP_MS - 1), true);
});

test('isWithinDoubleTapWindow is false at exactly 400ms and beyond', () => {
  assert.equal(isWithinDoubleTapWindow(1000, 1000 + DOUBLE_TAP_MS), false);
  assert.equal(isWithinDoubleTapWindow(1000, 1000 + DOUBLE_TAP_MS + 1), false);
});

test('isWithinDoubleTapWindow is false when there was no prior invoke (null)', () => {
  assert.equal(isWithinDoubleTapWindow(null, 5000), false);
});

// ── Board staleness (guide §5.6 rule 5) ─────────────────────────────────

test('isEfspBoardStale is false just under the threshold since the last heartbeat', () => {
  assert.equal(isEfspBoardStale(1000, 1000 + DEFAULT_STALE_THRESHOLD_SECONDS * 1000 - 1), false);
});

test('isEfspBoardStale is true at exactly the threshold and beyond', () => {
  assert.equal(isEfspBoardStale(1000, 1000 + DEFAULT_STALE_THRESHOLD_SECONDS * 1000), true);
  assert.equal(isEfspBoardStale(1000, 1000 + DEFAULT_STALE_THRESHOLD_SECONDS * 1000 + 1), true);
});

test('isEfspBoardStale is false when no heartbeat has ever arrived (null) — not-yet-connected is not "stale"', () => {
  assert.equal(isEfspBoardStale(null, 999999), false);
});

test('isEfspBoardStale respects a custom threshold', () => {
  assert.equal(isEfspBoardStale(1000, 1000 + 4999, 5), false);
  assert.equal(isEfspBoardStale(1000, 1000 + 5000, 5), true);
});

// ── canActOnState (guide §3.4 "normally owned by", docs/adr/0010) ───────
// Client-side mirror of permission.js's STATE_OWNERS_BY_STRIP_TYPE — a UX
// convenience so the NLA button can render disabled BEFORE a click, not
// the enforcement itself (the server is authoritative, see `board/ops/invoke-nla.js`).

test('canActOnState has exactly three parameters, same shape as the server-side check', () => {
  assert.equal(canActOnState.length, 3);
});

test('the exact hazard this exists to prevent: OPS is NOT authorized for PENDING_CLEARANCE or CLEARED, even though it may still own the Strip', () => {
  assert.equal(canActOnState('OPS', 'DEPARTURE', 'PENDING_CLEARANCE'), false);
  assert.equal(canActOnState('OPS', 'DEPARTURE', 'CLEARED'), false);
  assert.equal(canActOnState('CD', 'DEPARTURE', 'PENDING_CLEARANCE'), true);
  assert.equal(canActOnState('CD', 'DEPARTURE', 'CLEARED'), true);
});

test('OPS is authorized for PROPOSED (its own state)', () => {
  assert.equal(canActOnState('OPS', 'DEPARTURE', 'PROPOSED'), true);
});

test('READY is GC\'s alone (HELD left DEPARTURE, docs/adr/0174)', () => {
  assert.equal(canActOnState('GC', 'DEPARTURE', 'READY'), true);
  assert.equal(canActOnState('CD', 'DEPARTURE', 'READY'), false);
  assert.equal(canActOnState('CD', 'DEPARTURE', 'HELD'), false);
});

test('ARRIVAL states use their own independent table', () => {
  assert.equal(canActOnState('AP', 'ARRIVAL', 'INBOUND'), true);
  assert.equal(canActOnState('GC', 'ARRIVAL', 'TAXI_IN'), true);
  assert.equal(canActOnState('OPS', 'ARRIVAL', 'INBOUND'), false);
});

test('canActOnState returns false for an unknown state, role, or Position, never a throw', () => {
  assert.equal(canActOnState('LC', 'DEPARTURE', 'DROPPED'), false);
  assert.equal(canActOnState('OPS', 'DEPARTURE', 'NOT_A_STATE'), false);
  assert.equal(canActOnState('OPS', 'OVERFLIGHT', 'PROPOSED'), false);
  assert.equal(canActOnState('NOT_A_POSITION', 'DEPARTURE', 'PROPOSED'), false);
});

test('MISSION states use their own independent table (WP4A second slice)', () => {
  assert.equal(canActOnState('TAC_C2', 'MISSION', 'TASKED'), true);
  assert.equal(canActOnState('GCI', 'MISSION', 'ON_STATION'), true);
  assert.equal(canActOnState('AIC', 'MISSION', 'TASKED'), false);
  assert.equal(canActOnState('JTAC', 'MISSION', 'TASKED'), false);
});

test('this client mirror stays in lockstep with the real, authoritative server table (permission.js) — this is a UX convenience, not a second source of truth, so drift here would be silently misleading, not just cosmetic', () => {
  // Both sides name roles (DES-ROLES §4.2): a role table against a role table.
  const server = serverConfig.permission;
  assert.deepEqual(STATE_OWNERS_BY_STRIP_TYPE, server.STATE_OWNERS_BY_STRIP_TYPE);
  assert.deepEqual(DEPARTURE_STATE_OWNERS, server.DEPARTURE_STATE_OWNERS);
  assert.deepEqual(ARRIVAL_STATE_OWNERS, server.ARRIVAL_STATE_OWNERS);
  assert.deepEqual(OVERFLIGHT_STATE_OWNERS, server.OVERFLIGHT_STATE_OWNERS);
  assert.deepEqual(MISSION_STATE_OWNERS, server.MISSION_STATE_OWNERS);
});

test('a VFR strip has no state owners: its holder works it, on both sides (crc-sync docs/adr/0146)', () => {
  assert.deepEqual(STATE_OWNERS_BY_STRIP_TYPE.VFR, {});
  for (const id of ['LC', 'AP', 'OPS']) {
    assert.equal(canActOnState(id, 'VFR', 'TRACKED'), serverConfig.permission.canActOnState(id, 'VFR', 'TRACKED'), id);
  }
  assert.equal(canActOnState('AP', 'VFR', 'DROPPED'), false);
});

// crc-sync's docs/adr/0156: the carrier's strip types. The server tables are authoritative; these are the mirrors.
test('the carrier state owners and handoff table mirror the server exactly', () => {
  // Both sides name roles (DES-ROLES §4.2): CV_APP is the role of both approach lanes.
  const server = serverConfig.permission;
  const transfers = require('../../crc-sync/src/efsp/carrier/handoffs.js');
  assert.deepEqual(c.LAUNCH_STATE_OWNERS, server.LAUNCH_STATE_OWNERS);
  assert.deepEqual(c.RECOVERY_STATE_OWNERS, server.RECOVERY_STATE_OWNERS);
  assert.deepEqual(c.FINAL_STATE_OWNERS, server.STATE_OWNERS_BY_STRIP_TYPE.FINAL);
  assert.deepEqual(Object.keys(c.CARRIER_HANDOFFS).sort(), Object.keys(transfers.CARRIER_HANDOFFS).sort());
  for (const [kind, row] of Object.entries(transfers.CARRIER_HANDOFFS)) {
    const m = c.CARRIER_HANDOFFS[kind];
    assert.equal(m.label, row.label, kind);
    assert.equal(m.trigger, row.trigger, kind);
    assert.deepEqual(m.from, [...row.from], kind);
    assert.deepEqual(m.cases, [...row.cases], kind);
    assert.equal(m.caseOf, row.caseOf, kind);
  }
});

test('every carrier state has its plain button label (docs/adr/0156); a drop reads DROP; a handoff names itself', () => {
  const nlaServer = require('../../crc-sync/src/efsp/nla.js');
  for (const stripType of ['CV_LAUNCH', 'CV_RECOVERY']) {
    for (const state of nlaServer.STATES_BY_STRIP_TYPE[stripType]) {
      if (state === 'DROPPED') continue;
      assert.ok(c.nlaLabelFor(state, stripType), `${stripType}/${state}`);
    }
  }
  const L = (stripType, state, nla) => c.nlaButtonLabel({ stripType, state, nla });
  assert.equal(L('CV_RECOVERY', 'STACK', { toState: 'COMMENCED', carrierHandoff: 'COMMENCE' }), 'COMMENCE');
  assert.equal(L('CV_RECOVERY', 'COMMENCED', { toState: 'FINAL_APPROACH', carrierHandoff: 'TO_APPROACH' }), 'TO APPR');
  assert.equal(L('CV_RECOVERY', 'FINAL_APPROACH', { toState: 'DIRTY' }), 'DIRTY UP');
  assert.equal(L('CV_RECOVERY', 'DIRTY', { toState: 'BULLSEYE' }), 'FLY BULLS');
  // crc-sync docs/adr/0157: TRAPPED is the NLA after FLY BULLS, in the pattern and at Signal Charlie
  for (const s of ['BULLSEYE', 'CV_PATTERN']) assert.equal(L('CV_RECOVERY', s, { toState: 'ON_DECK', transferTo: 'CV_PRIFLY', carrierHandoff: 'TRAPPED' }), 'TRAPPED', s);
  assert.equal(L('CV_RECOVERY', 'STACK', { toState: 'SIGNAL_CHARLIE', carrierHandoff: 'CASE_I_TO_PRIFLY' }), 'SGNL C');
  assert.equal(L('CV_RECOVERY', 'SIGNAL_CHARLIE', { toState: 'ON_DECK', carrierHandoff: 'CASE_I_TRAPPED' }), 'TRAPPED');
  assert.equal(L('CV_RECOVERY', 'CV_PATTERN', { inhibited: 'no receiving Position present' }), 'TRAPPED', 'inhibited: still labelled');
  assert.equal(L('CV_LAUNCH', 'ON_DECK', { toState: 'DROPPED', also: [{ carrierHandoff: 'LAUNCH_TO_MARSHAL', toState: 'STACK' }] }), 'DROP', 'Case I on deck');
  assert.equal(L('CV_LAUNCH', 'ON_DECK', { toState: 'CV_AIRBORNE', carrierHandoff: 'LAUNCH_TO_DEPARTURE' }), 'LAUNCHED');
  assert.equal(L('CV_LAUNCH', 'CV_AIRBORNE', { toState: 'KILO' }), 'KILO');
  assert.equal(L('DEPARTURE', 'CLEARED', { toState: 'READY' }), 'PBCK / TO GC');
});

test('FINAL BOLTER_WAVEOFF: an airfield\'s missed approach goes back to AP (H137 LT-PQ1 a); parity with crc-sync final.js', async () => {
  const c = await import('../app/public/js/panels/efsp/efsp-nla.js');
  const { computeFinalNla } = require('../../crc-sync/src/efsp/authority/strip-types/final.js');
  // The receiver is the facility files' (docs/adr/0172 §3): Incirlik's AP and GC, from its PAR.
  const { shippedNlaCtx } = await import('../../crc-sync/tests/helpers/nla-ctx.mjs');
  const parCtx = shippedNlaCtx('INCIRLIK', 'PAR');
  const airfield = computeFinalNla({ state: 'BOLTER_WAVEOFF' }, null, 0, parCtx);
  assert.deepEqual(airfield, { toState: 'INBOUND', transferTo: 'AP' });
  assert.equal(c.nlaButtonLabel({ stripType: 'FINAL', state: 'BOLTER_WAVEOFF', nla: airfield }), 'Back to AP');
  assert.equal(c.nlaButtonLabel({ stripType: 'FINAL', state: 'ON_FINAL', nla: { toState: 'TAXI_IN', transferTo: 'GC' } }), 'Landed');
  assert.equal(c.nlaButtonLabel({ stripType: 'FINAL', state: 'BOLTER_WAVEOFF', nla: { inhibited: 'x', transferTargets: ['AP'] } }), 'Back to AP');
  assert.equal(c.nlaButtonLabel({ stripType: 'FINAL', state: 'BOLTER_WAVEOFF', nla: { inhibited: 'x', transferTargets: [] } }), 'Back…');
  assert.equal(c.nlaButtonLabel({ stripType: 'FINAL', state: 'BOLTER_WAVEOFF' }), 'Back…', 'no nla: no receiver guessed');
  for (const state of Object.keys(c.TRANSFER_PRESS_VERBS.FINAL)) {
    assert.ok(computeFinalNla({ state }, null, 0, parCtx).transferTo, `${state} is a transfer at an airfield`);
  }
});
