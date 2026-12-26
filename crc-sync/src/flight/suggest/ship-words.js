'use strict';

// What to try on a ship and on her catapults (candidates.js; the engine keeps what is allowed now). An open word's sample is a
// value other than the one that stands, so that it changes something.

const { KINDS, isOver } = require('../ship/windows.js');
const { LIMITS } = require('../ship/limits.js');
const { WINDOW_WORDS } = require('../grammar/air-plan.js');

const closed = (...texts) => texts.map(text => ({ text }));
const open = (text, sample) => ({ text, open: true, sample: `${text}${sample}` });
const otherThan = (value, usual) => (value === usual ? usual + 1 : usual);

function windowWords(w) {
  return [open(`${WINDOW_WORDS.change} ${w.id} `, `${otherThan(w.minutes, LIMITS.usualMinutes[w.kind])}M`),
    ...closed(`${WINDOW_WORDS.close} ${w.id}`, `${WINDOW_WORDS.cancel} ${w.id}`)];
}

/** @param {object} ship the ship's place record @returns {object[]} Candidate[] */
function shipWords({ facts }) {
  const { until, minWindKt } = facts.landingArea.values;
  return [...closed('PREP', 'RDY'), open('FOUL ', until === null ? 5 : 6), open('MINWIND ', otherThan(minWindKt, LIMITS.minWindKt.usual)),
    ...facts.airPlan.values.windows.filter(w => !isOver(w)).flatMap(windowWords),
    ...KINDS.flatMap(kind => [...closed(`WIN ${kind}`), open(`WIN ${kind} `, `${LIMITS.usualMinutes[kind]}M`)]),
    ...closed(...[1, 2, 3].map(n => `CASE ${n}`), ...[1, 2, 3].map(n => `LCASE ${n}`)),
    open('DELTA ', (facts.delta.values.minutes ?? LIMITS.deltaMin.min) + 2)];
}

const catapultWords = () => closed('LCH', 'SEC');

module.exports = { closed, open, otherThan, shipWords, catapultWords };
