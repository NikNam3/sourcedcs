// What HANDLER wants done first on deck (src/flight/facts/place/deck-first.js, docs/adr/0239): the words, and what the deck chief makes of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { deckInputs } = require('../src/flight/ship/deck-due.js'), { ordered } = require('../src/flight/ship/deck/crew/schedule.js');

function deck() {
  const k = shipKit({ files: [deckFile({ airWing: WING.slice(0, 8), teams: { tugs: 5 } })] });
  const second = () => { k.at(k.now() + 1000); for (let m = 0; m < 60; m += 1) { const [due] = deckInputs(k.world(), SHIP, k.lookups, k.now()); if (!due) break; assert.equal(k.apply(due).refusal, undefined, JSON.stringify(due).slice(0, 200)); } };
  const say = (kind, args = {}) => k.as('CV_HANDLER', SHIP, 'deckFirst', kind, args);
  second();
  return { k, second, say, first: () => k.fact(SHIP, 'deckFirst').values };
}

test('a jet with nothing to do cannot be first; one that waits can, and it is forgotten once it is done', () => {
  const { k, second, say, first } = deck();
  const side = Object.keys(k.fact(SHIP, 'deckJets').values.jets).find(s => k.fact(SHIP, 'deckJets').values.jets[s].queue === null);
  assert.equal(say('first', { side }).refusal, 'BAD_TRANSITION');
  assert.equal(say('first', { side: '999' }).refusal, 'BAD_TRANSITION');
  assert.equal(k.as('CV_HANDLER', SHIP, 'deckJets', 'lower', { side }).refusal, undefined);
  assert.equal(say('first', { side }).refusal, undefined);
  assert.deepEqual(first().first, [side]);
  second();
  assert.deepEqual(first().first, [side], 'it still waits for its tow');
  for (let i = 0; i < 1500 && first().first.length; i += 1) second();
  assert.deepEqual(first().first, []);
});

test('a FOD walk by hand: once, and the word is over when the deck is walked', () => {
  const { k, second, say, first } = deck();
  assert.equal(say('walk').refusal, undefined);
  assert.equal(say('walk').refusal, 'BAD_TRANSITION');
  second();
  assert.ok(Object.values(k.fact(SHIP, 'deckTeams').values.jobs).some(j => j.kind === 'FOD'));
  let s = 0; for (; s < 1200 && first().walkAskedAt !== null; s += 1) second();
  assert.equal(first().walkAskedAt, null);
  for (let i = 0; i < 20; i += 1) second();
  assert.ok(!Object.values(k.fact(SHIP, 'deckTeams').values.jobs).some(j => j.kind === 'FOD'), 'not again');
});

test('first of all planned work, but not ahead of what is urgent', () => {
  const need = (id, kind, more) => ({ id, kind, about: id, openedAt: 0, dueAt: null, notBefore: 0, frees: [], isFirst: false, ...more });
  assert.deepEqual(ordered([need('T1', 'T'), need('T2', 'T', { openedAt: 9, isFirst: true }), need('G3', 'G', { openedAt: 9 })]).map(x => x.need.id), ['G3', 'T2', 'T1']);
});
