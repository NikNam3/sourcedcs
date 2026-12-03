// The plan poster's pure decision (DES-V26 §3.2-3.3, V26-PLAN-1 Task 5): from the SOT's flight-plans answer and the
// Board's posted Strips, which posts, amends, notes, cancels, purges and reshifts to make. Wall 19:00Z, mission 06:00Z.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { decidePlanActions, normaliseCallsign } = require('../src/efsp/plan-post/plan-decide.js');
const { ROLES } = require('../src/efsp/authority/roles.js');

const at = (h, m, d = 3) => Date.UTC(2026, 11, d, h, m);
const iso = (ms) => new Date(ms).toISOString();
const MIN = 60000;
const WALL = at(19, 0);
const MISSION = at(6, 0);

const OPS_ROUTE = { facilityId: 'INCIRLIK', role: ROLES.OPS, pickup: false, positionId: 'INC_OPS', leadMin: 45, purgeMin: 120 };
const routeField = (field) => (field === 'LTAG' ? OPS_ROUTE : null);

function plan(over = {}) {
  return {
    id: 7, aircraftId: 'VENOM11', flightRules: 'I', depAerodrome: 'LTAG', destAerodrome: 'LTAG', route: 'DCT',
    levelValue: 'F250', otherInfo: '', aircraftType: 'F16', wtc: 'M', numAircraft: 2, depTime: '1930',
    submittedAt: iso(at(18, 30)), ...over,
  };
}

const ok = (plans) => ({ state: 'OK', value: plans, asOf: iso(WALL) });
// Filed at 15:30Z: a 16:00Z or 17:00Z plan is today's (the next occurrence, plan-time.js), not tomorrow's.
const FILED_EARLY = iso(at(15, 30));

// A posted entry whose flight data matches plan() exactly.
function posted(over = {}) {
  const { planRef, fields, ...rest } = over;
  return {
    stripId: 'S1', state: 'PROPOSED', flightDataId: 'F1', facilityId: 'INCIRLIK', purgeMin: 120,
    missionDepUtc: at(6, 30), edctUtc: null, lastControllerEditWall: null, planNote: null, provenance: {},
    planRef: { planId: 7, aircraftId: 'VENOM11', realDepUtc: at(19, 30), stripId: 'S1', pinned: false, lastEditWall: null, ...planRef },
    fields: {
      'identity.callsign': 'VENOM11', 'identity.flightSize': 2, 'identity.aircraftType': 'F16', 'identity.wakeCategory': 'M',
      'filed.route': 'DCT', 'filed.requestedAltitude': 'F250', 'filed.departureAirport': 'LTAG',
      'filed.destinationAirport': 'LTAG', 'filed.remarks': '', ...fields,
    },
    ...rest,
    shownDepUtc: rest.shownDepUtc ?? rest.missionDepUtc ?? at(6, 30),
  };
}

function decide(over = {}) {
  return decidePlanActions({
    answer: ok([plan()]), posted: [], handMade: new Map(), routeField, wallNow: WALL, missionNow: MISSION,
    clockSource: 'MISSION', ...over,
  });
}
const kinds = (actions) => actions.map((a) => a.kind);

// Ruling I6: a hand-made DEPARTURE with the plan's callsign made after the plan was filed (or amended) consumes it at
// that Facility, even once DROPPED. `handMadeDropped`: per Facility, callsign -> the latest such Strip's creation, wall ms.
test('a dropped hand-made Strip made after the filing consumes the plan: no post, no skip', () => {
  const dropped = new Map([['INCIRLIK', new Map([['VENOM11', at(18, 40)]])]]);
  assert.deepEqual(decide({ handMadeDropped: dropped }), []);
  const past = plan({ depTime: '1659', submittedAt: FILED_EARLY });
  assert.deepEqual(decide({ answer: ok([past]), handMadeDropped: dropped }), []);
});

test('a dropped hand-made Strip made before the filing or amend, or at another Facility, consumes nothing', () => {
  const before = new Map([['INCIRLIK', new Map([['VENOM11', at(18, 20)]])]]);
  assert.deepEqual(kinds(decide({ handMadeDropped: before })), ['post']);
  const beforeAmend = new Map([['INCIRLIK', new Map([['VENOM11', at(18, 40)]])]]);
  assert.deepEqual(kinds(decide({ answer: ok([plan({ amendedAt: iso(at(18, 45)) })]), handMadeDropped: beforeAmend })), ['post']);
  const elsewhere = new Map([['AKROTIRI', new Map([['VENOM11', at(18, 40)]])]]);
  assert.deepEqual(kinds(decide({ handMadeDropped: elsewhere })), ['post']);
});

test('flight rules: V never posts', () => {
  assert.deepEqual(decide({ answer: ok([plan({ flightRules: 'V' })]) }), []);
});

test('flight rules: I, Y and Z post', () => {
  for (const flightRules of ['I', 'Y', 'Z']) {
    assert.deepEqual(kinds(decide({ answer: ok([plan({ flightRules })]) })), ['post'], flightRules);
  }
});

test('window: P 19:46Z is not yet due', () => {
  assert.deepEqual(decide({ answer: ok([plan({ depTime: '1946' })]) }), []);
});

test('window: P 19:45Z posts, the P-time in mission time 06:45Z', () => {
  const p = plan({ depTime: '1945' });
  const [a] = decide({ answer: ok([p]) });
  assert.deepEqual(a, { kind: 'post', plan: p, route: OPS_ROUTE, realDepMs: at(19, 45), missionDepMs: at(6, 45) });
});

test('window: P 18:00Z, filed late, posts at once', () => {
  assert.deepEqual(kinds(decide({ answer: ok([plan({ depTime: '1800' })]) })), ['post']);
});

test('window: P 16:59Z is past its purge time and never posts: a skip, for the poster to log once', () => {
  assert.deepEqual(decide({ answer: ok([plan({ depTime: '1659', submittedAt: FILED_EARLY })]) }), [{ kind: 'skip', planId: 7, reason: 'PASSED' }]);
});

test('window: no DOF, filed at 18:30Z for 16:59Z is tomorrow\'s, the next occurrence: not due, no skip', () => {
  assert.deepEqual(decide({ answer: ok([plan({ depTime: '1659' })]) }), []);
});

test('window: a plan past its time that already posted, or is V, or routes to no field, is no skip', () => {
  const past = plan({ depTime: '1659', submittedAt: FILED_EARLY });
  const purged = posted({ state: 'DROPPED', planRef: { realDepUtc: at(16, 59) } });
  assert.deepEqual(decide({ answer: ok([past]), posted: [purged] }), []);
  assert.deepEqual(decide({ answer: ok([{ ...past, flightRules: 'V' }]) }), []);
  assert.deepEqual(decide({ answer: ok([{ ...past, depAerodrome: 'XXXX' }]) }), []);
});

test('no time to date the plan by: no post', () => {
  assert.deepEqual(decide({ answer: ok([plan({ depTime: 'xx' })]) }), []);
});

test('hand-made VENOM11 at INCIRLIK stops the post', () => {
  assert.deepEqual(decide({ handMade: new Map([['INCIRLIK', new Set(['VENOM11'])]]) }), []);
});

test('callsigns normalise: "venom 11" is VENOM11', () => {
  assert.equal(normaliseCallsign(' venom 11 '), 'VENOM11');
  assert.deepEqual(decide({ answer: ok([plan({ aircraftId: 'VENOM 11' })]), handMade: new Map([['INCIRLIK', new Set(['VENOM11'])]]) }), []);
});

test('a hand-made VENOM11 at CENTER does not stop an INCIRLIK post', () => {
  assert.deepEqual(kinds(decide({ handMade: new Map([['CENTER', new Set(['VENOM11'])]]) })), ['post']);
});

test('a live Strip of another plan with the same callsign stops the post', () => {
  const other = posted({ stripId: 'S9', state: 'CLEARED', planRef: { planId: 3 } });
  assert.deepEqual(kinds(decide({ posted: [other] }).filter((a) => a.kind === 'post')), []);
});

test('posted already, any state including DROPPED: no second post', () => {
  for (const state of ['PROPOSED', 'CLEARED', 'DEPARTED', 'HANDED_OFF', 'DROPPED']) {
    assert.ok(!kinds(decide({ posted: [posted({ state })] })).includes('post'), state);
  }
});

test('nothing changed: no action for a posted Strip', () => {
  assert.deepEqual(decide({ posted: [posted()] }), []);
});

test('amend: a PROPOSED Strip gets only the changed field', () => {
  const actions = decide({ answer: ok([plan({ route: 'ADANA DCT' })]), posted: [posted()] });
  assert.deepEqual(actions, [{
    kind: 'amend', stripId: 'S1', changes: { 'filed.route': 'ADANA DCT' },
    planRef: { planId: 7, aircraftId: 'VENOM11', realDepUtc: at(19, 30) },
  }]);
});

test('amend: PENDING_CLEARANCE is the plan\'s too', () => {
  assert.deepEqual(kinds(decide({ answer: ok([plan({ route: 'X' })]), posted: [posted({ state: 'PENDING_CLEARANCE' })] })), ['amend']);
});

test('amend: pinned and the route changed is a CHANGED note, no amend', () => {
  const actions = decide({ answer: ok([plan({ route: 'ADANA DCT' })]), posted: [posted({ planRef: { pinned: true } })] });
  assert.deepEqual(actions, [{ kind: 'note', stripId: 'S1', note: 'CHANGED' }]);
});

test('amend: a field the controller entered is theirs, not a change of the plan', () => {
  const entry = posted({ planRef: { pinned: true }, fields: { 'filed.route': 'HAND' }, provenance: { 'filed.route': 'CONTROLLER_ENTERED' } });
  assert.deepEqual(decide({ posted: [entry] }), []);
});

test('amend: CLEARED, READY and TAXI get a CHANGED note', () => {
  for (const state of ['CLEARED', 'READY', 'TAXI', 'RUNWAY_QUEUE', 'LUAW']) {
    const actions = decide({ answer: ok([plan({ route: 'X' })]), posted: [posted({ state })] });
    assert.deepEqual(actions, [{ kind: 'note', stripId: 'S1', note: 'CHANGED' }], state);
  }
});

test('amend: a note already shown is not sent again', () => {
  assert.deepEqual(decide({ answer: ok([plan({ route: 'X' })]), posted: [posted({ state: 'CLEARED', planNote: 'CHANGED' })] }), []);
});

// Ruling I2: a controller's Block edit acknowledges the plan as it stands (planRef.acked, board/ops/set-block.js).
const versionOf = (p) => ({ realDepUtc: at(19, 30), aircraftId: p.aircraftId, amendedAt: p.amendedAt ?? null, gone: false });
const GONE = { realDepUtc: null, aircraftId: null, amendedAt: null, gone: true };

test('acknowledged: the plan as it was acknowledged raises no CHANGED note, pinned or cleared', () => {
  const p = plan({ route: 'X', amendedAt: iso(at(18, 50)) });
  for (const over of [{ planRef: { pinned: true, acked: versionOf(p) } }, { state: 'CLEARED', planRef: { pinned: true, acked: versionOf(p) } }]) {
    assert.deepEqual(decide({ answer: ok([p]), posted: [posted(over)] }), [], JSON.stringify(over));
  }
});

test('acknowledged: a further amend raises CHANGED again', () => {
  const acked = versionOf(plan({ route: 'X', amendedAt: iso(at(18, 50)) }));
  const later = plan({ route: 'Y', amendedAt: iso(at(18, 55)) });
  const actions = decide({ answer: ok([later]), posted: [posted({ state: 'CLEARED', planRef: { pinned: true, acked } })] });
  assert.deepEqual(actions, [{ kind: 'note', stripId: 'S1', note: 'CHANGED' }]);
});

test('acknowledged: an open CHANGED note whose plan moved on since it was raised is raised again (its version is the new one)', () => {
  const noted = versionOf(plan({ route: 'X', amendedAt: iso(at(18, 50)) }));
  const later = plan({ route: 'Y', amendedAt: iso(at(18, 55)) });
  const entry = posted({ state: 'CLEARED', planNote: 'CHANGED', planRef: { noted } });
  assert.deepEqual(decide({ answer: ok([later]), posted: [entry] }), [{ kind: 'note', stripId: 'S1', note: 'CHANGED' }]);
  const same = posted({ state: 'CLEARED', planNote: 'CHANGED', planRef: { noted: versionOf(later) } });
  assert.deepEqual(decide({ answer: ok([later]), posted: [same] }), []);
});

test('acknowledged: a cancellation acknowledged raises no CANCELLED note', () => {
  assert.deepEqual(decide({ answer: ok([]), posted: [posted({ state: 'CLEARED', planRef: { pinned: true, acked: GONE } })] }), []);
  const ackedChange = versionOf(plan({ route: 'X', amendedAt: iso(at(18, 50)) }));
  assert.deepEqual(decide({ answer: ok([]), posted: [posted({ state: 'CLEARED', planRef: { pinned: true, acked: ackedChange } })] }),
    [{ kind: 'note', stripId: 'S1', note: 'CANCELLED' }]);
});

test('amend: DEPARTED or later, nothing', () => {
  for (const state of ['DEPARTED', 'HANDED_OFF', 'DROPPED']) {
    assert.deepEqual(decide({ answer: ok([plan({ route: 'X' })]), posted: [posted({ state })] }), [], state);
  }
});

test('amend: depTime 2 h later carries the new realDepUtc and reshifts the P-time', () => {
  const p = plan({ depTime: '2130', amendedAt: iso(at(18, 55)) });
  const actions = decide({ answer: ok([p]), posted: [posted()] });
  assert.deepEqual(actions, [
    { kind: 'amend', stripId: 'S1', changes: {}, planRef: { planId: 7, aircraftId: 'VENOM11', realDepUtc: at(21, 30) } },
    { kind: 'reshift', stripId: 'S1', missionDepMs: at(8, 30) },
  ]);
});

test('amend: the new realDepUtc re-arms the purge (no purge at the old time + 2 h)', () => {
  const p = plan({ depTime: '2130', amendedAt: iso(at(19, 0)) });
  const entry = posted({ planRef: { realDepUtc: at(16, 30) }, missionDepUtc: at(3, 30) });
  assert.ok(!kinds(decide({ answer: ok([p]), posted: [entry] })).includes('purge'));
});

test('plan gone: PROPOSED and PENDING_CLEARANCE are cancelled', () => {
  for (const state of ['PROPOSED', 'PENDING_CLEARANCE']) {
    assert.deepEqual(decide({ answer: ok([]), posted: [posted({ state })] }), [{ kind: 'cancel', stripId: 'S1' }], state);
  }
});

test('plan gone: CLEARED to LUAW get a CANCELLED note', () => {
  for (const state of ['CLEARED', 'READY', 'TAXI', 'RUNWAY_QUEUE', 'LUAW']) {
    assert.deepEqual(decide({ answer: ok([]), posted: [posted({ state })] }), [{ kind: 'note', stripId: 'S1', note: 'CANCELLED' }], state);
  }
});

test('plan gone: DEPARTED or later, nothing', () => {
  for (const state of ['DEPARTED', 'HANDED_OFF', 'DROPPED']) {
    assert.deepEqual(decide({ answer: ok([]), posted: [posted({ state })] }), [], state);
  }
});

test('answer NONE or old: no post, amend, note or cancel; purge and reshift still decided', () => {
  const due = posted({ stripId: 'S2', planRef: { planId: 8, aircraftId: 'X2', stripId: 'S2', realDepUtc: at(16, 0) }, missionDepUtc: at(3, 0) });
  const moved = posted({ stripId: 'S3', planRef: { planId: 9, aircraftId: 'X3', stripId: 'S3' }, missionDepUtc: at(6, 20) });
  const cleared = posted({ stripId: 'S4', state: 'CLEARED', planRef: { planId: 10, aircraftId: 'X4', stripId: 'S4' } });
  const answers = [
    { state: 'NONE', reason: 'SOT_UNAVAILABLE' },
    { state: 'OK', value: [plan({ id: 99, aircraftId: 'NEW1' })], old: true, asOf: iso(WALL) },
    null,
  ];
  for (const answer of answers) {
    const actions = decide({ answer, posted: [due, moved, cleared] });
    assert.deepEqual(actions, [
      { kind: 'purge', stripId: 'S2' },
      { kind: 'reshift', stripId: 'S3', missionDepMs: at(6, 30) },
    ], JSON.stringify(answer));
  }
});

test('purge: a ground-state Strip 2 h past its P-time is purged', () => {
  const entry = posted({ planRef: { realDepUtc: at(17, 0) }, missionDepUtc: at(4, 0) });
  assert.deepEqual(decide({ answer: ok([plan({ depTime: '1700', submittedAt: FILED_EARLY })]), posted: [entry] }), [{ kind: 'purge', stripId: 'S1' }]);
  const early = posted({ planRef: { realDepUtc: at(17, 1) }, missionDepUtc: at(4, 1) });
  assert.deepEqual(decide({ answer: ok([plan({ depTime: '1701', submittedAt: FILED_EARLY })]), posted: [early] }), []);
});

test('purge: the EDCT, where later, keys the purge', () => {
  const entry = posted({ planRef: { realDepUtc: at(16, 0) }, missionDepUtc: at(3, 0), edctUtc: at(5, 30) });
  assert.deepEqual(decide({ answer: ok([plan({ depTime: '1600', submittedAt: FILED_EARLY })]), posted: [entry] }), []);
  const late = posted({ planRef: { realDepUtc: at(16, 0) }, missionDepUtc: at(3, 0), edctUtc: at(4, 0) });
  assert.deepEqual(decide({ answer: ok([plan({ depTime: '1600', submittedAt: FILED_EARLY })]), posted: [late] }), [{ kind: 'purge', stripId: 'S1' }]);
});

test('purge: only in a ground state', () => {
  for (const state of ['CLEARED', 'TAXI', 'DEPARTED', 'DROPPED']) {
    const entry = posted({ state, planRef: { realDepUtc: at(16, 0) }, missionDepUtc: at(3, 0) });
    assert.ok(!kinds(decide({ answer: ok([plan({ depTime: '1600', submittedAt: FILED_EARLY })]), posted: [entry] })).includes('purge'), state);
  }
});

test('purge: deferred while a controller edited within 5 min', () => {
  const recent = posted({ planRef: { realDepUtc: at(16, 0), pinned: true }, missionDepUtc: at(3, 0), lastControllerEditWall: WALL - 4 * MIN });
  assert.deepEqual(decide({ answer: ok([plan({ depTime: '1600', submittedAt: FILED_EARLY })]), posted: [recent] }), []);
  const older = posted({ planRef: { realDepUtc: at(16, 0), pinned: true }, missionDepUtc: at(3, 0), lastControllerEditWall: WALL - 5 * MIN });
  assert.deepEqual(decide({ answer: ok([plan({ depTime: '1600', submittedAt: FILED_EARLY })]), posted: [older] }), [{ kind: 'purge', stripId: 'S1' }]);
});

test('purge: a pinned plan keys on the Strip\'s shown P-time, not planRef', () => {
  // planRef says 16:00Z, but the controller moved the P-time to 07:00Z mission (20:00Z real): not due.
  const entry = posted({ planRef: { realDepUtc: at(16, 0), pinned: true }, missionDepUtc: at(7, 0) });
  assert.deepEqual(decide({ answer: ok([plan({ depTime: '1600', submittedAt: FILED_EARLY })]), posted: [entry] }), []);
});

test('purge on the WALL clock: only by planRef.realDepUtc (real UTC), never by a mission time', () => {
  // The mission clock lost DCS: mission now is wall now, so a mission time on the Strip cannot be converted.
  const wall = { clockSource: 'WALL', missionNow: WALL };
  const answer = ok([plan({ depTime: '1600', submittedAt: FILED_EARLY })]);
  const unpinned = posted({ planRef: { realDepUtc: at(16, 0) }, missionDepUtc: at(3, 0) });
  assert.deepEqual(decide({ ...wall, answer, posted: [unpinned] }), [{ kind: 'purge', stripId: 'S1' }], 'real UTC still purges');
  // Pinned: the shown P-time (mission 07:00Z, 20:00Z real) read as real 07:00Z would purge at once.
  const pinned = posted({ planRef: { realDepUtc: at(16, 0), pinned: true }, missionDepUtc: at(3, 0), shownDepUtc: at(7, 0) });
  assert.deepEqual(decide({ ...wall, answer, posted: [pinned] }), [], 'pinned');
  const edct = posted({ planRef: { realDepUtc: at(16, 0) }, missionDepUtc: at(3, 0), edctUtc: at(5, 30) });
  assert.deepEqual(decide({ ...wall, answer, posted: [edct] }), [], 'EDCT');
  // The Strip's last controller edit is a mission time: its grace cannot be judged, so no purge.
  const edited = posted({ planRef: { realDepUtc: at(16, 0) }, missionDepUtc: at(3, 0), lastControllerEditWall: WALL - 60 * MIN });
  assert.deepEqual(decide({ ...wall, answer, posted: [edited] }), [], 'edit grace');
  // planRef.lastEditWall is wall time: it still defers.
  const recent = posted({ planRef: { realDepUtc: at(16, 0), lastEditWall: WALL - MIN }, missionDepUtc: at(3, 0) });
  assert.deepEqual(decide({ ...wall, answer, posted: [recent] }), [], 'wall edit grace');
});

test('purge: a cancelled plan is cancelled, not also purged', () => {
  const entry = posted({ planRef: { realDepUtc: at(16, 0) }, missionDepUtc: at(3, 0) });
  assert.deepEqual(decide({ answer: ok([]), posted: [entry] }), [{ kind: 'cancel', stripId: 'S1' }]);
});

test('reshift: the offset moved by a minute or more', () => {
  const entry = posted({ missionDepUtc: at(6, 29) });
  assert.deepEqual(decide({ posted: [entry] }), [{ kind: 'reshift', stripId: 'S1', missionDepMs: at(6, 30) }]);
  assert.deepEqual(decide({ posted: [posted({ missionDepUtc: at(6, 30) - 59999 })] }), []);
});

test('reshift: before departure only, never pinned, never on the WALL clock', () => {
  const moved = { missionDepUtc: at(6, 20) };
  assert.deepEqual(kinds(decide({ posted: [posted({ ...moved, state: 'LUAW' })] })), ['reshift']);
  for (const state of ['DEPARTED', 'HANDED_OFF', 'DROPPED']) assert.deepEqual(decide({ posted: [posted({ ...moved, state })] }), [], state);
  assert.deepEqual(decide({ posted: [posted({ ...moved, planRef: { pinned: true } })] }), []);
  assert.deepEqual(decide({ posted: [posted(moved)], clockSource: 'WALL' }), []);
});

test('routing: a pickup field or no receiver, no post', () => {
  assert.deepEqual(decide({ routeField: () => ({ ...OPS_ROUTE, pickup: true }) }), []);
  assert.deepEqual(decide({ routeField: () => null }), []);
});

// Review fix round 1 (I1-I3, M1).
const AKR_ROUTE = { facilityId: 'AKROTIRI', role: ROLES.OPS, pickup: false, positionId: 'AKR_OPS', leadMin: 45, purgeMin: 120 };
const PICKUP_ROUTE = { facilityId: 'CENTER', role: ROLES.CTR, pickup: true, positionId: 'CTR', leadMin: 45, purgeMin: 120 };
const twoFields = (field) => ({ LTAG: OPS_ROUTE, LCRA: AKR_ROUTE, LTXX: PICKUP_ROUTE }[field] || null);

test('two plans with one callsign to one Facility: only the first posts', () => {
  const actions = decide({ answer: ok([plan({ id: 7 }), plan({ id: 8, aircraftId: 'VENOM 11' })]) });
  assert.deepEqual(actions.map((a) => [a.kind, a.plan.id]), [['post', 7]]);
});

test('a renamed posted Strip keeps its new callsign taken', () => {
  const renamed = posted({ planRef: { pinned: true }, fields: { 'identity.callsign': 'VIPER21' }, provenance: { 'identity.callsign': 'CONTROLLER_ENTERED' } });
  const actions = decide({ answer: ok([plan(), plan({ id: 8, aircraftId: 'VIPER21' })]), posted: [renamed] });
  assert.ok(!kinds(actions).includes('post'));
});

test('re-route: an unpinned PROPOSED Strip whose field moved to another Facility is cancelled and posts there', () => {
  const p = plan({ depAerodrome: 'LCRA' });
  const actions = decide({ answer: ok([p]), posted: [posted()], routeField: twoFields });
  assert.deepEqual(actions, [
    { kind: 'cancel', stripId: 'S1', reason: 'PLAN_REROUTED' },
    { kind: 'post', plan: p, route: AKR_ROUTE, realDepMs: at(19, 30), missionDepMs: at(6, 30) },
  ]);
});

test('re-route: after the cancel, the rerouted drop at the old Facility does not stop the post at the new one', () => {
  const p = plan({ depAerodrome: 'LCRA' });
  const gone = posted({ state: 'DROPPED', planRef: { rerouted: true } });
  assert.deepEqual(kinds(decide({ answer: ok([p]), posted: [gone], routeField: twoFields })), ['post']);
  const there = posted({ stripId: 'S2', facilityId: 'AKROTIRI', state: 'DROPPED', planRef: { stripId: 'S2' } });
  assert.deepEqual(decide({ answer: ok([p]), posted: [gone, there], routeField: twoFields }), []);
});

test('re-route: pinned, or CLEARED or later, keeps the Strip with a CHANGED note', () => {
  const p = plan({ depAerodrome: 'LCRA' });
  for (const entry of [posted({ planRef: { pinned: true } }), posted({ state: 'CLEARED' })]) {
    assert.deepEqual(decide({ answer: ok([p]), posted: [entry], routeField: twoFields }), [{ kind: 'note', stripId: 'S1', note: 'CHANGED' }]);
  }
});

test('re-route: a pickup field (§4, not built) or no receiver moves nothing: the Strip is amended in place', () => {
  for (const depAerodrome of ['LTXX', 'ZZZZ']) {
    const actions = decide({ answer: ok([plan({ depAerodrome })]), posted: [posted()], routeField: twoFields });
    assert.deepEqual(kinds(actions), ['amend'], depAerodrome);
    assert.deepEqual(actions[0].changes, { 'filed.departureAirport': depAerodrome });
  }
});

test('reshift: a stamped takeoff reshifts nothing', () => {
  assert.deepEqual(decide({ posted: [posted({ missionDepUtc: at(6, 20), state: 'LUAW', takeoffStampedUtc: at(6, 19) })] }), []);
});

// Review fix round 2: a re-route is a pair (cancel + post), and only when the post would be accepted.
const akr = (over = {}) => posted({ stripId: 'S2', facilityId: 'AKROTIRI', ...over, planRef: { stripId: 'S2', ...over.planRef } });

test('re-route round trip A to B to A: the Strip at B goes and the plan posts at A again', () => {
  const p = plan(); // back to LTAG
  const actions = decide({ answer: ok([p]), posted: [posted({ state: 'DROPPED', planRef: { rerouted: true } }), akr()], routeField: twoFields });
  assert.deepEqual(actions, [
    { kind: 'cancel', stripId: 'S2', reason: 'PLAN_REROUTED' },
    { kind: 'post', plan: p, route: OPS_ROUTE, realDepMs: at(19, 30), missionDepMs: at(6, 30) },
  ]);
});

test('re-route round trip, then a controller drops the Strip at A: no re-post', () => {
  const s1 = posted({ state: 'DROPPED', planRef: { rerouted: true } });
  const s2 = akr({ state: 'DROPPED', planRef: { rerouted: true } });
  const s3 = posted({ stripId: 'S3', state: 'DROPPED', planRef: { stripId: 'S3' } });
  assert.deepEqual(decide({ answer: ok([plan()]), posted: [s1, s2, s3], routeField: twoFields }), []);
});

// A purge (retireForPlan PLAN_PURGED) and a mission reset (BoardStore#resetForMission) both leave a DROPPED Strip whose
// planRef is not rerouted: posted, so the plan never posts again, at any Facility.
test('purged at A, then amended to B: no post', () => {
  const purged = posted({ state: 'DROPPED', planRef: { realDepUtc: at(16, 0) }, missionDepUtc: at(3, 0) });
  assert.deepEqual(decide({ answer: ok([plan({ depAerodrome: 'LCRA' })]), posted: [purged], routeField: twoFields }), []);
});

test('dropped by a mission reset, then amended (to B, or in place): no post', () => {
  const reset = posted({ state: 'DROPPED' });
  for (const p of [plan({ depAerodrome: 'LCRA' }), plan({ route: 'NEW' })]) {
    assert.deepEqual(decide({ answer: ok([p]), posted: [reset], routeField: twoFields }), [], p.depAerodrome);
  }
});

test('a controller\'s drop at A holds: the plan moving back from B keeps its Strip at B with the note', () => {
  const actions = decide({ answer: ok([plan()]), posted: [posted({ state: 'DROPPED' }), akr()], routeField: twoFields });
  assert.deepEqual(actions, [{ kind: 'note', stripId: 'S2', note: 'CHANGED' }]);
});

test('re-route whose post would be refused keeps the Strip with a CHANGED note', () => {
  const p = plan({ depAerodrome: 'LCRA' });
  const cases = [
    { handMade: new Map([['AKROTIRI', new Set(['VENOM11'])]]) },                       // the callsign is taken there
    { posted: [posted(), akr({ state: 'DROPPED' })] },                                 // dropped there, not by a re-route
    { answer: ok([plan({ depAerodrome: 'LCRA', depTime: '1600', submittedAt: FILED_EARLY })]) }, // past its purge time there
  ];
  for (const c of cases) {
    const actions = decide({ answer: ok([p]), posted: [posted()], routeField: twoFields, ...c });
    assert.deepEqual(actions.filter((a) => a.kind !== 'purge'), [{ kind: 'note', stripId: 'S1', note: 'CHANGED' }], JSON.stringify(Object.keys(c)));
  }
});

test('re-route: the pair posts once, not again in the plan loop', () => {
  const actions = decide({ answer: ok([plan({ depAerodrome: 'LCRA' })]), posted: [posted()], routeField: twoFields });
  assert.equal(actions.filter((a) => a.kind === 'post').length, 1);
});
