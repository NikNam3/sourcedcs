// The effects table, part 1: path, service, surface and clearance rows (STATE-MODEL-PLAN-S1 Task 13;
// docs/wip/DES-STATE-MODEL.md §5.3; questions.md Q8, Q12, Q13, Q15, Q28; carry.md M2, M11). One test per row; each
// row quotes its cite. A row emits only when its target transition is legal from the current state (Q28), so most
// rows also test the guard. Row 9 (squawk 7600) is dropped by M11: 7600 enters as frequency `lost { cause: '7600' }`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { effectsTable, eff, effRel, relation } from './helpers/flight-effects-world.mjs';

const require = createRequire(import.meta.url);
const { ROWS } = require('../src/flight/effects/index.js');

const ILS05 = { type: 'ILS', start: null, joins: null, runwayEnd: 'LTAG/05', straightIn: false, circling: false, sidestep: false, maintainUntilEstablished: null };
const SPEED = ['ASSIGNED', { kt: 210, mach: null, mod: null }];
const LANDED = (landingType, runwayEnd = 'LTAG/05') => ['LANDED', { runwayEnd, landingType }];
const flightParty = (flightId, role = 'flight') => ({ role, flightId });

test('row 1: a vector off a SID cancels it and assigns the altitude (4-3-2 c 1 (a))', (t) => effectsTable(t, [
  ['4-3-2 c 1 (a): "a vector off a SID cancels the DP ... IFR aircraft must be assigned an altitude"', '1', 'heading, SID, CLIMB_VIA',
    { f1: { lateral: ['VECTORED', { sid: 'TARSU1', heading: 90 }], vertical: ['CLIMB_VIA', { alt: 120 }] } },
    { fact: 'lateral', kind: 'heading', args: { heading: 90 }, from: ['ROUTE', { heading: null }] },
    [eff('lateral', 'cancelSid'), eff('vertical', 'maintain', { alt: 120 })]],
  ['4-3-2 c 1 (a)', '1', 'the typed altitude wins (Q8)',
    { f1: { lateral: ['VECTORED', { sid: 'TARSU1', heading: 90 }], vertical: ['CLIMB_VIA', { alt: 120 }] } },
    { fact: 'lateral', kind: 'heading', args: { heading: 90, alt: 80 } },
    [eff('lateral', 'cancelSid'), eff('vertical', 'maintain', { alt: 80 })]],
  ['4-3-2 c 1 (a)', '1', 'runway heading, SID, already ASSIGNED: the SID only',
    { f1: { lateral: ['VECTORED', { sid: 'TARSU1', heading: 'RH' }], vertical: ['ASSIGNED', { alt: 50 }] } },
    { fact: 'lateral', kind: 'runwayHeading' },
    [eff('lateral', 'cancelSid')]],
  ['4-3-2 c 1 (a)', '1', 'no SID: nothing to cancel, CLIMB_VIA stays',
    { f1: { lateral: ['VECTORED', { heading: 90 }], vertical: ['CLIMB_VIA', { alt: 120 }] } },
    { fact: 'lateral', kind: 'heading', args: { heading: 90 } }, []],
  ['4-3-2 c 1 (a): the altitude typed with the heading is assigned', '1', 'no SID, an altitude typed',
    { f1: { lateral: ['VECTORED', { heading: 90 }], vertical: ['ASSIGNED', { alt: 50 }] } },
    { fact: 'lateral', kind: 'heading', args: { heading: 90, alt: 80 } },
    [eff('vertical', 'maintain', { alt: 80 })]],
  ['4-3-2 c 1 (a)', '1', 'a direct is not a vector',
    { f1: { lateral: ['DIRECT', { sid: 'TARSU1', fix: 'KEMER' }], vertical: ['CLIMB_VIA', { alt: 120 }] } },
    { fact: 'lateral', kind: 'direct', args: { fix: 'KEMER' } }, []],
]));

test('row 2: an approach or a via clearance cancels an assigned speed unless restated (5-7-1)', (t) => effectsTable(t, [
  ['5-7-1: "cancel any previously assigned speeds" unless restated', '2', 'approach',
    { f1: { lateral: ['APPROACH_CLEARED', { approach: ILS05 }], speed: SPEED } },
    { fact: 'lateral', kind: 'approach', args: { type: 'ILS', runwayEnd: 'LTAG/05' } },
    [eff('speed', 'clear')]],
  ['5-7-1', '2', 'approach, speed restated',
    { f1: { lateral: ['APPROACH_CLEARED', { approach: ILS05 }], speed: SPEED } },
    { fact: 'lateral', kind: 'approach', args: { type: 'ILS', runwayEnd: 'LTAG/05', speedRestated: true } }, []],
  ['5-7-1', '2', 'climb via', { f1: { vertical: ['CLIMB_VIA'], speed: SPEED } },
    { fact: 'vertical', kind: 'climbVia' }, [eff('speed', 'clear')]],
  ['5-7-1', '2', 'descend via, restated', { f1: { vertical: ['DESCEND_VIA', { alt: 60 }], speed: SPEED } },
    { fact: 'vertical', kind: 'descendVia', args: { alt: 60, speedRestated: true } }, []],
  ['5-7-1 (guard: only when ASSIGNED, Q28)', '2', 'climb via, no speed', { f1: { vertical: ['CLIMB_VIA'] } },
    { fact: 'vertical', kind: 'climbVia' }, []],
  ...['PA', 'SA'].map(type => ['5-7-1 d; 5-9-4 c, 5-10-2 b 1: a radar approach is announced, not cleared', '2', `${type} keeps the speed`,
    { f1: { lateral: ['APPROACH_CLEARED', { approach: { ...ILS05, type } }], speed: SPEED } },
    { fact: 'lateral', kind: 'approach', args: { type, runwayEnd: 'LTAG/05' } }, []]),
  ['5-7-1', '2', 'a plain maintain keeps the speed (4-5-7 note)', { f1: { vertical: ['ASSIGNED', { alt: 60 }], speed: SPEED } },
    { fact: 'vertical', kind: 'maintain', args: { alt: 60 } }, []],
]));

test('row 3: IFR cancelled or ended at initial cancels the plan (3-10-12 d, AIM 5-1-15)', (t) => effectsTable(t, [
  ['AIM 5-1-15 (pilot cancels IFR)', '3', 'cancel, plan ACTIVE', { f1: { rules: ['VFR'], plan: ['ACTIVE'] } },
    { fact: 'rules', kind: 'vfr', args: { reason: 'cancel' } }, [eff('plan', 'cancel')]],
  ['3-10-12 d: "an aircraft ... is considered VFR upon reaching the initial point"', '3', 'initial, AWAITING_CANCEL',
    { f1: { rules: ['VFR'], plan: ['AWAITING_CANCEL', { arrivalAt: 10 }] } },
    { fact: 'rules', kind: 'vfr', args: { reason: 'initial' } }, [eff('plan', 'cancel')]],
  ['3-10-12 d (guard, Q28)', '3', 'plan FILED', { f1: { rules: ['VFR'], plan: ['FILED', { planRef: 'p1' }] } },
    { fact: 'rules', kind: 'vfr', args: { reason: 'initial' } }, []],
  ['AIM 5-1-15; ADR 0191 §7 (cancelled before the clearance)', '3', 'cancel, plan FILED', { f1: { rules: ['VFR'], plan: ['FILED', { planRef: 'p1' }] } },
    { fact: 'rules', kind: 'vfr', args: { reason: 'cancel' } }, [eff('plan', 'cancel')]],
  ['7-5-6 (SVFR ends: no IFR plan)', '3', 'left the surface area', { f1: { rules: ['VFR'], plan: ['ACTIVE'] } },
    { fact: 'rules', kind: 'vfr', args: { reason: 'leftSurfaceArea' } }, []],
]));

test('row 4: landing or advisory frequency terminates radar and VFR service (5-1-9 b)', (t) => effectsTable(t, [
  ['5-1-9 b 2: "has landed or has been instructed to change to advisory frequency"', '4', 'landed full stop',
    { f1: { rules: ['VFR'], surface: LANDED('FULL_STOP'), radarId: ['IDENTIFIED', { identifiedBy: 'AP' }], vfrService: ['FLIGHT_FOLLOWING'] } },
    { fact: 'surface', kind: 'landed', source: 'world' },
    [eff('radarId', 'terminate'), eff('vfrService', 'terminate')]],
  ['5-1-9 b 2', '4', 'advisory frequency',
    { f1: { rules: ['VFR'], frequency: ['SENT', { outside: 'ADVISORY', mode: 'CONTACT' }], radarId: ['CONTACT_LOST', { identifiedBy: 'AP' }] } },
    { fact: 'frequency', kind: 'send', args: { outside: 'ADVISORY', mode: 'CONTACT' }, hat: 'AP' },
    [eff('radarId', 'terminate')]],
  ['5-1-9 b (guard: no service to end, Q28)', '4', 'landed, never identified', { f1: { rules: ['VFR'], surface: LANDED('FULL_STOP') } },
    { fact: 'surface', kind: 'landed', source: 'world' }, []],
  ['5-1-9 b', '4', 'another outside frequency is no termination',
    { f1: { rules: ['VFR'], frequency: ['SENT', { outside: 'LSO', mode: 'CONTACT' }], radarId: ['IDENTIFIED', { identifiedBy: 'AP' }] } },
    { fact: 'frequency', kind: 'send', args: { outside: 'LSO', mode: 'CONTACT' }, hat: 'AP' }, []],
]));

test('row 25: an IFR cancel terminates radar service except in Class B or C (5-1-9 b 1, Q28)', (t) => effectsTable(t, [
  ['5-1-9 b 1: "An aircraft cancels its IFR flight plan, except within Class B airspace, Class C airspace"', '25', 'cancel',
    { f1: { rules: ['VFR'], radarId: ['IDENTIFIED', { identifiedBy: 'AP' }] } },
    { fact: 'rules', kind: 'vfr', args: { reason: 'cancel' } }, [eff('radarId', 'terminate')]],
  ['5-1-9 b 1', '25', 'in Class C airspace', { f1: { rules: ['VFR'], radarId: ['IDENTIFIED', { identifiedBy: 'AP' }] } },
    { fact: 'rules', kind: 'vfr', args: { reason: 'cancel' } }, [], { classAt: () => 'C' }],
  ['5-1-9 b 1', '25', 'in Class B airspace', { f1: { rules: ['VFR'], radarId: ['IDENTIFIED', { identifiedBy: 'AP' }] } },
    { fact: 'rules', kind: 'vfr', args: { reason: 'cancel' } }, [], { classAt: () => 'B' }],
  ['5-1-9 b 1 (only the cancel)', '25', 'initial', { f1: { rules: ['VFR'], radarId: ['IDENTIFIED', { identifiedBy: 'AP' }] } },
    { fact: 'rules', kind: 'vfr', args: { reason: 'initial' } }, []],
]));

test('row 5: after a touch-and-go, stop-and-go or option the arrival departs again (3-8-2)', (t) => effectsTable(t, [
  ['3-8-2: "the arrival becomes a departure"', '5', 'touch-and-go', { f1: { surface: LANDED('TOUCH_AND_GO'), pattern: ['IN_PATTERN', { leg: 'FINAL' }] } },
    { fact: 'surface', kind: 'landed', source: 'world' }, [eff('pattern', 'depart')]],
  ['3-8-2', '5', 'stop-and-go', { f1: { surface: LANDED('STOP_AND_GO') } },
    { fact: 'surface', kind: 'landed', source: 'world' }, [eff('pattern', 'depart')]],
  ['3-8-2', '5', 'option', { f1: { surface: LANDED('OPTION'), pattern: ['CLOSED_TRAFFIC'] } },
    { fact: 'surface', kind: 'landed' }, [eff('pattern', 'depart')]],
  ['3-8-2 (guard, Q28)', '5', 'already departing', { f1: { surface: LANDED('TOUCH_AND_GO'), pattern: ['DEPARTING'] } },
    { fact: 'surface', kind: 'landed' }, []],
]));

test('row 6: a full-stop landing at a towered field closes the plan (DES §5.2 plan)', (t) => effectsTable(t, [
  ['DES §5.2 plan: "CLOSED on landing at a towered field"', '6', 'towered', { f1: { surface: LANDED('FULL_STOP'), plan: ['ACTIVE'] } },
    { fact: 'surface', kind: 'landed', source: 'world' }, [eff('plan', 'close')]],
  ['DES §5.2 plan', '6', 'no operating tower', { f1: { surface: LANDED('FULL_STOP'), plan: ['ACTIVE'] } },
    { fact: 'surface', kind: 'landed', source: 'world' }, [], { towered: () => false }],
  ['DES §5.2 plan (guard, Q28)', '6', 'already awaiting the cancel', { f1: { surface: LANDED('FULL_STOP'), plan: ['AWAITING_CANCEL', { arrivalAt: 1 }] } },
    { fact: 'surface', kind: 'landed', source: 'world' }, []],
  ['DES §5.2 plan', '6', 'a touch-and-go does not close it', { f1: { surface: LANDED('TOUCH_AND_GO'), plan: ['ACTIVE'], pattern: ['DEPARTING'] } },
    { fact: 'surface', kind: 'landed', source: 'world' }, []],
]));

test('row 7: communications release to a field without a tower awaits the cancel (4-8-8, 4-2-10)', (t) => effectsTable(t, [
  ['4-8-8: "change to advisory frequency approved"; 4-2-10', '7', 'the approach\'s field',
    { f1: { plan: ['ACTIVE'], lateral: ['APPROACH_CLEARED', { approach: ILS05 }], frequency: ['SENT', { outside: 'ADVISORY', mode: 'CONTACT' }] } },
    { fact: 'frequency', kind: 'send', args: { outside: 'ADVISORY', mode: 'CONTACT' }, hat: 'AP' },
    [eff('plan', 'awaitCancel', { arrivalAt: 5000 })], { towered: () => false }],
  ['4-8-8 (Q13: else the clearance\'s destination)', '7', 'the destination',
    { f1: { plan: ['ACTIVE'], clearance: ['CLEARED', { destination: 'LTXX' }], frequency: ['SENT', { outside: 'ADVISORY', mode: 'CONTACT' }] } },
    { fact: 'frequency', kind: 'send', args: { outside: 'ADVISORY', mode: 'CONTACT' }, hat: 'AP' },
    [eff('plan', 'awaitCancel', { arrivalAt: 5000 })], { towered: (f) => (f === 'LTXX' ? false : null) }],
  ['4-8-8 (Q13: no field, no effect)', '7', 'no field known',
    { f1: { plan: ['ACTIVE'], frequency: ['SENT', { outside: 'ADVISORY', mode: 'CONTACT' }] } },
    { fact: 'frequency', kind: 'send', args: { outside: 'ADVISORY', mode: 'CONTACT' }, hat: 'AP' }, []],
  ['4-8-8 (ADR 0172 §6: unknown is not untowered)', '7', 'tower unknown',
    { f1: { plan: ['ACTIVE'], clearance: ['CLEARED', { destination: 'LTXX' }], frequency: ['SENT', { outside: 'ADVISORY', mode: 'CONTACT' }] } },
    { fact: 'frequency', kind: 'send', args: { outside: 'ADVISORY', mode: 'CONTACT' }, hat: 'AP' }, [], { towered: () => null }],
  ['4-8-8', '7', 'a towered field', { f1: { plan: ['ACTIVE'], lateral: ['APPROACH_CLEARED', { approach: ILS05 }],
    frequency: ['SENT', { outside: 'ADVISORY', mode: 'CONTACT' }] } },
    { fact: 'frequency', kind: 'send', args: { outside: 'ADVISORY', mode: 'CONTACT' }, hat: 'AP' }, []],
  ['4-8-8 (IFR only)', '7', 'a VFR flight', { f1: { rules: ['VFR'], plan: ['ACTIVE'], lateral: ['APPROACH_CLEARED', { approach: ILS05 }],
    frequency: ['SENT', { outside: 'ADVISORY', mode: 'CONTACT' }] } },
    { fact: 'frequency', kind: 'send', args: { outside: 'ADVISORY', mode: 'CONTACT' }, hat: 'AP' }, [], { towered: () => false }],
]));

test('row 8: radar contact and communications lost together is an emergency at once (10-3-1 b)', (t) => effectsTable(t, [
  ['10-3-1 b: radar and communications lost', '8', 'radar lost while comms lost',
    { f1: { radarId: ['CONTACT_LOST', { identifiedBy: 'AP' }], frequency: ['LOST', { position: 'AP', mode: 'CONTACT' }] } },
    { fact: 'radarId', kind: 'lost', source: 'world' }, [eff('emergency', 'lostContact')]],
  ['10-3-1 b; 5-2-4 (7600 is frequency lost, M11)', '8', 'comms lost (7600) while radar lost',
    { f1: { radarId: ['CONTACT_LOST', { identifiedBy: 'AP' }], frequency: ['LOST', { position: 'AP', mode: 'CONTACT' }] } },
    { fact: 'frequency', kind: 'lost', args: { cause: '7600' }, source: 'world' }, [eff('emergency', 'lostContact')]],
  ['10-3-1 b (guard, Q28)', '8', 'already DISTRESS',
    { f1: { radarId: ['CONTACT_LOST', { identifiedBy: 'AP' }], frequency: ['LOST'], emergency: ['DISTRESS', { cause: '7700', declaredBy: 'transponder' }] } },
    { fact: 'radarId', kind: 'lost', source: 'world' }, []],
  ['10-3-1 b', '8', 'radar lost, comms fine',
    { f1: { radarId: ['CONTACT_LOST', { identifiedBy: 'AP' }], frequency: ['ON_FREQUENCY', { position: 'AP', mode: 'CONTACT' }] } },
    { fact: 'radarId', kind: 'lost', source: 'world' }, []],
]));

test('rows 10, 11: a clearance makes the flight IFR and activates its plan (4-2-8, DES §5.2 plan)', (t) => effectsTable(t, [
  ['4-2-8: VFR to IFR on an IFR clearance', '10', 'VFR, plan already ACTIVE',
    { f1: { rules: ['VFR'], plan: ['ACTIVE'], clearance: ['CLEARED'] } },
    { fact: 'clearance', kind: 'clear', args: { asFiled: true }, hat: 'CD' }, [eff('rules', 'ifr')]],
  ['4-2-8', '10', 'SVFR', { f1: { rules: ['SVFR'], plan: ['ACTIVE'], clearance: ['CLEARED'] } },
    { fact: 'clearance', kind: 'clear', args: { asFiled: true }, hat: 'CD' }, [eff('rules', 'ifr')]],
  ['DES §5.2 plan: "ACTIVE on the first IFR clearance"', '11', 'IFR, plan FILED',
    { f1: { plan: ['FILED', { planRef: 'p1' }], clearance: ['CLEARED'] } },
    { fact: 'clearance', kind: 'clear', args: { asFiled: true }, hat: 'CD' }, [eff('plan', 'activate')]],
  ['DES §5.2 plan', '11', 'IFR, plan NONE', { f1: { clearance: ['RELEASED', { release: 'REL' }] } },
    { fact: 'clearance', kind: 'clear', args: { asFiled: true, release: 'REL' }, hat: 'CD' }, [eff('plan', 'activate')]],
  ['DES §5.2 plan (guard, Q28)', '11', 'IFR, plan ACTIVE', { f1: { plan: ['ACTIVE'], clearance: ['CLEARED'] } },
    { fact: 'clearance', kind: 'clear', args: { asFiled: true }, hat: 'CD' }, []],
  ['4-2-8', '11', 'a limit is not a clearance', { f1: { rules: ['VFR'], clearance: ['CLEARED', { limit: 'TARSU' }] } },
    { fact: 'clearance', kind: 'limit', args: { limit: 'TARSU' }, hat: 'CD' }, []],
  ['H193; ADR 0191 §7 (VFR to IFR adopts the callsign\'s filed plan)', '11', 'plan NONE, a plan to adopt',
    { f1: { clearance: ['CLEARED'] } }, { fact: 'clearance', kind: 'clear', args: { asFiled: true }, hat: 'AP' },
    [eff('plan', 'activate', { planRef: 'dd1801/17' })], { adoptablePlan: (id, hat) => (id === 'f1' && hat === 'AP' ? 'dd1801/17' : null) }],
]));

test('row 36: IFR typed adopts the filed plan, FILED until the clearance (H193; ADR 0191 §7)', (t) => effectsTable(t, [
  ['H193; ADR 0191 §7', '36', 'IFR typed, plan NONE, a plan to adopt', { f1: { rules: ['IFR'] } },
    { fact: 'rules', kind: 'ifr', hat: 'AP' }, [eff('plan', 'file', { planRef: 'dd1801/17' })], { adoptablePlan: () => 'dd1801/17' }],
  ['H193', '36', 'no plan to adopt', { f1: { rules: ['IFR'] } }, { fact: 'rules', kind: 'ifr', hat: 'AP' }, []],
  ['H193 (guard, Q28)', '36', 'plan already FILED', { f1: { rules: ['IFR'], plan: ['FILED', { planRef: 'p1' }] } },
    { fact: 'rules', kind: 'ifr', hat: 'AP' }, [], { adoptablePlan: () => 'dd1801/17' }],
  ['4-2-8 (the clearance\'s own IFR: row 11 adopts)', '36', 'IFR by the clearance', { f1: { rules: ['IFR'] } },
    { fact: 'rules', kind: 'ifr', source: 'effect' }, [], { adoptablePlan: () => 'dd1801/17' }],
]));

test('rows 10 and 11 together: one clearance, VFR flight with a filed plan', () => {
  const r10 = ROWS.find(r => r.id === '10');
  const r11 = ROWS.find(r => r.id === '11');
  assert.ok(ROWS.indexOf(r10) < ROWS.indexOf(r11), 'rules before plan');
});

test('row 12: a departure in the runway queue gets its release by the switch (4-3-4 a, b; H202; local)', (t) => effectsTable(t, [
  ['4-3-4 a; H202 (switch AUTO: CLEARED implies RELEASED, the standing release: S2 Q2)', '12', 'hold short, AUTO',
    { f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }], clearance: ['CLEARED'] } },
    { fact: 'surface', kind: 'holdShort', args: { runwayEnd: 'LTAG/05' }, hat: 'GC' },
    [eff('clearance', 'released', { standing: true, runwayEnd: 'LTAG/05' })]],
  ['4-3-4 b; H202; local (DES §5.8: the request opens in the queue)', '12', 'line up, REQUIRED',
    { switches: { 'LTAG/05': 'REQUIRED', 'LTAG/23': 'REQUIRED' }, f1: { surface: ['LUAW', { runwayEnd: 'LTAG/05' }], clearance: ['CLEARED'] } },
    { fact: 'surface', kind: 'luaw', args: { runwayEnd: 'LTAG/05' }, hat: 'LC' },
    [eff('clearance', 'holdForRelease', { runwayEnd: 'LTAG/05' }),
      { open: { subjectId: 'f1', fact: 'clearance', transition: { kind: 'released', args: {} }, from: 'system', to: 'AP' } }]],
  ['4-3-4 b; Q12 e (nobody to ask: no request)', '12', 'REQUIRED, no release owner',
    { switches: { 'LTAG/05': 'REQUIRED', 'LTAG/23': 'REQUIRED' }, f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/23' }], clearance: ['CLEARED'] } },
    { fact: 'surface', kind: 'holdShort', args: { runwayEnd: 'LTAG/23' }, source: 'world' },
    [eff('clearance', 'holdForRelease', { runwayEnd: 'LTAG/23' })], { releaseOwner: () => null }],
  ['4-3-4 (guard, Q28)', '12', 'already released', { f1: { surface: ['LUAW', { runwayEnd: 'LTAG/05' }], clearance: ['RELEASED', { release: 'REL' }] } },
    { fact: 'surface', kind: 'luaw', args: { runwayEnd: 'LTAG/05' }, hat: 'LC' }, []],
  ['4-3-4 (guard, Q28)', '12', 'already holding for release',
    { switches: { 'LTAG/05': 'REQUIRED', 'LTAG/23': 'REQUIRED' }, f1: { surface: ['LUAW', { runwayEnd: 'LTAG/05' }], clearance: ['HOLD_FOR_RELEASE', { runwayEnd: 'LTAG/05' }] } },
    { fact: 'surface', kind: 'luaw', args: { runwayEnd: 'LTAG/05' }, hat: 'LC' }, []],
  ['4-3-4 a (no tower: the release is in the clearance)', '12', 'untowered',
    { f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }], clearance: ['CLEARED'] } },
    { fact: 'surface', kind: 'holdShort', args: { runwayEnd: 'LTAG/05' }, hat: 'GC' }, [], { towered: () => false }],
  ['H202; ADR 0172 §6 (no switch known: no default)', '12', 'no switch',
    { switches: { 'LTAG/05': null }, f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }], clearance: ['CLEARED'] } },
    { fact: 'surface', kind: 'holdShort', args: { runwayEnd: 'LTAG/05' }, hat: 'GC' }, []],
  ['3-9-4 ("delivers or amends an ATC clearance to an aircraft ... holding short"); 4-3-4 b; H202', '12', 'cleared while holding short, REQUIRED',
    { switches: { 'LTAG/05': 'REQUIRED', 'LTAG/23': 'REQUIRED' }, f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }], clearance: ['CLEARED', { asFiled: true }], plan: ['ACTIVE'] } },
    { fact: 'clearance', kind: 'clear', args: { asFiled: true }, hat: 'LC', from: ['NONE'] },
    [eff('clearance', 'holdForRelease', { runwayEnd: 'LTAG/05' }),
      { open: { subjectId: 'f1', fact: 'clearance', transition: { kind: 'released', args: {} }, from: 'system', to: 'AP' } }]],
  ['3-9-4 ("... or is holding in position"); 4-3-4 a; H202', '12', 'cleared in LUAW, AUTO',
    { f1: { surface: ['LUAW', { runwayEnd: 'LTAG/05' }], clearance: ['CLEARED', { asFiled: true }], plan: ['ACTIVE'] } },
    { fact: 'clearance', kind: 'clear', args: { asFiled: true }, hat: 'LC', from: ['NONE'] },
    [eff('clearance', 'released', { standing: true, runwayEnd: 'LTAG/05' })]],
  ['4-3-4 (a clearance at the gate: the queue opens it later)', '12', 'cleared while parked',
    { f1: { clearance: ['CLEARED', { asFiled: true }], plan: ['ACTIVE'] } },
    { fact: 'clearance', kind: 'clear', args: { asFiled: true }, hat: 'CD', from: ['NONE'] }, []],
  // R1 I1: a standing release is one end's switch; in the queue at another end the flight waits on that end's
  ['4-3-4 b; H202; R1 I1 (the standing release was 05\'s)', '12', 'hold short of REQUIRED 23 on 05\'s standing release',
    { switches: { 'LTAG/23': 'REQUIRED' }, f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/23' }], clearance: ['RELEASED', { release: 'REL', standing: true, runwayEnd: 'LTAG/05' }] } },
    { fact: 'surface', kind: 'holdShort', args: { runwayEnd: 'LTAG/23' }, hat: 'GC' },
    [eff('clearance', 'holdForRelease', { runwayEnd: 'LTAG/23' }),
      { open: { subjectId: 'f1', fact: 'clearance', transition: { kind: 'released', args: {} }, from: 'system', to: 'AP' } }]],
  ['4-3-4 a; H202; R1 I1', '12', 'line up on AUTO 23 on 05\'s standing release: 23\'s standing release',
    { f1: { surface: ['LUAW', { runwayEnd: 'LTAG/23' }], clearance: ['RELEASED', { release: 'REL', standing: true, runwayEnd: 'LTAG/05' }] } },
    { fact: 'surface', kind: 'luaw', args: { runwayEnd: 'LTAG/23' }, hat: 'LC' },
    [eff('clearance', 'released', { standing: true, runwayEnd: 'LTAG/23' })]],
  ['4-3-4 b; H202; R1 I1 (back in the queue by a cancelled takeoff)', '12', 'cancelled takeoff at REQUIRED 23',
    { switches: { 'LTAG/23': 'REQUIRED' }, f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/23' }], clearance: ['RELEASED', { release: 'REL', standing: true, runwayEnd: 'LTAG/05' }] } },
    { fact: 'surface', kind: 'cancelTakeoff', hat: 'LC', from: ['CLEARED_FOR_TAKEOFF', { runwayEnd: 'LTAG/23', before: 'HOLDING_SHORT' }] },
    [eff('clearance', 'holdForRelease', { runwayEnd: 'LTAG/23' }),
      { open: { subjectId: 'f1', fact: 'clearance', transition: { kind: 'released', args: {} }, from: 'system', to: 'AP' } }]],
  ['4-3-4 a (guard, Q28: the standing release is this end\'s)', '12', 'hold short again of 05',
    { f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }], clearance: ['RELEASED', { release: 'REL', standing: true, runwayEnd: 'LTAG/05' }] } },
    { fact: 'surface', kind: 'holdShort', args: { runwayEnd: 'LTAG/05' }, hat: 'GC' }, []],
  ['4-3-4 a (an owner\'s release is not the switch\'s)', '12', 'owner-released, hold short of REQUIRED 23',
    { switches: { 'LTAG/05': 'REQUIRED', 'LTAG/23': 'REQUIRED' }, f1: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/23' }], clearance: ['RELEASED', { release: 'REL' }] } },
    { fact: 'surface', kind: 'holdShort', args: { runwayEnd: 'LTAG/23' }, hat: 'GC' }, []],
  ['4-3-4', '12', 'taxi is not the queue', { f1: { surface: ['TAXIING', { taxiRoute: ['A'] }], clearance: ['CLEARED'] } },
    { fact: 'surface', kind: 'taxi', args: { route: ['A'], holdShort: [] }, hat: 'GC' }, []],
]));

test('rows 23, 24: a go-around or missed approach leaves the landing clearance (P/CG GO AROUND, 3-8-1; Q15)', (t) => effectsTable(t, [
  ['P/CG GO AROUND; 3-8-1', '23', 'go-around while cleared to land',
    { f1: { surface: ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }], pattern: ['GO_AROUND'] } },
    { fact: 'pattern', kind: 'goAround', hat: 'LC' }, [eff('surface', 'airborne')]],
  ['P/CG GO AROUND (guard, Q28)', '23', 'go-around, not cleared to land', { f1: { surface: ['AIRBORNE'], pattern: ['GO_AROUND'] } },
    { fact: 'pattern', kind: 'goAround', hat: 'LC' }, []],
  ['AIM 5-4-21; P/CG MISSED APPROACH', '24', 'missed approach while cleared to land',
    { f1: { surface: ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }],
      lateral: ['MISSED_APPROACH', { approach: ILS05 }] } },
    { fact: 'lateral', kind: 'missed', source: 'world' }, [eff('surface', 'airborne')]],
  ['AIM 5-4-21 (guard, Q28)', '24', 'missed, not cleared to land',
    { f1: { surface: ['AIRBORNE'], lateral: ['MISSED_APPROACH', { approach: ILS05 }] } },
    { fact: 'lateral', kind: 'missed', hat: 'AP' }, []],
]));

test('row 27: a go-around on an instrument approach is the missed approach (P/CG GO AROUND; ruling M19)', (t) => effectsTable(t, [
  ['P/CG GO AROUND: "A pilot on an IFR flight plan making an instrument approach should execute the published missed approach procedure"',
    '27', 'go-around on an ILS', { f1: { surface: ['AIRBORNE'], pattern: ['GO_AROUND'], lateral: ['APPROACH_CLEARED', { approach: ILS05 }] } },
    { fact: 'pattern', kind: 'goAround', hat: 'LC' }, [eff('lateral', 'missed')]],
  ['P/CG GO AROUND (a world go-around too)', '27', 'world go-around on a TACAN approach',
    { f1: { surface: ['AIRBORNE'], pattern: ['GO_AROUND'], lateral: ['APPROACH_CLEARED', { approach: { ...ILS05, type: 'TAC' } }] } },
    { fact: 'pattern', kind: 'goAround', source: 'world' }, [eff('lateral', 'missed')]],
  ['P/CG GO AROUND: "an aircraft conducting visual approach should overfly the runway while climbing to traffic pattern altitude"',
    '27', 'visual approach', { f1: { surface: ['AIRBORNE'], pattern: ['GO_AROUND'], lateral: ['APPROACH_CLEARED', { approach: { ...ILS05, type: 'VA' } }] } },
    { fact: 'pattern', kind: 'goAround', hat: 'LC' }, []],
  ['P/CG CONTACT APPROACH (it deviates from the instrument procedure by visual reference: no published missed approach to fly)',
    '27', 'contact approach', { f1: { surface: ['AIRBORNE'], pattern: ['GO_AROUND'], lateral: ['APPROACH_CLEARED', { approach: { ...ILS05, type: 'CT' } }] } },
    { fact: 'pattern', kind: 'goAround', hat: 'LC' }, []],
  ['P/CG GO AROUND (guard, Q28: missed only from APPROACH_CLEARED)', '27', 'no approach cleared',
    { f1: { surface: ['AIRBORNE'], pattern: ['GO_AROUND'] } }, { fact: 'pattern', kind: 'goAround', hat: 'LC' }, []],
]));

const WITH_CO = { lateral: ['APPROACH_CLEARED', { approach: ILS05, instruction: { kind: 'climbOut', text: 'RH 030' } }] };
const LOW = ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'LOW_APPROACH' }];
test('row 37: past the threshold the climb-out instructions are flown (4-8-12)', (t) => effectsTable(t, [
  ['4-8-12', '37', 'airborne after a low approach', { f1: { surface: ['AIRBORNE'], ...WITH_CO } },
    { fact: 'surface', kind: 'airborne', hat: 'LC', from: LOW }, [eff('lateral', 'flyClimbOut')]],
  ['4-8-12 (a touch-and-go the radar saw)', '37', 'airborne again', { f1: { surface: ['AIRBORNE'], ...WITH_CO } },
    { fact: 'surface', kind: 'airborne', source: 'world', from: ['LANDED', { runwayEnd: 'LTAG/05', landingType: 'TOUCH_AND_GO' }] }, [eff('lateral', 'flyClimbOut')]],
  ['4-8-12; 4-8-9 a (a go-around is before the threshold)', '37', 'off the landing clearance by a go-around',
    { f1: { surface: ['AIRBORNE'], pattern: ['GO_AROUND'], ...WITH_CO } }, { fact: 'surface', kind: 'airborne', source: 'effect', from: LOW }, []],
  ['4-8-12 (guard, Q28)', '37', 'no climb-out instructions', { f1: { surface: ['AIRBORNE'], lateral: ['APPROACH_CLEARED', { approach: ILS05 }] } },
    { fact: 'surface', kind: 'airborne', hat: 'LC', from: LOW }, []],
]));

test('row 21: a flight handed off ends its point-outs, proposed or approved (M2; local, DES §11b; 5-4-7 a)', (t) => {
  const po = (id, state, flightId = 'f1', reason = null) => relation(id, 'pointOut', state,
    [flightParty(flightId), { role: 'transferring', positionId: 'AP' }, { role: 'receiver', positionId: 'PAR' }],
    { restrictions: null, reason });
  effectsTable(t, [
    ['local (DES §11b: the point-out ends when the flight is handed off); 5-4-7 a (a proposed one too: its proposer holds nothing)', '21', 'control moved',
      { f1: { control: ['HELD', { holder: 'LC' }] },
        relations: [po('x1', 'APPROVED'), po('x2', 'PROPOSED'), po('x3', 'APPROVED', 'f2'), po('x4', 'ENDED', 'f1', 'leftArea')] },
      { fact: 'control', kind: 'move', source: 'world', from: ['TRANSFER_AGREED', { holder: 'AP' }] },
      [effRel('pointOut', 'x1', 'end', { reason: 'handedOff' }), effRel('pointOut', 'x2', 'end', { reason: 'handedOff' })]],
    ['local (DES §11b)', '21', 'an agree is not the hand-off', { f1: { control: ['TRANSFER_AGREED', { holder: 'AP',
      receiving: { position: 'LC' }, trigger: 'CHECK_IN' }] }, relations: [po('x1', 'APPROVED')] },
    { fact: 'control', kind: 'agree', source: 'grant', args: { receiving: { position: 'LC' }, route: null, trigger: 'CHECK_IN' } }, []],
  ]);
});

test('every row has an id, a cite and a derive; ids are unique and row 9 is gone (M11)', () => {
  const ids = ROWS.map(r => r.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(!ids.includes('9'));
  for (const r of ROWS) {
    assert.equal(typeof r.cite, 'string');
    assert.ok(r.cite.trim(), r.id);
    assert.equal(typeof r.derive, 'function', r.id);
  }
  for (const n of ['1', '2', '3', '4', '5', '6', '7', '8', '10', '11', '12', '13', '14', '15', '16', '17', '19', '20',
    '21', '23', '24', '25', '26', '27', '33', '34', '35', '36', '37', '38']) assert.ok(ids.includes(n), `row ${n}`);
});
