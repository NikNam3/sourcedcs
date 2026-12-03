// A drop on a Bay or Position tab names no Rack (human ruling 2026-12-03, option b): a MoveStrip or TransferStrip with
// no `rackId` is placed by rule (board/rule-rack.js), the rule a system placement uses (Placement#placementRack): the
// Bay's only Rack; on an SFA frequency Bay the Rack of the flight's frequency; in a runway queue the end its flight data
// names, else the active end. When no rule decides, the op is refused VALIDATION_ERROR and nothing changes: never the
// first of several. A Rack the op does name is still checked (efsp-placement-rack.test.mjs), and CreateStrip still
// names one. A drop on a Position tab names no Bay either (ruling 2026-12-03): a TransferStrip with no `bayId` goes to
// the receiver's Bay for the state the Strip arrives in (its NLA step to that Position, a strip-type conversion, else
// its state now), then the Rack by the rule; no such Bay, refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './helpers/with-paths.mjs';
import { airspaceFile } from './helpers/airspace-file.mjs';

const paths = withPaths('efsp-tab-drop-rack-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES });
fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
paths.apply();
const { createEfsp } = await import('../src/efsp/index.js');
const { rackByRule } = await import('../src/efsp/board/rule-rack.js');
const { freshEfsp, act, mustAct, jumpTo, DEPARTURE_FLIGHT_DATA } = await import('./helpers/efsp-scenario.mjs');

const STAFFED = { OPS: 'INCIRLIK', CD: 'INCIRLIK', GC: 'INCIRLIK', LC: 'INCIRLIK', AP: 'INCIRLIK', PAR: 'INCIRLIK' };
const board = (efsp) => efsp.boardStoreFor('INCIRLIK');
const get = (efsp, s) => board(efsp).getStrip(s.stripId);
const where = (efsp, s) => { const x = get(efsp, s); return [x.ownerPositionId, x.bayId, x.rackId, x.state]; };
const toLcTab = { kind: 'TransferStrip', toPositionId: 'LC', bayId: 'lc-runway-queue' };
let n = 0;

function taxiing(efsp, c, departureRunway) {
  let s = mustAct(efsp, c.OPS, 'OPS', null, {
    kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE',
    flightData: { ...DEPARTURE_FLIGHT_DATA, callsign: `TAB${++n}`, ...(departureRunway ? { departureRunway } : {}) },
  });
  s = jumpTo(efsp, c.OPS, 'OPS', s, 'TAXI');
  return mustAct(efsp, c.OPS, 'OPS', s, { kind: 'TransferStrip', toPositionId: 'GC', bayId: 'gc-taxi-out', rackId: 'main' });
}

const activeRunway = (efsp, end) => {
  const windFromTrue = end === '23' ? 232 : 52;
  assert.equal(efsp.runwayStatusStore.setActiveRunwayFromWind('INCIRLIK', { windFromTrue, windKt: 10, missionSession: ++n }).activeRunway, end);
};

function runwayAct(efsp, member, positionId, op) {
  const current = efsp.runwayStatusStore.getRunwayStatus('INCIRLIK');
  const ack = efsp.handleMessage(member.session, {
    version: 1, type: 'efsp-runway-status-mutation', clientMutationId: crypto.randomUUID(),
    facilityId: 'INCIRLIK', baseRev: current.rev, actingPositionId: positionId, op,
  }).ack;
  assert.equal(ack.ok, true, `${op.kind}: ${JSON.stringify(ack)}`);
}

function refused(ack, pattern) {
  assert.equal(ack.ok, false, JSON.stringify(ack));
  assert.equal(ack.reason, 'VALIDATION_ERROR', JSON.stringify(ack));
  if (pattern) assert.match(ack.detail, pattern);
}

test('a departure dropped on LC\'s tab with runway 23 active lands on rwy-23', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  activeRunway(efsp, '23');
  const s = taxiing(efsp, c, null);
  const ack = act(efsp, c.GC, 'GC', get(efsp, s), toLcTab);
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.deepEqual(where(efsp, s), ['LC', 'lc-runway-queue', 'rwy-23', 'RUNWAY_QUEUE']);
});

test('the runway the flight filed comes before the active one, as for every system placement', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  activeRunway(efsp, '23');
  const s = taxiing(efsp, c, '05');
  mustAct(efsp, c.GC, 'GC', get(efsp, s), toLcTab);
  assert.deepEqual(where(efsp, s), ['LC', 'lc-runway-queue', 'rwy-05', 'RUNWAY_QUEUE']);
});

test('with no runway filed and no active runway, the drop is refused and the Strip stays with GC', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  assert.equal(efsp.runwayStatusStore.getRunwayStatus('INCIRLIK').activeRunway, null);
  const s = taxiing(efsp, c, null);
  const before = get(efsp, s);
  refused(act(efsp, c.GC, 'GC', before, toLcTab), /no runway.*rwy-05, rwy-23/);
  assert.deepEqual(where(efsp, s), ['GC', 'gc-taxi-out', 'main', 'TAXI']);
  assert.equal(get(efsp, s).rev, before.rev);
});

test('during a runway change the Strip takes the end that is still active; after it completes, the new one', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  activeRunway(efsp, '05');
  runwayAct(efsp, c.LC, 'LC', { kind: 'ProposeRunwayChange', toRunwayId: '23' });
  runwayAct(efsp, c.OPS, 'OPS', { kind: 'AckRunwayChange' });
  runwayAct(efsp, c.AP, 'AP', { kind: 'AckRunwayChange' });
  runwayAct(efsp, c.LC, 'LC', { kind: 'BeginRunwayChange' });
  const during = taxiing(efsp, c, null);
  mustAct(efsp, c.GC, 'GC', get(efsp, during), toLcTab);
  assert.deepEqual(where(efsp, during), ['LC', 'lc-runway-queue', 'rwy-05', 'RUNWAY_QUEUE']);
  runwayAct(efsp, c.LC, 'LC', { kind: 'CompleteRunwayChange' });
  // Completed, 23 awaits its inspection: the rule picks rwy-23 and the runway gate (the drag's NLA check) refuses it.
  const after = taxiing(efsp, c, null);
  const ack = act(efsp, c.GC, 'GC', get(efsp, after), toLcTab);
  assert.equal(ack.reason, 'NLA_INHIBITED', JSON.stringify(ack));
  assert.match(ack.detail, /awaiting inspection/);
  runwayAct(efsp, c.OPS, 'OPS', { kind: 'CompleteInspection', runwayId: '05/23' });
  mustAct(efsp, c.GC, 'GC', get(efsp, after), toLcTab);
  assert.deepEqual(where(efsp, after), ['LC', 'lc-runway-queue', 'rwy-23', 'RUNWAY_QUEUE']);
});

test('an arrival dropped on LC\'s runway-queue Bay tab is refused for its state, not its Rack', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  for (const active of [false, true]) {
    if (active) activeRunway(efsp, '23');
    let s = mustAct(efsp, c.AP, 'AP', null, {
      kind: 'CreateStrip', bayId: 'ap-inbound', rackId: 'main', stripType: 'ARRIVAL',
      flightData: { callsign: `ARR${++n}`, aircraftType: 'F16', wakeCategory: 'M', originAirport: 'LTAG' },
    });
    s = jumpTo(efsp, c.AP, 'AP', s, 'HANDED_TO_TOWER');
    const ack = act(efsp, c.AP, 'AP', s, toLcTab);
    assert.equal(ack.ok, false, JSON.stringify(ack));
    assert.doesNotMatch(ack.detail || '', /Rack|runway/, `active ${active}: ${ack.detail}`);
    assert.deepEqual(where(efsp, s), ['AP', 'ap-inbound', 'main', 'HANDED_TO_TOWER']);
  }
});

test('LC dropping its own queued Strip on its runway-queue tab keeps the rule\'s Rack', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  activeRunway(efsp, '23');
  const s = taxiing(efsp, c, null);
  mustAct(efsp, c.GC, 'GC', get(efsp, s), toLcTab);
  mustAct(efsp, c.LC, 'LC', get(efsp, s), { kind: 'MoveStrip', bayId: 'lc-runway-queue', rackId: 'rwy-05' });
  const back = mustAct(efsp, c.LC, 'LC', get(efsp, s), { kind: 'MoveStrip', bayId: 'lc-runway-queue' });
  assert.equal(back.rackId, 'rwy-23', 'the rule, not the Rack it sat on');
});

function onSfa(efsp, c, rackId) {
  const s = mustAct(efsp, c.AP, 'AP', null, {
    kind: 'CreateStrip', bayId: 'ap-inbound', rackId: 'main', stripType: 'ARRIVAL',
    flightData: { callsign: `SFA${++n}`, aircraftType: 'F16', wakeCategory: 'M', originAirport: 'LTAG' },
  });
  return rackId ? mustAct(efsp, c.AP, 'AP', s, { kind: 'MoveStrip', bayId: 'ap-sfa', rackId }) : s;
}

test('an SFA Strip dropped on the ap-sfa tab goes to the Rack of its frequency', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  const s = onSfa(efsp, c, 'freq-2');
  mustAct(efsp, c.AP, 'AP', get(efsp, s), { kind: 'MoveStrip', bayId: 'ap-inbound', rackId: 'main' });
  const back = mustAct(efsp, c.AP, 'AP', get(efsp, s), { kind: 'MoveStrip', bayId: 'ap-sfa' });
  assert.equal(back.rackId, 'freq-2');
});

test('a missed approach dropped on AP\'s ap-sfa tab returns to the Rack of its frequency', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  const s = onSfa(efsp, c, 'freq-3');
  mustAct(efsp, c.AP, 'AP', get(efsp, s), { kind: 'TransferStrip', toPositionId: 'PAR', bayId: 'par-final', rackId: 'main' });
  const ack = act(efsp, c.PAR, 'PAR', get(efsp, s), { kind: 'TransferStrip', toPositionId: 'AP', bayId: 'ap-sfa' });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.deepEqual(where(efsp, s).slice(0, 3), ['AP', 'ap-sfa', 'freq-3']);
});

test('a Strip with no SFA frequency dropped on the ap-sfa tab is refused: the frequency is the controller\'s choice', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  const s = onSfa(efsp, c, null);
  refused(act(efsp, c.AP, 'AP', s, { kind: 'MoveStrip', bayId: 'ap-sfa' }), /no SFA frequency.*freq-1/);
  assert.deepEqual(where(efsp, s), ['AP', 'ap-inbound', 'main', s.state]);
});

test('a Strip whose frequency no longer has a Rack (the SOT answer gone) is refused', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  const s = onSfa(efsp, c, 'freq-2');
  mustAct(efsp, c.AP, 'AP', get(efsp, s), { kind: 'MoveStrip', bayId: 'ap-inbound', rackId: 'main' });
  efsp.serviceFrequencies.noteAnswer(null);
  refused(act(efsp, c.AP, 'AP', get(efsp, s), { kind: 'MoveStrip', bayId: 'ap-sfa' }), /SFA\d+'s frequency 233\.1 has no Rack in ap-sfa/);
  assert.equal(get(efsp, s).bayId, 'ap-inbound');
});

test('a single-Rack Bay with no Rack named takes its only Rack', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  const s = taxiing(efsp, c, null);
  const moved = mustAct(efsp, c.GC, 'GC', get(efsp, s), { kind: 'MoveStrip', bayId: 'gc-taxi-out' });
  assert.equal(moved.rackId, 'main');
});

test('a tab drop the rule placed is undone back where the Strip was', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  activeRunway(efsp, '23');
  const s = taxiing(efsp, c, null);
  const ack = act(efsp, c.GC, 'GC', get(efsp, s), toLcTab);
  assert.ok(ack.undoable, JSON.stringify(ack));
  const undone = act(efsp, c.GC, 'GC', null, { kind: 'Undo', actionId: ack.undoable.actionId });
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.deepEqual(where(efsp, s), ['GC', 'gc-taxi-out', 'main', 'TAXI']);
});

test('rackByRule: a Bay of several Racks with no rule refuses and names them; a named Rack is not its business', () => {
  const bay = { bayId: 'b', rackIds: ['x', 'y'] };
  const ctx = {
    rules: { bayDescriptor: () => bay },
    placement: { runwayStatusView: () => null },
    flightDataStore: { getFlightData: () => null },
  };
  const got = rackByRule(ctx, { stripId: 's', callsign: 'X' }, 'b');
  assert.equal(got.rackId, undefined);
  assert.match(got.refused, /b has Racks x, y/);
  assert.deepEqual(rackByRule({ ...ctx, rules: { bayDescriptor: () => ({ bayId: 'b', rackIds: ['only'] }) } }, {}, 'b'), { rackId: 'only' });
});

const toTab = (toPositionId) => ({ kind: 'TransferStrip', toPositionId });

test('Position tab: a taxiing departure dropped on LC\'s tab goes to the runway queue, on the active runway\'s Rack', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  activeRunway(efsp, '23');
  const s = taxiing(efsp, c, null);
  const ack = act(efsp, c.GC, 'GC', get(efsp, s), toTab('LC'));
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.deepEqual(where(efsp, s), ['LC', 'lc-runway-queue', 'rwy-23', 'RUNWAY_QUEUE']);
});

test('Position tab: with no runway to decide the Rack, the drop on LC\'s tab is refused and nothing moves', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  const s = taxiing(efsp, c, null);
  refused(act(efsp, c.GC, 'GC', get(efsp, s), toTab('LC')), /no runway/);
  assert.deepEqual(where(efsp, s), ['GC', 'gc-taxi-out', 'main', 'TAXI']);
});

test('Position tab: an arrival handed to tower dropped on LC\'s tab goes to lc-arrivals', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  let s = mustAct(efsp, c.AP, 'AP', null, {
    kind: 'CreateStrip', bayId: 'ap-inbound', rackId: 'main', stripType: 'ARRIVAL',
    flightData: { callsign: `ARR${++n}`, aircraftType: 'F16', wakeCategory: 'M', originAirport: 'LTAG' },
  });
  s = jumpTo(efsp, c.AP, 'AP', s, 'HANDED_TO_TOWER');
  const ack = act(efsp, c.AP, 'AP', s, toTab('LC'));
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.deepEqual(where(efsp, s), ['LC', 'lc-arrivals', 'main', 'HANDED_TO_TOWER']);
});

test('Position tab: a Strip whose state no Bay of that Position implies is refused with the reason', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  let s = mustAct(efsp, c.OPS, 'OPS', null, {
    kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE',
    flightData: { ...DEPARTURE_FLIGHT_DATA, callsign: `RDY${++n}` },
  });
  s = jumpTo(efsp, c.OPS, 'OPS', s, 'READY');
  s = mustAct(efsp, c.OPS, 'OPS', s, { kind: 'TransferStrip', toPositionId: 'GC', bayId: 'gc-pushback', rackId: 'main' });
  // READY's next step is GC's own (taxi), not LC's, and LC has no Bay for READY.
  refused(act(efsp, c.GC, 'GC', get(efsp, s), toTab('LC')), /LC has no Bay for RDY\d+ \(DEPARTURE READY\)/);
  assert.deepEqual(where(efsp, s), ['GC', 'gc-pushback', 'main', 'READY']);
});

test('Position tab: a missed approach dropped on AP\'s tab goes back to the SFA Rack of its frequency', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  const s = onSfa(efsp, c, 'freq-3');
  mustAct(efsp, c.AP, 'AP', get(efsp, s), { kind: 'TransferStrip', toPositionId: 'PAR', bayId: 'par-final', rackId: 'main' });
  const ack = act(efsp, c.PAR, 'PAR', get(efsp, s), toTab('AP'));
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.deepEqual(where(efsp, s).slice(0, 3), ['AP', 'ap-sfa', 'freq-3']);
});

test('Position tab: the drop is undone back where the Strip was', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  activeRunway(efsp, '05');
  const s = taxiing(efsp, c, null);
  const ack = act(efsp, c.GC, 'GC', get(efsp, s), toTab('LC'));
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(act(efsp, c.GC, 'GC', null, { kind: 'Undo', actionId: ack.undoable.actionId }).ok, true);
  assert.deepEqual(where(efsp, s), ['GC', 'gc-taxi-out', 'main', 'TAXI']);
});

test('a MoveStrip still names its Bay', () => {
  const { efsp, c } = freshEfsp(createEfsp, STAFFED);
  const s = taxiing(efsp, c, null);
  refused(act(efsp, c.GC, 'GC', get(efsp, s), { kind: 'MoveStrip' }), /no such Bay/);
});
