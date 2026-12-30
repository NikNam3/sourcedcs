'use strict';

// What to try on a ship and on her catapults (candidates.js; the engine keeps what is allowed now). An open word's sample is a
// value other than the one that stands, so that it changes something. DIV is typed only: no lookup names an airport to try it with.

const { KINDS, isOver, lands } = require('../ship/windows.js');
const { waitingFor } = require('../ship/waiting.js');
const { LIMITS } = require('../ship/limits.js');
const { formationsOf } = require('../ship/formations.js');
const { WINDOW_WORDS, CONFIRM } = require('../grammar/air-plan.js');

const { deckWords } = require('./deck-words.js');
const { shipAircraftOf } = require('../ship-aircraft/reads.js');

const closed = (...texts) => texts.map(text => ({ text }));
const open = (text, sample) => ({ text, open: true, sample: `${text}${sample}` });
const otherThan = (value, usual) => (value === usual ? usual + 1 : usual);

function windowWords(w, sure, most) {
  return [...(lands(w) && most > 0 ? [open(`${WINDOW_WORDS.change} ${w.id} T`, w.tankers === 0 ? 1 : 0)] : []), open(`${WINDOW_WORDS.change} ${w.id} `, `${otherThan(w.minutes, LIMITS.usualMinutes[w.kind])}M`),
    ...closed(`${WINDOW_WORDS.close} ${w.id}${sure}`, `${WINDOW_WORDS.cancel} ${w.id}${sure}`)];
}

/** Who steers her and how her escorts stand: nothing for a ship nobody steers. CFM in the sample: it is a question of the course, not of the deck. */
function steerWords({ id, facts }, world, steering) {
  if (!steering) return [];
  const { courseDeg, formation, stations, guard } = facts.shipOrder.values;
  const [usual] = Object.keys(steering.formations);
  const escorts = Object.keys(steering.escorts);
  return [open('HELM ', `${courseDeg === 90 ? '180' : '090'} ${CONFIRM}`), ...closed('X HELM'),
    ...closed(...Object.keys(formationsOf(world, id, steering)).filter(n => n !== (stations === null ? usual : formation)).map(n => `FORM ${n}`)),
    ...escorts.map(e => ({ text: `STN ${e} `, open: true, sample: `STN ${e} 000/10` })), ...closed(...escorts.filter(e => e !== guard).map(e => `GUARD ${e}`), 'X GUARD'),
    open('SAVE ', 'X'), ...closed(...Object.keys(facts.ownFormations.values.saved).map(n => `X SAVE ${n}`))];
}

/** The pilots on her deck HANDLER can name. */
const pilotsOn = (world, id, lookups) => { const here = lookups.deckUnits(id)?.here ?? []; return shipAircraftOf(world, id).filter(a => a.unit !== null && here.some(u => u.unit === a.unit)).map(a => ({ side: a.side ?? a.id, unit: a.unit })); };

/** @param {object} ship the ship's place record @param {object} world @param {object} lookups @returns {object[]} Candidate[] */
function shipWords({ id, facts }, world, lookups) {
  const { until, minWindKt } = facts.landingArea.values;
  return [...closed('PREP', 'RDY'), open('FOUL ', until === null ? 5 : 6), open('MINWIND ', otherThan(minWindKt, LIMITS.minWindKt.usual)),
    ...facts.airPlan.values.windows.filter(w => !isOver(w)).flatMap(w => windowWords(w, waitingFor(world, id, w).length > 0 ? ` ${CONFIRM}` : '', lookups.tankersMax(id))),
    ...KINDS.flatMap(kind => [...closed(`WIN ${kind}`), open(`WIN ${kind} `, `${LIMITS.usualMinutes[kind]}M`)]),
    ...closed(...[1, 2, 3].map(n => `CASE ${n}`), ...[1, 2, 3].map(n => `LCASE ${n}`)),
    open('MRAD ', otherThan(facts.shipNumbers.values.marshalDeg, 180)), open('DRAD ', otherThan(facts.shipNumbers.values.departureDeg, 180)), ...closed('X MRAD', 'X DRAD'),
    ...closed(...facts.shipNumbers.values.divertFields.map(f => `X DIV ${f}`)),
    open('DELTA ', (facts.delta.values.minutes ?? LIMITS.deltaMin.min) + 2), ...steerWords({ id, facts }, world, lookups.steeringOf(id)), ...deckWords({ facts }, lookups.deckPlanOf(id), pilotsOn(world, id, lookups))];
}

const catapultWords = () => closed('LCH', 'SEC');

module.exports = { closed, open, otherThan, shipWords, catapultWords };
