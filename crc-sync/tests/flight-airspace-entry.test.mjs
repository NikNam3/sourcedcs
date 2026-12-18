// ENT, the one permission to enter an airspace (docs/wip/DES-AIRSPACE.md §3.3, H294-H296; 7110.65 9-3-1, 7-9-2, 9-2-6;
// 14 CFR 73.13, 73.15, 73.17, 73.83). Every entry goes through the line, the grammar and the engine, as a controller's does,
// over the mockup's airspaces: MOAE is hot 5000-15000 (b1) and 16000-25000 (b2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { AREAS, LTAN_B, B1, B2, THEATER, NOW } from './helpers/airspaces.mjs';
import { engineWorld, engineCtx, undoStep, contentOf, step } from './helpers/flight-engine-world.mjs';
import { INCIRLIK_ROLES, fixtureLookups } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { createAreas } = require('../src/airspace/areas.js');
const { airspaceLookups } = require('../src/flight-runtime/airspace-lookups.js');
const { foldLine } = require('../src/flight/line/fold.js');
const { GRAMMARS } = require('../src/flight/grammar/index.js');
const { RELATIONS } = require('../src/flight/relations/index.js');
const { ROLES } = require('../src/efsp/authority/roles.js');
const { apply } = require('../src/flight/engine/apply.js');

const ROLES_HERE = { ...INCIRLIK_ROLES, CTR: ROLES.CTR };

function areasOf({ areas = AREAS, bookings = [B1, B2] } = {}) {
  const table = new Map(areas.map(a => [a.airspaceId, a]));
  const known = () => ({ state: 'OK' });
  return createAreas({ definitions: { of: () => table, known, count: () => 1 }, theater: () => THEATER, now: () => NOW, groundFt: () => null,
    bookings: { all: () => bookings.map(b => ({ ...b, theater: THEATER })), known } });
}
let made = 100;   // one id counter for the file: a world goes on from one entry's ctx to the next one's
const ctxOf = (spec = {}, over = {}) => ({ ...engineCtx({ roles: ROLES_HERE, ...airspaceLookups(areasOf(spec)), ...over }),
  nextId: (prefix) => `${prefix}${++made}` });

/** f1 is VIPER11 (IFR, held by CTR, MOAE's controlling Position, assigned `alt`), f2 N72RT (VFR, held by CTR), both airborne. */
const worldOf = ({ alt = 100, f1 = {}, f2 = {} } = {}) => engineWorld({
  f1: { control: ['HELD', { holder: 'CTR' }], surface: ['AIRBORNE'], rules: ['IFR'], vertical: ['ASSIGNED', { alt }], ...f1 },
  f2: { control: ['HELD', { holder: 'CTR' }], surface: ['AIRBORNE'], rules: ['VFR'], ...f2 } });

function typed(world, hat, text, { ctx = ctxOf(), flight = 'f1' } = {}) {
  return foldLine(world, { hat, sessionHats: [hat], subjectId: flight, text, basedOn: null, anyHat: false }, ctx);
}
function ok(world, hat, text, o) {
  const got = typed(world, hat, text, o);
  assert.equal(got.refusal, undefined, `${hat} ${text}: ${JSON.stringify(got.refusal)}`);
  return { world: got.steps.at(-1).world, items: got.steps.flatMap(s => s.items) };
}
function no(world, hat, text, want, o) {
  const { refusal } = typed(world, hat, text, o);
  assert.ok(refusal, `${hat} ${text}: expected ${JSON.stringify(want)}`);
  for (const [k, v] of Object.entries(want)) assert.deepEqual(refusal[k], v, `${hat} ${text}: ${JSON.stringify(refusal)}`);
}
const entries = (world) => Object.values(world.relations).filter(r => r.kind === 'airspaceEntry');
const only = (world) => { const all = entries(world); assert.equal(all.length, 1); return all[0]; };
const areaOf = (r) => r.parties.find(p => p.role === 'airspace').airspaceId;
const vertical = (world, id = 'f1') => { const { state, values: v } = world.flights[id].facts.vertical; return [state, v.alt, v.lo, v.hi]; };

test('a hot block: the altitude typed, else the one the flight has, picks it; the holder\'s altitude is assigned with it', () => {
  const plain = ok(worldOf(), 'CTR', 'ENT MOAE');
  const { state, values, parties } = only(plain.world);
  assert.deepEqual([state, values], ['GRANTED', { bookingId: 'b1', earlier: [], by: 'CONTROLLER', entered: false }]);
  assert.deepEqual(parties, [{ role: 'flight', flightId: 'f1' }, { role: 'airspace', airspaceId: 'MOAE' }]);
  assert.deepEqual(vertical(plain.world), ['ASSIGNED', 100, null, null]);

  const higher = ok(worldOf(), 'CTR', 'ENT MOAE 210');
  assert.equal(only(higher.world).values.bookingId, 'b2');
  assert.deepEqual(vertical(higher.world), ['ASSIGNED', 210, null, null]);
  assert.equal(higher.items.length, 1, 'one history item');

  const block = ok(worldOf(), 'CTR', 'ENT MOAE 160B250');
  assert.equal(only(block.world).values.bookingId, 'b2');
  assert.deepEqual(vertical(block.world), ['BLOCK', null, 160, 250]);

  assert.equal(only(ok(worldOf(), 'CTR', '210 ENT MOAE').world).values.bookingId, 'b2', 'the altitude said just before it');
});

test('an altitude in no hot block is refused, never read as the next action', () => {
  no(worldOf(), 'CTR', 'ENT MOAE 260', { refusal: 'AIRSPACE_COLD', detail: 'MOAE is hot 5000–15000 and 16000–25000' });
  no(worldOf(), 'CTR', 'ENT MOAE 140B170', { refusal: 'AIRSPACE_COLD' });
  no(worldOf({ alt: 300 }), 'CTR', 'ENT MOAE', { refusal: 'CHOOSE', candidates: ['050B150', '160B250'] });
  const one = { ctx: ctxOf({ bookings: [B1] }) };
  assert.equal(only(ok(worldOf({ alt: 300 }), 'CTR', 'ENT MOAE', one).world).values.bookingId, 'b1', 'one hot block is never asked');
  const flying = { ctx: ctxOf({}, { track: () => ({ airborne: true, altFt: 20000 }) }) };
  assert.equal(only(ok(worldOf({ alt: null }), 'CTR', 'ENT MOAE', flying).world).values.bookingId, 'b2', 'no altitude assigned: where it flies');
});

test('who may: for a hot block its using or controlling agency, for a prohibited area the using one alone, nobody else (14 CFR 73.13, 73.15 (c), 73.17, 73.83; H302)', () => {
  const before = worldOf({ f1: { control: ['HELD', { holder: 'AP' }] } });
  for (const hat of ['OPS', 'CTR']) assert.deepEqual(vertical(ok(before, hat, 'ENT MOAE').world), vertical(before), hat);
  const high = worldOf({ alt: 300, f1: { control: ['HELD', { holder: 'AP' }] } });
  const exact = ok(high, 'OPS', 'ENT MOAE 160B250').world;
  assert.deepEqual([only(exact).values.bookingId, vertical(exact)], ['b2', ['ASSIGNED', 300, null, null]], 'an exact block only names it');
  no(before, 'OPS', 'ENT MOAE 210', { refusal: 'NOT_WRITER', detail: 'the altitude is the controller\'s to assign' });
  for (const hat of ['AP', 'GC']) no(before, hat, 'ENT MOAE', { refusal: 'NOT_WRITER', candidates: ['OPS', 'CTR'] });
  for (const hat of ['AP', 'CTR']) no(before, hat, 'ENT P-7', { refusal: 'NOT_WRITER', by: 'OPS' });
  ok(before, 'OPS', 'ENT P-7');
  const given = ok(before, 'OPS', 'ENT MOAE').world;
  no(given, 'AP', 'X ENT MOAE', { refusal: 'NOT_WRITER', candidates: ['OPS', 'CTR'] });
});

test('the using agency is whichever Position the area names, never OPS by itself; an area naming none has only its controlling one', () => {
  const before = worldOf({ f1: { control: ['HELD', { holder: 'AP' }] } });
  const usedByAp = { areas: AREAS.map(a => (['MOAE', 'P-7'].includes(a.airspaceId) ? { ...a, usingPositionId: 'AP' } : a)) };
  const ctx = ctxOf(usedByAp);
  for (const hat of ['AP', 'CTR']) ok(before, hat, 'ENT MOAE', { ctx });
  no(before, 'OPS', 'ENT MOAE', { refusal: 'NOT_WRITER', candidates: ['AP', 'CTR'] }, { ctx });
  ok(before, 'AP', 'ENT P-7', { ctx });
  for (const hat of ['OPS', 'CTR']) no(before, hat, 'ENT P-7', { refusal: 'NOT_WRITER', by: 'AP' }, { ctx });
  const unused = { ctx: ctxOf({ areas: AREAS.map(a => (['MOAE', 'P-7'].includes(a.airspaceId) ? { ...a, usingPositionId: null } : a)) }) };
  ok(before, 'CTR', 'ENT MOAE', unused);
  no(before, 'OPS', 'ENT MOAE', { refusal: 'NOT_WRITER', by: 'CTR' }, unused);
  for (const hat of ['OPS', 'CTR', 'AP']) no(before, hat, 'ENT P-7', { refusal: 'NOT_WRITER', detail: 'P-7 has no agency' }, unused);
});

test('who may: for an IR route and Class B the flight\'s controller, whose clearance it is (9-2-6, 7-9-2)', () => {
  const before = worldOf({ f1: { control: ['HELD', { holder: 'AP' }] }, f2: { control: ['HELD', { holder: 'AP' }] } });
  assert.equal(only(ok(before, 'AP', 'ENT IR-107').world).values.bookingId, null);
  ok(before, 'AP', 'ENT B', { flight: 'f2' });
  for (const hat of ['OPS', 'CTR']) {
    no(before, hat, 'ENT IR-107', { refusal: 'NOT_WRITER', by: 'AP' });
    no(before, hat, 'ENT B', { refusal: 'NOT_WRITER', by: 'AP' }, { flight: 'f2' });
  }
});

test('the altitude of a flight being handed off needs the receiver\'s approval, as the altitude alone does (5-4-5 b)', () => {
  const agreed = worldOf({ f1: { control: ['TRANSFER_AGREED', { holder: 'CTR', receiving: { position: 'AP' }, trigger: 'CHECK_IN', route: null }] } });
  ok(agreed, 'CTR', 'ENT MOAE');
  no(agreed, 'CTR', 'ENT MOAE 210', { refusal: 'RECEIVER_APPROVAL_NEEDED', by: 'AP' });
  ok(agreed, 'CTR', 'ENT MOAE 210 CW AP');
});

test('what cannot be entered by permission', () => {
  const w = worldOf();
  no(w, 'CTR', 'ENT R-101', { refusal: 'AIRSPACE_COLD', detail: 'R-101 is cold' });
  no(w, 'CTR', 'ENT R-101 050', { refusal: 'AIRSPACE_COLD', detail: 'R-101 is cold' });
  no(w, 'CTR', 'ENT A-211', { refusal: 'NO_PERMISSION_NEEDED', detail: 'alert area' });
  no(w, 'CTR', 'ENT LTAG-CZ', { refusal: 'NO_PERMISSION_NEEDED', detail: 'class D: the call is enough' });
  no(w, 'CTR', 'ENT NOPE', { refusal: 'UNKNOWN_AIRSPACE', detail: 'NOPE' });
  no(w, 'CTR', 'ENT', { refusal: 'BAD_ARGS' });
});

test('class B is for a VFR flight, by its name or as B (7-9-2)', () => {
  const vfr = { flight: 'f2' };
  for (const said of ['ENT B', 'ENT LTAN-B']) assert.equal(areaOf(only(ok(worldOf(), 'CTR', said, vfr).world)), 'LTAN-B');
  no(worldOf(), 'CTR', 'ENT B', { refusal: 'NO_PERMISSION_NEEDED', detail: 'IFR, cleared already' });
  const two = ctxOf({ areas: [...AREAS, { ...LTAN_B, airspaceId: 'LTAC-B' }] });
  no(worldOf(), 'CTR', 'ENT B', { refusal: 'CHOOSE', candidates: ['LTAC-B', 'LTAN-B'] }, { ...vfr, ctx: two });
  no(worldOf(), 'CTR', 'ENT B', { refusal: 'UNKNOWN_AIRSPACE', detail: 'B' }, { ...vfr, ctx: ctxOf({ areas: [] }) });
  const low = ok(worldOf(), 'CTR', 'ENT B 045', vfr).world;
  assert.deepEqual(vertical(low, 'f2'), ['ASSIGNED', 45, null, null]);
});

test('the other block replaces the permission: one per airspace', () => {
  const w1 = ok(worldOf(), 'CTR', 'ENT MOAE').world;
  const w2 = ok(w1, 'CTR', 'ENT MOAE 210').world;
  assert.deepEqual([only(w2).values.bookingId, only(w2).values.earlier], ['b2', ['b1']]);
  no(w1, 'CTR', 'ENT MOAE', { refusal: 'BAD_TRANSITION' });
  const lower = ok(w1, 'CTR', 'ENT MOAE 080').world;
  assert.deepEqual([only(lower).values.earlier, vertical(lower)], [[], ['ASSIGNED', 80, null, null]], 'a new altitude in the same block');
});

test('X ENT takes it back, undo brings back both halves', () => {
  const ctx = ctxOf();
  const w = ok(worldOf(), 'CTR', 'ENT MOAE').world;
  for (const [hat, said] of [['CTR', 'X ENT MOAE'], ['CTR', 'X ENT'], ['OPS', 'X ENT MOAE']]) {
    const { state, values } = only(ok(w, hat, said).world);
    assert.deepEqual([state, values.reason], ['ENDED', 'TAKEN_BACK'], `${hat} ${said}`);
  }
  no(w, 'GC', 'X ENT', { refusal: 'NOT_WRITER' });
  const two = ok(w, 'CTR', 'ENT IR-107').world;
  no(two, 'CTR', 'X ENT', { refusal: 'CHOOSE', candidates: ['IR-107', 'MOAE'] });
  no(worldOf(), 'CTR', 'X ENT', { refusal: 'BAD_TRANSITION' });
  no(w, 'CTR', 'X ENT P-7', { refusal: 'BAD_TRANSITION' });
  const again = ok(ok(w, 'CTR', 'X ENT').world, 'CTR', 'ENT MOAE').world;
  assert.deepEqual(entries(again).map(r => r.state), ['ENDED', 'GRANTED']);

  const start = worldOf();
  const got = ok(start, 'CTR', 'ENT MOAE 210', { ctx });
  assert.deepEqual(contentOf(undoStep(got.world, got.items[0], 'CTR', ctx).world), contentOf(start));
});

test('ROS is lifted by the holder\'s ENT and by X ROS, not by another Position\'s (7-9-2; 3-1-13)', () => {
  const held = ok(worldOf(), 'CTR', 'ROS', { flight: 'f2' }).world;
  const outside = (world) => world.flights.f2.facts.vfrService.values.remainOutside;
  assert.equal(outside(held), true);
  assert.equal(outside(ok(held, 'CTR', 'ENT B', { flight: 'f2' }).world), false);
  assert.equal(outside(ok(held, 'OPS', 'ENT MOAE 050B150', { flight: 'f2' }).world), true);
  assert.equal(outside(ok(held, 'CTR', 'X ROS', { flight: 'f2' }).world), false);
  no(held, 'GC', 'X ROS', { refusal: 'NOT_WRITER' }, { flight: 'f2' });
  no(worldOf(), 'CTR', 'X ROS', { refusal: 'BAD_TRANSITION' }, { flight: 'f2' });
});

test('the world grants from a booking, notes the entry and ends it; a controller does neither', () => {
  const ctx = ctxOf();
  const world = worldOf();
  const given = step(world, { source: 'world', subjectId: 'f1', relation: 'airspaceEntry', kind: 'grant', args: { airspace: 'MOAE', bookingId: 'b1' } }, ctx).world;
  const r = only(given);
  assert.equal(r.values.by, 'BOOKING');
  const on = (kind, args) => ({ source: 'world', subjectId: 'f1', relation: 'airspaceEntry', relationId: r.id, kind, args });
  const inside = step(given, on('enter', {}), ctx).world;
  assert.equal(only(inside).values.entered, true);
  assert.equal(apply(inside, on('enter', {}), ctx).refusal, 'BAD_TRANSITION');
  for (const reason of ['OVER', 'LEFT']) assert.equal(only(step(inside, on('end', { reason }), ctx).world).values.reason, reason);
  assert.equal(apply(inside, on('end', { reason: 'WHY' }), ctx).refusal, 'BAD_ARGS');
  const typedEnd = { source: 'controller', hat: 'CTR', sessionHats: ['CTR'], subjectId: 'f1', relation: 'airspaceEntry', relationId: r.id, basedOnVersion: r.version };
  assert.equal(apply(given, { ...typedEnd, kind: 'end', args: { reason: 'OVER' } }, ctx).refusal, 'BAD_ARGS');
  assert.equal(apply(given, { ...typedEnd, kind: 'enter', args: {} }, ctx).refusal, 'NOT_WRITER');
  const cold = { source: 'world', subjectId: 'f1', relation: 'airspaceEntry', kind: 'grant', args: { airspace: 'MOAE', bookingId: 'gone' } };
  assert.equal(apply(world, cold, ctx).refusal, 'AIRSPACE_COLD');
});

test('the permission ends with the flight\'s record, and is stored whole', () => {
  const ctx = ctxOf();
  const w = ok(worldOf(), 'CTR', 'ENT MOAE', { ctx }).world;
  const mod = RELATIONS.airspaceEntry;
  const r = only(w);
  assert.equal(mod.persist.check(r), null);
  assert.deepEqual(mod.onFlightEnded(r, 'f1'), { kind: 'end', args: { reason: 'FLIGHT_ENDED' } });
  for (const bad of [{ ...r.values, by: 'ME' }, { ...r.values, bookingId: 7 }, { ...r.values, earlier: null }, { ...r.values, reason: 'OVER' }, { ...r.values, entered: 1 }]) {
    assert.notEqual(mod.persist.check({ ...r, values: bad }), null, JSON.stringify(bad));
  }
});

test('cancelling IFR keeps radar service in class B and C airspace, and only there (5-1-9 b 1)', () => {
  const seen = { control: ['HELD', { holder: 'CTR' }], surface: ['AIRBORNE'], rules: ['IFR'], radarId: ['IDENTIFIED', { identifiedBy: 'CTR' }] };
  const radar = (airspaceClass) => ok(worldOf({ f1: seen }), 'CTR', 'X IFR', { ctx: ctxOf({}, { classAt: () => airspaceClass }) }).world.flights.f1.facts.radarId.state;
  assert.deepEqual(['B', 'C', 'D', null].map(radar), ['IDENTIFIED', 'IDENTIFIED', 'TERMINATED', 'TERMINATED']);
});

test('the old words are gone', () => {
  const takes = (word) => GRAMMARS.some(g => g.tokens.some(t => new RegExp(t).test(word)));
  for (const word of ['IN', 'PART', 'CLB', 'CLC']) assert.deepEqual([takes(word), takes(`X ${word}`)], [false, false], word);
  assert.equal(takes('ENT') && takes('X ENT'), true);
  assert.equal(fixtureLookups().classAt('f1'), null);
});
