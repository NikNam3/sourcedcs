import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { withPaths } from './helpers/with-paths.mjs';

// The facility directory (docs/adr/0172) points into a temp dir, so a test that mutates a Facility's config
// (setFacilityConfig) writes there, never into the committed config/ files.
const paths = withPaths('efsp-facility-config-test-', { CRCSYNC_EFSP_FACILITY_DIR: 'facilities' }).apply();
const tmpFile = paths.file('facilities/efsp-facility-incirlik.json');

const { createFacilityConfig, validateConfig } = await import('../src/efsp/facility-config.js');
const {
  getFacilityIds, getFacilityConfig, getPositionSet, getPositionClass, getConsolidation, getHandBack, getBaysFor, getAllBays,
  bayImpliesState, bayForImpliedState, coordinationBayFor, setFacilityConfig, isBlockVisible,
  getShippedConfig,
} = createFacilityConfig();
const { DEPARTURE_BLOCK_MAP, OVERFLIGHT_BLOCK_MAP, MISSION_BLOCK_MAP, requiredBlocksFor } = await import('../src/efsp/block-map.js');

test('getPositionSet returns exactly INCIRLIK\'s six Positions (PAR since L18, ADR 0075; no SFA since ADR 0117; no RSU since ADR 0126)', () => {
  assert.deepEqual(getPositionSet('INCIRLIK'), ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR']);
});

// The ONE place the shipped offer lists are asserted (docs/adr/0110 §1, decisions.md H111): an answer that changes a list is a
// one-line edit to its config file plus the matching line here. `consolidation` is who is OFFERED the hat, in order.
test('getConsolidation: the shipped Incirlik offer lists (H111 Q-C1 a: AP is last on every tower list; PAR as ADR 0110 recommends)', () => {
  assert.deepEqual(getConsolidation('INCIRLIK'), {
    CD: ['GC', 'LC', 'AP'], GC: ['LC', 'AP'], LC: ['AP'], PAR: ['AP'],
  });
});

test('OPS and AP have no offer list: OPS is not a control position (guide 4.1 rule 3), AP would reach CTR across a Facility (ADR 0013)', () => {
  const lists = getConsolidation('INCIRLIK');
  assert.equal('OPS' in lists, false);
  assert.equal('AP' in lists, false);
});

test('the shipped carrier offer lists (H111 Q-C2: a Position is offered to the most important staffed one first, Marshal, then the lanes, then departure (docs/adr/0155), then PriFly)', () => {
  assert.deepEqual(getConsolidation('CARRIER'), {
    CV_APP1: ['CV_MARSHAL', 'CV_APP2', 'CV_DEP', 'CV_PRIFLY'],
    CV_APP2: ['CV_MARSHAL', 'CV_APP1', 'CV_DEP', 'CV_PRIFLY'],
    CV_PRIFLY: ['CV_MARSHAL', 'CV_APP1', 'CV_APP2', 'CV_DEP'],
    CV_MARSHAL: ['CV_APP1', 'CV_APP2', 'CV_DEP', 'CV_PRIFLY'],
    CV_DEP: ['CV_MARSHAL', 'CV_APP1', 'CV_APP2', 'CV_PRIFLY'],
  });
  assert.deepEqual(getHandBack('CARRIER'), {});
});

test('every Position in the Position set has at least one Bay, including a Coordination Bay (WP4A seam, present but inert) — except PAR, which sits on no Facility boundary (ADR 0075)', () => {
  for (const id of getPositionSet('INCIRLIK')) {
    const bays = getBaysFor(id, 'INCIRLIK');
    assert.ok(bays.length > 0, id);
    if (id === 'PAR') continue;
    assert.ok(bays.some(b => b.bayId.endsWith('-coordination')), `${id} has no Coordination Bay`);
  }
});

test('getBaysFor an unknown Position returns an empty array, not a throw', () => {
  assert.deepEqual(getBaysFor('NOT_A_POSITION', 'INCIRLIK'), []);
});

test('bayImpliesState resolves the known state-implying Bays from the guide\'s Bay-name mapping', () => {
  assert.equal(bayImpliesState('ops-proposed', 'INCIRLIK'), 'PROPOSED');
  assert.equal(bayImpliesState('cd-pending-clearance', 'INCIRLIK'), 'PENDING_CLEARANCE');
  assert.equal(bayImpliesState('cd-cleared', 'INCIRLIK'), 'CLEARED');
  assert.equal(bayImpliesState('cd-held', 'INCIRLIK'), null, 'HELD left DEPARTURE with its Bay (docs/adr/0174)');
  assert.equal(bayImpliesState('gc-pushback', 'INCIRLIK'), 'READY');
  assert.equal(bayImpliesState('gc-taxi-out', 'INCIRLIK'), 'TAXI');
  assert.equal(bayImpliesState('gc-taxi-in', 'INCIRLIK'), 'TAXI_IN'); // ARRIVAL stripType, Phase 2
  assert.equal(bayImpliesState('lc-runway-queue', 'INCIRLIK'), 'RUNWAY_QUEUE');
  assert.equal(bayImpliesState('lc-airborne', 'INCIRLIK'), 'DEPARTED');
  assert.equal(bayImpliesState('lc-arrivals', 'INCIRLIK'), 'HANDED_TO_TOWER'); // ARRIVAL stripType, Phase 2
  assert.equal(bayImpliesState('lc-final', 'INCIRLIK'), 'FINAL'); // ARRIVAL strip type, Phase 2 — an EfspState
  assert.equal(bayImpliesState('lc-landed', 'INCIRLIK'), 'LANDED'); // ARRIVAL stripType, Phase 2
  assert.equal(bayImpliesState('ap-inbound', 'INCIRLIK'), 'INBOUND'); // Phase 2
  assert.equal(bayImpliesState('ap-departures', 'INCIRLIK'), 'HANDED_OFF'); // Phase 2
});

test('bayImpliesState returns null for Bays with no implied state, and for unknown Bay ids', () => {
  for (const id of ['ops-coordination', 'cd-coordination', 'gc-coordination', 'lc-coordination', 'ap-coordination']) {
    assert.equal(bayImpliesState(id, 'INCIRLIK'), null, id);
  }
  assert.equal(bayImpliesState('not-a-real-bay', 'INCIRLIK'), null);
});

// DES-V26 §3: filed plans post themselves as Strips, so the OPS card queue (view 'filed-plans', Bay ops-filed) is gone.
test('a Bay with the removed view "filed-plans" is refused, naming the view as removed', () => {
  const config = getShippedConfig('INCIRLIK');
  config.bays.OPS = [...config.bays.OPS, { bayId: 'ops-filed', rackIds: ['main'], view: 'filed-plans' }];
  const result = validateConfig(config);
  assert.equal(result.ok, false);
  assert.match(result.detail, /bays\.OPS\.ops-filed: view "filed-plans" is removed/);
});

test('a facility-directory copy that still has the filed-plan Bay stops start-up naming the file and the removed view', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-filed-plans-removed-'));
  const config = getShippedConfig('INCIRLIK');
  config.bays.OPS = [...config.bays.OPS, { bayId: 'ops-filed', rackIds: ['main'], view: 'filed-plans' }];
  fs.writeFileSync(path.join(dir, 'efsp-facility-incirlik.json'), JSON.stringify(config));
  assert.throws(() => createFacilityConfig({ env: { ...process.env, CRCSYNC_EFSP_FACILITY_DIR: dir } }),
    (e) => e.message.includes('efsp-facility-incirlik.json') && /view "filed-plans" is removed/.test(e.message));
});

test('the shipped Incirlik OPS has no filed-plan Bay', () => {
  assert.equal(getBaysFor('OPS', 'INCIRLIK').some(b => b.bayId === 'ops-filed' || b.view === 'filed-plans'), false);
});

test('LC\'s runway-queue Bay has one Rack per configured runway (guide §4.2)', () => {
  const lcBays = getBaysFor('LC', 'INCIRLIK');
  const runwayQueue = lcBays.find(b => b.bayId === 'lc-runway-queue');
  assert.ok(runwayQueue.rackIds.length >= 2);
});

test('getAllBays tags every Bay with its owning positionId — required to keep Bays grouped by Position client-side (guide §4.8.5 rule 2)', () => {
  const all = getAllBays('INCIRLIK');
  const opsProposed = all.find(b => b.bayId === 'ops-proposed');
  const gcPushback = all.find(b => b.bayId === 'gc-pushback');
  assert.equal(opsProposed.positionId, 'OPS');
  assert.equal(gcPushback.positionId, 'GC');
  assert.ok(all.every(b => typeof b.positionId === 'string' && b.positionId.length > 0));
});

test('getAllBays returns every Bay across every Position, flattened', () => {
  const all = getAllBays('INCIRLIK');
  const total = getPositionSet('INCIRLIK').reduce((sum, id) => sum + getBaysFor(id, 'INCIRLIK').length, 0);
  assert.equal(all.length, total);
});

test('getFacilityConfig returns a deep copy — mutating it never affects subsequent calls', () => {
  const cfg = getFacilityConfig('INCIRLIK');
  cfg.positions.push('HACKED');
  cfg.bays.OPS[0].bayId = 'tampered';
  assert.deepEqual(getPositionSet('INCIRLIK'), getShippedConfig('INCIRLIK').positions);
  assert.equal(getBaysFor('OPS', 'INCIRLIK')[0].bayId, 'ops-proposed');
});

test('setFacilityConfig persists to disk and survives being re-read from a fresh copy of the module state', () => {
  const patched = { ...getFacilityConfig('INCIRLIK'), aitAuthorized: true };
  const result = setFacilityConfig(patched, 'INCIRLIK');
  assert.equal(result, true);

  const onDisk = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
  assert.equal(onDisk.aitAuthorized, true);

  // Restore for any tests that might run after this one in the same file.
  setFacilityConfig(getShippedConfig('INCIRLIK'), 'INCIRLIK');
});

test('setFacilityConfig rejects a non-object patch without throwing', () => {
  assert.equal(setFacilityConfig(null, 'INCIRLIK'), false);
  assert.equal(setFacilityConfig('not an object', 'INCIRLIK'), false);
  assert.equal(setFacilityConfig(undefined, 'INCIRLIK'), false);
});

test('the shipped INCIRLIK config matches what a fresh, unconfigured store actually serves', () => {
  assert.deepEqual(getPositionSet('INCIRLIK'), getShippedConfig('INCIRLIK').positions);
  assert.deepEqual(getConsolidation('INCIRLIK'), getShippedConfig('INCIRLIK').consolidation);
});

test('nothing is hidden by default, at any Facility — and a Block added later stays that way', () => {
  // This is an exclusion list precisely so a new Block cannot fall outside
  // it. An inclusion list of "everything today" silently became a deny-list
  // for everything invented tomorrow, which is how IFR/RSVC/SREG ended up
  // unwritable on the real server (docs/adr/0041).
  for (const config of [getShippedConfig('INCIRLIK'), getShippedConfig('CENTER'), getShippedConfig('TACTICAL')]) {
    assert.deepEqual(config.hiddenBlocks, {}, config.facility);
  }
});

test('validateConfig rejects a config hiding a required Block', () => {
  const candidate = { ...getFacilityConfig('INCIRLIK'), hiddenBlocks: { DEPARTURE: ['1'] } };
  const result = validateConfig(candidate);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'VALIDATION_ERROR');
  assert.match(result.detail, /1/);
});

test('validateConfig accepts a config omitting only optional (non-required) Blocks', () => {
  const optionalId = Object.keys(DEPARTURE_BLOCK_MAP).find(id => !requiredBlocksFor('DEPARTURE').includes(id));
  const candidate = { ...getFacilityConfig('INCIRLIK'), hiddenBlocks: { DEPARTURE: [optionalId] } };
  assert.equal(validateConfig(candidate).ok, true);
});

test('validateConfig rejects a Bay set referencing a Position not in the Position set', () => {
  const candidate = { ...getFacilityConfig('INCIRLIK'), bays: { ...getFacilityConfig('INCIRLIK').bays, GHOST: [{ bayId: 'ghost-main', rackIds: ['main'] }] } };
  const result = validateConfig(candidate);
  assert.equal(result.ok, false);
  assert.match(result.detail, /GHOST/);
});

test('setFacilityConfig rejects an invalid config and does not persist it', () => {
  const before = getFacilityConfig('INCIRLIK');
  const invalid = { ...before, hiddenBlocks: { DEPARTURE: ['1'] } };
  const result = setFacilityConfig(invalid, 'INCIRLIK');
  assert.equal(result.ok, false);
  // Unpersisted — the live config is unchanged.
  assert.deepEqual(getFacilityConfig('INCIRLIK').hiddenBlocks, before.hiddenBlocks);
});

test('bayForImpliedState resolves the Bay whose impliesState matches, falling back to the Position\'s first Bay', () => {
  assert.equal(bayForImpliedState('CD', 'CLEARED', 'INCIRLIK').bayId, 'cd-cleared');
  assert.equal(bayForImpliedState('OPS', 'NOT_A_REAL_STATE', 'INCIRLIK').bayId, getBaysFor('OPS', 'INCIRLIK')[0].bayId);
});

// ── WP4A (docs/adr/0013): a second Facility, CENTER/CTR ─────────────────

// DES-ROLES §4.4 (docs/wip/ROLES-PLAN-S3.md Task 1): there is no default Facility; a getter names its Facility.
test('a getter with no Facility throws, naming it', async () => {
  const fc = createFacilityConfig();
  assert.throws(() => fc.getPositionSet(), /unknown Facility: undefined/);
  assert.throws(() => fc.getBay('x'), /unknown Facility: undefined/);
  assert.throws(() => fc.getFacilityConfig('NOPE'), /unknown Facility: NOPE/);
  const module = await import('../src/efsp/facility-config.js');
  assert.equal('DEFAULT_FACILITY_ID' in module, false);
  assert.equal('DEFAULT_FACILITY_ID' in fc, false);
});

test('getFacilityIds returns every Facility, INCIRLIK first', () => {
  assert.deepEqual(getFacilityIds(), ['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'RANGES']);
});

// The RANGES Facility (guide §4.1's fifth) is unlike the other four: its
// Position set is DERIVED from the airspace config rather than listed, so
// with no airspaces configured it is a real Facility with no Positions —
// which is correct, not a defect. A Position exists only for a range that
// has control of its own.
test('RANGES exists with no Positions until an airspace declares one, and works no Strips', () => {
  assert.deepEqual(getPositionSet('RANGES'), []);
  assert.deepEqual(getAllBays('RANGES'), []); // its board is not a strip rack (§4.2)
});

test('CENTER has exactly one Position, CTR, with no consolidating Position (mirrors OPS\'s "absent from the chain" precedent)', () => {
  assert.deepEqual(getPositionSet('CENTER'), ['CTR']);
  assert.deepEqual(getConsolidation('CENTER'), {});
});

test('INCIRLIK\'s own consolidation chain is NOT extended to CTR — the consolidation chain is an intrafacility occupancy-fallback mechanism, a different thing from the cross-Facility HANDOFF primitive (docs/adr/0013)', () => {
  assert.equal('AP' in getConsolidation('INCIRLIK'), false);
});

test('CTR has a Coordination Bay and an en-route Bay implying INBOUND', () => {
  const bays = getBaysFor('CTR', 'CENTER');
  assert.ok(bays.some(b => b.bayId.endsWith('-coordination')));
  assert.equal(bayImpliesState('ctr-enroute', 'CENTER'), 'INBOUND');
});

test('docs/adr/0022: CTR also has a departures Bay implying HANDED_OFF, for a Strip handed off from AP', () => {
  assert.equal(bayImpliesState('ctr-departures', 'CENTER'), 'HANDED_OFF');
});

test('docs/adr/0087: both Facilities have an overflight Bay that holds the strip type and implies no state', () => {
  assert.equal(bayImpliesState('ap-overflight', 'INCIRLIK'), null);
  assert.equal(bayImpliesState('ctr-overflight', 'CENTER'), null);
  assert.equal(getAllBays('INCIRLIK').find(b => b.bayId === 'ap-overflight').holdsStripType, 'OVERFLIGHT');
  assert.equal(getAllBays('CENTER').find(b => b.bayId === 'ctr-overflight').holdsStripType, 'OVERFLIGHT');
});

test('docs/adr/0022: aitAuthorized defaults to false on both Facilities', () => {
  assert.equal(getFacilityConfig('INCIRLIK').aitAuthorized, false);
  assert.equal(getFacilityConfig('CENTER').aitAuthorized, false);
});

test('coordinationBayFor resolves each Position\'s Coordination Bay in the correct Facility, and null for a Position with none', () => {
  assert.equal(coordinationBayFor('AP', 'INCIRLIK').bayId, 'ap-coordination');
  assert.equal(coordinationBayFor('CTR', 'CENTER').bayId, 'ctr-ap-coordination');
  assert.equal(coordinationBayFor('NOT_A_POSITION', 'INCIRLIK'), null);
});

test('getAllBays stamps every Bay with its facilityId, and does not mix the two Facilities\' Bays together', () => {
  const incirlikBays = getAllBays('INCIRLIK');
  const centerBays = getAllBays('CENTER');
  assert.ok(incirlikBays.every(b => b.facilityId === 'INCIRLIK'));
  assert.ok(centerBays.every(b => b.facilityId === 'CENTER'));
  assert.equal(incirlikBays.some(b => b.bayId === 'ctr-enroute'), false);
  assert.equal(centerBays.some(b => b.bayId === 'ops-proposed'), false);
});

test('the shipped CENTER config is a valid config on its own', () => {
  assert.equal(validateConfig(getShippedConfig('CENTER')).ok, true);
});

// ── WP4A second slice: the TACTICAL Facility and positionClass ──────────

test('the shipped TACTICAL config is a valid config on its own', () => {
  assert.equal(validateConfig(getShippedConfig('TACTICAL')).ok, true);
});

test('TACTICAL has exactly the 4 MRU/non-ATC Positions from guide §4.1', () => {
  assert.deepEqual(new Set(getPositionSet('TACTICAL')), new Set(['TAC_C2', 'AIC', 'GCI', 'JTAC']));
});

test('getPositionClass resolves every Position\'s doctrinal class, searching across all Facilities (Position IDs are globally unique)', () => {
  assert.equal(getPositionClass('AP'), 'MILITARY_ATC');
  assert.equal(getPositionClass('CTR'), 'CIVIL_ATC');
  assert.equal(getPositionClass('TAC_C2'), 'MRU');
  assert.equal(getPositionClass('GCI'), 'MRU');
  assert.equal(getPositionClass('AIC'), 'MRU_POSITION');
  assert.equal(getPositionClass('JTAC'), 'NON_ATC');
  assert.equal(getPositionClass('NOT_A_POSITION'), null);
});

test('TACTICAL keeps its reassignment, as handBack: AIC, GCI and JTAC to TAC_C2 (docs/adr/0110 decision 7), no offer lists', () => {
  assert.deepEqual(getHandBack('TACTICAL'), { AIC: 'TAC_C2', GCI: 'TAC_C2', JTAC: 'TAC_C2' });
  assert.deepEqual(getConsolidation('TACTICAL'), {});
});

test('every TACTICAL Position has at least one Bay, including a Coordination Bay — except JTAC, whose single read-only viewing Bay is deliberately not a Coordination Bay (it never holds any coordination or TOFI grant)', () => {
  for (const id of ['TAC_C2', 'AIC', 'GCI']) {
    const bays = getBaysFor(id, 'TACTICAL');
    assert.ok(bays.length > 0, id);
    assert.ok(bays.some(b => b.bayId.endsWith('-coordination')), `${id} has no Coordination Bay`);
  }
  const jtacBays = getBaysFor('JTAC', 'TACTICAL');
  assert.ok(jtacBays.length > 0);
  assert.equal(jtacBays.some(b => b.bayId.endsWith('-coordination')), false);
});

test('TAC_C2 and GCI each have Bays implying every MISSION lifecycle state that has an NLA (TASKED/AIRBORNE/ON_STATION)', () => {
  assert.equal(bayImpliesState('tac-c2-tasked', 'TACTICAL'), 'TASKED');
  assert.equal(bayImpliesState('tac-c2-airborne', 'TACTICAL'), 'AIRBORNE');
  assert.equal(bayImpliesState('tac-c2-on-station', 'TACTICAL'), 'ON_STATION');
  assert.equal(bayImpliesState('gci-on-station', 'TACTICAL'), 'ON_STATION');
});

test('every Block of every strip type is writable at every Facility, since none hides anything', () => {
  for (const [facilityId, map] of [['INCIRLIK', DEPARTURE_BLOCK_MAP], ['CENTER', DEPARTURE_BLOCK_MAP], ['TACTICAL', MISSION_BLOCK_MAP]]) {
    const stripType = map === MISSION_BLOCK_MAP ? 'MISSION' : 'DEPARTURE';
    for (const blockId of Object.keys(map)) {
      assert.equal(isBlockVisible(stripType, blockId, facilityId), true, `${facilityId} ${stripType} ${blockId}`);
    }
  }
});

test('no default config carries a legacy blockVisibility list — one would hide every Block added since it was written', () => {
  for (const config of [getShippedConfig('INCIRLIK'), getShippedConfig('CENTER'), getShippedConfig('TACTICAL')]) {
    assert.equal(config.blockVisibility, undefined, config.facility);
  }
});

test('setFacilityConfig targets the Facility named by its second argument, leaving the other untouched', () => {
  const patchedCenter = { ...getFacilityConfig('CENTER'), aitAuthorized: true };
  assert.equal(setFacilityConfig(patchedCenter, 'CENTER'), true);
  assert.equal(getFacilityConfig('CENTER').aitAuthorized, true);
  assert.equal(getFacilityConfig('INCIRLIK').aitAuthorized, false);
  // Restore for any tests that might run after this one in the same file.
  setFacilityConfig(getShippedConfig('CENTER'), 'CENTER');
});

test('setFacilityConfig rejects an unknown facilityId without throwing', () => {
  const result = setFacilityConfig({ facility: 'GHOST' }, 'GHOST_FACILITY');
  assert.equal(result.ok, false);
});

// ── Position letters (docs/adr/0088) ──────────────────────────────────────

test('position letters: T/A/C for the ATC scopes, M for every tactical Position (H41 S5, H48)', async () => {
  const { getPositionLetter, allPositionLetters } = createFacilityConfig();
  assert.equal(getPositionLetter('LC'), 'T');
  assert.equal(getPositionLetter('AP'), 'A');
  assert.equal(getPositionLetter('CTR'), 'C');
  for (const p of ['TAC_C2', 'AIC', 'GCI', 'JTAC']) assert.equal(getPositionLetter(p), 'M');
  assert.equal(getPositionLetter('NOPE'), null);
  assert.equal(allPositionLetters().INCIRLIK.AP, 'A');
});

test('a position letter must be one character, on a known Position', () => {
  const base = JSON.parse(JSON.stringify(getShippedConfig('INCIRLIK')));
  const letters = (over) => ({ ...base, positionLetters: { ...base.positionLetters, ...over } });
  assert.equal(validateConfig(letters({ AP: 'AP' })).ok, false);
  assert.equal(validateConfig(letters({ AP: 'a' })).ok, false);
  assert.equal(validateConfig(letters({ XXX: 'X' })).ok, false);
  assert.equal(validateConfig(letters({ AP: 'R' })).ok, true);
});

test('every Position needs a letter: one without is refused, a repeated letter is not', () => {
  const base = JSON.parse(JSON.stringify(getShippedConfig('INCIRLIK')));
  const { AP: _ap, ...withoutAp } = base.positionLetters;
  assert.deepEqual(validateConfig({ ...base, positionLetters: withoutAp }),
    { ok: false, reason: 'VALIDATION_ERROR', detail: 'positionLetters has no letter for Position AP' });
  assert.equal(validateConfig({ ...base, positionLetters: { ...base.positionLetters, AP: 'T' } }).ok, true);
});

// ── Airport surface Positions (H162) ──────────────────────────────────────

test('airport surface Positions: every Facility present, Incirlik GC and LC, the rest empty, a copy each time', () => {
  const { allAirportSurfacePositions } = createFacilityConfig();
  const all = allAirportSurfacePositions();
  assert.deepEqual(all.INCIRLIK, ['GC', 'LC']);
  for (const [f, list] of Object.entries(all)) if (f !== 'INCIRLIK') assert.deepEqual(list, [], f);
  all.INCIRLIK.push('X');
  assert.deepEqual(allAirportSurfacePositions().INCIRLIK, ['GC', 'LC']);
});

// ── Loading (docs/wip/DATA-1.md, S-ARCH2 (12)) — each case in a fresh process, since the module loads once ──

const CHILD_CWD = path.join(new URL('.', import.meta.url).pathname, '..');
const REAL_CONFIG = path.join(CHILD_CWD, 'config');
const FILES = ['incirlik', 'center', 'tactical', 'carrier'].map(id => `efsp-facility-${id}.json`);

/** A temp config dir holding the four shipped files, so a case can break or remove one. The shipped tuning
 *  files are copied too: since DATA-2 they have no code defaults, and a missing one is a startup error. */
function scratchConfigDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-facility-load-'));
  const config = path.join(dir, 'config');
  fs.mkdirSync(config);
  for (const f of fs.readdirSync(REAL_CONFIG).filter(f => f.endsWith('.json'))) fs.copyFileSync(path.join(REAL_CONFIG, f), path.join(config, f));
  return { dir, config, state: path.join(dir, 'state') };
}

/** Runs `body` (it sees `fc`, the facility-config module) in a fresh node process with the given env. */
function inChild({ config, state }, body, extraEnv = {}) {
  const env = { ...process.env, CRCSYNC_CONFIG_DIR: config, CRCSYNC_STATE_DIR: state, ...extraEnv };
  if (!('CRCSYNC_EFSP_FACILITY_DIR' in extraEnv)) delete env.CRCSYNC_EFSP_FACILITY_DIR; // the default: state/
  return spawnSync(process.execPath, ['-e', `const fc = require('./src/efsp/facility-config.js').createFacilityConfig(); ${body}`], { cwd: CHILD_CWD, encoding: 'utf8', env });
}
const posOf = (id = 'INCIRLIK') => `console.log(JSON.stringify(fc.getPositionSet('${id}')))`;

test('load, branch 1: with no override and no state/ copy, a Facility is read from the shipped config/ file', () => {
  const d = scratchConfigDir();
  const r = inChild(d, posOf('CENTER'));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '["CTR"]');
});

test('load, branch 2: a state/ copy replaces the shipped file', () => {
  const d = scratchConfigDir();
  fs.mkdirSync(d.state);
  const center = JSON.parse(fs.readFileSync(path.join(d.config, FILES[1]), 'utf8'));
  center.positions = ['CTR', 'CTR2']; center.positionClasses.CTR2 = 'CIVIL_ATC'; center.positionRoles.CTR2 = 'CTR'; center.positionLetters.CTR2 = 'C';
  fs.writeFileSync(path.join(d.state, FILES[1]), JSON.stringify(center));
  const r = inChild(d, posOf('CENTER'));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '["CTR","CTR2"]');
});

test('load, branch 3: CRCSYNC_EFSP_FACILITY_DIR names the facility directory, and its copy beats state/ and config/', () => {
  const d = scratchConfigDir();
  fs.mkdirSync(d.state);
  const center = JSON.parse(fs.readFileSync(path.join(d.config, FILES[1]), 'utf8'));
  fs.writeFileSync(path.join(d.state, FILES[1]), JSON.stringify({ ...center, positions: ['CTR', 'FROM_STATE'], positionClasses: { ...center.positionClasses, FROM_STATE: 'CIVIL_ATC' }, positionRoles: { ...center.positionRoles, FROM_STATE: 'CTR' }, positionLetters: { ...center.positionLetters, FROM_STATE: 'C' } }));
  const facilities = path.join(d.dir, 'facilities');
  fs.mkdirSync(facilities);
  fs.writeFileSync(path.join(facilities, FILES[1]), JSON.stringify({ ...center, positions: ['CTR', 'FROM_DIR'], positionClasses: { ...center.positionClasses, FROM_DIR: 'CIVIL_ATC' }, positionRoles: { ...center.positionRoles, FROM_DIR: 'CTR' }, positionLetters: { ...center.positionLetters, FROM_DIR: 'C' } }));
  const r = inChild(d, posOf('CENTER'), { CRCSYNC_EFSP_FACILITY_DIR: facilities });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '["CTR","FROM_DIR"]');
});

test('load, branch 4: a facility directory that does not exist yet is read through to config/ (a write target, not a hard requirement)', () => {
  const d = scratchConfigDir();
  const r = inChild(d, posOf('CENTER'), { CRCSYNC_EFSP_FACILITY_DIR: path.join(d.dir, 'not-there') });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '["CTR"]');
});

test('a Facility is its file: removing the file removes the Facility, nothing falls back', () => {
  const d = scratchConfigDir();
  fs.rmSync(path.join(d.config, FILES[3])); // CARRIER: no other file's topology names its Positions
  const r = inChild(d, `console.log(JSON.stringify(fc.getFacilityIds()))`);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '["INCIRLIK","CENTER","TACTICAL","RANGES"]');
});

test('removing a file another file\'s topology names stops start-up, naming the file that names it (docs/adr/0172 §4)', () => {
  const d = scratchConfigDir();
  fs.rmSync(path.join(d.config, FILES[2])); // TACTICAL, which CENTER's tofiPartners names
  const r = inChild(d, posOf());
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /efsp-facility-center\.json: tofiPartners\.CTR names TAC_C2, which no Facility has/);
});

test('an invalid file is a startup error carrying the validation message, and does not fall back to the shipped copy', () => {
  const d = scratchConfigDir();
  fs.mkdirSync(d.state);
  const bad = JSON.parse(fs.readFileSync(path.join(d.config, FILES[0]), 'utf8'));
  bad.hiddenBlocks = { DEPARTURE: ['1'] };
  fs.writeFileSync(path.join(d.state, FILES[0]), JSON.stringify(bad));
  const r = inChild(d, posOf());
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /\[efsp-facility-config\] INCIRLIK: .*efsp-facility-incirlik\.json is not a valid facility config/);
});

test('a state/ copy is not merged with the shipped file: a partial copy fails on the keys it lacks', () => {
  const d = scratchConfigDir();
  fs.mkdirSync(d.state);
  fs.writeFileSync(path.join(d.state, FILES[1]), JSON.stringify({ facility: 'CENTER', positions: ['CTR'], bays: {} }));
  const r = inChild(d, posOf());
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /CENTER: .*missing required key/);
});

test('a state/ copy naming an unknown airport-surface Position stops start-up naming the file (H162)', () => {
  const d = scratchConfigDir();
  fs.mkdirSync(d.state);
  const bad = JSON.parse(fs.readFileSync(path.join(d.config, FILES[1]), 'utf8'));
  bad.airportSurfacePositions = ['GC'];
  fs.writeFileSync(path.join(d.state, FILES[1]), JSON.stringify(bad));
  const r = inChild(d, posOf());
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /CENTER: .*efsp-facility-center\.json is not a valid facility config/);
  assert.match(r.stderr, /airportSurfacePositions references unknown Position GC/);
});

test('a file that is not JSON is a startup error', () => {
  const d = scratchConfigDir();
  fs.writeFileSync(path.join(d.config, FILES[3]), '{ not json');
  const r = inChild(d, posOf());
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /efsp-facility-carrier\.json: cannot read this facility file/);
});

test('a legacy blockVisibility list in a file is a startup error naming the file', () => {
  const d = scratchConfigDir();
  fs.mkdirSync(d.state);
  const c = JSON.parse(fs.readFileSync(path.join(d.config, FILES[1]), 'utf8'));
  fs.writeFileSync(path.join(d.state, FILES[1]), JSON.stringify({ ...c, blockVisibility: { DEPARTURE: ['1'] } }));
  const r = inChild(d, posOf('CENTER'));
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /still has a "blockVisibility" list/);
  assert.ok(r.stderr.includes(FILES[1]), 'names the file');
});

test('setFacilityConfig writes the whole Facility to state/ (the override path), never into config/, and a restart reads it back', () => {
  const d = scratchConfigDir();
  const before = fs.readFileSync(path.join(d.config, FILES[1]), 'utf8');
  const r = inChild(d, `const c = fc.getFacilityConfig('CENTER'); c.aitAuthorized = true;
    console.log(fc.setFacilityConfig(c, 'CENTER'));`);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'true');
  assert.equal(JSON.parse(fs.readFileSync(path.join(d.state, FILES[1]), 'utf8')).aitAuthorized, true);
  assert.equal(fs.readFileSync(path.join(d.config, FILES[1]), 'utf8'), before, 'config/ is never written');
  const again = inChild(d, `console.log(fc.getFacilityConfig('CENTER').aitAuthorized)`);
  assert.equal(again.stdout.trim(), 'true');
});

test('setFacilityConfig takes the whole file: a partial one is rejected, not merged with the shipped copy', () => {
  const d = scratchConfigDir();
  const r = inChild(d, `console.log(JSON.stringify(fc.setFacilityConfig({ aitAuthorized: true }, 'CENTER')))`);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /"ok":false.*missing required key/);
  assert.equal(fs.existsSync(path.join(d.state, FILES[1])), false);
});

test('a Facility\'s id is its file\'s facility key, never the file name', () => {
  const d = scratchConfigDir();
  const c = JSON.parse(fs.readFileSync(path.join(d.config, FILES[1]), 'utf8'));
  fs.writeFileSync(path.join(d.config, FILES[1]), JSON.stringify({ ...c, facility: 'ELSEWHERE' }));
  const r = inChild(d, `console.log(JSON.stringify(fc.getFacilityIds()))`);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '["INCIRLIK","ELSEWHERE","TACTICAL","CARRIER","RANGES"]');
});
