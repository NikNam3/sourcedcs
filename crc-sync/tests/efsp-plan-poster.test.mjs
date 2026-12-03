// The plan poster (DES-V26 §3.2-3.4, V26-PLAN-1 Task 6): from a `flight-plans.dd1801` answer, efsp.reconcilePlans posts,
// amends, notes, cancels, purges and reshifts the posted Strips through the Board's plan system methods. Wall 19:00Z,
// mission 06:00Z; the plan's P-time 19:30Z real, so it is due (45 min lead) and shows 06:30Z on the Board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES } from './helpers/with-paths.mjs';
import { writeFacility, groundFacility } from './helpers/fixture-facilities.mjs';
import { steppedWallClock, crew, act } from './helpers/efsp-scenario.mjs';

const require = createRequire(import.meta.url);
const logCapture = require('../src/log.js');
const { planValuesOf, PLAN_PATHS } = require('../src/efsp/plan-post/plan-fields.js');

const paths = withPaths('efsp-plan-poster-', FACILITIES);
const dir = paths.file('facilities');

/** A field with no OPS: CD, GC and LC, its tower field `icao`; `cdBays` are CD's Bays. */
function noOpsField(prefix, facilityId, displayOrder, icao, cdBays) {
  const f = groundFacility(prefix, facilityId, displayOrder);
  const ops = `${prefix}_OPS`;
  const drop = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== ops));
  return {
    ...f, positions: f.positions.filter((p) => p !== ops), positionClasses: drop(f.positionClasses), positionRoles: drop(f.positionRoles),
    positionLetters: drop(f.positionLetters), positionRadars: drop(f.positionRadars),
    bays: { ...drop(f.bays), [`${prefix}_CD`]: cdBays },
    runwayStatus: { airportIcao: icao, runways: [] },
  };
}
writeFacility(dir, noOpsField('TF', 'TESTFIELD', 5, 'LTXA', [
  { bayId: 'tf_cd-bay', rackIds: ['r1'] },
  { bayId: 'tf_cd-pending', rackIds: ['p1', 'p2'], impliesState: 'PENDING_CLEARANCE' },
]));
writeFacility(dir, noOpsField('TG', 'TESTFIELD2', 6, 'LTXB', [{ bayId: 'tg_cd-bay', rackIds: ['r1'] }]));

const { createEfsp } = await import('../src/efsp/index.js');

const at = (h, m) => Date.UTC(2026, 11, 3, h, m);
const MIN = 60000;
const iso = (ms) => new Date(ms).toISOString();

function plan(over = {}) {
  return {
    id: 'p-1', aircraftId: 'VIPER11', flightRules: 'I', depAerodrome: 'LTAG', destAerodrome: 'LTAC', route: 'DCT',
    levelValue: 'F250', otherInfo: '', aircraftType: 'F-16C', wtc: 'M', numAircraft: '2', depTime: '1930',
    submittedAt: iso(at(18, 30)), ...over,
  };
}
const ok = (plans, extra = {}) => ({ state: 'OK', value: plans, asOf: iso(at(19, 0)), ...extra });

/** A fresh EFSP; `env` from an earlier setup restarts that one from its snapshot. */
function setup(env = null) {
  if (!env) {
    const own = fs.mkdtempSync(path.join(paths.dir, 'run-'));
    env = { ...paths.env, CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: path.join(own, 'board.json'), CRCSYNC_EFSP_MUTATION_LOG_PATH: path.join(own, 'mutations.jsonl') };
  }
  const wallClock = steppedWallClock(at(19, 0));
  const clock = { t: at(6, 0), source: 'MISSION', now() { return this.t; } };
  const efsp = createEfsp({ env, wallClock, clock });
  return { efsp, wallClock, clock, env };
}

const live = (efsp, facilityId) => efsp.boardStoreFor(facilityId).getAll().filter((s) => s.state !== 'DROPPED');
const fdOf = (efsp, strip) => efsp.flightDataStore.getFlightData(strip.flightDataId);
const entries = (efsp, reason) => efsp.mutationLog.readAll().filter((e) => e.reason === reason);
function captured(fn) {
  const cap = logCapture.capture();
  try { fn(); } finally { cap.stop(); }
  return cap.records.filter((r) => r.name === 'efsp:plan-post');
}

test('a due plan posts to OPS as a PROPOSED DEPARTURE in its PROPOSED Bay, with the callsign and a code', () => {
  const { efsp } = setup();
  const { messages } = efsp.reconcilePlans(ok([plan()]));
  const [strip] = live(efsp, 'INCIRLIK');
  assert.ok(strip, 'a Strip');
  assert.equal(strip.stripType, 'DEPARTURE');
  assert.equal(strip.state, 'PROPOSED');
  assert.equal(strip.ownerPositionId, 'OPS');
  assert.equal(strip.bayId, 'ops-proposed');
  assert.equal(strip.rackId, 'main');
  const fd = fdOf(efsp, strip);
  assert.equal(fd.identity.callsign, 'VIPER11');
  assert.match(fd.identity.beaconAssigned, /^[0-7]{4}$/);
  assert.equal(fd.timeInputs.flightPlanDepartureUtc, at(6, 30), 'the P-time in mission time');
  assert.equal(fd.planRef.planId, 'p-1');
  assert.equal(fd.planRef.realDepUtc, at(19, 30));
  const delta = messages.find((m) => m.type === 'efsp-board-delta' && m.facilityId === 'INCIRLIK');
  assert.ok(delta, 'a board-delta for INCIRLIK');
  assert.deepEqual(delta.strips.updated.map((s) => s.stripId), [strip.stripId]);
  assert.ok(delta.flightDataList.updated.some((f) => f.flightDataId === strip.flightDataId));
  assert.equal(efsp.reconcilePlans(ok([plan()])).messages.length, 0, 'the next run changes nothing');
  assert.equal(live(efsp, 'INCIRLIK').length, 1);
});

test('V plans and plans not yet due do not post', () => {
  const { efsp } = setup();
  efsp.reconcilePlans(ok([plan({ flightRules: 'V' }), plan({ id: 'p-2', aircraftId: 'VIPER12', depTime: '1946' })]));
  assert.equal(live(efsp, 'INCIRLIK').length, 0);
});

test('no OPS: the plan posts to CD as PENDING_CLEARANCE, in the Bay that implies it, its first Rack', () => {
  const { efsp } = setup();
  efsp.reconcilePlans(ok([plan({ depAerodrome: 'LTXA' })]));
  const [strip] = live(efsp, 'TESTFIELD');
  assert.ok(strip, 'a Strip at TESTFIELD');
  assert.equal(strip.state, 'PENDING_CLEARANCE');
  assert.equal(strip.ownerPositionId, 'TF_CD');
  assert.equal(strip.bayId, 'tf_cd-pending');
  assert.equal(strip.rackId, 'p1');
});

test('no Bay implies the state: logged once and skipped, never the fallback Bay', () => {
  const { efsp } = setup();
  const logs = captured(() => {
    efsp.reconcilePlans(ok([plan({ depAerodrome: 'LTXB' })]));
    efsp.reconcilePlans(ok([plan({ depAerodrome: 'LTXB' })]));
  });
  assert.equal(live(efsp, 'TESTFIELD2').length, 0);
  assert.equal(logs.filter((r) => r.ctx.planId === 'p-1').length, 1, JSON.stringify(logs.map((r) => r.line)));
});

test('a plan whose time has passed never posts, and says so once: "plan <id> skipped: its time has passed"', () => {
  const { efsp } = setup();
  const past = plan({ depTime: '1650', submittedAt: iso(at(16, 0)) });
  const logs = captured(() => {
    efsp.reconcilePlans(ok([past]));
    efsp.reconcilePlans(ok([past]));
  });
  assert.equal(live(efsp, 'INCIRLIK').length, 0);
  const skipped = logs.filter((r) => /plan p-1 skipped: its time has passed/.test(r.line));
  assert.equal(skipped.length, 1, JSON.stringify(logs.map((r) => r.line)));
});

test('a controller moves Block 6 three hours later: the purge waits for the shown P-time, not the plan\'s', () => {
  const { efsp, wallClock, clock } = setup();
  const step = (ms) => { wallClock.step(ms); clock.t += ms; };
  efsp.reconcilePlans(ok([plan()]));
  const [strip] = live(efsp, 'INCIRLIK');
  const c = crew(efsp, { OPS: 'INCIRLIK' });
  const ack = act(efsp, c.OPS, 'OPS', strip, { kind: 'SetBlock', blockId: '6', value: '0930' }); // 22:30Z real
  assert.equal(ack.ok, true, JSON.stringify(ack));
  step(160 * MIN); // 21:40Z: past the plan's P + 2 h, before the shown P-time's
  efsp.reconcilePlans(ok([plan()]));
  assert.equal(efsp.boardStoreFor('INCIRLIK').getStrip(strip.stripId).state, 'PROPOSED');
  step(171 * MIN); // 00:31Z: the shown P-time 22:30Z + 2 h has passed
  efsp.reconcilePlans(ok([plan()]));
  assert.equal(efsp.boardStoreFor('INCIRLIK').getStrip(strip.stripId).state, 'DROPPED');
  assert.equal(entries(efsp, 'PLAN_PURGED').length, 1);
});

test('PLAN CHANGED is cleared by a Block edit and stays clear; a further amend raises it again', () => {
  const { efsp } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [strip] = live(efsp, 'INCIRLIK');
  const c = crew(efsp, { OPS: 'INCIRLIK' });
  const board = efsp.boardStoreFor('INCIRLIK');
  const edit = (value) => {
    const ack = act(efsp, c.OPS, 'OPS', board.getStrip(strip.stripId), { kind: 'SetBlock', blockId: '9', value });
    assert.equal(ack.ok, true, JSON.stringify(ack));
  };
  edit('DCT HAND'); // pinned: the plan no longer writes the Strip
  const amended = plan({ route: 'DCT KAYSE DCT', depTime: '1940', amendedAt: iso(at(18, 50)) });
  efsp.reconcilePlans(ok([amended]));
  assert.equal(board.getStrip(strip.stripId).planNote, 'CHANGED');
  edit('DCT HAND2'); // the controller's acknowledgement
  assert.equal(board.getStrip(strip.stripId).planNote, null);
  for (let i = 0; i < 3; i++) efsp.reconcilePlans(ok([amended]));
  assert.equal(board.getStrip(strip.stripId).planNote, null, 'stays clear');
  efsp.reconcilePlans(ok([plan({ route: 'DCT ADANA DCT', depTime: '1940', amendedAt: iso(at(18, 55)) })]));
  assert.equal(board.getStrip(strip.stripId).planNote, 'CHANGED', 'a further amend');
});

test('PLAN CANCELLED is cleared by a Block edit and stays clear', () => {
  const { efsp } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [strip] = live(efsp, 'INCIRLIK');
  const board = efsp.boardStoreFor('INCIRLIK');
  // A cleared Strip is the controller's: put it there directly (the clearance path is not under test).
  board.getStrip(strip.stripId).state = 'CLEARED';
  efsp.reconcilePlans(ok([]));
  assert.equal(board.getStrip(strip.stripId).planNote, 'CANCELLED');
  const c = crew(efsp, { OPS: 'INCIRLIK' });
  const ack = act(efsp, c.OPS, 'OPS', board.getStrip(strip.stripId), { kind: 'SetBlock', blockId: '9', value: 'DCT HAND' });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(board.getStrip(strip.stripId).planNote, null);
  for (let i = 0; i < 3; i++) efsp.reconcilePlans(ok([]));
  assert.equal(board.getStrip(strip.stripId).planNote, null, 'stays clear');
});

test('a Strip a controller dropped never posts again', () => {
  const { efsp } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [strip] = live(efsp, 'INCIRLIK');
  const c = crew(efsp, { OPS: 'INCIRLIK' });
  const ack = act(efsp, c.OPS, 'OPS', strip, { kind: 'SetState', toState: 'DROPPED' });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  efsp.reconcilePlans(ok([plan()]));
  efsp.reconcilePlans(ok([plan({ route: 'DCT KAYSE DCT' })]));
  assert.equal(live(efsp, 'INCIRLIK').length, 0);
});

test('a hand-made Strip with the callsign stops the post', () => {
  const { efsp } = setup();
  const c = crew(efsp, { OPS: 'INCIRLIK' });
  const ack = act(efsp, c.OPS, 'OPS', null, { kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE', flightData: { callsign: 'VIPER11' } });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  efsp.reconcilePlans(ok([plan()]));
  assert.equal(live(efsp, 'INCIRLIK').length, 1);
});

test('a hand-made Strip with the callsign, made after the filing and dropped, still consumes the plan', () => {
  const { efsp } = setup();
  const c = crew(efsp, { OPS: 'INCIRLIK' });
  const ack = act(efsp, c.OPS, 'OPS', null, { kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE', flightData: { callsign: 'VIPER11' } });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  const [hand] = live(efsp, 'INCIRLIK');
  const drop = act(efsp, c.OPS, 'OPS', hand, { kind: 'SetState', toState: 'DROPPED' });
  assert.equal(drop.ok, true, JSON.stringify(drop));
  efsp.reconcilePlans(ok([plan()]));
  assert.equal(live(efsp, 'INCIRLIK').length, 0, 'no PROPOSED Strip for a flight that already left');
});

test('an old answer without the plan cancels nothing; the next OK answer without it cancels', () => {
  const { efsp, wallClock } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [strip] = live(efsp, 'INCIRLIK');
  wallClock.step(20 * MIN);
  efsp.reconcilePlans(ok([], { old: true }));
  assert.equal(efsp.boardStoreFor('INCIRLIK').getStrip(strip.stripId).state, 'PROPOSED');
  efsp.reconcilePlans({ state: 'NONE', reason: 'UNAVAILABLE' });
  assert.equal(efsp.boardStoreFor('INCIRLIK').getStrip(strip.stripId).state, 'PROPOSED');
  const { messages } = efsp.reconcilePlans(ok([]));
  assert.equal(efsp.boardStoreFor('INCIRLIK').getStrip(strip.stripId).state, 'DROPPED');
  assert.equal(entries(efsp, 'PLAN_CANCELLED').length, 1);
  const delta = messages.find((m) => m.facilityId === 'INCIRLIK');
  assert.deepEqual(delta.strips.gone, [strip.stripId]);
});

test('purge runs on a stale answer: still PROPOSED 2 h past P-time', () => {
  const { efsp, wallClock } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [strip] = live(efsp, 'INCIRLIK');
  wallClock.step(150 * MIN); // 21:30Z = P + 120 min
  efsp.reconcilePlans(ok([plan()], { old: true }));
  assert.equal(efsp.boardStoreFor('INCIRLIK').getStrip(strip.stripId).state, 'DROPPED');
  assert.equal(entries(efsp, 'PLAN_PURGED').length, 1);
});

test('a stale answer posts nothing', () => {
  const { efsp } = setup();
  efsp.reconcilePlans(ok([plan()], { old: true }));
  assert.equal(live(efsp, 'INCIRLIK').length, 0);
});

test('the mission clock 10 min behind: the P-time moves once, one PLAN_RESHIFT entry', () => {
  const { efsp, clock } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [strip] = live(efsp, 'INCIRLIK');
  clock.t -= 10 * MIN;
  efsp.reconcilePlans(ok([plan()]));
  efsp.reconcilePlans(ok([plan()]));
  efsp.reconcilePlans(null);
  assert.equal(fdOf(efsp, strip).timeInputs.flightPlanDepartureUtc, at(6, 20));
  assert.equal(entries(efsp, 'PLAN_RESHIFT').length, 1);
});

test('the WALL clock reshifts nothing', () => {
  const { efsp, clock } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [strip] = live(efsp, 'INCIRLIK');
  clock.t -= 10 * MIN;
  clock.source = 'WALL';
  efsp.reconcilePlans(ok([plan()]));
  assert.equal(fdOf(efsp, strip).timeInputs.flightPlanDepartureUtc, at(6, 30));
  assert.equal(entries(efsp, 'PLAN_RESHIFT').length, 0);
});

test('the code pool exhausted: the post is skipped and logged once, and posts on a later run', () => {
  const { efsp } = setup();
  const allocator = efsp.flightDataStore.codeAllocator;
  const allocate = allocator.allocate;
  allocator.allocate = () => null;
  const logs = captured(() => {
    assert.doesNotThrow(() => efsp.reconcilePlans(ok([plan()])));
    efsp.reconcilePlans(ok([plan()]));
  });
  assert.equal(live(efsp, 'INCIRLIK').length, 0);
  assert.equal(logs.filter((r) => r.ctx.planId === 'p-1').length, 1, JSON.stringify(logs.map((r) => r.line)));
  allocator.allocate = allocate;
  efsp.reconcilePlans(ok([plan()]));
  assert.equal(live(efsp, 'INCIRLIK').length, 1);
});

test('an amended plan amends the PROPOSED Strip; the new type brings the plan\'s wake in the same amend', () => {
  const { efsp } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [strip] = live(efsp, 'INCIRLIK');
  // The wake stays M on the plan; the C17's own table row is H, which writing the type alone would leave behind.
  const amended = plan({ route: 'DCT KAYSE DCT', aircraftType: 'C-17', amendedAt: iso(at(18, 50)) });
  efsp.reconcilePlans(ok([amended]));
  const fd = fdOf(efsp, strip);
  assert.equal(fd.filed.route, 'DCT KAYSE DCT');
  assert.equal(fd.identity.aircraftType, 'C17');
  assert.equal(fd.identity.wakeCategory, 'M');
  assert.equal(entries(efsp, 'PLAN_AMENDED').length, 1, 'one amend, not one per tick');
  efsp.reconcilePlans(ok([amended]));
  assert.equal(entries(efsp, 'PLAN_AMENDED').length, 1);
});

test('a value setField refuses is not tried again every run', () => {
  const { efsp } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [strip] = live(efsp, 'INCIRLIK');
  const long = 'X'.repeat(2500);
  let calls = 0;
  const setField = efsp.flightDataStore.setField.bind(efsp.flightDataStore);
  efsp.flightDataStore.setField = (id, p, ...rest) => { if (p === 'filed.remarks') calls += 1; return setField(id, p, ...rest); };
  efsp.reconcilePlans(ok([plan({ otherInfo: long })]));
  efsp.reconcilePlans(ok([plan({ otherInfo: long })]));
  efsp.reconcilePlans(ok([plan({ otherInfo: long })]));
  assert.equal(calls, 1);
  assert.equal(fdOf(efsp, strip).filed.remarks, '');
  efsp.reconcilePlans(ok([plan({ otherInfo: 'RMK/NEW' })]));
  assert.equal(fdOf(efsp, strip).filed.remarks, 'RMK/NEW');
});

test('after a mission reset a plan in its window posts again', () => {
  const { efsp } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [first] = live(efsp, 'INCIRLIK');
  efsp.resetForMission({ seq: 2, reason: 'test' });
  assert.equal(efsp.boardStoreFor('INCIRLIK').getStrip(first.stripId).state, 'DROPPED');
  efsp.reconcilePlans(ok([plan()]));
  const [again] = live(efsp, 'INCIRLIK');
  assert.ok(again, 'posted again');
  assert.notEqual(again.stripId, first.stripId);
  efsp.reconcilePlans(ok([plan()]));
  assert.equal(live(efsp, 'INCIRLIK').length, 1);
});

test('reconcilePlans persists the Board', () => {
  const { efsp, env } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const saved = JSON.parse(fs.readFileSync(env.CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH, 'utf8'));
  const [strip] = live(efsp, 'INCIRLIK');
  assert.ok(saved.boards.INCIRLIK.strips.some((s) => s.stripId === strip.stripId));
  assert.match(JSON.stringify(saved.flightData), /"planRef":\{"planId":"p-1"/);
});

test('after a mission reset and a restart the plan still posts again (the unlink is persisted)', () => {
  const { efsp, env } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [first] = live(efsp, 'INCIRLIK');
  efsp.resetForMission({ seq: 2, reason: 'test' });
  assert.equal(fdOf(efsp, first).planRef.stripId, null, 'the dropped Strip is unlinked from its plan');
  const restarted = setup(env).efsp;
  assert.equal(restarted.boardStoreFor('INCIRLIK').getStrip(first.stripId).state, 'DROPPED', 'the old drop came back');
  restarted.reconcilePlans(ok([plan()]));
  const [again] = live(restarted, 'INCIRLIK');
  assert.ok(again, 'posted again after the restart');
  assert.notEqual(again.stripId, first.stripId);
});

test('a plan amended to another Facility\'s field: cancelled PLAN_REROUTED here, posted there, in one run', () => {
  const { efsp } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [first] = live(efsp, 'INCIRLIK');
  const { messages } = efsp.reconcilePlans(ok([plan({ depAerodrome: 'LTXA', amendedAt: iso(at(18, 50)) })]));
  assert.equal(efsp.boardStoreFor('INCIRLIK').getStrip(first.stripId).state, 'DROPPED');
  const [rerouted] = entries(efsp, 'PLAN_REROUTED');
  assert.equal(rerouted.stripId, first.stripId);
  assert.equal(fdOf(efsp, first).planRef.rerouted, true);
  const [there] = live(efsp, 'TESTFIELD');
  assert.ok(there, 'posted at TESTFIELD');
  assert.equal(there.state, 'PENDING_CLEARANCE');
  assert.equal(fdOf(efsp, there).planRef.planId, 'p-1');
  assert.deepEqual(messages.map((m) => m.facilityId).sort(), ['INCIRLIK', 'TESTFIELD']);
  efsp.reconcilePlans(ok([plan({ depAerodrome: 'LTXA', amendedAt: iso(at(18, 50)) })]));
  assert.equal(live(efsp, 'TESTFIELD').length, 1, 'posted once');
});

test('a re-route whose cancel is refused does not post at the new Facility: the plan never has two Strips', () => {
  const { efsp } = setup();
  efsp.reconcilePlans(ok([plan()]));
  const [first] = live(efsp, 'INCIRLIK');
  const board = efsp.boardStoreFor('INCIRLIK');
  const retire = board.retireForPlan.bind(board);
  board.retireForPlan = () => ({ ok: false, reason: 'VALIDATION_ERROR', detail: 'refused for the test', touched: [], flightData: [] });
  captured(() => efsp.reconcilePlans(ok([plan({ depAerodrome: 'LTXA', amendedAt: iso(at(18, 50)) })])));
  assert.equal(board.getStrip(first.stripId).state, 'PROPOSED');
  assert.equal(live(efsp, 'TESTFIELD').length, 0, 'no post at TESTFIELD');
  board.retireForPlan = retire;
});

test('planValuesOf of a full plan names only PLAN_PATHS, and all of them', () => {
  const keys = Object.keys(planValuesOf(plan()));
  for (const k of keys) assert.ok(PLAN_PATHS.includes(k), k);
  assert.deepEqual([...keys].sort(), [...PLAN_PATHS].sort());
});
