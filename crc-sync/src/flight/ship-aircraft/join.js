'use strict';

// Two ship aircraft that are one (unlocated.js): the visitor she expected, and the jet DCS showed. Pure. The expected one stays: it has the
// approach time, the fuel and what was said to it. It gets the unit, and what the other did (`recovery` kind `join`); the other ends,
// IDENTIFIED. If the jet is on deck by then, the measuring says ABOARD a second later (src/ship/measured/inputs.js).

const { input } = require('../effects/kit.js');
const { draftOf } = require('../engine/world.js');
const { runDerived } = require('../engine/derive.js');
const { over } = require('./over.js');
const { settled } = require('./doubt.js');

const ROW = 'two ship aircraft are one (ADR 0220)';

/** @param {{ side?: string|null }} changes what else the line changes @returns {object} the draft | Refusal */
function join(world, jet, twin, changes, env) {
  const { state, values } = jet.facts.recovery;
  const derived = [...over(world, jet, 'IDENTIFIED'), { link: { subjectId: twin.id, unit: jet.unit, side: changes.side ?? twin.side ?? jet.side } },
    input(twin.id, 'recovery', 'join', { state, values }), ...settled(world, twin)];
  return runDerived(draftOf(world), derived.map(d => ({ row: ROW, ...d })), env, 0);
}

module.exports = { join };
