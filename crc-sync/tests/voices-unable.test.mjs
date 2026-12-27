// What a pilot says when it cannot do what was typed (src/voices/unable-calls.js; P/CG UNABLE).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { createUnableCalls } = createRequire(import.meta.url)('../src/voices/unable-calls.js');
const flight = { callsign: 'RCH203', facts: {} };

function said(refusal, hats = ['GC']) {
  const pilots = { get: () => flight, positionOf: () => 'GC', isHeard: () => true };
  const saying = { later: () => 0, isTooLate: () => false, wordsOf: () => ({ callsign: 'REACH TWO ZERO THREE' }), onAir() {},
    asSaid: (call, textOf) => { const text = textOf(call, flight); return text && { ...call, text }; } };
  const calls = createUnableCalls({ pilots, saying, settings: { readbackS: [1, 2] } });
  calls.unable('f1', hats, refusal);
  return calls.waiting().map(c => c.text.toLowerCase());
}

test('it says what it cannot do: the taxi route, the parking place, or only unable', () => {
  assert.deepEqual(said({ refusal: 'UNABLE_TAXI', detail: 'N A' }), ['unable taxi via november, alfa, reach two zero three.']);
  assert.deepEqual(said({ refusal: 'UNABLE_STAND', detail: '71' }), ['unable parking seven one, reach two zero three.']);
  assert.deepEqual(said({ refusal: 'PILOT_UNABLE', detail: 'RCH203' }), ['unable, reach two zero three.']);
});

test('nothing for a line the strip did not understand, another flight\'s unable, or one typed by who does not talk to it', () => {
  assert.deepEqual([said({ refusal: 'BAD_ARGS', detail: 'x' }), said({ refusal: 'PILOT_UNABLE', detail: 'RCH999' }), said({ refusal: 'UNABLE_STAND', detail: '71' }, ['AP'])], [[], [], []]);
});
