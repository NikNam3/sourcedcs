'use strict';

// What to try on a ship's flight deck (candidates.js by ship-words.js). A jet is named after the word, so each word is tried with one jet that could
// take it: a try for each jet of the wing would be hundreds a question.

const { isIdle } = require('../ship/deck/room.js');

const TRY_DEG = [90, 91];

/** @param {{ facts }} ship @param {object|null} handled her deckPlan (directory-ships.js) @param {{ side, unit }[]} pilots those with a side number on her deck @returns {object[]} Candidate[] */
function deckWords({ facts }, handled, pilots = []) {
  if (!handled?.orders) return [];
  const { first: firsts, walkAskedAt, remove } = facts.deckFirst.values, { setFor, jets } = facts.deckJets.values, sides = Object.keys(jets), first = (is) => sides.find(s => is(jets[s]));
  const still = first(isIdle), below = first(j => j.state === 'HANGAR'), going = first(j => j.queue !== null || j.state === 'TOWED'), marked = first(j => j.mark !== null);
  const open = (word, side, more = '') => (side === undefined ? [] : [{ text: `${word} `, open: true, sample: `${word} ${side}${more}` }]);
  const place = still && Object.keys(handled.plan.places).find(n => !sides.some(s => jets[s].at && Math.hypot(jets[s].at.f - handled.plan.places[n][0], jets[s].at.r - handled.plan.places[n][1]) < 12));
  const leaves = pilots.find(p => remove[p.unit] !== undefined)?.side, stays = pilots.find(p => remove[p.unit] === undefined)?.side;
  return [...open('REMOVE', stays), ...open('X REMOVE', leaves), ...(handled.teams ? open('AGAIN', pilots.find(p => sides.some(s => jets[s].state === 'OUT' && jets[s].unit === p.unit))?.side) : []), ...['LAUNCH', 'RECOVERY', 'BOTH'].filter(s => s !== setFor).map(s => ({ text: `RESPOT ${s}` })), { text: 'DECK AUTO' }, { text: 'DECK HAND' },
    ...(handled.teams ? [{ text: walkAskedAt === null ? 'FODWALK' : 'X FODWALK' }, ...open('FIRST', sides.find(s => s !== firsts[0] && (jets[s].queue !== null || jets[s].state === 'TOWED' || facts.deckTeams.values.needs[s]?.length))), ...(firsts.length ? open('X FIRST', firsts[0]) : [])] : []),
    ...(place ? open('TOW', still, ` ${place}`) : []), ...open('TOWSTOP', going), ...open('TURN', still, ` ${TRY_DEG.find(h => h !== jets[still]?.at.h)}`), ...open('LOWER', still), ...open('RAISE', below), ...open('AWAY', still),
    ...open('SPARE', still ?? below), ...open('DOWN', still ?? below), ...(marked ? [{ text: `X ${jets[marked].mark} `, open: true, sample: `X ${jets[marked].mark} ${marked}` }] : [])];
}

module.exports = { deckWords };
