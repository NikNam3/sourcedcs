// The effects table, part 2: handoffs and relations (STATE-MODEL-PLAN-S1 Task 13; docs/wip/DES-STATE-MODEL.md §5.3,
// §5.4, §11; H205, H212-H214; questions.md Q18-Q20, Q24; carry.md M3). One test per row; each row quotes its cite.
//   H214: a controller's `FC X` / `MON X` along a route to Position X is only the offer: the row answers `replace`
//   (the send is not applied; the handoff request opens instead, carrying the frequency mode and `at`), and X's grant
//   applies control `agree` with that frequency, whose row 26 sends the frequency in the same item.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './helpers/flight-kit.mjs';
import { effectsTable, effectsWorld, eff, relation, changeOf } from './helpers/flight-effects-world.mjs';
import { fixtureCtx, INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { effectsOf, effectsWith } = require('../src/flight/effects/index.js');
const { splitRecord } = require('../src/flight/effects/split-record.js');
const { openRequest } = require('../src/flight/requests.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');
const { checkNext } = require('../src/flight/fact-kit.js');

const route = (from, to, when) => structuredClone(INCIRLIK_ROUTES.find(r => r.from === from && r.to === to && r.when === when));
const HELD = (holder) => ['HELD', { holder }];
const open = (from, to, args) => ({ open: { subjectId: 'f1', fact: 'control', transition: { kind: 'agree', args }, from, to } });
const LSO = Object.freeze({ from: 'LC', outside: 'LSO', flow: 'outbound', controlAt: 'AIRBORNE' });
const withLso = { routes: (from) => [...INCIRLIK_ROUTES, LSO].filter(r => r.from === from).map(r => structuredClone(r)) };
const sentTo = (position, mode = 'CONTACT') => ['SENT', { position, mode }];
/** A route between Facilities (receivers.js, S2): the Center's `outbound` half says not released (Q31). */
const CTR_TO_AP = Object.freeze({ from: 'CTR', to: 'AP', flow: 'outbound', frequency: 'contact', released: false, controlAt: 'CHECK_IN' });
const fromCenter = { routes: (from, flightId) => (from === 'CTR' && flightId === 'f1' ? [structuredClone(CTR_TO_AP)] : []) };
/** A military jet just airborne, below 2,500 AGL (4-7-4, 3-9-3 b 2). */
const LOW_JET = { track: () => ({ airborne: true, aglFt: 800, turning: false }) };

test('row 13: FC to a Position along a route is only the offer (H205, H214)', (t) => effectsTable(t, [
  ['H214: "FC X along a route to Position X is only the offer"; H205', '13', 'FC GC from LC',
    { f1: { control: HELD('LC'), frequency: sentTo('GC') } },
    { fact: 'frequency', kind: 'send', args: { position: 'GC', mode: 'CONTACT' }, hat: 'LC' },
    [{ replace: open('LC', 'GC', { receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null, released: true,
      frequency: { mode: 'CONTACT', at: null } }) }]],
  ['H214; Q18 (the plain route: no `when` given or implied)', '13', 'FC AP from LC: the outbound route',
    { f1: { control: HELD('LC'), frequency: sentTo('AP') } },
    { fact: 'frequency', kind: 'send', args: { position: 'AP', mode: 'CONTACT' }, hat: 'LC' },
    [{ replace: open('LC', 'AP', { receiving: { position: 'AP' }, route: route('LC', 'AP'), trigger: 'AIRBORNE', released: true,
      frequency: { mode: 'CONTACT', at: null } }) }]],
  ['H214; Q18 (`when` typed: FC AP GA)', '13', 'the go-around route',
    { f1: { control: HELD('LC'), frequency: sentTo('AP') } },
    { fact: 'frequency', kind: 'send', args: { position: 'AP', mode: 'CONTACT', when: 'GO_AROUND' }, hat: 'LC' },
    [{ replace: open('LC', 'AP', { receiving: { position: 'AP' }, route: route('LC', 'AP', 'GO_AROUND'), trigger: 'CHECK_IN',
      released: true, frequency: { mode: 'CONTACT', at: null } }) }]],
  ['H214; 2-1-17 e (MON), 2-1-17 b 3 (at a fix)', '13', 'MON GC at TARSU',
    { f1: { control: HELD('LC'), frequency: ['ON_FREQUENCY', { position: 'GC', mode: 'MONITOR', at: { atFix: 'TARSU' } }] } },
    { fact: 'frequency', kind: 'send', args: { position: 'GC', mode: 'MONITOR', at: { atFix: 'TARSU' } }, hat: 'LC' },
    [{ replace: open('LC', 'GC', { receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null, released: true,
      frequency: { mode: 'MONITOR', at: { atFix: 'TARSU' } } }) }]],
  ['H212: "FC <Position> with no transfer route to that Position moves the frequency only"', '13', 'no route',
    { f1: { control: HELD('GC'), frequency: sentTo('AP') } },
    { fact: 'frequency', kind: 'send', args: { position: 'AP', mode: 'CONTACT' }, hat: 'GC' }, []],
  ['DES §2 anti-goals (never a first match); Q18', '13', 'two routes: CHOOSE',
    { f1: { control: HELD('LC'), frequency: sentTo('GC') } },
    { fact: 'frequency', kind: 'send', args: { position: 'GC', mode: 'CONTACT' }, hat: 'LC' },
    [{ refuse: { refusal: 'CHOOSE', candidates: ['GC'] } }],
    { routes: (from) => (from === 'LC' ? [{ from: 'LC', to: 'GC', flow: 'inbound' }, { from: 'LC', to: 'GC', flow: 'outbound' }] : []) }],
  ['Q19: "FC/MON to the agreed receiver ... opens no new request"; 5-4-5', '13', 'already agreed',
    { f1: { control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null }],
      frequency: sentTo('GC') } },
    { fact: 'frequency', kind: 'send', args: { position: 'GC', mode: 'CONTACT' }, hat: 'LC' }, []],
  ['H205 (one offer per receiver)', '13', 'the handoff is already offered',
    { f1: { control: HELD('LC'), frequency: sentTo('GC') },
      requests: [openRequest({ id: 'r4', subjectId: 'f1', fact: 'control', transition: { kind: 'agree', args: {} }, from: 'LC',
        to: 'GC', basedOnVersion: 3 })] },
    { fact: 'frequency', kind: 'send', args: { position: 'GC', mode: 'CONTACT' }, hat: 'LC' },
    [{ refuse: { refusal: 'BAD_TRANSITION', detail: 'the handoff to GC is already offered (r4)' } }]],
  ['H214 (only a controller\'s entry is an offer)', '13', 'the grant\'s own send',
    { f1: { control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null }],
      frequency: sentTo('GC') } },
    { fact: 'frequency', kind: 'send', args: { position: 'GC', mode: 'CONTACT' }, source: 'effect' }, []],
  ['H213 (nobody holds control: no route from anyone)', '13', 'control NONE', { f1: { frequency: sentTo('GC') } },
    { fact: 'frequency', kind: 'send', args: { position: 'GC', mode: 'CONTACT' }, hat: 'LC' }, []],
]));

test('row 14: HO opens the same handoff request (5-4-5, H205)', (t) => effectsTable(t, [
  ['5-4-5; H205', '14', 'HO GC', { f1: { control: HELD('LC') } },
    { fact: 'control', kind: 'offer', args: { to: 'GC' }, hat: 'LC' },
    [open('LC', 'GC', { receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null, released: true })]],
  ['5-4-5; H205; 2-1-15 (a handoff entry overrides the trigger for one flight)', '14', 'HO AP @TARSU, not released',
    { f1: { control: HELD('LC') } },
    { fact: 'control', kind: 'offer', args: { to: 'AP', trigger: { atFix: 'TARSU' }, released: false }, hat: 'LC' },
    [open('LC', 'AP', { receiving: { position: 'AP' }, route: route('LC', 'AP'), trigger: { atFix: 'TARSU' }, released: false })]],
  ['5-4-5; Q18 (a go-around implies its route)', '14', 'HO AP during a go-around',
    { f1: { control: HELD('LC'), pattern: ['GO_AROUND'] } },
    { fact: 'control', kind: 'offer', args: { to: 'AP' }, hat: 'LC' },
    [open('LC', 'AP', { receiving: { position: 'AP' }, route: route('LC', 'AP', 'GO_AROUND'), trigger: 'CHECK_IN', released: true })]],
  ['2-1-15 c; S2; Q31 (the route between Facilities carries the sender\'s `outbound` half)', '14', 'Center half says not released',
    { f1: { control: HELD('CTR') } },
    { fact: 'control', kind: 'offer', args: { to: 'AP' }, hat: 'CTR' },
    [open('CTR', 'AP', { receiving: { position: 'AP' }, route: CTR_TO_AP, trigger: 'CHECK_IN', released: false })],
    fromCenter],
  ['2-1-15 c; Q31 (an entry\'s own word wins over the route\'s half)', '14', 'HO AP @TARSU over the Center half',
    { f1: { control: HELD('CTR') } },
    { fact: 'control', kind: 'offer', args: { to: 'AP', trigger: { atFix: 'TARSU' } }, hat: 'CTR' },
    [open('CTR', 'AP', { receiving: { position: 'AP' }, route: CTR_TO_AP, trigger: { atFix: 'TARSU' }, released: false })],
    fromCenter],
]));

test('row 15: along a route to an outside agency control is released at once (H213)', (t) => effectsTable(t, [
  ['H213: "ends control at its trigger, with no offer and no accept"', '15', 'FC LSO',
    { f1: { control: HELD('LC'), frequency: ['SENT', { outside: 'LSO', mode: 'CONTACT' }] } },
    { fact: 'frequency', kind: 'send', args: { outside: 'LSO', mode: 'CONTACT' }, hat: 'LC' },
    [eff('control', 'agree', { receiving: { outside: 'LSO' }, route: structuredClone(LSO), trigger: 'AIRBORNE' })], withLso],
  ['H213', '15', 'HO LSO', { f1: { control: HELD('LC') } },
    { fact: 'control', kind: 'offer', args: { to: 'LSO' }, hat: 'LC' },
    [eff('control', 'agree', { receiving: { outside: 'LSO' }, route: structuredClone(LSO), trigger: 'AIRBORNE' })], withLso],
  ['H212 (the advisory frequency has no route: frequency only)', '15', 'FC ADV',
    { f1: { control: HELD('LC'), frequency: ['SENT', { outside: 'ADVISORY', mode: 'CONTACT' }] } },
    { fact: 'frequency', kind: 'send', args: { outside: 'ADVISORY', mode: 'CONTACT' }, hat: 'LC' }, [], withLso],
]));

test('row 16: the target counts as identified at the receiver at acceptance (5-4-5, Q20)', (t) => effectsTable(t, [
  ['5-4-5: "consider the target being transferred as identified on the receiving controller\'s display when ... accepts"', '16',
    'agree to GC', { f1: { radarId: ['IDENTIFIED', { identifiedBy: 'LC' }], control: ['TRANSFER_AGREED', { holder: 'LC',
      receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null }] } },
    { fact: 'control', kind: 'agree', source: 'grant', args: { receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null, released: true } },
    [eff('radarId', 'handedTo', { position: 'GC' })]],
  ['5-4-5 (guard, Q28)', '16', 'not identified', { f1: { control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'GC' } }] } },
    { fact: 'control', kind: 'agree', source: 'grant', args: { receiving: { position: 'GC' }, route: null, trigger: null } }, []],
  ['H213 (an outside agency sees no display)', '16', 'outside',
    { f1: { radarId: ['IDENTIFIED', { identifiedBy: 'LC' }], control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { outside: 'LSO' } }] } },
    { fact: 'control', kind: 'agree', source: 'effect', args: { receiving: { outside: 'LSO' }, route: null, trigger: 'AIRBORNE' } }, []],
]));

test('row 26: the grant of an FC offer sends the frequency in the same item (H214)', (t) => effectsTable(t, [
  ['H214: "X\'s grant applies, as one item, control agree and frequency send"', '26', 'contact',
    { f1: { control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null }] } },
    { fact: 'control', kind: 'agree', source: 'grant', args: { receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null,
      released: true, frequency: { mode: 'CONTACT', at: null } } },
    [eff('frequency', 'send', { position: 'GC', mode: 'CONTACT' })]],
  ['H214; 2-1-17 b 3', '26', 'monitor at a fix',
    { f1: { control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null }] } },
    { fact: 'control', kind: 'agree', source: 'grant', args: { receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null,
      released: true, frequency: { mode: 'MONITOR', at: { atFix: 'TARSU' } } } },
    [eff('frequency', 'send', { position: 'GC', mode: 'MONITOR', at: { atFix: 'TARSU' } })]],
  ['M15; 4-7-4 (no frequency change below 2,500 AGL): the accept is the receiver\'s act, the frequency waits', '26',
    'restricted: agree only', { f1: { frequency: ['ON_FREQUENCY', { position: 'LC', mode: 'CONTACT' }],
      control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'AP' }, route: route('LC', 'AP'), trigger: 'AIRBORNE' }] } },
    { fact: 'control', kind: 'agree', source: 'grant', args: { receiving: { position: 'AP' }, route: route('LC', 'AP'), trigger: 'AIRBORNE',
      released: true, frequency: { mode: 'CONTACT', at: null } } },
    [], LOW_JET],
  ['M15; 10-1-7 (in a turn)', '26', 'restricted in a turn', { f1: {
    control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'AP' }, route: route('LC', 'AP'), trigger: 'AIRBORNE' }] } },
    { fact: 'control', kind: 'agree', source: 'grant', args: { receiving: { position: 'AP' }, route: route('LC', 'AP'), trigger: 'AIRBORNE',
      released: true, frequency: { mode: 'CONTACT', at: null } } },
    [], { track: () => ({ airborne: true, aglFt: 9000, turning: true }) }],
  ['H214; 4-7-4 (high and level: no restriction)', '26', 'not restricted', { f1: {
    control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'AP' }, route: route('LC', 'AP'), trigger: 'AIRBORNE' }] } },
    { fact: 'control', kind: 'agree', source: 'grant', args: { receiving: { position: 'AP' }, route: route('LC', 'AP'), trigger: 'AIRBORNE',
      released: true, frequency: { mode: 'CONTACT', at: null } } },
    [eff('frequency', 'send', { position: 'AP', mode: 'CONTACT' })], { track: () => ({ airborne: true, aglFt: 9000, turning: false }) }],
]));

test('M15: after a restricted accept the holder\'s later FC is the plain send, no new request (Q19)', (t) => effectsTable(t, [
  ['M15; Q19 ("FC/MON to the agreed receiver needs no approval and opens no new request"); 2-1-17', '13', 'FC AP once able',
    { f1: { frequency: sentTo('AP'),
      control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'AP' }, route: route('LC', 'AP'), trigger: 'AIRBORNE' }] } },
    { fact: 'frequency', kind: 'send', args: { position: 'AP', mode: 'CONTACT' }, hat: 'LC', from: ['ON_FREQUENCY', { position: 'LC' }] },
    [], { track: () => ({ airborne: true, aglFt: 9000, turning: false }) }],
]));

test('rows 16 and 26 together: identified, then the frequency, one item', () => {
  const world = deepFreeze(effectsWorld({ f1: { radarId: ['IDENTIFIED', { identifiedBy: 'LC' }],
    control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null }] } }));
  const change = changeOf(world, { fact: 'control', kind: 'agree', source: 'grant', args: { receiving: { position: 'GC' },
    route: route('LC', 'GC'), trigger: null, released: true, frequency: { mode: 'CONTACT', at: null } } });
  const got = effectsOf(deepFreeze(change), world, deepFreeze(fixtureCtx({ world })));
  assert.deepEqual(got.map(d => d.row), ['16', '26']);
});

test('row 17: an instruction by the Position the flight was sent to confirms the call (H205)', (t) => effectsTable(t, [
  ['H205: "an instruction by the receiver implies the pilot is on its frequency"; local (DES §5.8)', '17', 'GC taxis it',
    { f1: { frequency: sentTo('GC'), control: HELD('LC'), surface: ['TAXIING', { taxiRoute: ['A'] }] } },
    { fact: 'surface', kind: 'taxi', args: { route: ['A'], holdShort: [] }, hat: 'GC' }, [eff('frequency', 'confirm')]],
  ['H205; Q19 (whatever the control state)', '17', 'a relation entry by GC',
    { f1: { frequency: sentTo('GC') }, relations: [relation('x1', 'follow', 'ISSUED', [{ role: 'flight', flightId: 'f1' }, { role: 'leader', flightId: 'f2' }])] },
    { relation: 'follow', relationId: 'x1', kind: 'issue', from: null, hat: 'GC' }, [eff('frequency', 'confirm')]],
  ['H205', '17', 'another Position\'s entry', { f1: { frequency: sentTo('GC'), control: HELD('LC'), surface: ['TAXIING', { taxiRoute: ['A'] }] } },
    { fact: 'surface', kind: 'taxi', args: { route: ['A'], holdShort: [] }, hat: 'LC' }, []],
  ['H205 (guard, Q28)', '17', 'already on frequency',
    { f1: { frequency: ['ON_FREQUENCY', { position: 'GC', mode: 'CONTACT' }], surface: ['TAXIING', { taxiRoute: ['A'] }] } },
    { fact: 'surface', kind: 'taxi', args: { route: ['A'], holdShort: [] }, hat: 'GC' }, []],
  ['H205 (an event is no instruction)', '17', 'the world', { f1: { frequency: sentTo('GC'), surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }] } },
    { fact: 'surface', kind: 'holdShort', args: { runwayEnd: 'LTAG/05' }, source: 'world' }, []],
]));

test('row 18: an authorised IFR participant is cleared in the area (9-3-1, DES §5.10, M3)', (t) => {
  const part = (state, as = 'PARTICIPANT') => relation('x1', 'airspaceParticipation', state,
    [{ role: 'flight', flightId: 'f1' }, { role: 'area', placeId: 'R-7201' }], { as, by: state === 'AUTHORISED' ? 'USING_AGENCY' : null });
  const requested = part('REQUESTED');
  effectsTable(t, [
    ['9-3-1; DES §5.10 (IN AREA entered when the relation authorises)', '18', 'authorised after the request',
      { relations: [part('AUTHORISED')] },
      { relation: 'airspaceParticipation', relationId: 'x1', kind: 'authorise', args: { as: 'PARTICIPANT', by: 'USING_AGENCY' },
        from: requested, source: 'grant' },
      [eff('lateral', 'inArea', { area: 'R-7201' })]],
    ['9-3-1 a ("the pilot informs you"); M3 (the direct record)', '18', 'recorded authorised', { relations: [part('AUTHORISED')] },
      { relation: 'airspaceParticipation', relationId: 'x1', kind: 'request', args: { area: 'R-7201', as: 'PARTICIPANT', by: 'PILOT_REPORTED' },
        from: null, hat: 'AP' },
      [eff('lateral', 'inArea', { area: 'R-7201' })]],
    ['M3 (only the step into AUTHORISED)', '18', 're-authorised as transit', { relations: [part('AUTHORISED', 'TRANSIT')] },
      { relation: 'airspaceParticipation', relationId: 'x1', kind: 'authorise', args: { as: 'TRANSIT', by: 'USING_AGENCY' },
        from: part('AUTHORISED'), hat: 'OPS' }, []],
    ['9-3-1; DES §5.10 ("needed now for IFR participants")', '18', 'a VFR flight', { f1: { rules: ['VFR'] }, relations: [part('AUTHORISED')] },
      { relation: 'airspaceParticipation', relationId: 'x1', kind: 'authorise', args: { as: 'PARTICIPANT', by: 'USING_AGENCY' },
        from: requested, source: 'grant' }, []],
    ['9-3-1 (guard, Q28)', '18', 'already in the area', { f1: { lateral: ['IN_AREA', { area: 'R-7201' }] }, relations: [part('AUTHORISED')] },
      { relation: 'airspaceParticipation', relationId: 'x1', kind: 'authorise', args: { as: 'PARTICIPANT', by: 'USING_AGENCY' },
        from: requested, source: 'grant' }, []],
    ['9-3-4 (a transit complies with the using agency and keeps its route); DES §5.10 ("needed now for IFR participants")', '18',
      'authorised as a transit', { relations: [part('AUTHORISED', 'TRANSIT')] },
      { relation: 'airspaceParticipation', relationId: 'x1', kind: 'authorise', args: { as: 'TRANSIT', by: 'USING_AGENCY' },
        from: part('REQUESTED', 'TRANSIT'), source: 'grant' }, []],
    ['9-3-1', '18', 'requested only', { relations: [requested] },
      { relation: 'airspaceParticipation', relationId: 'x1', kind: 'request', args: { area: 'R-7201', as: 'PARTICIPANT' }, from: null, hat: 'AP' }, []],
  ]);
});

const identity = (id) => ({ flightId: id, callsign: `CS${id.toUpperCase()}`, aircraft: { type: 'F16', wake: 'L', equipment: null, military: true },
  beacon: `400${id.slice(1)}`, bindings: { track: `t${id.slice(1)}` } });
const formation = (state, members) => relation('x1', 'formation', state,
  [{ role: 'lead', flightId: 'f1' }, ...members.map((m, i) => ({ role: 'member', flightId: m, order: i + 1 }))],
  { type: 'STANDARD', breakupFix: null, members: members.map(identity) });

test('row 19: a join ends the members\' own records, linked to the lead (DES §11, 2-1-13)', (t) => effectsTable(t, [
  ['2-1-13 ("a formation is one aircraft"); DES §11 (joining ends the members\' records, reason JOINED)', '19', 'join two',
    { relations: [formation('JOINED', ['f2', 'f3'])] },
    { relation: 'formation', relationId: 'x1', kind: 'join', args: { members: ['f2', 'f3'], type: 'STANDARD' }, from: null, hat: 'AP' },
    [{ life: { subjectId: 'f2', state: 'ENDED', reason: 'JOINED', lead: 'f1' } },
      { life: { subjectId: 'f3', state: 'ENDED', reason: 'JOINED', lead: 'f1' } }]],
  ['DES §11 (guard, Q28)', '19', 'a member already ended', { ended: ['f3'], relations: [formation('JOINED', ['f2', 'f3'])] },
    { relation: 'formation', relationId: 'x1', kind: 'join', args: { members: ['f2', 'f3'], type: 'STANDARD' }, from: null, hat: 'AP' },
    [{ life: { subjectId: 'f2', state: 'ENDED', reason: 'JOINED', lead: 'f1' } }]],
  ['2-1-13 a (one flight on the lead\'s plan); local (DES §5.1: the member\'s record ends, ATC no longer holds its plan)', '19',
    'members with open plans', { f2: { plan: ['ACTIVE', { planRef: 'dd1801/2' }] }, f3: { plan: ['AWAITING_CANCEL', { planRef: 'dd1801/3', arrivalAt: 900 }] },
      relations: [formation('JOINED', ['f2', 'f3'])] },
    { relation: 'formation', relationId: 'x1', kind: 'join', args: { members: ['f2', 'f3'], type: 'STANDARD' }, from: null, hat: 'AP' },
    [eff('plan', 'close', {}, 'f2'), { life: { subjectId: 'f2', state: 'ENDED', reason: 'JOINED', lead: 'f1' } },
      eff('plan', 'close', {}, 'f3'), { life: { subjectId: 'f3', state: 'ENDED', reason: 'JOINED', lead: 'f1' } }]],
  ['local (a FILED plan is the pilot\'s to delete on the web, AIM 5-1-15)', '19', 'a member with a FILED plan',
    { f2: { plan: ['FILED', { planRef: 'dd1801/2' }] }, relations: [formation('JOINED', ['f2'])] },
    { relation: 'formation', relationId: 'x1', kind: 'join', args: { members: ['f2'], type: 'STANDARD' }, from: null, hat: 'AP' },
    [{ life: { subjectId: 'f2', state: 'ENDED', reason: 'JOINED', lead: 'f1' } }]],
]));

test('row 20: a split makes the leaving elements\' records again (DES §11, Q24)', (t) => effectsTable(t, [
  ['DES §11 ("a split creates the leaving element\'s record from the formation\'s facts"); Q24', '20', 'one leaves',
    { ended: ['f2', 'f3'], relations: [formation('JOINED', ['f3'])] },
    { relation: 'formation', relationId: 'x1', kind: 'split', args: { members: ['f2'] }, from: formation('JOINED', ['f2', 'f3']), hat: 'AP' },
    [{ create: { from: 'f1', members: [identity('f2')] } }]],
  ['DES §11; Q24', '20', 'all leave', { ended: ['f2', 'f3'], relations: [formation('SPLIT', ['f2', 'f3'])] },
    { relation: 'formation', relationId: 'x1', kind: 'split', args: { members: ['f3', 'f2'] }, from: formation('JOINED', ['f2', 'f3']), hat: 'AP' },
    [{ create: { from: 'f1', members: [identity('f3'), identity('f2')] } }]],
]));

test('splitRecord: the stored identity, the lead\'s facts at version 0, control held by the lead\'s holder (Q24)', () => {
  const world = deepFreeze(effectsWorld({ f1: { control: ['TRANSFER_AGREED', { holder: 'AP', receiving: { position: 'LC' }, trigger: 'CHECK_IN' }],
    vertical: ['ASSIGNED', { alt: 120 }] } }));
  const rec = splitRecord(identity('f2'), world.flights.f1, 'f9', false);
  assert.equal(rec.id, 'f9');
  assert.equal(rec.callsign, 'CSF2');
  assert.equal(rec.beacon, '4002');
  assert.deepEqual(rec.bindings, { track: 't2' });
  assert.deepEqual(rec.life, { state: 'ACTIVE' });
  assert.equal(rec.planRef, null, 'the plan link is the plan fact (Q10)');
  assert.deepEqual(rec.facts.vertical, { ...world.flights.f1.facts.vertical, version: 0 });
  assert.equal(rec.facts.control.state, 'HELD');
  assert.equal(rec.facts.control.values.holder, 'AP');
  assert.equal(rec.facts.control.version, 0);
  for (const [name, fact] of Object.entries(rec.facts)) {
    assert.equal(fact.version, 0, name);
    assert.equal(checkNext(FLIGHT_FACTS[name], fact), null, name);
  }
  const none = splitRecord(identity('f2'), effectsWorld().flights.f1, 'f8', false);
  assert.equal(none.facts.control.state, 'NONE');
});

test('a refusal or a replace stands alone (Q28, H214)', () => {
  const rows = [
    { id: 'a', cite: 'local', derive: () => [{ input: { source: 'effect', subjectId: 'f1', fact: 'speed', kind: 'clear', args: {} } }] },
    { id: 'b', cite: 'local', derive: () => [{ replace: { open: { subjectId: 'f1' } } }] },
    { id: 'c', cite: 'local', derive: () => [{ refuse: { refusal: 'CHOOSE', candidates: ['X'] } }] },
  ];
  const world = effectsWorld();
  const change = changeOf(world, { fact: 'speed', kind: 'resume', hat: 'LC' });
  const ctx = fixtureCtx({ world });
  assert.deepEqual(effectsWith(rows)(change, world, ctx), [{ row: 'c', cite: 'local', refuse: { refusal: 'CHOOSE', candidates: ['X'] } }]);
  assert.deepEqual(effectsWith(rows.slice(0, 2))(change, world, ctx), [{ row: 'b', cite: 'local', replace: { open: { subjectId: 'f1' } } }]);
  assert.deepEqual(effectsWith(rows.slice(0, 1))(change, world, ctx).map(d => d.row), ['a']);
});

test('control agree carries an FC offer\'s frequency to the accept, and only to a Position (H214)', () => {
  const control = FLIGHT_FACTS.control;
  const ctx = deepFreeze(fixtureCtx({ subjectId: 'f1', source: 'grant' }));
  const held = deepFreeze({ state: 'HELD', values: { ...control.initial({ holder: 'LC' }).values }, version: 2 });
  const base = { receiving: { position: 'GC' }, route: route('LC', 'GC'), trigger: null, released: true };
  const ok = control.transitions.agree(held, { ...base, frequency: { mode: 'CONTACT', at: null } }, ctx);
  assert.equal(ok.state, 'TRANSFER_AGREED');
  assert.equal(checkNext(control, ok), null, 'the frequency is not stored on control');
  assert.equal(control.transitions.agree(held, { ...base, frequency: { mode: 'CONTACT' } }, ctx).refusal, 'BAD_ARGS');
  assert.equal(control.transitions.agree(held, { ...base, receiving: { outside: 'LSO' }, frequency: { mode: 'CONTACT', at: null } }, ctx).refusal,
    'BAD_ARGS');
});
