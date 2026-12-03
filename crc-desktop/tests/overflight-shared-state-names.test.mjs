// docs/adr/0087 (questions-round3 Q3-35, lane brief T1): INBOUND and HANDED_OFF
// are state names of three strip types now (ARRIVAL/OVERFLIGHT, DEPARTURE/OVERFLIGHT).
// Any code that compares a bare state without its strip type is wrong for one of them.
// This pins the set of source files that name those two states and why each one
// is safe; a NEW file naming one (a scope label, a geojson layer, a conformance
// rule) fails here until someone decides it is strip-type-aware.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const REPO = path.join(__dirname, '..', '..');
const ROOTS = ['crc-sync/src', 'crc-desktop/app/public/js', 'crc-desktop/app/server.js', 'crc-desktop/main.js'];

// file -> why it is safe
const ALLOWED = {
  'crc-sync/src/efsp/nla.js': 'per-Role state tables and per-Role NLA functions',
  'crc-sync/src/efsp/authority/index.js': 'comments on the Role-keyed COORDINATION_/TOFI_ELIGIBLE_STATES, composed from the Role families',
  'crc-sync/src/efsp/authority/op-kinds.js': 'a comment: ConvertToArrival is a DEPARTURE Strip at HANDED_OFF (Role named)',
  'crc-sync/src/efsp/nla-handoff.js': 'comments on a DEPARTURE Strip going to HANDED_OFF on its cross-Facility handoff (strip type named; the code reads the NLA result, not a bare state)',
  'crc-sync/src/efsp/receipt-bay.js': 'a comment on the Marshal holding an ARRIVAL at INBOUND (strip type named; the code places by the minted replica, not a bare state)',
  'crc-desktop/app/public/js/panels/efsp/panel/create-strip-origins.js': 'each origin row pairs INBOUND with its stripType ARRIVAL, the Bay found by impliesState for that type (Role-aware by construction)',
  'crc-desktop/app/public/js/panels/efsp/release/release-rules.js': 'a Bay descriptor test: the departures Bay is impliesState HANDED_OFF with no holdsStripType (an overflight Bay holds its type), never a Strip state read',
  'crc-sync/src/efsp/authority/strip-types/departure.js': 'the DEPARTURE Role family: its own states, owners and NLA',
  'crc-sync/src/efsp/authority/strip-types/arrival.js': 'the ARRIVAL Role family: its own states, owners and NLA',
  'crc-sync/src/efsp/authority/strip-types/overflight.js': 'the OVERFLIGHT Role family: its own states, owners, NLA and replica/sender states',
  'crc-sync/src/efsp/authority/positions/carrier.js': 'replicaOnReceipt is keyed by Role (ARRIVAL at INBOUND is minted a MARSHAL Strip at IN_STACK at the Marshal, ADR 0101)',
  'crc-sync/src/efsp/authority/positions/civil-atc.js': 'replicaOnReceipt is keyed by Role and strip type (an ARRIVAL at INBOUND reaches the tower as HANDED_TO_TOWER, ruling 2026-12-03)',
  'crc-sync/src/efsp/topology-grants.js': 'comments only (a tower holding an OVERFLIGHT at INBOUND, strip type named); the code reads replicaOnReceipt and the state owners per strip type',
  'crc-sync/src/efsp/authority/positions/incirlik-military.js': 'ownsStates is keyed by Role ({ ARRIVAL: [\'INBOUND\'] })',
  'crc-sync/src/efsp/board/ops/invoke-nla.js': 'comments only (moved from board-store.js); the transitions come from the Role family tables',
  'crc-sync/src/efsp/board/strip-ops.js': 'comments only (moved from board-store.js)',
  'crc-sync/src/efsp/board/ops/create-strip.js': 'a comment only (the old ARRIVAL-or-PROPOSED binary); the initial state comes from the Role family (moved from board-store.js)',
  'crc-sync/src/efsp/board/ops/divert.js': 'Divert is keyed by Role: DIVERTABLE names the states per Role (ADR 0111)',
  'crc-desktop/app/public/js/panels/efsp/divert-rules.js': 'DIVERTABLE_STATES is keyed by Role (mirror of the server table)',
  'crc-sync/src/efsp/board/ops/convert-to-arrival.js': 'ConvertToArrival checks the Role (moved from board-store.js)',
  'crc-sync/src/efsp/board/placement.js': 'comments only (the nlaCtx context and stripTypeBayFor\'s Role Bay rule); stripTypeBayFor keeps an OVERFLIGHT out of ARRIVAL\'s Bays by Role',
  'crc-sync/src/efsp/board/coordination.js': 'a comment only (the replica carries the sender\'s Role/EfspState); the tables it reads are passed in, keyed by Role',
  'crc-sync/src/efsp/surveillance-hints.js': 'EXPECTS is keyed by Role',
  'crc-sync/src/efsp/wire/skeleton.js': 'the word INBOUND in a comment about messages',
  'crc-desktop/app/public/js/panels/efsp/sfa-state.js': 'the Hand off to PAR button is offered only to stripType === ARRIVAL at INBOUND (the guard is on the same line)',
  'crc-sync/src/efsp/par-final.js': 'CONVERSIONS is keyed by Role: PAR_HANDOFF names stripType ARRIVAL with state INBOUND, MISSED_APPROACH toStripType ARRIVAL with toState INBOUND, and conversionFor matches both (docs/adr/0117, H137)',
  'crc-sync/src/efsp/board/ops/final-call.js': 'the MISSED_APPROACH call reads its receiving Position from ARRIVAL_STATE_OWNERS by the conversion\'s toState, so its INBOUND is ARRIVAL\'s (H137 LT-PQ1 a)',
  'crc-sync/src/efsp/authority/strip-types/final.js': 'FINAL\'s airfield BOLTER_WAVEOFF NLA is a transfer to AP whose MISSED_APPROACH conversion (par-final.js) makes the Strip an ARRIVAL, so its INBOUND is ARRIVAL\'s (H137 LT-PQ1 a)',
  'crc-desktop/app/public/js/panels/efsp/efsp-nla.js': 'per-Role tables',
  'crc-desktop/app/public/js/panels/efsp/runway-status-rules.js': 'keyed by Role / guarded by stripType === ARRIVAL',
  'crc-desktop/app/public/js/panels/efsp/bay/popovers/airspace-entry.js': 'guarded by stripType === DEPARTURE (moved from bay-view.js)',
};

function* walk(p) {
  const abs = path.join(REPO, p);
  if (fs.statSync(abs).isFile()) { yield p; return; }
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue;
    const rel = path.join(p, e.name);
    if (e.isDirectory()) yield* walk(rel);
    else if (e.name.endsWith('.js')) yield rel;
  }
}

test('only the audited source files name a bare INBOUND or HANDED_OFF state', () => {
  const found = [];
  for (const root of ROOTS) for (const f of walk(root)) {
    if (/\b(INBOUND|HANDED_OFF)\b/.test(fs.readFileSync(path.join(REPO, f), 'utf8'))) found.push(f);
  }
  for (const f of found) assert.ok(ALLOWED[f], `${f} names INBOUND/HANDED_OFF, which an OVERFLIGHT now shares with ARRIVAL/DEPARTURE; make it Role-aware and add it to ALLOWED with the reason`);
  for (const f of Object.keys(ALLOWED)) assert.ok(found.includes(f), `${f} no longer names them; drop it from ALLOWED`);
});

test('a scope/label/stripe consumer never reads strip.state at all (so a shared state name cannot be mistaken for ARRIVAL\'s)', () => {
  for (const f of ['track-label.js', 'geojson.js', 'conformance.js', 'conflict-alert.js']) {
    const abs = path.join(REPO, 'crc-desktop/app/public/js', f);
    if (!fs.existsSync(abs)) continue;
    assert.ok(!/\.state\s*(===|!==|==)\s*['"](INBOUND|HANDED_OFF)['"]/.test(fs.readFileSync(abs, 'utf8')), f);
  }
});
