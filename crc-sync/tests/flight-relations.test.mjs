// Relations (STATE-MODEL-PLAN-S1 Task 10; docs/wip/DES-STATE-MODEL.md §5.5, §11; H203, H206-H208, H212; questions.md
// Q23-Q25): small machines whose parties are a list, each created by its own kind. Every row carries its cite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './helpers/flight-kit.mjs';
import { relationTable, relationCtx, relationWorld } from './helpers/flight-relation-world.mjs';
import { engineWorld, engineCtx, relEntry, step } from './helpers/flight-engine-world.mjs';

const require = createRequire(import.meta.url);
const { defineRelation, newRelation, createRelation, stepRelation, relationRegistry, RELATION_WRITER_BYS } =
  require('../src/flight/relation-kit.js');
const { RELATIONS } = require('../src/flight/relations/index.js');
const { answerRequest, openRequest } = require('../src/flight/requests.js');

const { pointOut, marsa, formation, visualSep, follow, airspaceParticipation } = RELATIONS;
const f = (role, flightId, order) => (order === undefined ? { role, flightId } : { role, flightId, order });
const pos = (role, positionId) => ({ role, positionId });
const PO = 'P/CG RADAR POINT OUT; 5-4-7';

test('point-out: three parties (flight, transferring and receiving Positions), approved with restrictions', (t) => relationTable(t, pointOut, [
  [PO, null, 'propose', { to: 'AP' }, ['PROPOSED', { restrictions: null },
    [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')]]],
  [PO, null, 'propose', { to: 'XYZ' }, 'UNKNOWN_POSITION'],
  [PO, null, 'propose', { to: 'LC' }, 'BAD_ARGS'],
  [PO, null, 'propose', {}, 'BAD_ARGS'],
  [PO, null, 'propose', { to: 'AP' }, 'NOT_WRITER', { hat: null }],
  [PO, null, 'approve', {}, 'UNKNOWN_KIND'],
  ['5-4-7 b 3', { state: 'PROPOSED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'approve', { restrictions: 'AOB 030' }, ['APPROVED', { restrictions: 'AOB 030' }], { hat: 'AP' }],
  ['5-4-7 b', { state: 'PROPOSED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'approve', {}, ['APPROVED', { restrictions: null }], { hat: 'AP' }],
  // the transferring Position is a party too, but only the receiver approves
  ['5-4-7 b', { state: 'PROPOSED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'approve', {}, { refusal: 'NOT_WRITER', by: 'AP' }, { hat: 'LC' }],
  ['5-4-7 b 3', { state: 'PROPOSED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'approve', { restrictions: '' }, 'BAD_ARGS', { hat: 'AP' }],
  ['5-4-7 b', { state: 'APPROVED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'approve', {}, 'BAD_TRANSITION', { hat: 'AP' }],
  ['local (DES §11b: 7110.65 gives no end)', { state: 'APPROVED', values: { restrictions: 'AOB 030', reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'end', { reason: 'leftArea' }, ['ENDED', { reason: 'leftArea', restrictions: 'AOB 030' }], { hat: null, source: 'world' }],
  ['local (DES §11b)', { state: 'APPROVED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'end', { reason: 'handedOff' }, ['ENDED', { reason: 'handedOff' }]],
  ['local (DES §11b)', { state: 'PROPOSED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'end', { reason: 'notApproved' }, ['ENDED', { reason: 'notApproved' }]],
  // the flight's record ended (STATE-MODEL-PLAN-S2 Task 2, questions.md Q10)
  ['local (DES §11b); Q10', { state: 'PROPOSED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'end', { reason: 'flightEnded' }, ['ENDED', { reason: 'flightEnded' }]],
  ['local (DES §11b); Q10', { state: 'APPROVED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'end', { reason: 'flightEnded' }, ['ENDED', { reason: 'flightEnded' }]],
  ['local (DES §11b); 5-4-7 a (handed off before the receiver answered)', { state: 'PROPOSED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'end', { reason: 'handedOff' }, ['ENDED', { reason: 'handedOff' }]],
  ['local (DES §11b)', { state: 'PROPOSED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'end', { reason: 'leftArea' }, 'BAD_TRANSITION'],
  ['local (DES §11b)', { state: 'APPROVED', values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'end', { reason: 'landed' }, 'BAD_ARGS'],
  ['local (DES §11b)', { state: 'ENDED', values: { restrictions: null, reason: 'leftArea' },
    parties: [f('flight', 'f1'), pos('transferring', 'LC'), pos('receiver', 'AP')] },
  'end', { reason: 'handedOff' }, 'BAD_TRANSITION'],
]));

test('the three-party list end to end: propose opens a request to the receiver, its grant approves', () => {
  const ctx = deepFreeze(relationCtx({ hat: 'GC' }));
  const rel = createRelation(pointOut, 'x7', 'propose', { to: 'AP' }, ctx);
  assert.deepEqual(rel, { id: 'x7', kind: 'pointOut', state: 'PROPOSED', version: 0, values: { restrictions: null, reason: null },
    parties: [f('flight', 'f1'), pos('transferring', 'GC'), pos('receiver', 'AP')] });
  const ask = pointOut.requestFor(rel, ctx);
  assert.deepEqual(ask, { to: 'AP', transition: { kind: 'approve', args: {} } });
  const req = openRequest({ id: 'r8', subjectId: 'f1', relation: { kind: 'pointOut', id: rel.id }, ...ask, from: 'GC',
    basedOnVersion: rel.version });
  const { apply } = answerRequest(req, { hat: 'AP', answer: 'grantWithRestrictions', args: { restrictions: 'AOB 030' } });
  assert.deepEqual(apply, { source: 'grant', subjectId: 'f1', relation: 'pointOut', relationId: 'x7', kind: 'approve',
    args: { restrictions: 'AOB 030' } });
  const approved = stepRelation(pointOut, deepFreeze(rel), apply.kind, apply.args, deepFreeze(relationCtx({ hat: 'AP' })));
  assert.equal(approved.state, 'APPROVED');
  assert.equal(approved.version, 1);
  assert.deepEqual(approved.parties, rel.parties, 'the list is kept');
  assert.equal(pointOut.requestFor(approved, ctx), null);
});

const M = '2-1-11; 9-2-13; H206';
test('MARSA: recorded and terminated, never granted or refused (H206)', (t) => relationTable(t, marsa, [
  [M, null, 'record', { flights: ['f2'] }, ['RECORDED', {}, [f('participant', 'f1', 1), f('participant', 'f2', 2)]]],
  [M, null, 'record', { flights: ['f2', 'f3'] }, ['RECORDED', {},
    [f('participant', 'f1', 1), f('participant', 'f2', 2), f('participant', 'f3', 3)]]],
  [M, null, 'record', { flights: [] }, 'BAD_ARGS'],
  [M, null, 'record', { flights: ['f1'] }, 'BAD_ARGS'],
  [M, null, 'record', { flights: ['f2', 'f2'] }, 'BAD_ARGS'],
  [M, null, 'record', { flights: ['f9'] }, 'UNKNOWN_SUBJECT'],
  [M, null, 'record', { flights: ['f4'] }, 'SUBJECT_ENDED'],
  ['9-2-13; H206', { state: 'RECORDED', parties: [f('participant', 'f1', 1), f('participant', 'f2', 2)] }, 'terminate', {}, ['TERMINATED']],
  ['9-2-13; H206', { state: 'TERMINATED', parties: [f('participant', 'f1', 1), f('participant', 'f2', 2)] }, 'terminate', {}, 'BAD_TRANSITION'],
  ['9-2-13; H206', { state: 'RECORDED', parties: [f('participant', 'f1', 1), f('participant', 'f2', 2)] }, 'terminate', { why: 1 }, 'BAD_ARGS'],
  // R1 M6: a participant whose record ends leaves; the others' MARSA stands (2-1-11: ATC does not end it for them)
  ['2-1-11; R1 M6', { state: 'RECORDED', parties: [f('participant', 'f1', 1), f('participant', 'f2', 2), f('participant', 'f3', 3)] },
    'leave', { flightId: 'f1' }, ['RECORDED', {}, [f('participant', 'f2', 1), f('participant', 'f3', 2)]]],
  ['2-1-11; R1 M6', { state: 'RECORDED', parties: [f('participant', 'f1', 1), f('participant', 'f2', 2), f('participant', 'f3', 3)] },
    'leave', { flightId: 'f2' }, ['RECORDED', {}, [f('participant', 'f1', 1), f('participant', 'f3', 2)]]],
  ['2-1-11; R1 M6 (two left: terminate, not leave)', { state: 'RECORDED', parties: [f('participant', 'f1', 1), f('participant', 'f2', 2)] },
    'leave', { flightId: 'f2' }, 'BAD_TRANSITION'],
  ['2-1-11; R1 M6', { state: 'RECORDED', parties: [f('participant', 'f1', 1), f('participant', 'f2', 2), f('participant', 'f3', 3)] },
    'leave', { flightId: 'f9' }, 'BAD_ARGS'],
  ['2-1-11; R1 M6', { state: 'RECORDED', parties: [f('participant', 'f1', 1), f('participant', 'f2', 2), f('participant', 'f3', 3)] },
    'leave', {}, 'BAD_ARGS'],
  ['2-1-11; R1 M6', { state: 'TERMINATED', parties: [f('participant', 'f1', 1), f('participant', 'f2', 2), f('participant', 'f3', 3)] },
    'leave', { flightId: 'f1' }, 'BAD_TRANSITION'],
]));

test('MARSA when a participant\'s record ends: three or more leave, two terminate (R1 M6; 2-1-11; Q10)', () => {
  const rel = (state, ids) => ({ id: 'x1', kind: 'marsa', state, version: 0, values: {}, parties: ids.map((id, i) => f('participant', id, i + 1)) });
  assert.deepStrictEqual(marsa.onFlightEnded(rel('RECORDED', ['f1', 'f2', 'f3']), 'f3'), { kind: 'leave', args: { flightId: 'f3' } });
  assert.deepStrictEqual(marsa.onFlightEnded(rel('RECORDED', ['f1', 'f2']), 'f2'), { kind: 'terminate', args: {} });
  assert.equal(marsa.onFlightEnded(rel('TERMINATED', ['f1', 'f2', 'f3']), 'f1'), null);
});

const FORM = '2-1-13; 9-2-21; H207';
const ident = (id, callsign, extra = {}) => ({ flightId: id, callsign, aircraft: { type: 'F16', wake: 'L', equipment: null,
  military: true }, beacon: `40${id.slice(1)}0`, bindings: {}, ...extra });
const joined = (members, over = {}) => ({ state: 'JOINED', values: { type: 'STANDARD', breakupFix: null,
  members: members.map(([id, cs]) => ident(id, cs, id === 'f2' ? { bindings: { track: 't2' } } : {})) },
parties: [f('lead', 'f1'), ...members.map(([id], i) => f('member', id, i + 1))], ...over });

test('formation: one record (the lead\'s), members stored, nonstandard needs a breakup fix', (t) => relationTable(t, formation, [
  [FORM, null, 'join', { members: ['f2'], type: 'STANDARD' }, ['JOINED',
    { type: 'STANDARD', breakupFix: null, members: [ident('f2', 'COBRA21', { bindings: { track: 't2' } })] },
    [f('lead', 'f1'), f('member', 'f2', 1)]]],
  ['9-2-21 e; H207', null, 'join', { members: ['f2', 'f3'], type: 'NONSTANDARD', breakupFix: 'KEMER' },
    ['JOINED', { type: 'NONSTANDARD', breakupFix: 'KEMER' }, [f('lead', 'f1'), f('member', 'f2', 1), f('member', 'f3', 2)]]],
  ['9-2-21 e', null, 'join', { members: ['f2'], type: 'NONSTANDARD' }, 'BAD_ARGS'],
  ['9-2-21 e', null, 'join', { members: ['f2'], type: 'NONSTANDARD', breakupFix: 'NOWHERE' }, 'UNKNOWN_FIX'],
  ['9-2-21 e', null, 'join', { members: ['f2'], type: 'STANDARD', breakupFix: 'KEMER' }, 'BAD_ARGS'],
  [FORM, null, 'join', { members: ['f2'], type: 'CELL' }, 'BAD_ARGS'],
  [FORM, null, 'join', { members: ['f2'] }, 'BAD_ARGS'],
  [FORM, null, 'join', { members: ['f4'], type: 'STANDARD' }, 'SUBJECT_ENDED'],
  [FORM, null, 'join', { members: ['f1'], type: 'STANDARD' }, 'BAD_ARGS'],
  // a lead already leading a formation does not start a second one
  [FORM, null, 'join', { members: ['f3'], type: 'STANDARD' }, 'BAD_TRANSITION',
    { world: { ...relationWorld(), relations: { x5: { id: 'x5', kind: 'formation', version: 0, ...joined([['f2', 'COBRA21']]) } } } }],
  // one aircraft to ATC: f3 leading (or flying in) another formation is not joined into f1's (mid review finding 12)
  ['2-1-13', null, 'join', { members: ['f3'], type: 'STANDARD' }, 'BAD_TRANSITION',
    { world: { ...relationWorld(), relations: { x6: { id: 'x6', kind: 'formation', version: 0,
      ...joined([['f5', 'TWIN51']], { parties: [f('lead', 'f3'), f('member', 'f5', 1)] }) } } } }],
  ['2-1-13', null, 'join', { members: ['f5'], type: 'STANDARD' }, 'BAD_TRANSITION',
    { world: { ...relationWorld(), relations: { x6: { id: 'x6', kind: 'formation', version: 0,
      ...joined([['f5', 'TWIN51']], { parties: [f('lead', 'f3'), f('member', 'f5', 1)] }) } } } }],
  ['2-1-13', null, 'join', { members: ['f2'], type: 'STANDARD' }, ['JOINED'],
    { world: { ...relationWorld(), relations: { x6: { id: 'x6', kind: 'formation', version: 1,
      ...joined([['f5', 'TWIN51']], { state: 'SPLIT', parties: [f('lead', 'f3'), f('member', 'f5', 1)] }) } } } }],
  ['2-1-13; H207', joined([['f2', 'COBRA21'], ['f3', 'HAWK31']]), 'split', { members: ['f3'] },
    ['JOINED', { members: [ident('f2', 'COBRA21', { bindings: { track: 't2' } })] }, [f('lead', 'f1'), f('member', 'f2', 1)]]],
  ['2-1-13; H207', joined([['f2', 'COBRA21'], ['f3', 'HAWK31']]), 'split', { members: ['f3', 'f2'] }, ['SPLIT']],
  ['2-1-13; H207', joined([['f2', 'COBRA21']]), 'split', { members: ['f9'] }, 'BAD_ARGS'],
  ['2-1-13; H207', joined([['f2', 'COBRA21']]), 'split', { members: [] }, 'BAD_ARGS'],
  ['2-1-13; H207', joined([['f2', 'COBRA21']], { state: 'SPLIT' }), 'split', { members: ['f2'] }, 'BAD_TRANSITION'],
  // the lead's record ended (Q10): the formation ends, nothing is split off (2-1-13: it was one flight)
  ['2-1-13; Q10', joined([['f2', 'COBRA21']]), 'end', {}, ['ENDED'], { hat: null, source: 'world' }],
  ['2-1-13; Q10', joined([['f2', 'COBRA21']], { state: 'SPLIT' }), 'end', {}, 'BAD_TRANSITION', { hat: null, source: 'world' }],
  ['2-1-13; Q10', joined([['f2', 'COBRA21']], { state: 'ENDED' }), 'split', { members: ['f2'] }, 'BAD_TRANSITION'],
]));

const DUP = (kind, name) => ({ refusal: 'BAD_ARGS', detail: `${kind} with ${name} already in force` });
const inForce = (rel) => ({ world: { ...relationWorld(), relations: { x9: rel } } });
const VS_F1_F2 = { id: 'x9', kind: 'visualSep', state: 'APPLIED', version: 0, values: { by: 'pilot' }, parties: [f('flight', 'f1'), f('traffic', 'f2')] };
const FLW_F1_F3 = { id: 'x9', kind: 'follow', state: 'ISSUED', version: 0, values: {}, parties: [f('follower', 'f1'), f('traffic', 'f3')] };

test('visual separation and follow', (t) => {
  relationTable(t, visualSep, [
    // the tower separates (7-2-1 a 1): the acting Position is named, so separation.js names it responsible (M13)
    ['7-2-1 a 1', null, 'apply', { traffic: 'f2', by: 'tower' },
      ['APPLIED', { by: 'tower' }, [f('flight', 'f1'), f('traffic', 'f2'), pos('applier', 'LC')]]],
    ['7-2-1 a 1', null, 'apply', { traffic: 'f2', by: 'tower' }, 'NOT_WRITER', { hat: null }],
    ['7-2-1 b', null, 'apply', { traffic: 'f2', by: 'pilot' }, ['APPLIED', { by: 'pilot' }, [f('flight', 'f1'), f('traffic', 'f2')]]],
    ['7-2-1 a 1', { state: 'APPLIED', values: { by: 'tower' }, parties: [f('flight', 'f1'), f('traffic', 'f2'), pos('applier', 'LC')] },
      'end', {}, ['ENDED', { by: 'tower' }, [f('flight', 'f1'), f('traffic', 'f2'), pos('applier', 'LC')]]],
    ['7-2-1', null, 'apply', { traffic: 'f2' }, 'BAD_ARGS'],
    ['7-2-1', null, 'apply', { traffic: 'f2', by: 'radar' }, 'BAD_ARGS'],
    ['7-2-1', null, 'apply', { traffic: 'f1', by: 'pilot' }, 'BAD_ARGS'],
    ['7-2-1', { state: 'APPLIED', values: { by: 'pilot' }, parties: [f('flight', 'f1'), f('traffic', 'f2')] }, 'end', {}, ['ENDED']],
    ['7-2-1', { state: 'ENDED', values: { by: 'pilot' }, parties: [f('flight', 'f1'), f('traffic', 'f2')] }, 'end', {}, 'BAD_TRANSITION'],
    // one relation of a kind per party set, so a callsign answers a CHOOSE (local; supervisor ruling on fix lane B)
    ['local; R1 M2', null, 'apply', { traffic: 'f2', by: 'tower' }, DUP('visualSep', 'COBRA21'), inForce(VS_F1_F2)],
    ['local; R1 M2 (the pair from the other strip)', null, 'apply', { traffic: 'f2', by: 'pilot' }, DUP('visualSep', 'COBRA21'),
      inForce({ ...VS_F1_F2, parties: [f('flight', 'f2'), f('traffic', 'f1')] })],
    ['local; R1 M2', null, 'apply', { traffic: 'f2', by: 'pilot' }, ['APPLIED'], inForce({ ...VS_F1_F2, state: 'ENDED' })],
    ['local; R1 M2', null, 'apply', { traffic: 'f3', by: 'pilot' }, ['APPLIED'], inForce(VS_F1_F2)],
  ]);
  relationTable(t, follow, [
    ['3-8-1; 7-4-3 b 2', null, 'issue', { traffic: 'f3' }, ['ISSUED', {}, [f('follower', 'f1'), f('traffic', 'f3')]]],
    ['local; R1 M2', null, 'issue', { traffic: 'f3' }, DUP('follow', 'HAWK31'), inForce(FLW_F1_F3)],
    ['local; R1 M2', null, 'issue', { traffic: 'f3' }, ['ISSUED'], inForce({ ...FLW_F1_F3, state: 'ENDED' })],
    ['local; R1 M2', null, 'issue', { traffic: 'f2' }, ['ISSUED'], inForce(FLW_F1_F3)],
    // an airborne arrival names its field for the runway owner (questions.md Q13; mid review finding 5)
    ['3-8-1; Q13', null, 'issue', { traffic: 'f3', field: 'LTAG' }, ['ISSUED', {}, [f('follower', 'f1'), f('traffic', 'f3')]]],
    ['3-8-1; Q13', null, 'issue', { traffic: 'f3', field: '' }, 'BAD_ARGS'],
    ['3-8-1; Q13', null, 'issue', { traffic: 'f3', runwayEnd: 'LTAG/05' }, 'BAD_ARGS'],
    ['3-8-1', null, 'issue', { traffic: 'f9' }, 'UNKNOWN_SUBJECT'],
    ['3-8-1', null, 'issue', {}, 'BAD_ARGS'],
    ['3-8-1; local', { state: 'ISSUED', parties: [f('follower', 'f1'), f('traffic', 'f3')] }, 'end', {}, ['ENDED']],
    ['3-8-1; local; Q13', { state: 'ISSUED', parties: [f('follower', 'f1'), f('traffic', 'f3')] }, 'end', { field: 'LTAG' }, ['ENDED']],
    ['3-8-1; local', { state: 'ENDED', parties: [f('follower', 'f1'), f('traffic', 'f3')] }, 'end', {}, 'BAD_TRANSITION'],
  ]);
});

const P = '14 CFR 73.15; 9-3-1; 9-3-4; H208';
const area = (id) => ({ role: 'area', placeId: id });
const requested = (id = 'R-7201', as = 'PARTICIPANT') => ({ state: 'REQUESTED', values: { as, by: null }, parties: [f('flight', 'f1'), area(id)] });
const authorised = (by = 'USING_AGENCY') => ({ state: 'AUTHORISED', values: { as: 'PARTICIPANT', by }, parties: [f('flight', 'f1'), area('R-7201')] });

test('airspace participation: asked of the using agency, or recorded by the control holder (Q25)', (t) => relationTable(t, airspaceParticipation, [
  [P, null, 'request', { area: 'R-7201', as: 'TRANSIT' }, ['REQUESTED', { as: 'TRANSIT', by: null }, [f('flight', 'f1'), area('R-7201')]]],
  [P, null, 'request', { area: 'R-0000', as: 'TRANSIT' }, 'UNKNOWN_SUBJECT'],
  [P, null, 'request', { area: 'R-7201', as: 'VISITOR' }, 'BAD_ARGS'],
  [P, null, 'request', { area: 'R-7201' }, 'BAD_ARGS'],
  // 9-3-1 a/b: the pilot or the using agency tells the controller; the holder records it at once
  ['9-3-1 a; H208', null, 'request', { area: 'R-7201', as: 'PARTICIPANT', by: 'PILOT_REPORTED' }, ['AUTHORISED', { by: 'PILOT_REPORTED' }]],
  ['9-3-1 b; H208', null, 'request', { area: 'R-7201', as: 'PARTICIPANT', by: 'USING_AGENCY' }, ['AUTHORISED', { by: 'USING_AGENCY' }]],
  // the controlling agency only once the area is released (returned) to it; joint use alone is not enough (ruling M5)
  ['7400.2 23-1-5 a; 14 CFR 73.15 (b); M5', null, 'request', { area: 'R-7201', as: 'TRANSIT', by: 'JOINT_USE' },
    { refusal: 'NOT_WRITER', by: 'OPS' }, { hat: 'AP' }],
  ['14 CFR 73.15 (b); 9-3-1 c; M5', null, 'request', { area: 'W-1', as: 'TRANSIT', by: 'JOINT_USE' }, ['AUTHORISED', { by: 'JOINT_USE' }],
    { hat: 'AP', world: relationWorld({ released: 'AP' }) }],
  ['14 CFR 73.15 (b); 73.17', null, 'request', { area: 'W-1', as: 'TRANSIT', by: 'JOINT_USE' }, { refusal: 'NOT_WRITER', by: 'OPS' }, { hat: 'AP' }],
  ['14 CFR 73.17', null, 'request', { area: 'R-7201', as: 'TRANSIT', by: 'JOINT_USE' }, { refusal: 'NOT_WRITER', by: 'AP' }, { hat: 'LC' }],
  [P, null, 'request', { area: 'R-7201', as: 'TRANSIT', by: 'PHONE' }, 'BAD_ARGS'],
  ['9-3-1 b; 14 CFR 73.15 (c)(2)', requested(), 'authorise', { as: 'PARTICIPANT', by: 'USING_AGENCY' }, ['AUTHORISED', { as: 'PARTICIPANT', by: 'USING_AGENCY' }], { hat: 'OPS' }],
  ['9-3-1 a', requested(), 'authorise', { as: 'TRANSIT', by: 'PILOT_REPORTED' }, ['AUTHORISED', { as: 'TRANSIT', by: 'PILOT_REPORTED' }], { hat: 'LC' }],
  ['14 CFR 73.17', requested('W-1'), 'authorise', { as: 'TRANSIT', by: 'JOINT_USE' }, { refusal: 'NOT_WRITER', by: 'OPS' }, { hat: 'AP' }],
  ['7400.2 23-1-5 a; M5', requested(), 'authorise', { as: 'TRANSIT', by: 'JOINT_USE' }, { refusal: 'NOT_WRITER', by: 'OPS' }, { hat: 'AP' }],
  ['9-3-1 c; M5', requested('W-1'), 'authorise', { as: 'TRANSIT', by: 'JOINT_USE' }, ['AUTHORISED', { by: 'JOINT_USE' }],
    { hat: 'AP', world: relationWorld({ released: 'AP' }) }],
  [P, requested(), 'authorise', { as: 'TRANSIT' }, 'BAD_ARGS', { hat: 'OPS' }],
  // a new authorisation replaces the old one (a kind with args, questions.md Q4 a)
  [P, authorised(), 'authorise', { as: 'TRANSIT', by: 'USING_AGENCY' }, ['AUTHORISED', { as: 'TRANSIT' }], { hat: 'OPS' }],
  ['9-3-1; H208; local (ends)', authorised(), 'end', { reason: 'LEFT' }, ['ENDED', { reason: 'LEFT' }]],
  ['9-3-1; H208; local (ends)', authorised(), 'end', { reason: 'RECALLED' }, ['ENDED', { reason: 'RECALLED' }]],
  ['9-3-1; H208; local (ends)', authorised(), 'end', { reason: 'COLD' }, ['ENDED', { reason: 'COLD' }]],
  ['9-3-1; H208; local (ends)', requested(), 'end', { reason: 'COLD' }, ['ENDED', { reason: 'COLD' }]],
  ['9-3-1; H208; local (ends)', requested(), 'end', { reason: 'NOT_AUTHORISED' }, ['ENDED', { reason: 'NOT_AUTHORISED' }]],
  ['9-3-1; H208; Q10', requested(), 'end', { reason: 'FLIGHT_ENDED' }, ['ENDED', { reason: 'FLIGHT_ENDED' }]],
  ['9-3-1; H208; Q10', authorised(), 'end', { reason: 'FLIGHT_ENDED' }, ['ENDED', { reason: 'FLIGHT_ENDED' }]],
  ['9-3-1; H208; local (ends)', requested(), 'end', { reason: 'LEFT' }, 'BAD_TRANSITION'],
  ['9-3-1; H208; local (ends)', authorised(), 'end', { reason: 'GONE' }, 'BAD_ARGS'],
  ['9-3-1; H208; local (ends)', { ...authorised(), state: 'ENDED' }, 'end', { reason: 'LEFT' }, 'BAD_TRANSITION'],
]));

test('participation asks the using agency, and nobody when the area names none', () => {
  const ctx = relationCtx();
  const rel = createRelation(airspaceParticipation, 'x2', 'request', { area: 'R-7201', as: 'TRANSIT' }, ctx);
  assert.deepEqual(airspaceParticipation.requestFor(rel, ctx),
    { to: 'OPS', transition: { kind: 'authorise', args: { as: 'TRANSIT', by: 'USING_AGENCY' } } });
  const bare = createRelation(airspaceParticipation, 'x3', 'request', { area: 'P-1', as: 'TRANSIT' }, ctx);
  assert.equal(airspaceParticipation.requestFor(bare, ctx), null);
  const told = createRelation(airspaceParticipation, 'x4', 'request', { area: 'R-7201', as: 'TRANSIT', by: 'PILOT_REPORTED' }, ctx);
  assert.equal(airspaceParticipation.requestFor(told, ctx), null);
});

test('writers and cites (the table of Task 10, Q23, Q25)', () => {
  const ctl = { by: 'controlHolder' };
  const party = { by: 'party' };
  assert.deepEqual(pointOut.writers, { propose: ctl, approve: { by: 'party', partyRole: 'receiver' }, end: { by: 'world' } });
  assert.deepEqual(marsa.writers, { record: party, terminate: [ctl, party], leave: { by: 'world' } });
  assert.deepEqual(formation.writers, { join: { by: 'party', every: true }, split: party, end: { by: 'world' } });
  assert.deepEqual(visualSep.writers, { apply: party, end: party });
  // the tower (3-8-1) or the approach controller holding the flight (7-4-3 b 2): mid review finding 5
  const seq = [{ by: 'runwayOwner' }, ctl];
  assert.deepEqual(follow.writers, { issue: seq, end: seq });
  assert.deepEqual(airspaceParticipation.writers, { request: ctl, authorise: [{ by: 'usingAgency' }, ctl], end: [ctl, { by: 'world' }] });
  assert.deepEqual(Object.keys(RELATIONS).sort(), ['airspaceParticipation', 'follow', 'formation', 'marsa', 'pointOut', 'visualSep']);
  for (const mod of Object.values(RELATIONS)) {
    for (const kind of [mod.creates, ...Object.keys(mod.transitions)]) assert.ok(mod.cites[kind].trim(), `${mod.kind} ${kind}`);
  }
  assert.ok(RELATION_WRITER_BYS.includes('party') && RELATION_WRITER_BYS.includes('controlHolder'));
});

const spec = (over = {}) => ({
  kind: 'demo', states: ['ON', 'OFF'], creates: 'start',
  initial: () => ({ state: 'ON', values: {}, parties: [{ role: 'a', flightId: 'f1' }] }),
  transitions: { stop: () => ({ state: 'OFF', values: {} }) },
  writers: { start: { by: 'party' }, stop: { by: 'world' } }, cites: { start: 'local', stop: 'local' },
  persist: { version: 1, check: () => null }, ...over,
});

test('defineRelation refuses a module it cannot run, at load time', () => {
  assert.equal(defineRelation(spec()).kind, 'demo');
  assert.throws(() => defineRelation(spec({ writers: { start: { by: 'party' } } })), /demo.*stop.*writer/);
  assert.throws(() => defineRelation(spec({ cites: { start: 'local', stop: ' ' } })), /demo.*stop.*cite/);
  assert.throws(() => defineRelation(spec({ writers: { start: { by: 'pilot' }, stop: { by: 'world' } } })), /unknown writer rule/);
  assert.throws(() => defineRelation(spec({ creates: 'stop' })), /creates/);
  assert.throws(() => defineRelation(spec({ states: ['on'] })), /UPPER_SNAKE/);
  assert.throws(() => defineRelation(spec({ kind: 'Demo' })), /camelCase/);
  assert.throws(() => defineRelation(spec({ requestFor: 'x' })), /requestFor/);
  assert.throws(() => defineRelation(spec({ onFlightEnded: 'x' })), /onFlightEnded/);
  assert.throws(() => relationRegistry([spec()]), /defineRelation/);
  const d = defineRelation(spec());
  assert.throws(() => relationRegistry([d, d]), /twice/);
});

test('newRelation: version 0, parties a list of { role, one of flightId | positionId | placeId, order? }', () => {
  const r = newRelation({ id: 'x1', kind: 'marsa', state: 'RECORDED', values: {},
    parties: [f('participant', 'f1', 1), pos('atc', 'AP'), area('R-7201')] });
  assert.deepEqual(r, { id: 'x1', kind: 'marsa', state: 'RECORDED', values: {}, version: 0,
    parties: [f('participant', 'f1', 1), pos('atc', 'AP'), area('R-7201')] });
  assert.throws(() => newRelation({ id: 'x1', kind: 'marsa', state: 'RECORDED', values: {}, parties: [] }), /parties/);
  assert.throws(() => newRelation({ id: 'x1', kind: 'marsa', state: 'RECORDED', values: {},
    parties: [{ role: 'a', flightId: 'f1', positionId: 'AP' }] }), /exactly one/);
  assert.throws(() => newRelation({ id: 'x1', kind: 'marsa', state: 'RECORDED', values: {},
    parties: [{ role: '', flightId: 'f1' }] }), /role/);
  assert.throws(() => newRelation({ id: 'x1', kind: 'marsa', state: 'RECORDED', values: {},
    parties: [{ role: 'a', flightId: 'f1', order: 0 }] }), /order/);
  assert.throws(() => newRelation({ id: '', kind: 'marsa', state: 'RECORDED', values: {}, parties: [f('a', 'f1')] }), /id/);
});

test('stepRelation: unknown kinds, and the creating kind is not a step', () => {
  const ctx = relationCtx();
  const rel = deepFreeze(createRelation(marsa, 'x1', 'record', { flights: ['f2'] }, ctx));
  assert.equal(stepRelation(marsa, rel, 'record', { flights: ['f3'] }, ctx).refusal, 'UNKNOWN_KIND');
  assert.equal(stepRelation(marsa, rel, 'nope', {}, ctx).refusal, 'UNKNOWN_KIND');
  assert.equal(createRelation(marsa, 'x2', 'terminate', {}, ctx).refusal, 'UNKNOWN_KIND');
});

test('engine: a MARSA of three stands without the participant whose record ended; of two it terminates (R1 M6; 2-1-11)', () => {
  const ctx = engineCtx();
  const held = ['HELD', { holder: 'AP' }];
  let w = engineWorld({ f1: { control: held, surface: ['AIRBORNE'] }, f2: { control: held, surface: ['AIRBORNE'] },
    f3: { control: held, surface: ['AIRBORNE'] } });
  w = step(w, relEntry(w, 'AP', 'f1', 'marsa', 'record', { flights: ['f2', 'f3'] }), ctx).world;
  const [id] = Object.keys(w.relations);
  const ended = (world, subjectId) => step(world, { source: 'controller', hat: 'AP', sessionHats: ['AP'],
    end: { subjectId, reason: 'DROPPED' } }, ctx).world;
  const w1 = ended(w, 'f1');
  assert.equal(w1.relations[id].state, 'RECORDED');
  assert.deepStrictEqual(w1.relations[id].parties, [f('participant', 'f2', 1), f('participant', 'f3', 2)]);
  assert.equal(w1.relations[id].version, w.relations[id].version + 1);
  const w2 = ended(w1, 'f3');
  assert.equal(w2.relations[id].state, 'TERMINATED');
});
