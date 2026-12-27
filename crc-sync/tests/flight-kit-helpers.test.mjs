// The test helpers every flight test uses (STATE-MODEL-PLAN-S1 Task 1): emptyWorld, factTable, deepFreeze, and the
// Incirlik fixture lookups and ctx (docs/wip/DES-STATE-MODEL.md §6.4; questions.md Q2, Q3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable, deepFreeze } from './helpers/flight-kit.mjs';
import { fixtureLookups, fixtureCtx, INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';
import { demo } from './helpers/flight-kit-fakes.mjs';

const require = createRequire(import.meta.url);
const { defineFact } = require('../src/flight/fact-kit.js');
const { ROLES } = require('../src/facility/roles.js');
const { emptyWorld } = require('../src/flight/engine/world.js');

test('emptyWorld', () => {
  assert.deepEqual(emptyWorld(), { flights: {}, shipAircraft: {}, places: {}, relations: {}, requests: {} });
  assert.notEqual(emptyWorld(), emptyWorld());
});

test('factTable rejects a row without a cite', (t) => {
  assert.throws(() => factTable(t, demo, [['', ['IDLE', { b: null }], 'start', { b: 2 }, ['BUSY', { b: 2 }]]]), /demo.*row 0.*cite/);
  assert.throws(() => factTable(t, demo, [[undefined, ['IDLE', { b: null }], 'start', { b: 2 }, ['BUSY', { b: 2 }]]]), /cite/);
});

test('factTable runs rows: a state with a values subset, a refusal code or a refusal subset', (t) => {
  factTable(t, demo, [
    ['local', ['IDLE', { b: null }], 'start', { b: 2 }, ['BUSY', { b: 2 }]],
    ['local', ['IDLE', { b: null }], 'start', {}, 'BAD_ARGS'],
    ['local', ['IDLE', { b: null }], 'stop', {}, { refusal: 'BAD_TRANSITION' }],
    ['local', ['BUSY', { b: 2 }], 'stop', {}, ['IDLE']],
  ]);
});

test('factTable fails a wrong row, a mutating transition, an unknown kind, state or code', (t) => {
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', { b: null }], 'start', { b: 2 }, ['IDLE']]]), /row 0.*BUSY/);
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', { b: null }], 'start', { b: 2 }, ['BUSY', { b: 3 }]]]), /row 0/);
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', { b: null }], 'start', {}, 'BAD_TRANSITION']]), /row 0.*BAD_ARGS/);
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', { b: null }], 'poke', {}, ['IDLE']]]), /row 0.*(read only|frozen|Cannot assign)/);
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', {}], 'fly', {}, ['IDLE']]]), /row 0.*fly/);
  assert.throws(() => factTable(t, demo, [['local', ['NAP', {}], 'stop', {}, ['IDLE']]]), /row 0.*NAP/);
  assert.throws(() => factTable(t, demo, [['local', ['IDLE', {}], 'stop', {}, 'NO_SUCH_CODE']]), /row 0.*NO_SUCH_CODE/);
});

test('factTable passes the row ctx over the fixture ctx', (t) => {
  const seen = defineFact({
    name: 'seen', states: ['S'], initial: () => ({ state: 'S', values: {} }),
    transitions: { look: (fact, args, ctx) => ({ state: 'S', values: { sub: ctx.subjectId, now: ctx.now, owner: ctx.lookups.runwayOwner('LTAG') } }) },
    writers: { look: { by: 'world' } }, cites: { look: 'local' }, persist: { version: 1, check: () => null },
  });
  factTable(t, seen, [['local', ['S', {}], 'look', {}, ['S', { sub: 'F9', now: 5, owner: 'LC' }], { subjectId: 'F9', now: 5 }]]);
});

test('deepFreeze freezes nested objects and arrays', () => {
  const o = deepFreeze({ a: { b: [1, { c: 2 }] } });
  assert.ok(Object.isFrozen(o.a.b[1]));
});

test('fixtureLookups: the Incirlik example of DES §6.4', () => {
  const l = fixtureLookups();
  for (const p of ['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR']) {
    assert.equal(l.isPosition(p), true);
    assert.equal(l.roleOf(p), p);
    assert.equal(l.staffed(p), true);
    assert.deepEqual(l.fieldsOf(p), ['LTAG']);
  }
  assert.equal(l.isPosition('CTR'), false);
  assert.equal(l.roleOf('CTR'), null);
  assert.equal(l.staffed('CTR'), false);
  assert.deepEqual(l.fieldsOf('CTR'), []);
  assert.equal(INCIRLIK_ROUTES.length, 8);
  assert.deepEqual(l.routes('AP').map(r => [r.to, r.when ?? null]), [['LC', null], ['LC', 'SFA'], ['PAR', null]]);
  assert.deepEqual(l.routes('LC').find(r => r.to === 'AP' && r.flow === 'outbound'),
    { from: 'LC', to: 'AP', flow: 'outbound', controlAt: 'AIRBORNE', frequency: 'contact', release: true });
  assert.deepEqual(l.routes('LC').find(r => r.when === 'GO_AROUND'),
    { from: 'LC', to: 'AP', flow: 'inbound', when: 'GO_AROUND', controlAt: 'CHECK_IN' });
  assert.deepEqual(l.routes('PAR'), []);
  assert.equal(l.fieldOf('LTAG/05'), 'LTAG');
  assert.equal(l.fieldOf('LTAG/23'), 'LTAG');
  assert.equal(l.fieldOf('LTAG/17'), null);
  assert.equal(l.towered('LTAG'), true);
  assert.equal(l.towered('LTAF'), null, 'a field it does not know is null, not untowered (handoff, Lookups)');
  assert.equal(l.movementAreaOwner('LTAG'), 'GC');
  assert.equal(l.runwayOwner('LTAG'), 'LC');
  assert.equal(l.runwayOwner('LTAF'), null);
  assert.equal(l.releaseOwner('LTAG/05'), 'AP');
  assert.equal(l.releaseOwner('LTAG/23'), 'AP');
  assert.equal(l.releaseOwner('LTAG/17'), null);
  // R2 M6: the world's reads are not lookups (world-reads.js); the fixture refuses the old members
  assert.equal('releaseSwitch' in l, false);
  assert.throws(() => fixtureLookups({ releaseSwitch: () => 'AUTO' }), /read the world/);
  assert.throws(() => fixtureLookups({ departureField: () => 'LTAG' }), /read the world/);
  assert.equal(l.filedPlan('F1'), null);
  assert.equal(l.isSharedCode('1200'), true);
  assert.equal(l.isSharedCode('4621'), false);
  assert.deepEqual(l.luawRules('LTAG/05'), { nightIntersections: [], notVisible: [], departurePointVisible: true });
  assert.equal(l.daylight('LTAG', 0), 'DAY');
  assert.equal(l.track('F1'), null);
  assert.equal(l.inAirspace('F1', 'AP'), false);
  assert.equal(l.planTarget('F1'), null);
  assert.equal(l.isFix('TARSU'), true);
  assert.equal(l.isFix('NOWHERE'), false);
  // routes come back as copies: a caller cannot change the fixture
  l.routes('CD')[0].to = 'LC';
  assert.equal(l.routes('CD')[0].to, 'GC');
});

test('fixtureLookups(over) replaces any member; fixtureCtx counts ids', () => {
  const l = fixtureLookups({ daylight: () => 'NIGHT', staffed: (p) => p !== 'AP' });
  assert.equal(l.daylight('LTAG', 0), 'NIGHT');
  assert.equal(l.staffed('AP'), false);
  assert.equal(l.runwayOwner('LTAG'), 'LC');
  const ctx = fixtureCtx();
  assert.equal(ctx.now, 0);
  assert.deepEqual(ctx.world, emptyWorld());
  assert.equal(ctx.nextId('x'), 'x1');
  assert.equal(ctx.nextId('x'), 'x2');
  assert.equal(ctx.nextId('r'), 'r3');
  assert.equal(fixtureCtx().nextId('x'), 'x1');
  assert.equal(fixtureCtx({ now: 60_000 }).now, 60_000);
});


test('Q2: fixtureCtx carries no subject, hat null and source controller, all overridable', () => {
  const ctx = fixtureCtx();
  assert.equal(ctx.subjectId, null);
  assert.equal(fixtureCtx({ subjectId: 'F1' }).subjectId, 'F1');
  assert.equal(ctx.hat, null);
  assert.equal(ctx.source, 'controller');
  const w = fixtureCtx({ hat: 'LC', source: 'world' });
  assert.equal(w.hat, 'LC');
  assert.equal(w.source, 'world');
});

test('Q3: the added lookups: runwayEnds, positionsWithRole; isFix takes over.fixes', () => {
  const l = fixtureLookups();
  assert.deepEqual(l.runwayEnds('LTAG/05'), ['LTAG/05', 'LTAG/23']);
  assert.deepEqual(l.runwayEnds('LTAG/23'), ['LTAG/05', 'LTAG/23']);
  assert.deepEqual(l.runwayEnds('LTAG/17'), []);
  assert.deepEqual(l.positionsWithRole(ROLES.LC), ['LC']);
  assert.deepEqual(l.positionsWithRole(ROLES.CTR), []);
  assert.deepEqual(l.positionsWithRole('NOT_A_ROLE'), []);
  assert.equal(l.roleOf('PAR'), ROLES.PAR);
  const more = fixtureLookups({ fixes: ['ADANA'] });
  assert.equal(more.isFix('ADANA'), true);
  assert.equal(more.isFix('TARSU'), true);
  assert.equal(more.isFix('NOWHERE'), false);
  assert.equal('fixes' in more, false);
  // a role map in `over` changes roleOf and positionsWithRole together
  const assist = fixtureLookups({ roles: { ...Object.fromEntries(['OPS', 'CD', 'GC', 'LC', 'AP', 'PAR'].map(p => [p, ROLES[p]])), LA: ROLES.LC } });
  assert.equal(assist.isPosition('LA'), true);
  assert.equal(assist.staffed('LA'), true);
  assert.deepEqual(assist.positionsWithRole(ROLES.LC), ['LC', 'LA']);
});
