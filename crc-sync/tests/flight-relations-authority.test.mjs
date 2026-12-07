// Authority over relation inputs (STATE-MODEL-PLAN-S1 Task 12; docs/wip/DES-STATE-MODEL.md §5.5, §5.6; ruling R5,
// M4): a relation's writer rules are a fact's plus `party`. A creating kind is judged over the parties its creation
// makes (a refusal there comes back as is); `controlHolder` is the holder of the first flight party; `usingAgency`
// reads the area party's place; `party` counts a Position party, or the control of an ACTIVE flight party. Every row
// carries its cite.
import { test } from 'node:test';
import { authorityTable, rel, request, held, agreed } from './helpers/flight-authority-world.mjs';
import { INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';

const AP_LC = INCIRLIK_ROUTES.find(r => r.from === 'AP' && r.to === 'LC' && !r.when);
const fp = (role, flightId, order) => (order === undefined ? { role, flightId } : { role, flightId, order });
const pp = (role, positionId) => ({ role, positionId });
const relation = (id, kind, state, parties, values = {}) => ({ id, kind, state, parties, values, version: 0 });
const PO = 'P/CG RADAR POINT OUT; 5-4-7';
const PROPOSED = relation('p1', 'pointOut', 'PROPOSED', [fp('flight', 'f1'), pp('transferring', 'AP'), pp('receiver', 'PAR')],
  { restrictions: null, reason: null });
const FORMATION = relation('fm1', 'formation', 'JOINED', [fp('lead', 'f1'), fp('member', 'f2', 1)],
  { type: 'STANDARD', breakupFix: null, members: [{ flightId: 'f2' }] });
const PARTICIPATION = (area) => relation('a1', 'airspaceParticipation', 'REQUESTED', [fp('flight', 'f1'), { role: 'area', placeId: area }],
  { as: 'TRANSIT', by: null });
const VISUAL = relation('v1', 'visualSep', 'APPLIED', [fp('flight', 'f1'), fp('traffic', 'f2'), pp('applier', 'LC')], { by: 'tower' });
const AP_F1 = { f1: { control: held('AP') } };
const AP_F1_GC_F2 = { f1: { control: held('AP') }, f2: { control: held('GC') } };

test('party: a Position party, or the holder of an ACTIVE flight party (R5, M4)', (t) => authorityTable(t, [
  ['2-1-11; 9-2-13; R5', 'MARSA recorded by the holder of the strip\'s flight', AP_F1_GC_F2, rel('AP', 'marsa', 'record', { flights: ['f2'] }), null],
  ['2-1-11; R5', 'or of the other flight', AP_F1_GC_F2, rel('GC', 'marsa', 'record', { flights: ['f2'] }), null],
  ['2-1-11; R5', 'by neither: both holders named', AP_F1_GC_F2, rel('LC', 'marsa', 'record', { flights: ['f2'] }),
    { refusal: 'NOT_WRITER', candidates: ['AP', 'GC'] }],
  ['M4; Q24', 'the creation\'s refusal comes back as is', AP_F1, rel('AP', 'marsa', 'record', { flights: ['f9'] }),
    { refusal: 'UNKNOWN_SUBJECT', detail: 'f9' }],
  ['M4', 'an ENDED other flight', { ...AP_F1, ended: ['f3'] }, rel('AP', 'marsa', 'record', { flights: ['f3'] }), 'SUBJECT_ENDED'],
  ['9-2-13; H206', 'MARSA terminated by the holder', { ...AP_F1_GC_F2, relations: [relation('m1', 'marsa', 'RECORDED', [fp('participant', 'f1', 1), fp('participant', 'f2', 2)])] },
    rel('AP', 'marsa', 'terminate', {}, { relationId: 'm1' }), null],
  ['2-1-13; H205; H207', 'formation joined by the holder of every flight', { f1: { control: held('AP') }, f2: { control: held('AP') } },
    rel('AP', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), null],
  ['2-1-13; H205 (the join ends f2\'s record: no move as a side effect)', 'not by the holder of a member alone', AP_F1_GC_F2,
    rel('GC', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), { refusal: 'NOT_WRITER', by: 'AP' }],
  ['2-1-13; H205', 'nor by the lead\'s holder over another Position\'s flight', AP_F1_GC_F2,
    rel('AP', 'formation', 'join', { members: ['f2'], type: 'STANDARD' }), { refusal: 'NOT_WRITER', by: 'GC' }],
  ['2-1-13; M4', 'split: the lead\'s holder', { ...AP_F1_GC_F2, ended: ['f2'], relations: [FORMATION] },
    rel('AP', 'formation', 'split', { members: ['f2'] }, { relationId: 'fm1' }), null],
  ['2-1-13; M4', 'split: an ENDED member\'s stale holder is no party', { ...AP_F1_GC_F2, ended: ['f2'], relations: [FORMATION] },
    rel('GC', 'formation', 'split', { members: ['f2'] }, { relationId: 'fm1' }), { refusal: 'NOT_WRITER', by: 'AP' }],
  [PO, 'the receiver approves', { ...AP_F1, relations: [PROPOSED] }, rel('PAR', 'pointOut', 'approve', {}, { relationId: 'p1' }), null],
  [PO, 'nobody else: the receiver named', { ...AP_F1, relations: [PROPOSED] }, rel('GC', 'pointOut', 'approve', {}, { relationId: 'p1' }),
    { refusal: 'NOT_WRITER', by: 'PAR' }],
  ['5-4-7 b', 'not the transferring Position, nor the flight\'s holder', { ...AP_F1, relations: [PROPOSED] },
    rel('AP', 'pointOut', 'approve', {}, { relationId: 'p1' }), { refusal: 'NOT_WRITER', by: 'PAR' }],
  ['7-2-1 a 1; M13', 'tower visual separation: the tower holding the traffic', { f1: { control: held('AP') }, f2: { control: held('LC') } },
    rel('LC', 'visualSep', 'apply', { traffic: 'f2', by: 'tower' }), null],
  ['7-2-1 a 1; M4', 'the applier the entry names is not its own authority', AP_F1_GC_F2,
    rel('LC', 'visualSep', 'apply', { traffic: 'f2', by: 'tower' }), { refusal: 'NOT_WRITER', candidates: ['AP', 'GC'] }],
  ['7-2-1 a 1; M13', 'the applier ends it', { ...AP_F1_GC_F2, relations: [VISUAL] }, rel('LC', 'visualSep', 'end', {}, { relationId: 'v1' }), null],
  ['7-2-1 b; H205', 'the receiver at a check-in it implies', { f1: { control: agreed('AP', { position: 'LC' }, AP_LC),
    frequency: ['SENT', { position: 'LC', mode: 'CONTACT' }] } },
    rel('LC', 'visualSep', 'apply', { traffic: 'f2', by: 'pilot' }), null],
]));

test('controlHolder, runwayOwner, usingAgency on relations (M4, Q13, Q25)', (t) => authorityTable(t, [
  [PO, 'proposed by the holder', AP_F1, rel('AP', 'pointOut', 'propose', { to: 'PAR' }), null],
  [PO, 'not by another', AP_F1, rel('LC', 'pointOut', 'propose', { to: 'PAR' }), { refusal: 'NOT_WRITER', by: 'AP' }],
  [PO, 'nobody holds control', {}, rel('LC', 'pointOut', 'propose', { to: 'PAR' }), 'NOBODY_HOLDS_CONTROL'],
  [PO, 'an unknown receiver: the creation refuses', AP_F1, rel('AP', 'pointOut', 'propose', { to: 'XYZ' }), 'UNKNOWN_POSITION'],
  ['5-4-5 b; Q19', 'a relation is no change of path: no approval', { f1: { control: agreed('AP', { position: 'LC' }, AP_LC) } },
    rel('AP', 'pointOut', 'propose', { to: 'PAR' }), null],
  ['DES §11b', 'a point-out ends by the world', { ...AP_F1, relations: [PROPOSED] }, rel('AP', 'pointOut', 'end', { reason: 'leftArea' }, { relationId: 'p1' }),
    'NOT_WRITER'],
  ['3-8-1; Q13', 'the tower sequences on the field named', AP_F1, rel('LC', 'follow', 'issue', { traffic: 'f2', field: 'LTAG' }), null],
  ['7-4-3 b 2', 'approach holding the flight sequences', AP_F1, rel('AP', 'follow', 'issue', { traffic: 'f2' }), null],
  ['3-8-1; 7-4-3 b 2', 'neither: both named', AP_F1, rel('GC', 'follow', 'issue', { traffic: 'f2', field: 'LTAG' }),
    { refusal: 'NOT_WRITER', candidates: ['LC', 'AP'] }],
  ['3-8-1; M10', 'no field: only the holder is known', AP_F1, rel('LC', 'follow', 'issue', { traffic: 'f2' }), { refusal: 'NOT_WRITER', by: 'AP' }],
  ['9-3-1; H208', 'the holder asks for participation', AP_F1, rel('AP', 'airspaceParticipation', 'request', { area: 'R-7201', as: 'TRANSIT' }), null],
  ['9-3-1; H208', 'the using agency does not ask', AP_F1, rel('OPS', 'airspaceParticipation', 'request', { area: 'R-7201', as: 'TRANSIT' }),
    { refusal: 'NOT_WRITER', by: 'AP' }],
  ['14 CFR 73.15; M4', 'the area\'s using agency authorises', { ...AP_F1, relations: [PARTICIPATION('R-7201')] },
    rel('OPS', 'airspaceParticipation', 'authorise', { as: 'TRANSIT', by: 'USING_AGENCY' }, { relationId: 'a1' }), null],
  ['9-3-1 a; Q25', 'the holder relays it', { ...AP_F1, relations: [PARTICIPATION('R-7201')] },
    rel('AP', 'airspaceParticipation', 'authorise', { as: 'TRANSIT', by: 'PILOT_REPORTED' }, { relationId: 'a1' }), null],
  ['14 CFR 73.15; Q25', 'neither: both named', { ...AP_F1, relations: [PARTICIPATION('R-7201')] },
    rel('GC', 'airspaceParticipation', 'authorise', { as: 'TRANSIT', by: 'USING_AGENCY' }, { relationId: 'a1' }),
    { refusal: 'NOT_WRITER', candidates: ['OPS', 'AP'] }],
  ['7400.2 21-2-5 note; M4', 'an area with no using agency: the holder only', { ...AP_F1, relations: [PARTICIPATION('P-1')] },
    rel('GC', 'airspaceParticipation', 'authorise', { as: 'TRANSIT', by: 'USING_AGENCY' }, { relationId: 'a1' }),
    { refusal: 'NOT_WRITER', by: 'AP' }],
]));

test('relation inputs: offered first, and unknown relations or kinds', (t) => authorityTable(t, [
  ['H205; Q26', 'a relation entry on a strip offered to you', { f1: { control: held('CD') }, requests: [request('r1', 'CD', 'GC')] },
    rel('GC', 'marsa', 'record', { flights: ['f2'] }), { refusal: 'OFFERED_ACCEPT_FIRST', by: 'CD' }],
  ['DES §5.5', 'an unknown relation', AP_F1, rel('AP', 'tanker', 'join'), 'UNKNOWN_FACT'],
  ['DES §5.5', 'an unknown relation id', AP_F1, rel('AP', 'pointOut', 'approve', {}, { relationId: 'p9' }), 'UNKNOWN_SUBJECT'],
  ['DES §5.5', 'an id of another kind', { ...AP_F1, relations: [PROPOSED] }, rel('AP', 'marsa', 'terminate', {}, { relationId: 'p1' }), 'UNKNOWN_SUBJECT'],
  ['DES §5.5', 'an unknown step', { ...AP_F1, relations: [PROPOSED] }, rel('AP', 'pointOut', 'warp', {}, { relationId: 'p1' }), 'UNKNOWN_KIND'],
  ['DES §5.5; Q23', 'no id and not the creating kind', AP_F1, rel('PAR', 'pointOut', 'approve'), 'UNKNOWN_KIND'],
]));
