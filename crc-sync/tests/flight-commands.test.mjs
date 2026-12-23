// The commands (src/flight-runtime/commands.js): the one way to type on a strip, for the wire and for every writer that
// is no client (the automatic controller, the traffic). The wire's own tests cover each command through its message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { wireKit } from './helpers/flight-wire-kit.mjs';
import { fixtureLookups } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { createCommands } = require('../src/flight-runtime/commands.js');

const HAT = 'CD';
const BY = Object.freeze({ hat: HAT, sessionHats: [HAT] });
const IFR = Object.freeze({ rules: 'IFR', airborne: false });

/** A wire kit and the commands over the same store. */
function kitWithCommands() {
  const w = wireKit();
  const lookupsFor = () => fixtureLookups({ filedPlan: () => ({ departure: 'LTAG', destination: null }), staffed: (p) => w.kit.staffed.has(p) });
  const commands = createCommands({ store: w.store, directory: w.kit.directory, planLink: w.planLink, codes: w.kit.codeAllocator,
    lookupsFor, clock: { now: () => w.kit.t.now }, feed: w.feed });
  return { w, commands };
}

test('a command makes the same history item as the same text over the wire, and the clients get its delta', () => {
  const typed = kitWithCommands();
  const alice = typed.w.session('alice', [HAT]);
  typed.w.ok(alice, 'flight-create', { hat: HAT, callsign: 'VIPER11', ...IFR });
  const f = typed.w.flightNamed('VIPER11').id;
  const ack = typed.w.ok(alice, 'flight-entry', typed.w.entry(HAT, f, '120')).ack;

  const { w, commands } = kitWithCommands();
  const watcher = w.session('alice', [HAT]);
  const made = commands.create({ ...BY, callsign: 'VIPER11', ...IFR });
  assert.equal(made.ok, true);
  assert.equal(made.flightId, f, 'a create names its flight');
  w.deliver(w.outside.splice(0));
  const out = commands.enter({ ...BY, subjectId: made.flightId, text: '120' });
  assert.deepStrictEqual(out, { ok: true, itemId: ack.itemId });
  assert.deepStrictEqual(w.store.items(f).at(-1), typed.w.store.items(f).at(-1));

  const [delta] = w.deliver(w.outside.splice(0)).get(watcher);
  assert.equal(delta.type, 'flight-delta');
  assert.equal(delta.records.updated[0].facts.vertical.values.alt, 120);
  assert.deepStrictEqual(delta.items.map(i => i.id), [out.itemId]);
});

test('a hand-made IFR flight gets a code, and gives it back when refused', () => {
  const { w, commands } = kitWithCommands();
  const first = commands.create({ ...BY, callsign: 'VIPER11', ...IFR });
  const { beacon } = w.store.world().flights[first.flightId];
  assert.match(beacon, /^[0-7]{4}$/);
  assert.equal(w.kit.codeAllocator.holderOf(beacon), first.flightId);
  const held = w.kit.codeAllocator.snapshot().length;
  const again = commands.create({ ...BY, callsign: 'VIPER11', ...IFR });
  assert.equal(again.ok, false);
  assert.equal(again.refusal.refusal, 'CALLSIGN_IN_USE');
  assert.equal(again.flightId, undefined);
  assert.equal(w.kit.codeAllocator.snapshot().length, held, 'the second code went back');
  assert.equal(w.kit.codeAllocator.recentlyReleased.length, 1);
  commands.create({ ...BY, callsign: 'VIPER12', rules: 'VFR', airborne: false });
  assert.equal(w.kit.codeAllocator.snapshot().length, held, 'no code for a VFR flight');
});

test('a command on an unknown subject is refused as the wire refuses it', () => {
  const { commands } = kitWithCommands();
  for (const out of [commands.enter({ ...BY, subjectId: 'f999', text: '120' }), commands.bind({ ...BY, subjectId: 'f999', trackId: null }),
    commands.view({ ...BY, subjectId: 'f999', marks: { order: 1 } })]) {
    assert.deepStrictEqual([out.ok, out.refusal.refusal], [false, 'UNKNOWN_SUBJECT']);
  }
});
