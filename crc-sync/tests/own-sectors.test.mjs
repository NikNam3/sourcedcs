// The strips of a controller who works several sectors (docs/superpowers/specs/2026-12-23-ankara-sectors-design.md §5), over the
// real flight runtime: they go from sector to sector by themselves, and to the holder's frequency once a combination ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { centersKit, flyingKit, GRACE_MS } from './helpers/centers-kit.mjs';
import { voicesKit } from './helpers/voices-kit.mjs';
import { GROUND_FIELD } from './helpers/arrivals-kit.mjs';

const [A, B] = ['SEC_A', 'SEC_B'];
const ROUTE = ['SECAA', 'SECBB', 'SECCC'];
const NEAR_B = { lat: 27, lon: 29.95 }; // half a minute before B

/** The pilot is on `pos`'s frequency. */
const tune = (k, id, pos) => assert.equal(k.flight.store.apply({ source: 'world', subjectId: id, fact: 'frequency', kind: 'send', args: { position: pos, mode: 'MONITOR' } }).ok, true);

/** One human at A and B with a flight about to enter B, on A's frequency. */
function atWork(over = {}) {
  const k = flyingKit({ sectors: true });
  k.work('ann', A, B);
  const id = k.fly({ pos: A, route: ROUTE, at: NEAR_B, ...over });
  k.run(1);
  tune(k, id, A);
  const holder = () => k.record(id).facts.control.values.holder;
  const frequency = () => k.record(id).facts.frequency;
  return { ...k, id, holder, frequency };
}

test('a flight that comes into the next own sector is held there, in one step, and stays on the frequency', () => {
  const k = atWork();
  const before = { frequency: k.frequency(), items: k.flight.store.items(k.id).length };
  assert.equal(k.run(120, () => k.holder() === B), true);
  assert.equal(k.record(k.id).facts.control.state, 'HELD');
  assert.equal(k.flight.store.items(k.id).length, before.items + 1);
  assert.deepEqual(k.frequency(), before.frequency);
  assert.ok(k.acOf(k.id).lon >= 30);
  k.run(30);
  assert.equal(k.holder(), B, 'and it stays');
});

test('into the approach the same controller works too it goes by their own word only', () => {
  const k = flyingKit({ sectors: true, fields: [GROUND_FIELD.file], approaches: [{ pos: 'QAP', center: B, lat: 27, lon: 30.8, nm: 25, topFt: 60_000 }] });
  k.work('ann', A, B, 'QAP');
  const id = k.fly({ pos: A, route: ROUTE.slice(1), at: NEAR_B });
  const holder = () => k.record(id).facts.control.values.holder;
  assert.equal(k.run(120, () => holder() === B), true);
  assert.equal(k.run(600, () => k.acOf(id).lon > 30.8), true);
  assert.equal(holder(), B);
  assert.equal(k.flight.commands.enter({ hat: B, sessionHats: [A, B, 'QAP'], subjectId: id, text: 'HO QAP' }).ok, true);
  assert.equal(holder(), 'QAP');
});

test('a player\'s flight goes along too', () => {
  const k = atWork({ player: true });
  assert.equal(k.run(120, () => k.holder() === B), true);
});

test('one with an open offer is left to its controller', () => {
  const k = atWork();
  k.work('ann', A);
  k.work('bob', B);
  k.type(A, k.id, `HO ${B}`);
  k.work('bob');
  k.work('ann', A, B);
  const offered = k.offer(k.id);
  assert.ok(offered);
  k.run(120);
  assert.equal(k.offer(k.id).id, offered.id);
  assert.equal(k.holder(), A);
});

test('nobody\'s combination: every sector its own, and a Center of one Position', () => {
  const k = flyingKit({ sectors: true });
  k.signOn(A, B);
  const id = k.fly({ pos: A, route: ROUTE, at: NEAR_B });
  const west = k.fly({ callsign: 'TEST2', pos: 'CTR_WEST', route: ['WESTA', 'MIDAA'], at: { lat: 35, lon: 29.95 } });
  k.work('bob', 'CTR_WEST', 'CTR_MID');
  k.run(90);
  assert.equal(k.record(id).facts.control.values.holder, A);
  assert.equal(k.record(west).facts.control.values.holder, 'CTR_WEST');
});

/** The flight held by B, still on A's frequency. */
function inB() {
  const k = atWork();
  k.run(120, () => k.holder() === B);
  const { state, values } = k.frequency();
  assert.deepEqual([state, values.position], ['ON_FREQUENCY', A]);
  return k;
}

test('B goes to somebody else: its flights are sent to B', () => {
  const k = inB();
  k.work('ann', A);
  k.work('bob', B);
  k.run(1);
  assert.deepEqual([k.frequency().state, k.frequency().values.position, k.holder()], ['SENT', B, B]);
  assert.equal(k.flight.store.items(k.id).at(-1).source, 'world');
});

test('signed off everywhere: the automatic B has the flight on its frequency', () => {
  const k = inB();
  k.work('ann');
  assert.equal(k.run(5, () => k.frequency().values.position === B && k.frequency().state === 'ON_FREQUENCY'), true);
});

test('a flight whose sector stays with its controller while the frequency\'s goes is sent too, one already there is not', () => {
  const k = inB();
  k.work('ann', B);
  k.work('bob', A);
  k.run(1);
  assert.deepEqual([k.frequency().state, k.frequency().values.position], ['SENT', B]);
  k.type(B, k.id, 'CI');
  const items = k.flight.store.items(k.id).length;
  k.run(10);
  assert.equal(k.flight.store.items(k.id).length, items);
});

test('after a restart nothing is sent before the controllers had time to come back', () => {
  const k = inB();
  k.flight.store.flush?.();
  const again = centersKit({ sectors: true, dir: k.dir, now: k.t.now, wall: k.t.wall });
  const tick = () => again.flight.tickers.find(x => x.name === 'own-sectors').tick();
  tick();
  assert.equal(again.record(k.id).facts.frequency.values.position, A);
  again.t.wall += GRACE_MS;
  tick();
  assert.equal(again.record(k.id).facts.frequency.values.position, B);
});

test('the simulated pilot sent to the new holder checks in there, once', async () => {
  const k = voicesKit({ sectors: true });
  k.work('ann', A, B);
  const id = k.fly({ callsign: 'THY643', pos: A, route: ROUTE, at: NEAR_B });
  k.run(1);
  tune(k, id, A);
  await k.pass(60);
  assert.equal(k.record(id).facts.control.values.holder, B);
  const said = k.texts().length;
  k.work('ann', A);
  k.work('bob', B);
  await k.pass(20);
  assert.equal(k.texts().length, said + 1, JSON.stringify(k.texts()));
  assert.match(k.texts().at(-1), /turkish six four three/i);
});
