'use strict';

// A flight's bindings after a `store.bind` (S5; DES §5.9; STATE-MODEL-PLAN-S2 Task 9): each key of `bindings` set, or
// removed when null; an ENDED flight is only unbound; a hand binding goes with its track. Pure.

const { BINDING_KEYS, bindingsProblem } = require('../../flight/record-shape.js');

/**
 * @param {object} fl the flight record
 * @param {object} bindings `{ [key]: value | null }`
 * @returns {object|null} the new bindings, or null when nothing changes (or an ended flight would be bound)
 * @throws on an unknown key or bindings record-shape.js refuses (a programming error)
 */
function nextBindings(fl, bindings) {
  const next = { ...fl.bindings };
  for (const [k, v] of Object.entries(bindings)) {
    if (!BINDING_KEYS.includes(k)) throw new Error(`bind ${fl.id}: unknown binding ${k}`);
    if (v === null) { delete next[k]; continue; }
    if (fl.life.state !== 'ACTIVE') return null;          // an ended flight is only unbound
    next[k] = v;
  }
  if (!Object.hasOwn(next, 'track')) delete next.byHand;  // a hand binding goes with its track
  const bad = bindingsProblem(next);                       // record-shape.js: ids, and byHand only beside a track
  if (bad) throw new Error(`bind ${fl.id}: ${bad}`);
  return JSON.stringify(next) === JSON.stringify(fl.bindings) ? null : next;
}

module.exports = { nextBindings };
