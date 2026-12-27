// The radar identification and frequency facts (STATE-MODEL-PLAN-S1 Task 7; docs/wip/DES-STATE-MODEL.md §5.2
// radarId, frequency; questions.md Q16, Q18; ruling H214: an `FC X` along a route is only the offer, which is the
// engine's business, so `send` here is a plain transition). Every row quotes its paragraph.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';
import { fixtureLookups, INCIRLIK_ROUTES } from './helpers/flight-lookups.mjs';
import { grammarTable } from './helpers/flight-grammar-table.mjs';

const require = createRequire(import.meta.url);
const radarId = require('../src/flight/facts/radar-id.js');
const frequency = require('../src/flight/facts/frequency.js');
const radarGrammar = require('../src/flight/grammar/radar-id.js');
const freqGrammar = require('../src/flight/grammar/frequency.js');
const { hhmmToMs } = require('../src/flight/grammar/time.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { FLIGHT_FACTS } = require('../src/flight/facts/index.js');

const ID_NONE = { identifiedBy: null };
const BY_AP = { identifiedBy: 'AP' };

test('radarId: the transition table', (t) => {
  assert.deepEqual(radarId.initial(), { state: 'NONE', values: ID_NONE });
  factTable(t, radarId, [
    ['5-3-7 a 1', ['NONE', ID_NONE], 'identify', {}, ['IDENTIFIED', BY_AP], { hat: 'AP' }],
    ['5-3-7 a 2', ['TERMINATED', ID_NONE], 'identify', {}, ['IDENTIFIED', BY_AP], { hat: 'AP' }],
    ['5-3-7 a 2', ['CONTACT_LOST', { identifiedBy: 'LC' }], 'identify', {}, ['IDENTIFIED', BY_AP], { hat: 'AP' }],
    ['5-3-7 a; questions.md Q4 a', ['IDENTIFIED', BY_AP], 'identify', {}, 'BAD_TRANSITION', { hat: 'AP' }],
    ['5-3-7 a (identified by a Position)', ['NONE', ID_NONE], 'identify', {}, 'BAD_ARGS', { hat: null }],
    ['5-3-7 b', ['IDENTIFIED', BY_AP], 'lost', {}, ['CONTACT_LOST', BY_AP]],
    ['5-3-7 b', ['NONE', ID_NONE], 'lost', {}, 'BAD_TRANSITION'],
    ['local (automation re-correlation; questions.md Q16)', ['CONTACT_LOST', BY_AP], 'regained', {}, ['IDENTIFIED', BY_AP]],
    ['local', ['IDENTIFIED', BY_AP], 'regained', {}, 'BAD_TRANSITION'],
    ['5-1-9 a', ['IDENTIFIED', BY_AP], 'terminate', {}, ['TERMINATED', ID_NONE]],
    ['5-1-9 b', ['CONTACT_LOST', BY_AP], 'terminate', {}, ['TERMINATED', ID_NONE]],
    ['5-1-9; questions.md Q4 a', ['TERMINATED', ID_NONE], 'terminate', {}, 'BAD_TRANSITION'],
    ['5-4-5', ['IDENTIFIED', BY_AP], 'handedTo', { position: 'LC' }, ['IDENTIFIED', { identifiedBy: 'LC' }]],
    ['5-4-5', ['IDENTIFIED', BY_AP], 'handedTo', { position: 'XYZ' }, 'UNKNOWN_POSITION'],
    ['5-4-5', ['IDENTIFIED', BY_AP], 'handedTo', {}, 'BAD_ARGS'],
    ['5-4-5', ['CONTACT_LOST', BY_AP], 'handedTo', { position: 'LC' }, 'BAD_TRANSITION'],
  ]);
  assert.deepEqual(radarId.writers.identify, { by: 'anyPosition' });
  assert.deepEqual(radarId.writers.terminate, [{ by: 'controlHolder' }, { by: 'world' }]);
  for (const k of ['lost', 'regained', 'handedTo']) assert.deepEqual(radarId.writers[k], { by: 'world' }, k);
});

test('radarId: the grammar', (t) => {
  grammarTable(t, radarGrammar, [
    ['local (radar contact; 5-3-7 a)', 'RC', { kind: 'identify', args: {} }],
    ['local (5-1-9 a)', 'X RC', { kind: 'terminate', args: {} }],
    ['local', 'RC AP', 'BAD_ARGS'],
  ]);
  assert.equal(radarGrammar.fact, 'radarId');
});

const F0 = { position: null, outside: null, mode: null, at: null };
const SENT_GC = { position: 'GC', outside: null, mode: 'CONTACT', at: null };
/** F1 in the world, military or not, and a track. */
/** A flight with that track; the source is an effect's, since the fact leaves a controller's send to effect row 13. */
function flying(military, track, source = 'effect', type = 'F16') {
  const world = emptyWorld();
  world.flights.F1 = { kind: 'flight', id: 'F1', aircraft: { type, wake: 'L', equipment: null, military }, facts: {} };
  return { subjectId: 'F1', world, lookups: fixtureLookups({ track: () => track }), source };
}
const LOW = { airborne: true, aglFt: 2000, turning: false, highAltApproach: false, belowMissedAlt: false };
const HIGH = { ...LOW, aglFt: 3000 };

test('4-7-4 is not for a change to a Position at a ship (CV NATOPS 5.13, 6.2)', () => {
  const ctx = flying(true, LOW), atShip = { ...ctx, lookups: { ...ctx.lookups, shipsOf: (p) => (p === 'LC' ? ['CVN72'] : []) } };
  const send = (c, position) => frequency.transitions.send(frequency.initial(), { position, mode: 'CONTACT' }, c);
  assert.deepEqual([send(atShip, 'LC').state, send(atShip, 'GC').refusal, send(ctx, 'LC').refusal], ['SENT', 'FREQ_CHANGE_RESTRICTED', 'FREQ_CHANGE_RESTRICTED']);
});

test('frequency: send (2-1-17) and the military restrictions (4-7-4, 3-9-3 b 2, 10-1-7)', (t) => {
  assert.deepEqual(frequency.initial(), { state: 'NONE', values: F0 });
  const at = { atFix: 'TARSU' };
  factTable(t, frequency, [
    ['2-1-17', ['NONE', F0], 'send', { position: 'GC', mode: 'CONTACT' }, ['SENT', SENT_GC]],
    ['2-1-17 e', ['NONE', F0], 'send', { position: 'GC', mode: 'MONITOR' }, ['ON_FREQUENCY', { position: 'GC', mode: 'MONITOR' }]],
    ['4-7-3; H199 (the frequency stays: nothing to call)', ['ON_FREQUENCY', SENT_GC], 'send', { position: 'LC', mode: 'STAYS' },
      ['ON_FREQUENCY', { position: 'LC', mode: 'STAYS' }]],
    ['2-1-17; H212 (advisory frequency)', ['ON_FREQUENCY', SENT_GC], 'send', { outside: 'ADVISORY', mode: 'CONTACT' },
      ['SENT', { position: null, outside: 'ADVISORY' }]],
    ['2-1-17 b 3', ['NONE', F0], 'send', { position: 'AP', mode: 'CONTACT', at }, ['SENT', { position: 'AP', at }]],
    ['2-1-17; questions.md Q18 (when picks the route, not stored)', ['NONE', F0], 'send',
      { position: 'AP', mode: 'CONTACT', when: 'GO_AROUND' }, ['SENT', { position: 'AP', at: null }]],
    ['2-1-17; questions.md Q4 a (with args: a new instruction)', ['SENT', SENT_GC], 'send', { position: 'LC', mode: 'CONTACT' },
      ['SENT', { position: 'LC' }]],
    ['2-1-17', ['NONE', F0], 'send', { position: 'XYZ', mode: 'CONTACT' }, 'UNKNOWN_POSITION'],
    ['2-1-17', ['NONE', F0], 'send', { position: 'GC', outside: 'ADVISORY', mode: 'CONTACT' }, 'BAD_ARGS'],
    ['2-1-17', ['NONE', F0], 'send', { mode: 'CONTACT' }, 'BAD_ARGS'],
    ['2-1-17', ['NONE', F0], 'send', { position: 'GC', mode: 'SHOUT' }, 'BAD_ARGS'],
    ['2-1-17', ['NONE', F0], 'send', { position: 'GC' }, 'BAD_ARGS'],
    ['2-1-17 b 3', ['NONE', F0], 'send', { position: 'GC', mode: 'CONTACT', at: { atFix: 'TARSU', atTime: 1 } }, 'BAD_ARGS'],
    ['2-1-17 b 3', ['NONE', F0], 'send', { position: 'GC', mode: 'CONTACT', at: 'TARSU' }, 'BAD_ARGS'],
    ['2-1-17; questions.md Q18', ['NONE', F0], 'send', { position: 'GC', mode: 'CONTACT', when: 'LATER' }, 'BAD_ARGS'],
    ['4-7-4, 3-9-3 b 2 (below 2,500 above the surface)', ['ON_FREQUENCY', SENT_GC], 'send', { position: 'AP', mode: 'CONTACT' },
      'FREQ_CHANGE_RESTRICTED', flying(true, LOW)],
    ['4-7-4 (in a turn)', ['ON_FREQUENCY', SENT_GC], 'send', { position: 'AP', mode: 'CONTACT' }, 'FREQ_CHANGE_RESTRICTED',
      flying(true, { ...HIGH, turning: true })],
    ...['C130', 'C17', 'K35R'].map(type => ['4-7-4 (single-piloted turbojets only)', ['ON_FREQUENCY', SENT_GC], 'send', { position: 'AP', mode: 'CONTACT' }, ['SENT'],
      flying(true, { ...HIGH, turning: true }, 'effect', type)]),
    ['4-7-4 (after a high altitude approach begins)', ['ON_FREQUENCY', SENT_GC], 'send', { position: 'AP', mode: 'CONTACT' },
      'FREQ_CHANGE_RESTRICTED', flying(true, { ...HIGH, highAltApproach: true })],
    ['4-7-4 (missed approach, before the missed approach altitude)', ['ON_FREQUENCY', SENT_GC], 'send',
      { position: 'AP', mode: 'MONITOR' }, 'FREQ_CHANGE_RESTRICTED', flying(true, { ...HIGH, belowMissedAlt: true })],
    ['4-7-4', ['ON_FREQUENCY', SENT_GC], 'send', { position: 'AP', mode: 'CONTACT' }, ['SENT'], flying(true, HIGH)],
    ['4-7-4; M15 (a controller\'s send: effect row 13 decides)', ['ON_FREQUENCY', SENT_GC], 'send', { position: 'AP', mode: 'CONTACT' },
      ['SENT'], flying(true, LOW, 'controller')],
    ['3-9-3 (departure frequency before takeoff: on the ground never)', ['ON_FREQUENCY', SENT_GC], 'send',
      { position: 'LC', mode: 'CONTACT' }, ['SENT'], flying(true, { ...LOW, airborne: false, aglFt: 0 })],
    ['4-7-4 (military only)', ['ON_FREQUENCY', SENT_GC], 'send', { position: 'AP', mode: 'CONTACT' }, ['SENT'], flying(false, LOW)],
    ['4-7-4; questions.md Q4 c (no track proves nothing)', ['ON_FREQUENCY', SENT_GC], 'send', { position: 'AP', mode: 'CONTACT' },
      ['SENT'], flying(true, null)],
    ['4-7-3, 4-7-4 (stays is no change)', ['ON_FREQUENCY', SENT_GC], 'send', { position: 'LC', mode: 'STAYS' },
      ['ON_FREQUENCY'], flying(true, LOW)],
  ]);
});

test('frequency: confirm, lost, regained', (t) => {
  const LOST = { ...SENT_GC };
  factTable(t, frequency, [
    ['2-1-15 a 2; local (DES §5.8)', ['SENT', SENT_GC], 'confirm', {}, ['ON_FREQUENCY', SENT_GC]],
    ['2-1-15 a 2; local', ['NONE', F0], 'confirm', {}, 'BAD_TRANSITION'],
    ['2-1-15 a 2; questions.md Q4 a', ['ON_FREQUENCY', SENT_GC], 'confirm', {}, 'BAD_TRANSITION'],
    ['5-2-4', ['ON_FREQUENCY', SENT_GC], 'lost', { cause: '7600' }, ['LOST', SENT_GC]],
    ['2-1-17 c', ['SENT', SENT_GC], 'lost', { cause: 'noContact' }, ['LOST', SENT_GC]],
    ['2-1-17 c, 5-2-4; questions.md Q4 a', ['LOST', LOST], 'lost', { cause: '7600' }, ['LOST']],
    ['2-1-17 c', ['SENT', SENT_GC], 'lost', { cause: 'quiet' }, 'BAD_ARGS'],
    ['2-1-17 c', ['SENT', SENT_GC], 'lost', {}, 'BAD_ARGS'],
    ['10-4-4', ['LOST', LOST], 'regained', {}, ['ON_FREQUENCY', SENT_GC]],
    ['10-4-4', ['SENT', SENT_GC], 'regained', {}, 'BAD_TRANSITION'],
  ]);
  assert.deepEqual(frequency.writers.send, [{ by: 'controlHolder' }, { by: 'world' }]);
  assert.deepEqual(frequency.writers.confirm, [{ by: 'frequencyAddressee' }, { by: 'world' }]);
  assert.deepEqual(frequency.writers.lost, [{ by: 'controlHolder' }, { by: 'world' }]);
  assert.deepEqual(frequency.writers.regained, { by: 'controlHolder' });
  assert.match(frequency.persist.check({ state: 'SENT', values: { ...SENT_GC, mode: 'SHOUT' } }), /mode/);
  // DES §5.9 (final review 1 #6): SENT is a CONTACT to exactly one receiver; a mode goes with a receiver.
  assert.match(frequency.persist.check({ state: 'SENT', values: F0 }), /mode|SENT/);
  assert.match(frequency.persist.check({ state: 'SENT', values: { ...SENT_GC, outside: 'ADVISORY' } }), /Position and an outside/);
  assert.match(frequency.persist.check({ state: 'SENT', values: { ...SENT_GC, mode: 'MONITOR' } }), /SENT is a CONTACT/);
  assert.match(frequency.persist.check({ state: 'NONE', values: SENT_GC }), /NONE/);
  assert.match(frequency.persist.check({ state: 'ON_FREQUENCY', values: { ...F0, mode: 'MONITOR' } }), /mode without a receiver/);
  assert.equal(frequency.persist.check({ state: 'LOST', values: F0 }), null);
});

test('frequency: the grammar (questions.md Q5, Q18)', (t) => {
  const now = 20_000 * 86_400_000 + 12 * 3_600_000;
  const lso = fixtureLookups({ routes: (from) => [...INCIRLIK_ROUTES.filter(r => r.from === from),
    { from: 'LC', outside: 'LSO', flow: 'inbound', controlAt: { atFix: 'TARSU' } }] });
  grammarTable(t, freqGrammar, [
    ['2-1-17', 'FC GC', { kind: 'send', args: { position: 'GC', mode: 'CONTACT' } }],
    ['2-1-17', '  fc   ap ', { kind: 'send', args: { position: 'AP', mode: 'CONTACT' } }],
    ['2-1-17 b 3', 'FC AP @TARSU', { kind: 'send', args: { position: 'AP', mode: 'CONTACT', at: { atFix: 'TARSU' } } }],
    ['2-1-17 b 3', 'FC AP @120', { kind: 'send', args: { position: 'AP', mode: 'CONTACT', at: { atAltFt: 12000 } } }],
    ['2-1-17 b 3', 'FC AP @1210', { kind: 'send', args: { position: 'AP', mode: 'CONTACT', at: { atTime: hhmmToMs('1210', now) } } }],
    ['2-1-17; questions.md Q18 (GA → when GO_AROUND)', 'FC AP GA', { kind: 'send', args: { position: 'AP', mode: 'CONTACT', when: 'GO_AROUND' } }],
    ['2-1-17; questions.md Q18', 'FC LC SFA', { kind: 'send', args: { position: 'LC', mode: 'CONTACT', when: 'SFA' } }, { hat: 'AP' }],
    ['5-1-9 b; H212 (advisory frequency)', 'FC ADV', { kind: 'send', args: { outside: 'ADVISORY', mode: 'CONTACT' } }],
    ['H213; questions.md Q18 (an outside agency a route names)', 'FC LSO', { kind: 'send', args: { outside: 'LSO', mode: 'CONTACT' } },
      { lookups: lso }],
    ['2-1-17; questions.md Q18', 'FC LSO', 'UNKNOWN_POSITION'],
    ['2-1-17; questions.md Q18', 'FC XYZ', 'UNKNOWN_POSITION'],
    ['2-1-17', 'FC', 'BAD_ARGS'],
    ['2-1-17 b 3; questions.md Q5', 'FC AP @NOWHERE', 'UNKNOWN_FIX'],
    ['2-1-17 b 3', 'FC AP @TARSU @KEMER', 'BAD_ARGS'],
    ['2-1-17', 'FC AP NR', 'BAD_ARGS'],
    ['2-1-17 e', 'MON GC', { kind: 'send', args: { position: 'GC', mode: 'MONITOR' } }],
    ['2-1-17 e', 'MON GC @TARSU', 'BAD_ARGS'],
    ['2-1-17 e', 'MON', 'BAD_ARGS'],
    ['local (check-in confirmed; DES §5.8)', 'CI', { kind: 'confirm', args: {} }],
    ['local', 'CI GC', 'BAD_ARGS'],
  ], { now });
  assert.equal(freqGrammar.fact, 'frequency');
});

test('radarId and frequency are registered flight facts', () => {
  assert.equal(FLIGHT_FACTS.radarId, radarId);
  assert.equal(FLIGHT_FACTS.frequency, frequency);
});
