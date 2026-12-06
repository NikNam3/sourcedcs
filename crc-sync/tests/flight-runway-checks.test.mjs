// The runway checks (STATE-MODEL-PLAN-S1 Task 13; docs/wip/DES-STATE-MODEL.md §5.2 surface; 7110.65 3-9-4, 3-10-5,
// 3-10-10, read 2026-12-06 in docs/wip/state-model-audit/faa.md): rules for a facility without a safety logic system,
// checked before a controller's `luaw`, `land` or `takeoff` over every end of the runway's pavement (questions.md Q27).
// Fixture: Incirlik, runway LTAG/05-23; the other flights f2 and f3.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deepFreeze } from './helpers/flight-kit.mjs';
import { effectsWorld } from './helpers/flight-effects-world.mjs';
import { fixtureCtx, fixtureLookups, INCIRLIK_ROLES } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { checkRunway } = require('../src/flight/effects/runway-checks.js');
const { ROLES } = require('../src/efsp/authority/roles.js');
const { REFUSALS, isRefusal } = require('../src/flight/refusal.js');

const surface = (kind, args, extra = {}) => ({ source: 'controller', hat: 'LC', sessionHats: ['LC'], subjectId: 'f1', fact: 'surface',
  kind, args, ...extra });
const luaw = (runwayEnd, intersection) => surface('luaw', intersection ? { runwayEnd, intersection } : { runwayEnd });
const land = (runwayEnd, landingType, restrictedLowApproach) => surface('land',
  restrictedLowApproach ? { runwayEnd, landingType, restrictedLowApproach } : { runwayEnd, landingType });
const takeoff = (runwayEnd) => surface('takeoff', { runwayEnd });
const toLand = (runwayEnd, landingType = 'FULL_STOP', restrictedLowApproach = false) =>
  ({ surface: ['CLEARED_TO_LAND', { runwayEnd, landingType, restrictedLowApproach }] });
const inLuaw = (runwayEnd, intersection = null) => ({ surface: ['LUAW', { runwayEnd, intersection }] });
const rolling = (runwayEnd) => ({ surface: ['CLEARED_FOR_TAKEOFF', { runwayEnd, before: 'LUAW' }] });
const f1Holding = { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }] };
const withAssist = { roles: { ...INCIRLIK_ROLES, LA: ROLES.LOCAL_ASSIST } };
const NIGHT = { daylight: () => 'NIGHT' };

/** rows: [cite, name, setup, input, want ('CODE' | null), lookups?] */
function checkTable(t, rows) {
  rows.forEach((row, i) => { if (typeof row[0] !== 'string' || !row[0].trim()) throw new Error(`row ${i}: no cite`); });
  const failures = [];
  rows.forEach(([cite, name, setup, input, want, lookups = {}], i) => {
    try {
      const world = deepFreeze(effectsWorld({ f1: f1Holding, ...setup }));
      const ctx = deepFreeze(fixtureCtx({ world, lookups: fixtureLookups(lookups), now: 7000 }));
      const got = checkRunway(deepFreeze(structuredClone(input)), world, ctx);
      if (want === null) {
        if (got !== null) throw new Error(`expected null, got ${JSON.stringify(got)}`);
      } else {
        if (!Object.hasOwn(REFUSALS, want)) throw new Error(`unknown code ${want}`);
        if (!isRefusal(got) || got.refusal !== want) throw new Error(`expected ${want}, got ${JSON.stringify(got)}`);
      }
    } catch (e) {
      failures.push(`row ${i} ${name} (${cite}): ${e.message}`);
    }
  });
  if (failures.length) assert.fail(failures.join('\n'));
  t.diagnostic(`runway checks: ${rows.length} rows`);
}

test('LUAW_CONFLICT: no LUAW with an aircraft cleared to land on the same runway (3-9-4)', (t) => checkTable(t, [
  ['3-9-4: "Do not authorize an aircraft to LUAW if an aircraft has been cleared for a full-stop ... on the same runway"',
    'full stop, same end', { f2: toLand('LTAG/05') }, luaw('LTAG/05'), 'LUAW_CONFLICT'],
  ['3-9-4 ("the same runway": either end, Q27)', 'full stop, other end', { f2: toLand('LTAG/23') }, luaw('LTAG/05'), 'LUAW_CONFLICT'],
  ['3-9-4 (touch-and-go)', 'touch-and-go', { f2: toLand('LTAG/05', 'TOUCH_AND_GO') }, luaw('LTAG/05'), 'LUAW_CONFLICT'],
  ['3-9-4 (stop-and-go)', 'stop-and-go', { f2: toLand('LTAG/05', 'STOP_AND_GO') }, luaw('LTAG/05'), 'LUAW_CONFLICT'],
  ['3-9-4 (low approach)', 'low approach', { f2: toLand('LTAG/23', 'LOW_APPROACH') }, luaw('LTAG/05'), 'LUAW_CONFLICT'],
  ['3-9-4 (option)', 'option', { f2: toLand('LTAG/05', 'OPTION') }, luaw('LTAG/05'), 'LUAW_CONFLICT'],
  ['3-9-4', 'the arrival has landed', { f2: { surface: ['LANDED', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }] } }, luaw('LTAG/05'), null],
  ['3-9-4 (an ended record is nobody)', 'ended flight', { f2: toLand('LTAG/05'), ended: ['f2'] }, luaw('LTAG/05'), null],
  ['3-9-4', 'another runway', { f2: toLand('LTAG/05') }, luaw('LTXX/09'), null,
    { fieldOf: (e) => (e.startsWith('LTAG') ? 'LTAG' : 'LTXX'), runwayEnds: (e) => (e.startsWith('LTAG') ? ['LTAG/05', 'LTAG/23'] : ['LTXX/09', 'LTXX/27']) }],
]));

test('LANDING_CONFLICT: no landing clearance with an aircraft holding in position (3-10-5, 3-9-4)', (t) => checkTable(t, [
  ['3-10-5: "must not clear an aircraft for a full-stop ... on the same runway with an aircraft holding in position or taxiing to LUAW"',
    'LUAW, other end', { f2: inLuaw('LTAG/23') }, land('LTAG/05', 'FULL_STOP'), 'LANDING_CONFLICT'],
  ['3-10-5', 'LUAW, option', { f2: inLuaw('LTAG/05') }, land('LTAG/05', 'OPTION'), 'LANDING_CONFLICT'],
  ['3-10-5', 'LUAW, unrestricted low approach', { f2: inLuaw('LTAG/05') }, land('LTAG/05', 'LOW_APPROACH'), 'LANDING_CONFLICT'],
  ['3-10-5 ("until ... starts takeoff roll")', 'cleared for takeoff', { f2: rolling('LTAG/05') }, land('LTAG/05', 'FULL_STOP'), null],
  ['3-10-5', 'holding short', { f2: { surface: ['HOLDING_SHORT', { runwayEnd: 'LTAG/05' }] } }, land('LTAG/05', 'FULL_STOP'), null],
]));

test('LOW_APPROACH_OVER_LUAW: no altitude-restricted low approach over a holding or departing aircraft (3-10-10)', (t) => checkTable(t, [
  ['3-10-10: "may be authorized except over an aircraft holding in position or a departing aircraft"', 'over LUAW',
    { f2: inLuaw('LTAG/05') }, land('LTAG/05', 'LOW_APPROACH', true), 'LOW_APPROACH_OVER_LUAW'],
  ['3-10-10', 'over a departure', { f2: rolling('LTAG/23') }, land('LTAG/05', 'LOW_APPROACH', true), 'LOW_APPROACH_OVER_LUAW'],
  ['3-10-10 (no restriction: the controller\'s separation, 3-9-6)', 'unrestricted over a departure',
    { f2: rolling('LTAG/05') }, land('LTAG/05', 'LOW_APPROACH'), null],
  ['3-10-10 ("or a departing aircraft": the takeoff side)', 'takeoff under a restricted low approach',
    { f1: inLuaw('LTAG/05'), f2: toLand('LTAG/05', 'LOW_APPROACH', true) }, takeoff('LTAG/05'), 'LOW_APPROACH_OVER_LUAW'],
  ['3-9-6 (anticipated separation stays the controller\'s)', 'takeoff with an arrival cleared to land',
    { f2: toLand('LTAG/05') }, takeoff('LTAG/05'), null],
]));

test('NOT_RELEASED: no takeoff clearance while the release is held or void (P/CG HOLD FOR RELEASE, 4-3-4 f; ruling M18)', (t) => checkTable(t, [
  ['P/CG HOLD FOR RELEASE: the IFR departure clearance "is not valid until a release time or additional instructions have been received"',
    'held for release', { f1: { ...inLuaw('LTAG/05'), clearance: ['HOLD_FOR_RELEASE', { asFiled: true, runwayEnd: 'LTAG/05' }] } },
    takeoff('LTAG/05'), 'NOT_RELEASED'],
  ['4-3-4 f: "clearance void if not off by (time)"', 'void time passed',
    { f1: { ...inLuaw('LTAG/05'), clearance: ['VOID_PASSED', { asFiled: true, release: 'REL', voidAt: 6000 }] } },
    takeoff('LTAG/05'), 'NOT_RELEASED'],
  ['4-3-4 a, c (released)', 'released', { f1: { ...inLuaw('LTAG/05'), clearance: ['RELEASED', { asFiled: true, release: 'REL' }] } },
    takeoff('LTAG/05'), null],
  ['4-3-4 (AUTO switch: CLEARED implies RELEASED, H202)', 'cleared', { f1: { ...inLuaw('LTAG/05'), clearance: ['CLEARED', { asFiled: true }] } },
    takeoff('LTAG/05'), null],
  ['M18 (no IFR clearance: VFR, nothing to release)', 'no clearance', { f1: inLuaw('LTAG/05') }, takeoff('LTAG/05'), null],
  ['M18 (only the takeoff: lining up to wait for the release is allowed)', 'LUAW while held',
    { f1: { ...f1Holding, clearance: ['HOLD_FOR_RELEASE', { asFiled: true, runwayEnd: 'LTAG/05' }] } }, luaw('LTAG/05'), null],
]));

test('SECOND_LUAW: two in position only by day with local assist staffed (3-9-4)', (t) => checkTable(t, [
  ['3-9-4: "Do not authorize aircraft to simultaneously line up and wait on the same runway, between sunrise and sunset, unless the local assist/local monitor position is staffed"',
    'day, no local assist', { f2: inLuaw('LTAG/23') }, luaw('LTAG/05'), 'SECOND_LUAW'],
  ['3-9-4; 7210.3 (local assist)', 'day, local assist staffed', { f2: inLuaw('LTAG/23') }, luaw('LTAG/05'), null, withAssist],
  ['3-9-4', 'day, local assist not staffed', { f2: inLuaw('LTAG/05', 'B') }, luaw('LTAG/05'), 'SECOND_LUAW',
    { ...withAssist, staffed: (p) => p !== 'LA' }],
  ['3-9-4 (a local assist of this field)', 'day, local assist of another field', { f2: inLuaw('LTAG/05') }, luaw('LTAG/05'), 'SECOND_LUAW',
    { ...withAssist, fieldsOf: (p) => (p === 'LA' ? ['LTXX'] : ['LTAG']) }],
  ['3-9-4 (one at a time at night)', 'night, local assist staffed', { f2: inLuaw('LTAG/23') }, luaw('LTAG/05'), 'SECOND_LUAW',
    { ...withAssist, ...NIGHT }],
  ['3-9-4; ADR 0172 §6 (daylight unknown is not day)', 'daylight unknown', { f2: inLuaw('LTAG/23') }, luaw('LTAG/05'), 'SECOND_LUAW',
    { ...withAssist, daylight: () => null }],
]));

test('LUAW at an intersection: at night only where the file allows it, never where it is not visible (3-9-4)', (t) => checkTable(t, [
  ['3-9-4: intersection LUAW between sunset and sunrise only as a facility directive authorizes', 'night, not allowed',
    {}, luaw('LTAG/05', 'B'), 'LUAW_NIGHT_INTERSECTION', NIGHT],
  ['3-9-4', 'night, allowed', {}, luaw('LTAG/05', 'B'), null,
    { ...NIGHT, luawRules: (e) => (e === 'LTAG/05' ? { nightIntersections: ['B'], notVisible: [] } : null) }],
  ['3-9-4', 'night, allowed on the other end only', {}, luaw('LTAG/05', 'B'), 'LUAW_NIGHT_INTERSECTION',
    { ...NIGHT, luawRules: (e) => (e === 'LTAG/23' ? { nightIntersections: ['B'], notVisible: [] } : { nightIntersections: [], notVisible: [] }) }],
  ['3-9-4', 'day', {}, luaw('LTAG/05', 'B'), null],
  ['3-9-4: "Do not authorize an aircraft to line up and wait when the departure point is not visible from the tower"',
    'not visible, by day', {}, luaw('LTAG/05', 'C'), 'LUAW_NOT_VISIBLE',
    { luawRules: () => ({ nightIntersections: ['C'], notVisible: ['C'] }) }],
  ['3-9-4 (the full length)', 'no intersection at night', {}, luaw('LTAG/05'), null, NIGHT],
]));

test('the checks ask daylight for the runway\'s field at ctx.now, and pass every other entry', () => {
  const asked = [];
  const world = deepFreeze(effectsWorld({ f1: f1Holding, f2: inLuaw('LTAG/23') }));
  const ctx = deepFreeze(fixtureCtx({ world, now: 7000, lookups: fixtureLookups({ daylight: (f, now) => { asked.push([f, now]); return 'NIGHT'; } }) }));
  assert.equal(checkRunway(luaw('LTAG/05'), world, ctx).refusal, 'SECOND_LUAW');
  assert.deepEqual(asked, [['LTAG', 7000]]);
  assert.equal(checkRunway(surface('taxi', { route: ['A'], holdShort: [] }), world, ctx), null);
  assert.equal(checkRunway({ ...luaw('LTAG/05'), fact: 'lateral' }, world, ctx), null);
  assert.equal(checkRunway(luaw('XXXX/01'), world, ctx), null, 'an unknown runway end is the transition\'s refusal');
});
