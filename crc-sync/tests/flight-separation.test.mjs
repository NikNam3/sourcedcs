// Separation, computed (STATE-MODEL-PLAN-S1 Task 11; docs/wip/DES-STATE-MODEL.md §5.2 separation; H209, H212, H213):
// the one place that says the regime and the responsible Position, from rules, control (and the route control moved
// by), and the relations in their active state with ACTIVE flight parties. One row per rule, each with its cite.
//   row: [cite, name, setup, want]
//   setup  { rules, control: { state, values }, relations: [Relation], ended: [flightId], othersHeldBy, roles }
//   want   { regime, responsible, outside }
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './helpers/flight-kit.mjs';
import { fixtureLookups, INCIRLIK_ROLES, INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { computeSeparation, REGIMES } = require('../src/flight/facts/separation.js');
const { newFlight } = require('../src/flight/record.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { ROLES } = require('../src/efsp/authority/roles.js');

const CONTROL_EMPTY = { holder: null, receiving: null, route: null, trigger: null, restrictions: null, released: false,
  altAtAgree: null, movedVia: null, outside: null };
const held = (holder, movedVia = null) => ({ state: 'HELD', values: { ...CONTROL_EMPTY, holder, movedVia } });
const route = (pick) => structuredClone(INCIRLIK_ROUTES.find(pick));
const AP_LC = route(r => r.from === 'AP' && r.to === 'LC' && !r.when);
const AP_LC_SFA = route(r => r.from === 'AP' && r.to === 'LC' && r.when === 'SFA');
const AP_PAR = route(r => r.from === 'AP' && r.to === 'PAR');
const LC_AP = route(r => r.from === 'LC' && r.to === 'AP' && r.flow === 'outbound');

const f = (role, flightId, order) => (order === undefined ? { role, flightId } : { role, flightId, order });
const marsa = (id, ids, state = 'RECORDED') => ({ id, kind: 'marsa', state, values: {}, version: 0,
  parties: ids.map((x, i) => f('participant', x, i + 1)) });
const vs = (id, flight, traffic, by, state = 'APPLIED', extra = []) => ({ id, kind: 'visualSep', state, values: { by },
  version: 0, parties: [f('flight', flight), f('traffic', traffic), ...extra] });

/** f1 (the subject), f2, f3 ACTIVE; f4 ENDED; the others held by `othersHeldBy`. */
function world({ rules = 'IFR', control = held('AP'), relations = [], ended = [], othersHeldBy = 'AP' }) {
  const w = emptyWorld();
  for (const id of ['f1', 'f2', 'f3', 'f4']) {
    const fl = newFlight({ id, callsign: `CS${id}`, rules: id === 'f1' ? rules : 'IFR', init: { surface: { airborne: true } } });
    w.flights[id] = { ...fl, facts: { ...fl.facts, control: { ...(id === 'f1' ? control : held(othersHeldBy)), version: 0 } } };
  }
  for (const id of ['f4', ...ended]) w.flights[id] = { ...w.flights[id], life: { state: 'ENDED', reason: 'LANDED' } };
  for (const r of relations) w.relations[r.id] = r;
  return w;
}

const want = (regime, responsible = null, outside = null) => ({ regime, responsible, outside });
const CTR_ROLES = { ...INCIRLIK_ROLES, CTR: ROLES.CTR };
/** Another Facility: its tower and approach are TWR and APP, so a rule that compared ids would miss them. */
const OTHER_ROLES = { TWR: ROLES.LC, APP: ROLES.AP };

const ROWS = [
  // 1. rules
  ['14 CFR 91.113 b (see and avoid); DES §5.2 separation', 'VFR: see and avoid, nobody responsible',
    { rules: 'VFR', control: held('LC') }, want('VFR')],
  ['14 CFR 91.113 b; DES §5.2 separation', 'VFR wins over a recorded MARSA',
    { rules: 'VFR', relations: [marsa('m1', ['f1', 'f2'])] }, want('VFR')],
  ['14 CFR 91.113 b; H213', 'VFR released outside: still see and avoid',
    { rules: 'VFR', control: { state: 'NONE', values: { ...CONTROL_EMPTY, outside: 'LSO' } } }, want('VFR')],
  ['7-5-3 a', 'SVFR: ATC by the control holder (nonradar or visual only)',
    { rules: 'SVFR', control: held('LC') }, want('ATC', 'LC')],
  ['7-5-3 a', 'SVFR wins over a recorded MARSA',
    { rules: 'SVFR', control: held('LC'), relations: [marsa('m1', ['f1', 'f2'])] }, want('ATC', 'LC')],
  // 2. MARSA
  ['2-1-11; 9-2-13', 'recorded MARSA: the control holder separates everyone else',
    { relations: [marsa('m1', ['f1', 'f2'])] }, want('MARSA', 'AP')],
  ['2-1-11; 9-2-13', 'recorded MARSA, f1 the second participant',
    { relations: [marsa('m1', ['f2', 'f1'])] }, want('MARSA', 'AP')],
  ['9-2-13', 'terminated MARSA no longer counts',
    { relations: [marsa('m1', ['f1', 'f2'], 'TERMINATED')] }, want('ATC', 'AP')],
  ['2-1-11', 'MARSA whose only other flight ENDED does not count',
    { relations: [marsa('m1', ['f1', 'f4'])] }, want('ATC', 'AP')],
  ['2-1-11', 'MARSA with one other flight ENDED and one ACTIVE counts',
    { relations: [marsa('m1', ['f1', 'f4', 'f3'])] }, want('MARSA', 'AP')],
  ['2-1-11', 'MARSA between two other flights says nothing about f1',
    { relations: [marsa('m1', ['f2', 'f3'])] }, want('ATC', 'AP')],
  ['2-1-11; 7-2-1', 'MARSA wins over visual separation',
    { control: held('LC'), relations: [marsa('m1', ['f1', 'f2']), vs('v1', 'f1', 'f3', 'tower')] }, want('MARSA', 'LC')],
  ['2-1-11; H213', 'MARSA released outside: nobody holds control',
    { control: { state: 'NONE', values: { ...CONTROL_EMPTY, outside: 'LSO' } }, relations: [marsa('m1', ['f1', 'f2'])] },
    want('MARSA')],
  // 3. visual separation
  ['7-2-1 a', 'tower-applied visual separation: the tower holding the flight',
    { control: held('LC'), relations: [vs('v1', 'f1', 'f2', 'tower')] }, want('VISUAL', 'LC')],
  ['7-2-1 b', 'pilot-applied visual separation: the pilot, no Position',
    { control: held('LC'), relations: [vs('v1', 'f1', 'f2', 'pilot')] }, want('VISUAL')],
  ['7-2-1', 'a Position party names the responsible Position',
    { control: held('LC'), relations: [vs('v1', 'f1', 'f2', 'tower', 'APPLIED', [{ role: 'applier', positionId: 'GC' }])] },
    want('VISUAL', 'GC')],
  ['7-2-1 a', 'f1 as the traffic of a tower-applied visual separation: the tower holding the other flight',
    { control: held('AP'), othersHeldBy: 'LC', relations: [vs('v1', 'f2', 'f1', 'tower')] }, want('VISUAL', 'LC')],
  ['7-2-1', 'ended visual separation no longer counts',
    { control: held('LC'), relations: [vs('v1', 'f1', 'f2', 'tower', 'ENDED')] }, want('ATC', 'LC')],
  ['7-2-1', 'visual separation from an ENDED flight does not count',
    { control: held('LC'), relations: [vs('v1', 'f1', 'f4', 'tower')] }, want('ATC', 'LC')],
  ['7-2-1; 5-9-5; H209', 'tower visual separation lifts approach\'s radar separation of an arrival',
    { control: held('LC', AP_LC), relations: [vs('v1', 'f1', 'f2', 'tower')] }, want('VISUAL', 'LC')],
  ['7-2-1 a, b', 'tower and pilot applied, from two traffics: the Position, not the pilot',
    { control: held('LC'), relations: [vs('v1', 'f1', 'f2', 'pilot'), vs('v2', 'f1', 'f3', 'tower')] }, want('VISUAL', 'LC')],
  // 4. released outside CRC
  ['H213', 'control NONE released to an outside agency: ATC, the agency named, no CRC Position',
    { control: { state: 'NONE', values: { ...CONTROL_EMPTY, outside: 'LSO' } } }, want('ATC', null, 'LSO')],
  // 5. radar arrivals to a tower
  ['5-9-5; H209', 'arrival AP -> LC at check-in: approach keeps radar separation',
    { control: held('LC', AP_LC) }, want('ATC', 'AP')],
  ['5-9-5; H209', 'SFA arrival AP -> LC: approach keeps radar separation',
    { control: held('LC', AP_LC_SFA) }, want('ATC', 'AP')],
  ['5-9-5; H209', 'arrival from the Center straight to the tower: the Center keeps it',
    { control: held('LC', { from: 'CTR', to: 'LC', flow: 'inbound', controlAt: 'CHECK_IN' }), roles: CTR_ROLES },
    want('ATC', 'CTR')],
  ['5-9-5 (letter of agreement); H209', 'the route says separation: receiver: the tower takes it with control',
    { control: held('LC', { ...AP_LC, separation: 'receiver' }) }, want('ATC', 'LC')],
  ['5-9-5; H209', 'roles, not ids: APP -> TWR in another Facility',
    { control: held('TWR', { from: 'APP', to: 'TWR', flow: 'inbound', controlAt: 'CHECK_IN' }), roles: OTHER_ROLES },
    want('ATC', 'APP')],
  // 6. otherwise the control holder
  ['P/CG TRANSFER OF CONTROL; 2-1-15', 'arrival AP -> PAR (not a tower): the holder',
    { control: held('PAR', AP_PAR) }, want('ATC', 'PAR')],
  ['P/CG TRANSFER OF CONTROL; 2-1-15', 'departure LC -> AP: the holder',
    { control: held('AP', LC_AP) }, want('ATC', 'AP')],
  ['P/CG TRANSFER OF CONTROL', 'held from the start, moved by no route: the holder',
    { control: held('LC') }, want('ATC', 'LC')],
  ['P/CG TRANSFER OF CONTROL; 5-4-5', 'transfer agreed, not moved: still the holder',
    { control: { state: 'TRANSFER_AGREED', values: { ...CONTROL_EMPTY, holder: 'AP', receiving: { position: 'LC' },
      route: AP_LC, trigger: 'CHECK_IN' } } }, want('ATC', 'AP')],
  ['H213', 'control NONE with no outside agency (nobody works it): ATC, nobody',
    { control: { state: 'NONE', values: { ...CONTROL_EMPTY } } }, want('ATC')],
];

function run(setup) {
  const w = deepFreeze(world(setup));
  const lookups = deepFreeze(fixtureLookups(setup.roles ? { roles: setup.roles } : {}));
  return computeSeparation(w.flights.f1, w, lookups);
}

test('separation: one row per rule, in order, each cited', () => {
  const failures = [];
  ROWS.forEach(([cite, name, setup, expected], i) => {
    if (typeof cite !== 'string' || !cite.trim()) throw new Error(`row ${i} (${name}): no cite`);
    try {
      assert.deepStrictEqual(run(setup), expected);
    } catch (e) {
      failures.push(`row ${i} ${name} (${cite}): ${e.message.split('\n').join(' ')}`);
    }
  });
  if (failures.length) assert.fail(failures.join('\n'));
});

test('separation: the regimes, and USING_AGENCY / DUE_REGARD are not reachable before the tactical machine', () => {
  assert.deepStrictEqual([...REGIMES], ['ATC', 'VISUAL', 'MARSA', 'VFR', 'USING_AGENCY', 'DUE_REGARD']);
  const seen = new Set();
  const controls = [held('LC'), held('LC', AP_LC), held('PAR', AP_PAR), { state: 'NONE', values: { ...CONTROL_EMPTY } },
    { state: 'NONE', values: { ...CONTROL_EMPTY, outside: 'LSO' } }];
  const relationSets = [[], [marsa('m1', ['f1', 'f2'])], [vs('v1', 'f1', 'f2', 'tower')], [vs('v1', 'f1', 'f2', 'pilot')]];
  for (const rules of ['VFR', 'SVFR', 'IFR']) {
    for (const control of controls) for (const relations of relationSets) seen.add(run({ rules, control, relations }).regime);
  }
  for (const row of ROWS) seen.add(run(row[2]).regime);
  assert.deepStrictEqual([...seen].sort(), ['ATC', 'MARSA', 'VFR', 'VISUAL']);
});
