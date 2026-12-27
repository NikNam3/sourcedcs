// The section of a flight at a Position (STATE-MODEL-PLAN-S2 Task 5; docs/wip/DES-STATE-MODEL.md §6.1, H198;
// questions.md Q25, Q26, Q28). Sections are the Incirlik fixture file's (CD outbound; GC outbound, inbound; LC
// outbound grouped by runway end, inbound; AP inbound, outbound, transit; PAR inbound). Rows: [name (cite), world setup,
// Position, the Section or null]. The departure field is world-reads.js's over the row's world (Q26; R2 M6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx } from './helpers/flight-engine-world.mjs';
import { deepFreeze } from './helpers/flight-kit.mjs';
import { INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { sectionOf } = require('../src/flight/sections.js');
const { base } = require('../src/flight/facts/surface-values.js');

const FILE = JSON.parse(readFileSync(new URL('./fixtures/facility-s2/efsp-facility-incirlik.json', import.meta.url), 'utf8'));
const SECTIONS = FILE.sections;
const S = (over = {}) => base(over);
const R_LC_AP = { from: 'LC', to: 'AP', flow: 'outbound', controlAt: 'AIRBORNE', frequency: 'contact', release: true };
const R_AP_LC = { from: 'AP', to: 'LC', flow: 'inbound', controlAt: 'CHECK_IN', frequency: 'contact' };
const R_GC_LC = { from: 'GC', to: 'LC', flow: 'outbound' };
const sec = (section, sortKey, group = null, dimmed = false) => ({ section, group, sortKey, dimmed });
const cleared = (values) => ['CLEARED', { route: ['KEMER'], ...values }];
const SORTIE = ['CLEARED', { route: ['KEMER'], limit: 'LTAG', destination: 'LTAG' }];
const offerTo = (to, route) => ({ id: 'r1', subjectId: 'f1', fact: 'control', state: 'OPEN', from: route.from, to, restrictions: null,
  basedOnVersion: 0, transition: { kind: 'agree', args: { receiving: { position: to }, route, trigger: route.controlAt } } });
const CTR_ROLES = { roles: { ...INCIRLIK_ROLES, CTR: 'CTR' }, facilityOf: (p) => (p === 'CTR' ? 'CENTER' : (p in INCIRLIK_ROLES ? 'INCIRLIK' : null)) };

const ROWS = [
  // outbound
  ['3-7-2: a departure holding short at GC', { f1: { surface: ['HOLDING_SHORT', S({ runwayEnd: 'LTAG/23', holdShort: ['LTAG/23'] })],
    control: ['HELD', { holder: 'GC' }] } }, 'GC', sec('outbound', '02:000000001')],
  ['3-9-4: LC outbound, grouped by its runway end', { f1: { surface: ['LUAW', S({ runwayEnd: 'LTAG/23' })], control: ['HELD', { holder: 'LC' }] } },
    'LC', sec('outbound', '03:000000001', 'LTAG/23')],
  ['Ruling (lane B): a flight made by hand at CD, no field read, is outbound where it stands', { f1: { control: ['HELD', { holder: 'CD' }] } },
    'CD', sec('outbound', '00:000000001')],
  ['Q26: a departure without a plan stays outbound after takeoff (departedFrom)', { f1: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })],
    control: ['HELD', { holder: 'LC' }] } }, 'LC', sec('outbound', '05:000000001')],
  ['Q26: handed to AP inside the Facility: still outbound at AP', { f1: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })],
    control: ['HELD', { holder: 'AP', movedVia: R_LC_AP }] } }, 'AP', sec('outbound', '05:000000001')],
  ['DES §6.1, Q25: the old holder while the transfer is agreed, dimmed', { f1: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })],
    control: ['TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'AP' }, route: R_LC_AP, trigger: 'AIRBORNE' }] } },
  'LC', sec('outbound', '05:000000001', null, true)],
  ['M5: LC groups a taxiing departure by the one end of its hold-short list', { f1: { surface: ['TAXIING', S({ taxiRoute: ['A'],
    holdShort: ['LTAG/23'] })], control: ['TRANSFER_AGREED', { holder: 'GC', receiving: { position: 'LC' }, route: R_GC_LC, trigger: 'CHECK_IN' }] } },
  'LC', sec('outbound', '01:000000001', 'LTAG/23')],
  ['M5: two hold-short ends name no one end: the null group', { f1: { surface: ['TAXIING', S({ taxiRoute: ['A'],
    holdShort: ['LTAG/05', 'LTAG/23'] })], control: ['HELD', { holder: 'LC' }] } }, 'LC', sec('outbound', '01:000000001')],
  // a sortie out of and back to LTAG (R1 I3; DES §6.1 "computed from its facts and the transfer routes (flow)")
  ['I3: a sortie back to LTAG held by LC after takeoff, no route yet: outbound (heldWithin)', { f1: { surface: ['AIRBORNE',
    S({ departedFrom: 'LTAG' })], clearance: SORTIE, control: ['HELD', { holder: 'LC' }] } }, 'LC', sec('outbound', '05:000000001')],
  ['I3: a sortie back to LTAG moved to AP on the outbound route: outbound', { f1: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })],
    clearance: SORTIE, control: ['HELD', { holder: 'AP', movedVia: R_LC_AP }] } }, 'AP', sec('outbound', '05:000000001')],
  ['I3: a sortie back to LTAG offered to LC on the inbound route: inbound at LC', { f1: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })],
    clearance: SORTIE, control: ['TRANSFER_AGREED', { holder: 'AP', receiving: { position: 'LC' }, route: R_AP_LC, trigger: 'CHECK_IN' }] } },
  'LC', sec('inbound', '01:000000001')],
  ['I3, Ruling (lane B): the holder reads the route it hands the sortie on: inbound at AP, dimmed', { f1: { surface: ['AIRBORNE',
    S({ departedFrom: 'LTAG' })], clearance: SORTIE, control: ['TRANSFER_AGREED', { holder: 'AP', receiving: { position: 'LC' }, route: R_AP_LC,
    trigger: 'CHECK_IN' }] } }, 'AP', sec('inbound', '01:000000001', null, true)],
  ['I3: the holder offering the sortie on the inbound route (open request): inbound at AP', { f1: { surface: ['AIRBORNE',
    S({ departedFrom: 'LTAG' })], clearance: SORTIE, control: ['HELD', { holder: 'AP', movedVia: R_LC_AP }] },
  requests: [offerTo('LC', R_AP_LC)] }, 'AP', sec('inbound', '01:000000001')],
  ['I3: the sortie moved to LC on the inbound route: inbound at LC', { f1: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })],
    clearance: SORTIE, control: ['HELD', { holder: 'LC', movedVia: R_AP_LC }] } }, 'LC', sec('inbound', '01:000000001')],
  // inbound
  ['4-8-1: an arrival offered to LC, cleared to LTAG', { f1: { surface: ['AIRBORNE', S()], clearance: cleared({ limit: 'LTAG', destination: 'LTAG' }),
    control: ['TRANSFER_AGREED', { holder: 'AP', receiving: { position: 'LC' }, route: R_AP_LC, trigger: 'CHECK_IN' }] } },
  'LC', sec('inbound', '01:000000001')],
  ['3-10-5: cleared to land at LC comes first', { f1: { surface: ['CLEARED_TO_LAND', S({ runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' })],
    control: ['HELD', { holder: 'LC' }] } }, 'LC', sec('inbound', '00:000000001')],
  ['3-10-5: landed at LTAG is inbound, not a departure off its runway end', { f1: { surface: ['LANDED', S({ runwayEnd: 'LTAG/05',
    landingType: 'FULL_STOP' })], control: ['HELD', { holder: 'LC' }] } }, 'LC', sec('inbound', '02:000000001')],
  ['AIM 4-3-18: taxiing in after landing at GC', { f1: { surface: ['TAXIING', S({ taxiRoute: ['C'], afterLanding: true })],
    clearance: cleared({ destination: 'LTAG' }), control: ['HELD', { holder: 'GC' }] } }, 'GC', sec('inbound', '03:000000001')],
  ['DES §6.1: a VFR arrival offered to LC, no field read: the route\'s flow', { f1: { surface: ['AIRBORNE', S()], control: ['HELD', { holder: 'AP' }] },
    requests: [offerTo('LC', R_AP_LC)] }, 'LC', sec('inbound', '01:000000001')],
  ['4-8-1: on an approach to LTAG/05 at PAR', { f1: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })], lateral: ['APPROACH_CLEARED',
    { approach: { type: 'PAR', runwayEnd: 'LTAG/05', straightIn: true } }], control: ['HELD', { holder: 'PAR' }] } }, 'PAR', sec('inbound', '01:000000001')],
  // transit
  ['an arrival cleared to its last fix, come from a Center over a route that says outbound (RCH681, 2026-12-27)', { f1: { surface: ['AIRBORNE', S()],
    clearance: cleared({ limit: 'KEMER', destination: 'LTAG' }), control: ['HELD', { holder: 'AP', movedVia: { from: 'CTR', to: 'AP', flow: 'outbound' } }] } }, 'AP', sec('inbound', '01:000000001')],
  ['DES §6.1: an overflight at AP', { f1: { surface: ['AIRBORNE', S()], clearance: cleared({ limit: 'KEMER', destination: 'LTAF' }),
    control: ['HELD', { holder: 'AP' }] } }, 'AP', sec('transit', '00:000000001')],
  // the pattern
  ['4-3-3 AIM: a VFR flight in the pattern of the one field the Position works', { f1: { surface: ['AIRBORNE', S()], rules: ['VFR'],
    pattern: ['IN_PATTERN', { leg: 'DOWNWIND' }], control: ['HELD', { holder: 'LC' }] } }, 'LC', sec('inbound', '01:000000001')],
  ['3-8-2: after the touch-and-go it stays in the pattern', { f1: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })], rules: ['VFR'],
    pattern: ['CLOSED_TRAFFIC'], control: ['HELD', { holder: 'LC' }] } }, 'LC', sec('inbound', '01:000000001')],
  ['a departure out of the pattern is outbound', { f1: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })], rules: ['VFR'],
    pattern: ['DEPARTING'], control: ['HELD', { holder: 'LC' }] } }, 'LC', sec('outbound', '05:000000001')],
  // whoever controls it, or is asked to, sees it whatever the file lists (STATE-MODEL-PLAN-S3 Task 4)
  ['PLAN-S3 T4: LC holds an overflight and lists no transit: its first section', { f1: { surface: ['AIRBORNE', S()],
    clearance: cleared({ limit: 'KEMER', destination: 'LTAF' }), control: ['HELD', { holder: 'LC' }] } }, 'LC', sec('outbound', '05:000000001')],
  ['PLAN-S3 T4: offered to CD, which lists no inbound', { f1: { surface: ['AIRBORNE', S()], clearance: cleared({ destination: 'LTAG' }),
    control: ['HELD', { holder: 'AP' }] }, requests: [offerTo('CD', R_AP_LC)] }, 'CD', sec('outbound', '05:000000001')],
  ['PLAN-S3 T4: agreed to CD', { f1: { surface: ['AIRBORNE', S()], clearance: cleared({ destination: 'LTAG' }),
    control: ['TRANSFER_AGREED', { holder: 'AP', receiving: { position: 'CD' }, route: R_AP_LC, trigger: 'CHECK_IN' }] } }, 'CD', sec('outbound', '05:000000001')],
  // not shown
  ['DES §6.1: CD lists no inbound', { f1: { surface: ['AIRBORNE', S()], clearance: cleared({ destination: 'LTAG' }), control: ['HELD', { holder: 'AP' }] } },
    'CD', null],
  ['DES §6.1: LC lists no transit', { f1: { surface: ['AIRBORNE', S()], clearance: cleared({ limit: 'KEMER', destination: 'LTAF' }),
    control: ['HELD', { holder: 'AP' }] } }, 'LC', null],
  ['DES §5.1 life: an ENDED flight', { f1: { control: ['HELD', { holder: 'CD' }] }, ended: ['f1'] }, 'CD', null],
];

test('sections at a Position (DES §6.1)', () => {
  for (const [name, setup, position, want] of ROWS) {
    const w = deepFreeze(engineWorld(setup));
    const ctx = engineCtx();
    assert.deepStrictEqual(sectionOf(w, 'f1', position, ctx, SECTIONS[position]), want, name);
  }
});

test('handed off out of the Facility: no longer outbound (DES §6.1); a place, an unknown id and no list answer null', () => {
  const w = deepFreeze(engineWorld({ f1: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })], control: ['HELD', { holder: 'CTR' }] } }));
  const ctx = engineCtx({ ...CTR_ROLES });
  assert.deepStrictEqual(sectionOf(w, 'f1', 'AP', ctx, SECTIONS.AP), sec('transit', '00:000000001'));
  assert.equal(sectionOf(w, 'f9', 'AP', ctx, SECTIONS.AP), null);
  assert.equal(sectionOf(w, 'R-7201', 'AP', ctx, SECTIONS.AP), null);
  assert.equal(sectionOf(w, 'f1', 'AP', ctx, []), null);
});

test('sortKey: phase rank, then the id number zero-padded (Q28): f2 before f10', () => {
  const w0 = engineWorld({ f2: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })], control: ['HELD', { holder: 'LC' }] } });
  const w = deepFreeze({ ...w0, flights: { ...w0.flights, f10: { ...w0.flights.f2, id: 'f10' } } });
  const ctx = engineCtx();
  const keys = ['f10', 'f2'].map(id => sectionOf(w, id, 'LC', ctx, SECTIONS.LC).sortKey);
  assert.deepStrictEqual(keys, ['05:000000010', '05:000000002']);
  assert.deepStrictEqual([...keys].sort(), ['05:000000002', '05:000000010']);
  // a state the outbound order does not name ranks after the named ones (Ruling (lane B))
  // (an arrival for LTAG lined up at another field: LUAW, rank 6 + its index 3 in the surface states; nobody holds it,
  // as AP holding it would make it AP's departure, ADR 0191 §3)
  const away = deepFreeze(engineWorld({ f1: { surface: ['LUAW', S({ runwayEnd: 'LTAN/05' })], clearance: cleared({ destination: 'LTAG' }) } }));
  assert.deepStrictEqual(sectionOf(away, 'f1', 'AP', engineCtx(), SECTIONS.AP), sec('inbound', '09:000000001'));
});

// A pickup (V26-PLAN-PICKUPS §4.2, ADR 0191 §3): step 2b, on the ground, not arriving, worked by the Position (it holds
// control, or is the plan target while control is NONE): outbound, at a Center and at AP alike.
test('a pickup on the ground is outbound where it is worked; airborne at the Center it is transit; a landed arrival is not outbound', () => {
  const CTR_LIST = ['inbound', 'outbound', 'transit'];
  const centerWorksNoField = { ...CTR_ROLES, fieldsOf: (id) => (id === 'CTR' ? [] : ['LTAG']) };
  const pickup = { filedPlan: () => ({ departure: 'LTXS', destination: 'LTAG', route: null }), ...centerWorksNoField };
  const at = (setup, pos, list, over = pickup) => sectionOf(deepFreeze(engineWorld(setup)), 'f1', pos, engineCtx(over), list);
  assert.deepStrictEqual(at({ f1: { control: ['HELD', { holder: 'CTR' }] } }, 'CTR', CTR_LIST), sec('outbound', '00:000000001'),
    'FILED, PARKED, HELD by the Center');
  assert.deepStrictEqual(at({ f1: { clearance: cleared({ destination: 'LTAG', release: 'HOLD_FOR_RELEASE' }), control: ['HELD', { holder: 'AP' }] } },
    'AP', SECTIONS.AP), sec('outbound', '00:000000001'), 'at AP, bound for its own field: still outbound on the ground');
  assert.deepStrictEqual(at({ f1: {} }, 'AP', SECTIONS.AP, { ...pickup, planTarget: () => 'AP' }), sec('outbound', '00:000000001'),
    'the plan target while control is NONE');
  assert.deepStrictEqual(at({ f1: { surface: ['AIRBORNE', S()], control: ['HELD', { holder: 'CTR' }] } }, 'CTR', CTR_LIST),
    sec('transit', '00:000000001'), 'B7: airborne the Center keeps it in transit');
  assert.deepStrictEqual(at({ f1: { surface: ['LANDED', S({ afterLanding: true })], control: ['HELD', { holder: 'CTR' }] } }, 'CTR', CTR_LIST,
    centerWorksNoField), sec('transit', '00:000000001'), 'a landed arrival at an untowered field is not outbound');
  assert.deepStrictEqual(at({ f1: { control: ['HELD', { holder: 'CTR' }] } }, 'NIC', CTR_LIST,
    { ...pickup, roles: { ...CTR_ROLES.roles, NIC: 'CTR' }, fieldsOf: () => [], planTarget: () => 'NIC' }),
    sec('transit', '00:000000001'), 'held by another Position, the plan target does not count');
});
