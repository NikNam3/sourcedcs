'use strict';

// The typed words that change a ship aircraft's record itself, not a fact of it (ship-aircraft/change.js, end.js; ADR 0220). parse
// answers `{ link: { … } }`, `{ rename: { callsign } }` or `{ end: { reason } }`, the subject left to entry-input.js.
//   LINK <CALLSIGN> · X LINK    the flight it flies as, or none         SIDE 405   its side number
//   CS CHEVY11                  its flight's callsign (rename.js)
//   BINGO                       it goes to its divert field

const { refuse, isRefusal } = require('../refusal.js');
const { noMoreThan, missingWord, grammarOf } = require('./words.js');
const { flightCalled } = require('./relations.js');

const alone = (answer) => (words) => noMoreThan(words, 1) ?? answer;

function link(words, ctx) {
  const wrong = missingWord(words, 1, 'callsign') ?? noMoreThan(words, 2);
  if (wrong) return wrong;
  const flightId = flightCalled(words[1], ctx.world);
  return isRefusal(flightId) ? flightId : { link: { flightId } };
}

function side(words) {
  const wrong = missingWord(words, 1, 'side number') ?? noMoreThan(words, 2);
  if (wrong) return wrong;
  return /^\d{1,3}$/.test(words[1]) ? { link: { side: words[1] } } : refuse('BAD_ARGS', { detail: `not a side number: ${words[1]}` });
}

const callsign = (words) => missingWord(words, 1, 'callsign') ?? noMoreThan(words, 2) ?? { rename: { callsign: words[1] } };

const { tokens, parse } = grammarOf(undefined, { '^LINK$': link, '^X LINK$': alone({ link: { flightId: null } }), '^SIDE$': side, '^CS$': callsign,
  '^BINGO$': alone({ end: { reason: 'DIVERTED' } }) });

module.exports = Object.freeze({ name: 'shipAircraft', on: 'shipAircraft', tokens, parse });
