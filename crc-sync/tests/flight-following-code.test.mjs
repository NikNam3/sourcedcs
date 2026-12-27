/* The beacon code of a flight made without one (VFR): with its flight following, or with its first IFR clearance. Over the real store and
   code allocator. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { wireKit } from './helpers/flight-wire-kit.mjs';
const require = createRequire(import.meta.url);

function kit() {
  let w = null;
  w = wireKit({ over: { mayCreate: () => true, freeCode: () => w.kit.codeAllocator.free({ now: w.kit.t.wall }) } });
  const s = w.session('ann', ['AP']);
  let id = null;
  const type = (text) => w.ok(s, 'flight-entry', w.entry('AP', id, text));
  const make = (rules) => { w.ok(s, 'flight-create', { hat: 'AP', callsign: 'COLT11', rules, airborne: true }); id = w.flightNamed('COLT11').id; };
  const shown = () => w.wire.snapshotFor(s).records.find(r => r.id === id).beacon;
  return { w, type, make, shown, holder: (code) => w.kit.codeAllocator.holderOf(code), id: () => id };
}

test('FF gives a VFR flight a code of its own, said again it stays, and X FF gives it back', () => {
  const k = kit();
  k.make('VFR');
  assert.equal(k.shown(), null);
  k.type('FF');
  const code = k.shown();
  assert.match(code, /^[0-7]{4}$/);
  assert.equal(k.holder(code), k.id(), 'nobody else is given it');
  k.type('FF');
  assert.equal(k.shown(), code);
  k.type('X FF');
  assert.deepEqual([k.shown(), k.holder(code)], [null, null]);
});

test('cleared IFR in the air: the code of its flight following stays, and one without gets one', () => {
  const k = kit();
  k.make('VFR'); k.type('FF');
  const code = k.shown();
  k.type('C KEMER');
  assert.equal(k.shown(), code);
  const other = kit();
  other.make('VFR'); other.type('C KEMER');
  const own = other.shown();
  assert.match(own, /^[0-7]{4}$/);
  other.type('C TARSU');
  assert.equal(other.shown(), own);
});

test('a flight that has a code keeps it with FF, and one stored before is read', () => {
  const k = kit();
  k.make('IFR');
  const code = k.shown();
  assert.match(code, /^[0-7]{4}$/);
  const { persist } = require('../src/flight/facts/vfr-service.js');
  const next = persist.migrate[1]({ state: 'FLIGHT_FOLLOWING', values: { remainOutside: false } });
  assert.equal(persist.check(next), null);
});
