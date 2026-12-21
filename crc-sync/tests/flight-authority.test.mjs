// Authority (STATE-MODEL-PLAN-S1 Task 12; docs/wip/DES-STATE-MODEL.md §5.6; H205, H212, H213; questions.md Q13, Q19,
// Q22, Q26; rulings M6): may() judges a controller's entry in three steps, the hat, "offered to you: accept first",
// then the writer rule the fact declares for the kind. Fact inputs on a flight and on a place here; relation inputs in
// flight-relations-authority.test.mjs. Every row carries its cite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { authorityTable, authorityWorld, fact, answer, request, held, agreed } from './helpers/flight-authority-world.mjs';
import { fixtureLookups, INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { evaluateRule } = require('../src/flight/writer-rules.js');
const { ROLES } = require('../src/efsp/authority/roles.js');

const route = (pick) => INCIRLIK_ROUTES.find(pick);
const AP_LC = route(r => r.from === 'AP' && r.to === 'LC' && !r.when);               // CHECK_IN, contact
const AP_LC_SFA = route(r => r.from === 'AP' && r.to === 'LC' && r.when === 'SFA');  // onFinalNm 3, stays
const AP_PAR = route(r => r.from === 'AP' && r.to === 'PAR');                        // CHECK_IN, no frequency word
const STAYS_AT_CHECK_IN = { ...AP_LC, frequency: 'stays' };
const TO_LC = agreed('AP', { position: 'LC' }, AP_LC);
const OFFER_CD_GC = request('r1', 'CD', 'GC');
// f1's filed plan departs LTAG (world-reads.js departureFieldOf: a parked flight's field is its plan's, Q26; R2 M6)
const TOWERED = { filedPlan: () => ({ departure: 'LTAG', destination: null }) };
const S56 = 'DES §5.6';
const SENT = (position) => ['SENT', { position, mode: 'CONTACT' }];
/** Two fields: LTAG (runways LC) and LTAN (runway end LTAN/09, runways PAR), for a writer field that is not the hat's. */
const TWO_FIELDS = { fieldOf: (e) => ({ 'LTAG/05': 'LTAG', 'LTAG/23': 'LTAG', 'LTAN/09': 'LTAN' }[e] ?? null),
  runwayOwner: (f) => ({ LTAG: 'LC', LTAN: 'PAR' }[f] ?? null) };

test('step 1: the hat is one of the session\'s and a Position', (t) => authorityTable(t, [
  [S56, 'world input: not judged', {}, { ...fact('AP', 'control', 'agree'), source: 'world' }, null],
  [S56, 'effect input: not judged', {}, { ...fact('AP', 'vertical', 'maintain'), source: 'effect' }, null],
  [S56, 'grant input: checked by its request', {}, { ...fact('AP', 'clearance', 'released'), source: 'grant' }, null],
  [S56, 'hat not held by the session', { f1: { control: held('AP') } },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }, { sessionHats: ['LC'] }), { refusal: 'UNKNOWN_POSITION', detail: 'AP' }],
  [S56, 'no session hats', { f1: { control: held('AP') } },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }, { sessionHats: undefined }), 'UNKNOWN_POSITION'],
  [S56, 'hat not a Position', {}, fact('XYZ', 'radarId', 'identify'), { refusal: 'UNKNOWN_POSITION', detail: 'XYZ' }],
  [S56, 'answer: hat checked too', { requests: [OFFER_CD_GC] }, answer('GC', 'r1', 'grant', { sessionHats: ['LC'] }),
    'UNKNOWN_POSITION'],
]));

test('step 2: a strip offered to you is accepted first (H205; Q26)', (t) => authorityTable(t, [
  ['H205', 'GC types TX on a flight CD offered it', { f1: { control: held('CD') }, requests: [OFFER_CD_GC] },
    fact('GC', 'surface', 'taxi', { route: ['A'], holdShort: [], field: 'LTAG' }), { refusal: 'OFFERED_ACCEPT_FIRST', by: 'CD' }],
  ['H205', 'GC types TX, nothing offered', { f1: { control: held('CD') } },
    fact('GC', 'surface', 'taxi', { route: ['A'], holdShort: [], field: 'LTAG' }), null],
  ['H205', 'standing by is still offered', { f1: { control: held('CD') }, requests: [request('r1', 'CD', 'GC', { state: 'STANDING_BY' })] },
    fact('GC', 'surface', 'taxi', { route: ['A'], holdShort: [], field: 'LTAG' }), { refusal: 'OFFERED_ACCEPT_FIRST', by: 'CD' }],
  ['H205; DES §5.4', 'a closed offer does not block', { f1: { control: held('CD') }, requests: [request('r1', 'CD', 'GC', { state: 'VOID' })] },
    fact('GC', 'surface', 'taxi', { route: ['A'], holdShort: [], field: 'LTAG' }), null],
  ['H205', 'an offer to another Position does not block', { f1: { control: held('GC') }, requests: [request('r1', 'GC', 'LC')] },
    fact('GC', 'surface', 'taxi', { route: ['A'], holdShort: [], field: 'LTAG' }), null],
  ['H205', 'an offer of another flight does not block', { f1: { control: held('CD') }, requests: [request('r1', 'CD', 'GC', { subjectId: 'f2' })] },
    fact('GC', 'surface', 'taxi', { route: ['A'], holdShort: [], field: 'LTAG' }), null],
  ['H205; DES §5.4', 'a release request to the hat is not an offer of control',
    { f1: { control: held('LC') }, requests: [request('r1', 'system', 'AP', { factName: 'clearance', kind: 'released' })] },
    fact('AP', 'radarId', 'identify'), null],
  ['Q26; DES §5.4', 'an answer by the offered Position is exempt',
    { f1: { control: held('LC') }, requests: [request('r1', 'LC', 'AP'), request('r2', 'system', 'AP', { factName: 'clearance', kind: 'released' })] },
    answer('AP', 'r2'), null],
  ['Q26; H205', 'the accept itself is an answer', { f1: { control: held('CD') }, requests: [OFFER_CD_GC] }, answer('GC', 'r1'), null],
  ['H205', 'the oldest offer names who offered', { f1: { control: held('CD') },
    requests: [request('r10', 'LC', 'GC'), request('r2', 'CD', 'GC')] },
  fact('GC', 'surface', 'taxi', { route: ['A'], holdShort: [], field: 'LTAG' }), { refusal: 'OFFERED_ACCEPT_FIRST', by: 'CD' }],
]));

test('controlHolder: the holder; the receiver at a check-in it implies; approval during the transfer (5-4-5 b, Q19)', (t) => authorityTable(t, [
  [S56, 'the holder', { f1: { control: held('AP') } }, fact('AP', 'vertical', 'maintain', { alt: 12000 }), null],
  [S56, 'not the holder', { f1: { control: held('AP') } }, fact('LC', 'vertical', 'maintain', { alt: 12000 }),
    { refusal: 'NOT_WRITER', by: 'AP' }],
  ['H213; DES §5.6', 'nobody holds control', {}, fact('AP', 'vertical', 'maintain', { alt: 12000 }), 'NOBODY_HOLDS_CONTROL'],
  ['5-4-5 b', 'AP types 120 during TRANSFER_AGREED to LC', { f1: { control: TO_LC } },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }), { refusal: 'RECEIVER_APPROVAL_NEEDED', by: 'LC' }],
  ['5-4-5 b; DES §5.2 control', 'same, coordinated with LC', { f1: { control: TO_LC } },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }, { attest: ['LC'] }), null],
  ['5-4-5 b', 'same, coordinated with somebody else', { f1: { control: TO_LC } },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }, { attest: ['PAR'] }), { refusal: 'RECEIVER_APPROVAL_NEEDED', by: 'LC' }],
  ['H289', 'the session holds LC too: nobody to ask', { f1: { control: TO_LC } },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }, { sessionHats: ['AP', 'LC'] }), null],
  ['5-4-5 b', 'a heading needs it too', { f1: { control: TO_LC } }, fact('AP', 'lateral', 'heading', { heading: 90 }),
    { refusal: 'RECEIVER_APPROVAL_NEEDED', by: 'LC' }],
  ['5-4-5 b', 'a speed needs it too', { f1: { control: TO_LC } }, fact('AP', 'speed', 'assign', { kt: 210 }),
    { refusal: 'RECEIVER_APPROVAL_NEEDED', by: 'LC' }],
  ['5-4-5 b; Q19', 'a clearance limit needs it too', { f1: { control: TO_LC } }, fact('AP', 'clearance', 'limit', { limit: 'TARSU' }),
    { refusal: 'RECEIVER_APPROVAL_NEEDED', by: 'LC' }],
  ['5-4-5 "prior to transferring communications" 5; Q19', 'the frequency change needs no approval', { f1: { control: TO_LC } },
    fact('AP', 'frequency', 'send', { to: 'LC', mode: 'CONTACT' }), null],
  ['Q19', 'nor does terminating radar service', { f1: { control: TO_LC } }, fact('AP', 'vfrService', 'remainOutside'), null],
  ['H213; 5-4-5 b', 'an outside receiver accepted nothing: no approval', { f1: { control: agreed('AP', { outside: 'LSO' }, null, { atFix: 'TARSU' }) } },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }), null],
  ['H205', 'LC types 090 (heading) on a CHECK_IN route, the flight sent to LC', { f1: { control: TO_LC, frequency: SENT('LC') } },
    fact('LC', 'lateral', 'heading', { heading: 90 }), null],
  ['H205', 'PAR on a CHECK_IN route without a frequency word', { f1: { control: agreed('AP', { position: 'PAR' }, AP_PAR), frequency: SENT('PAR') } },
    fact('PAR', 'vertical', 'maintain', { alt: 3000 }), null],
  ['2-1-15 a 2; H205 (HO alone: never told to call LC, so no check-in to imply)', 'LC on a CHECK_IN route, the flight not sent to it',
    { f1: { control: TO_LC } }, fact('LC', 'lateral', 'heading', { heading: 90 }), { refusal: 'NOT_WRITER', by: 'AP' }],
  ['2-1-15 a 2; H205', 'sent to another Position', { f1: { control: TO_LC, frequency: SENT('PAR') } },
    fact('LC', 'lateral', 'heading', { heading: 90 }), { refusal: 'NOT_WRITER', by: 'AP' }],
  ['2-1-17 e; H205 (monitor: on LC\'s frequency at once)', 'LC after MON LC', { f1: { control: TO_LC,
    frequency: ['ON_FREQUENCY', { position: 'LC', mode: 'MONITOR' }] } }, fact('LC', 'lateral', 'heading', { heading: 90 }), null],
  ['H205; 4-7-3', 'the frequency stays: the receiver\'s word implies nothing', { f1: { control: agreed('AP', { position: 'LC' }, STAYS_AT_CHECK_IN) } },
    fact('LC', 'lateral', 'heading', { heading: 90 }), { refusal: 'NOT_WRITER', by: 'AP' }],
  ['H205; 2-1-15', 'the trigger is not the check-in (SFA, on final)', { f1: { control: agreed('AP', { position: 'LC' }, AP_LC_SFA) } },
    fact('LC', 'lateral', 'heading', { heading: 90 }), { refusal: 'NOT_WRITER', by: 'AP' }],
  ['H205; DES §5.6', 'a third Position during the transfer', { f1: { control: TO_LC } }, fact('GC', 'lateral', 'heading', { heading: 90 }),
    { refusal: 'NOT_WRITER', by: 'AP' }],
]));

const pointOut = (id, receiver, state = 'APPROVED', flightId = 'f1') => ({ id, kind: 'pointOut', state, version: 0,
  values: { restrictions: null, reason: state === 'ENDED' ? 'leftArea' : null },
  parties: [{ role: 'flight', flightId }, { role: 'transferring', positionId: 'AP' }, { role: 'receiver', positionId: receiver }] });

test('controlHolder: approval after an approved point-out (5-4-7 a 2, Q19)', (t) => authorityTable(t, [
  ['5-4-7 a 2', 'an approved point-out to PAR', { f1: { control: held('AP') }, relations: [pointOut('p1', 'PAR')] },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }), { refusal: 'RECEIVER_APPROVAL_NEEDED', by: 'PAR' }],
  ['5-4-7 a 2', 'coordinated with PAR', { f1: { control: held('AP') }, relations: [pointOut('p1', 'PAR')] },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }, { attest: ['PAR'] }), null],
  ['5-4-7 a 2; P/CG RADAR POINT OUT', 'only proposed: nothing approved yet', { f1: { control: held('AP') }, relations: [pointOut('p1', 'PAR', 'PROPOSED')] },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }), null],
  ['5-4-7 a 2; DES §11b', 'ended', { f1: { control: held('AP') }, relations: [pointOut('p1', 'PAR', 'ENDED')] },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }), null],
  ['5-4-7 a 2', 'another flight\'s point-out', { f1: { control: held('AP') }, relations: [pointOut('p1', 'PAR', 'APPROVED', 'f2')] },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }), null],
  ['5-4-7 a 2; Q19', 'the frequency is not a change of path', { f1: { control: held('AP') }, relations: [pointOut('p1', 'PAR')] },
    fact('AP', 'frequency', 'send', { to: 'LC', mode: 'CONTACT' }), null],
  ['5-4-5 b; 5-4-7 a 2', 'the agreed receiver attested, the point-out not', { f1: { control: TO_LC }, relations: [pointOut('p1', 'PAR')] },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }, { attest: ['LC'] }), { refusal: 'RECEIVER_APPROVAL_NEEDED', by: 'PAR' }],
  ['H289', 'the session holds LC, not PAR', { f1: { control: TO_LC }, relations: [pointOut('p1', 'PAR')] },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }, { sessionHats: ['AP', 'LC'] }), { refusal: 'RECEIVER_APPROVAL_NEEDED', by: 'PAR' }],
  // M14: "while the handoff is being initiated or after acceptance"
  ['5-4-5 b; M14', 'the holder\'s offer to LC is open', { f1: { control: held('AP') }, requests: [request('r1', 'AP', 'LC')] },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }), { refusal: 'RECEIVER_APPROVAL_NEEDED', by: 'LC' }],
  ['5-4-5 b; M14', 'the offer is open, coordinated with LC', { f1: { control: held('AP') }, requests: [request('r1', 'AP', 'LC')] },
    fact('AP', 'lateral', 'heading', { heading: 90 }, { attest: ['LC'] }), null],
  ['5-4-5 b; M14', 'LC stands by: still being initiated', { f1: { control: held('AP') }, requests: [request('r1', 'AP', 'LC', { state: 'STANDING_BY' })] },
    fact('AP', 'speed', 'assign', { kt: 210 }), { refusal: 'RECEIVER_APPROVAL_NEEDED', by: 'LC' }],
  ['5-4-5 b; M14', 'a refused offer asks nothing', { f1: { control: held('AP') }, requests: [request('r1', 'AP', 'LC', { state: 'REFUSED' })] },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }), null],
  ['5-4-5 b; M14; Q19', 'the frequency is not a change of path', { f1: { control: held('AP') }, requests: [request('r1', 'AP', 'LC')] },
    fact('AP', 'frequency', 'send', { to: 'LC', mode: 'CONTACT' }), null],
  ['5-4-5 b; M14', 'an offer by somebody else is not the holder\'s', { f1: { control: held('AP') }, requests: [request('r1', 'GC', 'LC')] },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }), null],
  ['5-4-5 b; M14', 'another flight\'s offer', { f1: { control: held('AP') }, requests: [request('r1', 'AP', 'LC', { subjectId: 'f2' })] },
    fact('AP', 'clearance', 'limit', { limit: 'TARSU' }), null],
  ['5-4-5 b; M14', 'offered, and an approved point-out: both named', { f1: { control: held('AP') }, requests: [request('r1', 'AP', 'LC')],
    relations: [pointOut('p1', 'PAR')] },
  fact('AP', 'vertical', 'maintain', { alt: 12000 }), { refusal: 'RECEIVER_APPROVAL_NEEDED', candidates: ['LC', 'PAR'] }],
  ['5-4-5 b; 5-4-7 a 2', 'two receivers, none attested: both named',{ f1: { control: TO_LC }, relations: [pointOut('p1', 'PAR')] },
    fact('AP', 'vertical', 'maintain', { alt: 12000 }), { refusal: 'RECEIVER_APPROVAL_NEEDED', candidates: ['LC', 'PAR'] }],
]));

test('movementAreaOwner, runwayOwner: the owner of the field named or held (Q13)', (t) => authorityTable(t, [
  [S56, 'GC taxis on the field named', {}, fact('GC', 'surface', 'taxi', { route: ['A'], holdShort: [], field: 'LTAG' }), null],
  [S56, 'LC does not own the movement area', {}, fact('LC', 'surface', 'taxi', { route: ['A'], holdShort: [], field: 'LTAG' }),
    { refusal: 'NOT_WRITER', by: 'GC' }],
  ['Q13; ADR 0172 §6', 'no field named, no runway held: nobody known', {}, fact('GC', 'surface', 'taxi', { route: ['A'], holdShort: [] }),
    { refusal: 'NOT_WRITER', by: undefined }],
  ['Q13', 'the runway held names the field', { f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }] } },
    fact('GC', 'surface', 'taxi', { route: ['A'], holdShort: [] }), null],
  [S56, 'LC clears for takeoff from the runway held', { f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }] } },
    fact('LC', 'surface', 'takeoff'), null],
  [S56, 'GC does not own the runway', { f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }] } },
    fact('GC', 'surface', 'takeoff'), { refusal: 'NOT_WRITER', by: 'LC' }],
  ['Q13', 'the runway end typed wins', { f1: { surface: ['AIRBORNE'] } }, fact('LC', 'surface', 'land', { runwayEnd: 'LTAG/23' }), null],
  ['Q13; ADR 0172 §6', 'an unknown runway end: no field, no fallback', { f1: { surface: ['AIRBORNE'] } },
    fact('LC', 'surface', 'land', { runwayEnd: 'XXXX/09' }), 'NOT_WRITER'],
  ['S11; Q4 rule 2 (3-9-10: cleared off the runway it holds short of, not another field\'s)', 'another field\'s tower types its own end',
    { f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAN/09' }] } }, fact('LC', 'surface', 'takeoff', { runwayEnd: 'LTAG/05' }),
    'BAD_ARGS', TWO_FIELDS],
  ['S11 (the runway named decides)', 'an arrival cleared to another field\'s runway: that tower', { f1: { surface: ['CLEARED_TO_LAND',
    { runwayEnd: 'LTAN/09', landingType: 'FULL_STOP' }] } }, fact('LC', 'surface', 'land', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }),
    null, TWO_FIELDS],
  ['S11', 'and not the tower of the field it was cleared to', { f1: { surface: ['CLEARED_TO_LAND',
    { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }] } }, fact('LC', 'surface', 'land', { runwayEnd: 'LTAN/09', landingType: 'FULL_STOP' }),
    { refusal: 'NOT_WRITER', by: 'PAR' }, TWO_FIELDS],
  ['H212; DES §5.6', 'the owner of the field held', { f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAN/09' }] } },
    fact('PAR', 'surface', 'takeoff', { runwayEnd: 'LTAN/09' }), null, TWO_FIELDS],
  ['ADR 0172 §6', 'a field nobody owns', { f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }] } },
    fact('LC', 'surface', 'takeoff'), { refusal: 'NOT_WRITER', by: undefined }, { runwayOwner: () => null }],
  [S56, 'hold short: the movement area or the runway owner', {}, fact('LC', 'surface', 'holdShort', { runwayEnd: 'LTAG/05' }), null],
  [S56, 'hold short by neither: both named', {}, fact('AP', 'surface', 'holdShort', { runwayEnd: 'LTAG/05' }),
    { refusal: 'NOT_WRITER', candidates: ['GC', 'LC'] }],
  ['Q13; DES §5.2 pattern', 'pattern entry on the field named', {}, fact('LC', 'pattern', 'enter', { leg: 'DOWNWIND', field: 'LTAG' }), null],
]));

test('clearanceIssuer, releaseOwner (H202; M6: 4-3-4 a, b)', (t) => authorityTable(t, [
  [S56, 'the control holder clears', { f1: { control: held('CD') } }, fact('CD', 'clearance', 'clear', { asFiled: true }), null],
  [S56, 'the posting target clears', { f1: { control: held('GC') } }, fact('CD', 'clearance', 'clear', { asFiled: true }), null,
    { planTarget: () => 'CD' }],
  [S56, 'the holder still may with a posting target', { f1: { control: held('GC') } }, fact('GC', 'clearance', 'clear', { asFiled: true }), null,
    { planTarget: () => 'CD' }],
  [S56, 'neither: both named', { f1: { control: held('GC') } }, fact('LC', 'clearance', 'clear', { asFiled: true }),
    { refusal: 'NOT_WRITER', candidates: ['CD', 'GC'] }, { planTarget: () => 'CD' }],
  [S56, 'no holder, a posting target: it is named', {}, fact('LC', 'clearance', 'clear', { asFiled: true }),
    { refusal: 'NOT_WRITER', by: 'CD' }, { planTarget: () => 'CD' }],
  ['H202; 4-3-4', 'towered: the release owner of the end awaited', { f1: { control: held('LC'), clearance: ['HOLD_FOR_RELEASE', { runwayEnd: 'LTAG/05' }] } },
    fact('AP', 'clearance', 'released'), null, TOWERED],
  ['H202; 4-3-4', 'towered: the tower does not release', { f1: { control: held('LC'), clearance: ['HOLD_FOR_RELEASE', { runwayEnd: 'LTAG/05' }] } },
    fact('LC', 'clearance', 'released'), { refusal: 'NOT_WRITER', by: 'AP' }, TOWERED],
  ['H202; 4-3-4 b', 'towered: the end held short of', { f1: { control: held('LC'), surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }] } },
    fact('AP', 'clearance', 'holdRelease', { expectedDelay: 10 }), null, TOWERED],
  ['H202; ADR 0172 §6', 'towered, no runway end: nobody known', { f1: { control: held('LC') } },
    fact('AP', 'clearance', 'released'), { refusal: 'NOT_WRITER', by: undefined }, TOWERED],
  ['4-3-4 a, b; M6', 'untowered HFR released by the issuer', { f1: { control: held('CD'), clearance: ['HOLD_FOR_RELEASE', { release: 'HFR' }] } },
    fact('CD', 'clearance', 'released'), null],
  ['4-3-4 a, b; M6', 'untowered: not the release owner of a runway', { f1: { control: held('CD'), clearance: ['HOLD_FOR_RELEASE', { release: 'HFR' }] } },
    fact('AP', 'clearance', 'released', {}), { refusal: 'NOT_WRITER', by: 'CD' }],
  ['4-3-4 a; M6; Q13', 'unknown departure field reads as untowered', { f1: { control: held('CD'), clearance: ['HOLD_FOR_RELEASE', { runwayEnd: 'LTAG/05' }] } },
    fact('AP', 'clearance', 'released'), { refusal: 'NOT_WRITER', by: 'CD' }],
]));

test('airborne at a field without an operating tower: the clearance issuer (ADR 0191 §6; 2-3 fields 14, 18; 4-3-10)', (t) => authorityTable(t, [
  ['2-3 field 14', 'the control holder at an untowered field', { f1: { control: held('AP') } }, fact('AP', 'surface', 'airborne', {}), null,
    { filedPlan: () => ({ departure: 'LTXS', destination: null }), towered: (f) => ({ LTAG: true, LTXS: false }[f] ?? null) }],
  ['2-3 field 14; Q13', 'the plan target, no field known', {}, fact('AP', 'surface', 'airborne', {}), null, { planTarget: () => 'AP' }],
  ['2-3 field 14', 'approach\'s satellite pickup: the filed field, not approach\'s own', { f1: { control: held('AP') } },
    fact('AP', 'surface', 'airborne', { field: 'LTAG' }), null, { filedPlan: () => ({ departure: 'LTXS', destination: null }) }],
  ['3-9-10', 'at LTAG approach does not: the tower\'s', { f1: { control: held('AP') } }, fact('AP', 'surface', 'airborne', { field: 'LTAG' }),
    { refusal: 'NOT_WRITER', by: 'LC' }, TOWERED],
  ['2-3 field 14', 'another Position at the untowered field', { f1: { control: held('AP') } }, fact('GC', 'surface', 'airborne', {}),
    { refusal: 'NOT_WRITER', by: 'AP' }],
]));

test('frequencyAddressee, anyPosition, world, lists', (t) => authorityTable(t, [
  ['H205; DES §5.2 frequency', 'the Position the flight was sent to confirms', { f1: { control: held('AP'), frequency: ['SENT', { position: 'LC', mode: 'CONTACT' }] } },
    fact('LC', 'frequency', 'confirm'), null],
  ['H205', 'another Position does not', { f1: { control: held('AP'), frequency: ['SENT', { position: 'LC', mode: 'CONTACT' }] } },
    fact('GC', 'frequency', 'confirm'), { refusal: 'NOT_WRITER', by: 'LC' }],
  ['H213; DES §5.2 frequency', 'sent outside: no Position confirms', { f1: { frequency: ['SENT', { outside: 'LSO', mode: 'CONTACT' }] } },
    fact('GC', 'frequency', 'confirm'), { refusal: 'NOT_WRITER', by: undefined }],
  ['5-3-1; DES §5.6', 'anyone identifies', {}, fact('PAR', 'radarId', 'identify'), null],
  ['10-1-1; DES §5.6', 'anyone records an emergency', {}, fact('OPS', 'emergency', 'declare', { kind: 'MAYDAY' }), null],
  ['H213', 'anyone picks up a flight nobody holds', {}, fact('GC', 'control', 'take'), null],
  ['H205', 'the accept is the world\'s, not typed', { f1: { control: held('AP') } }, fact('AP', 'control', 'agree', {}),
    { refusal: 'NOT_WRITER', by: undefined }],
  ['H193', 'plans come from the SOT', {}, fact('CD', 'plan', 'file', {}), 'NOT_WRITER'],
  ['DES §5.6', 'a list: the specific refusal over the world\'s', {}, fact('AP', 'vfrService', 'terminate'), 'NOBODY_HOLDS_CONTROL'],
  ['DES §5.6', 'an unknown kind', { f1: { control: held('AP') } }, fact('AP', 'vertical', 'warp'), 'UNKNOWN_KIND'],
  ['DES §5.6', 'an unknown fact', {}, fact('AP', 'mood', 'set'), 'UNKNOWN_FACT'],
]));

test('place facts: release owner of the end, runway owner of the runway (Q22)', (t) => authorityTable(t, [
  ['H202; Q22', 'AP sets the release switch of its end', {}, fact('AP', 'releaseSwitch', 'set', { mode: 'REQUIRED' }, { subjectId: 'LTAG/05' }), null],
  ['H202; Q22', 'LC does not', {}, fact('LC', 'releaseSwitch', 'set', { mode: 'REQUIRED' }, { subjectId: 'LTAG/05' }),
    { refusal: 'NOT_WRITER', by: 'AP' }],
  ['H189', 'the revert is the world\'s', {}, fact('AP', 'releaseSwitch', 'revert', {}, { subjectId: 'LTAG/05' }), 'NOT_WRITER'],
  ['ADR 0061; Q22', 'LC closes the runway', {}, fact('LC', 'runwayStatus', 'set', { status: 'CLOSED' }, { subjectId: 'LTAG/05-23' }), null],
  ['ADR 0061; Q22', 'GC does not', {}, fact('GC', 'runwayStatus', 'set', { status: 'CLOSED' }, { subjectId: 'LTAG/05-23' }),
    { refusal: 'NOT_WRITER', by: 'LC' }],
  ['Q22; DES §5.6', 'a place has no flight facts', {}, fact('LC', 'surface', 'takeoff', {}, { subjectId: 'LTAG/05' }), 'UNKNOWN_FACT'],
]));

test('the role rule: roleOf(hat) === role, else the Positions with it', () => {
  const q = (hat) => ({ hat, input: fact(hat, 'x', 'y'), args: {}, subject: null, relation: null, world: authorityWorld(),
    lookups: fixtureLookups() });
  assert.equal(evaluateRule({ by: 'role', role: ROLES.LC }, q('LC')), null);
  assert.deepEqual(evaluateRule({ by: 'role', role: ROLES.LC }, q('GC')), { refusal: 'NOT_WRITER', by: 'LC' });
  assert.equal(evaluateRule({ by: 'anyPosition' }, q('GC')), null);
  assert.equal(evaluateRule({ by: 'world' }, q('GC')).refusal, 'NOT_WRITER');
  assert.throws(() => evaluateRule({ by: 'nobody' }, q('GC')), /unknown writer rule/);
});
