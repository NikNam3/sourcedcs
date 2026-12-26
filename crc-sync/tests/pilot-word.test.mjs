// The word every transition has for a simulated pilot (src/flight/pilot-word.js, docs/adr/0214), and what CANNOT does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { demo, lamp } from './helpers/flight-kit-fakes.mjs';
import { flyingKit } from './helpers/centers-kit.mjs';

const require = createRequire(import.meta.url);
const { checkPilotTable, pilotWord } = require('../src/flight/pilot-word.js');
const { registry } = require('../src/flight/fact-kit.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');
const { RELATIONS } = require('../src/flight/relations/index.js');
const { suggestFor } = require('../src/flight/suggest/index.js');

test('start-up stops on a transition without its word', () => {
  assert.throws(() => checkPilotTable('speed', { assign: 'FLIES' }, ['assign', 'resume']), /speed.*resume/);
  assert.throws(() => checkPilotTable('speed', { assign: 'MAYBE' }, ['assign']), /speed.*assign.*MAYBE/);
  assert.throws(() => checkPilotTable('speed', { assign: 'FLIES', go: 'SAYS' }, ['assign']), /speed.*go/);
  assert.throws(() => registry('flight', [demo]), /demo.*pilot/);
  assert.doesNotThrow(() => registry('place', [lamp]));
});

test('the words are the design\'s', () => {
  const word = (fact, kind, args = {}) => pilotWord(FLIGHT_FACTS[fact], kind, args, { lookups: {} });
  assert.equal(word('vertical', 'restrict'), 'FLIES');
  assert.equal(word('vertical', 'expect'), 'SAYS');
  assert.equal(word('vertical', 'climbVia'), 'CANNOT');
  assert.equal(word('frequency', 'send', { mode: 'STAYS' }), 'NOTHING');
  assert.equal(word('frequency', 'send', { mode: 'CONTACT' }), 'SAYS');
  const rel = (kind, k, args, role, rule) => pilotWord(RELATIONS[kind], k, args, { role, lookups: { airspace: () => ({ rule }) } });
  assert.equal(rel('visualSep', 'apply', { by: 'pilot' }, 'flight'), 'CANNOT');
  assert.equal(rel('visualSep', 'apply', { by: 'pilot' }, 'traffic'), 'NOTHING');
  assert.equal(rel('visualSep', 'apply', { by: 'tower' }, 'flight'), 'NOTHING');
  assert.equal(rel('follow', 'issue', {}, 'follower'), 'CANNOT');
  assert.equal(rel('follow', 'issue', {}, 'traffic'), 'NOTHING');
  assert.equal(rel('airspaceEntry', 'grant', { airspace: 'IR141' }, 'flight', 'IR'), 'CANNOT');
  assert.equal(rel('airspaceEntry', 'grant', { airspace: 'MOAE' }, 'flight', 'BLOCK'), 'NOTHING');
});

const WEST = 'CTR_WEST';
/** Two flights of one human Center: RCH412 is simulated, the other is a player's. */
function twoFlights() {
  const k = flyingKit();
  k.signOn(WEST);
  const route = ['WESTA', 'WESTB', 'MIDAA'];
  const sim = k.fly({ callsign: 'RCH412', pos: WEST, route, at: { lat: 35, lon: 27 } });
  const player = k.fly({ callsign: 'VIPER1', pos: WEST, route, at: { lat: 35, lon: 27.5 }, player: true });
  k.run(2);
  const ctx = k.flight.lookupsFor;
  const ask = (id) => ({ world: k.flight.store.world(), id, ctx: { now: k.clock.now(), lookups: ctx(k.flight.store.world()), nextId: (p) => `${p}-try` } });
  return { ...k, sim, player,
    suggested: (id) => { const q = ask(id); return suggestFor(q.world, id, WEST, [WEST], q.ctx).map(w => w.text); } };
}

test('a simulated pilot refuses what it cannot fly, a player does not', () => {
  const k = twoFlights();
  for (const text of ['SID', 'STAR', 'OTP 085', 'X IFR', 'CO RH 040']) {
    const { ok, refusal } = k.type(WEST, k.sim, text);
    assert.deepEqual([ok, refusal?.refusal, refusal?.detail], [false, 'PILOT_UNABLE', 'RCH412'], text);
  }
  assert.equal(k.type(WEST, k.player, 'STAR').ok, true);
  assert.equal(k.type(WEST, k.sim, '240').ok, true);
});

test("also when it is the other flight of a player's strip", () => {
  const k = twoFlights();
  assert.equal(k.type(WEST, k.player, 'FORM RCH412').refusal?.refusal, 'PILOT_UNABLE');
  assert.equal(k.type(WEST, k.player, 'MARSA RCH412').refusal?.refusal, 'PILOT_UNABLE');
  assert.deepEqual(k.flight.store.world().relations, {}, 'nothing was made');
  const follow = k.type(WEST, k.player, 'FLW RCH412');
  assert.notEqual(follow.refusal?.refusal, 'PILOT_UNABLE', 'the player follows, the simulated one is only followed');
});

test('nothing is offered that would be refused', () => {
  const k = twoFlights();
  assert.ok(k.suggested(k.player).includes('STAR'));
  assert.ok(!k.suggested(k.sim).includes('STAR'));
  assert.ok(k.suggested(k.sim).includes('RH'));
});
