'use strict';

// The typed words of a ship's flight deck, on the ship (facts/place/deck-jets.js, deck-crew.js; short, local words). A jet is its side number.
//   TOW 403 BS1 · TOW 403 122/15/229     to a parking place by its name, or to metres ahead / metres right / degrees from the bow
//   TOWSTOP 403 · TURN 403 90            it stands where it is; it turns on the spot
//   LOWER 403 · RAISE 403 · AWAY 403     down, up, or off the deck at once: a player waits for its spot
//   SPARE 403 · DOWN 403 · X SPARE · X DOWN   ready for a pilot whose jet breaks; broken
//   RESPOT LAUNCH|RECOVERY|BOTH          the deck is set for that · DECK AUTO|HAND   the system works it, or HANDLER alone
//   FIRST 403 · X FIRST 403              its tow, fuel and weapons before all other planned work · FODWALK · X FODWALK
//   REMOVE 304 · X REMOVE 304            a pilot's aircraft: he is warned, and a minute later it is taken off the deck · AGAIN 304   the crew begins anew with him

const { grammarOf, missingWord, noMoreThan, extraWord } = require('./words.js');
const { placeAt } = require('../ship/deck/geometry.js');

const SIDE = 'side number';
const SPOT = /^(-?\d{1,3})\/(-?\d{1,3})\/(-?\d{1,3})$/;
const oneJet = (kind, more = {}) => (words) => missingWord(words, 1, SIDE) ?? noMoreThan(words, 2) ?? { kind, args: { side: words[1], ...more } };

function tow(words, ctx) {
  const wrong = missingWord(words, 1, SIDE) ?? missingWord(words, 2, 'place') ?? noMoreThan(words, 3);
  if (wrong) return wrong;
  const numbers = SPOT.exec(words[2])?.slice(1).map(Number), plan = ctx.lookups.deckPlanOf(ctx.subjectId)?.plan;
  const to = numbers ? { f: numbers[0], r: numbers[1], h: numbers[2] } : plan && placeAt(plan, words[2]);
  return to ? { kind: 'tow', args: { side: words[1], to } } : extraWord(words[2]);
}
function turn(words) {
  const wrong = missingWord(words, 1, SIDE) ?? missingWord(words, 2, 'degrees') ?? noMoreThan(words, 3);
  return wrong ?? (/^\d{1,3}$/.test(words[2]) ? { kind: 'turn', args: { side: words[1], h: Number(words[2]) } } : extraWord(words[2]));
}
const respot = (words) => missingWord(words, 1, 'LAUNCH, RECOVERY or BOTH') ?? noMoreThan(words, 2) ?? { kind: 'respot', args: { setFor: words[1] } };

const alone = (kind) => (words) => noMoreThan(words, 1) ?? { kind, args: {} };
const CREW = Object.freeze({ AUTO: 'auto', HAND: 'hand' });
const crew = (words) => missingWord(words, 1, 'AUTO or HAND') ?? noMoreThan(words, 2)
  ?? (Object.hasOwn(CREW, words[1]) ? { kind: CREW[words[1]], args: {} } : extraWord(words[1]));

module.exports = {
  deckJets: grammarOf('deckJets', { '^TOW$': tow, '^TOWSTOP$': oneJet('stop'), '^TURN$': turn, '^LOWER$': oneJet('lower'), '^RAISE$': oneJet('raise'), '^AWAY$': oneJet('open'),
    '^SPARE$': oneJet('mark', { mark: 'SPARE' }), '^DOWN$': oneJet('mark', { mark: 'DOWN' }), '^X (SPARE|DOWN)$': oneJet('mark', { mark: null }), '^RESPOT$': respot }),
  deckCrew: grammarOf('deckCrew', { '^DECK$': crew }),
  deckFirst: grammarOf('deckFirst', { '^FIRST$': oneJet('first'), '^X FIRST$': oneJet('later'), '^FODWALK$': alone('walk'), '^X FODWALK$': alone('noWalk'),
    '^REMOVE$': oneJet('remove'), '^X REMOVE$': oneJet('keep'), '^AGAIN$': oneJet('again') }),
};
