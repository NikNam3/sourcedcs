/* The thread that looks for places and ways on a flight deck (src/flight-runtime/ships/deck/thinker.js; docs/adr/0235). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { createThinker, createThread } = require('../src/flight-runtime/ships/deck/thinker.js');
const { answerTo } = require('../src/flight/ship/deck/thoughts.js');
const { deckOf } = require('../src/flight/ship/deck/room.js');
const { deckInputs } = require('../src/flight/ship/deck-due.js');

const plain = (v) => JSON.parse(JSON.stringify(v));
const until = async (get, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = get(); if (v) return v; await new Promise(r => { setTimeout(r, 5); }); } return assert.fail('no answer'); };

function deck() {
  const k = shipKit({ files: [deckFile()] });
  k.lookups.deckUnits = () => ({ here: [], left: [] });
  for (let n = 0; n < 10; n += 1) { const [due] = deckInputs(k.world(), SHIP, k.lookups, k.now()); if (due) k.apply(due); }
  return deckOf(k.world(), SHIP, k.lookups);
}

test('the thread answers what is worked out here, and the server goes on meanwhile', async (t) => {
  const warned = [], thread = createThread({ warn: w => warned.push(w) }), thinker = createThinker(thread), at = deck();
  t.after(() => thread.close());
  at.setFor = 'BOTH';
  const begin = performance.now();
  assert.equal(thinker.of(SHIP, 'layout', at), null, 'not yet');
  assert.ok(performance.now() - begin < 200, 'nobody waits for it');
  const answer = await until(() => thinker.of(SHIP, 'layout', at));
  assert.deepEqual(plain(answer), plain(answerTo('layout', at, {})));
  assert.ok(answer.length > 5);
  assert.deepEqual(warned, []);
});

test('an answer for another deck is not used, but may be shown; a question that breaks is said and stops nothing', async (t) => {
  const warned = [], thread = createThread({ warn: w => warned.push(w) }), thinker = createThinker(thread), at = deck();
  t.after(() => thread.close());
  const minutes = await until(() => thinker.of(SHIP, 'minutes', at));
  assert.ok(minutes.RECOVERY > 0);
  const other = { ...at, setFor: 'RECOVERY' };
  assert.equal(thinker.of(SHIP, 'minutes', other), null);
  assert.deepEqual(thinker.of(SHIP, 'minutes', { ...at, setFor: 'BOTH' }, {}, { isOldGood: true }), minutes);
  assert.equal(thinker.of(SHIP, 'end', at, { side: '403' }), null);
  thread.run({ question: 'nothing', deck: at, args: {} }, () => {});
  await until(() => warned.length > 0);
  assert.match(warned[0], /nothing/);
  assert.ok(await until(() => thinker.of(SHIP, 'layout', at)));
});
