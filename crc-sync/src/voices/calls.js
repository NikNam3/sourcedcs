'use strict';

// The simulated pilots' readbacks (docs/adr/0196). A call keeps no text, only what it is about; `waiting()` works the text out from
// the strip each time, so a call always says what the strip says now, or is gone. What nobody asked for is own-calls.js's.
//   a readback   one per flight and Position: each fact a controller changed, with what it was before the first change. What the
//                controller types meanwhile joins it; a change undone is no difference any more (phrases.js). A fact given again
//                as it was is said all the same: only an undo unsays. It ends with the last difference, with the human at the
//                Position, and once a human at the next Position has the pilot on the frequency.
// One that found no gap in `giveUpS` is dropped.
//
// Only a controller's items are instructions, whoever the controller is; the pilot answers only where a human works.

const { sameValues } = require('../flight/facts/values-check.js');
const { QUIET, isSame, readbackOf } = require('./phrases.js');
const { factsByFlight } = require('./saying.js');

/** Said to a pilot: no bookkeeping, and not a frequency that only was confirmed. */
const isInstruction = ({ fact, from, to }) => !QUIET.includes(fact)
  && !(fact === 'frequency' && from.state !== to.state && sameValues(from.values, to.values));

/**
 * @param {object} d
 * @param {object} d.pilots pilots.js
 * @param {object} d.saying saying.js @param {{ readbackS: number[] }} d.settings @param {{ warn }} d.log
 * @param {(flightId) => string|null} d.reportedFix own-calls.js: the fix a holding pilot reported reaching
 */
function createCalls({ pilots, saying, settings, reportedFix, log }) {
  const { warnings, later } = saying;
  const readbacks = new Map(); // "<flight> <pos>" -> { id, flightId, pos, dueAt, was: Map(fact -> before), again: Set(fact), heldAt, seen }
  let made = 0;

  const readbacksOf = (flightId) => [...readbacks.values()].filter(c => c.flightId === flightId);

  /** What an undo put back is not said; a fact it left different still is, as it is now. */
  function unsay(flightId, facts) {
    for (const call of readbacksOf(flightId)) for (const { fact } of facts) call.again.delete(fact);
  }

  function instructed(flight, facts) {
    const before = { ...flight.facts, ...Object.fromEntries(facts.map(c => [c.fact, c.from])) };
    const pos = pilots.positionOf(before);
    const instructions = facts.filter(isInstruction);
    for (const other of readbacksOf(flight.id)) if (other.pos !== pos) for (const { fact } of instructions) other.was.delete(fact);
    if (!instructions.length || !pilots.isHeard(pos)) return;
    const key = `${flight.id} ${pos}`;
    const call = readbacks.get(key) ?? { id: `r${made += 1}`, flightId: flight.id, pos, dueAt: 0, was: new Map(), again: new Set(),
      heldAt: reportedFix(flight.id) };
    readbacks.set(key, call);
    call.dueAt = later(settings.readbackS);
    for (const { fact, from, to } of instructions) {
      if (!call.was.has(fact)) call.was.set(fact, from);
      if (isSame(call.was.get(fact), to)) call.again.add(fact); else call.again.delete(fact);
    }
  }

  /** An item of the flight store. */
  function note({ source, cause, changes }) {
    if (source !== 'controller') return;
    for (const [flightId, facts] of factsByFlight(changes)) {
      const flight = pilots.get(flightId);
      if (!flight) continue;
      if (cause?.undo) unsay(flightId, facts); else instructed(flight, facts);
      for (const call of readbacksOf(flightId)) call.seen = null;
    }
  }

  /** Another human has the pilot on their frequency. The automatic Center confirms at once, before a pilot could read back. */
  const isWithNext = ({ facts: { frequency: f } }, pos) => f.state === 'ON_FREQUENCY' && f.values.mode === 'CONTACT'
    && f.values.position !== pos && pilots.isHeard(f.values.position);

  /** The readback as it is said now, null when there is nothing to say (any more). */
  function readbackNow(call, flight) {
    if (!pilots.isHeard(call.pos) || isWithNext(flight, call.pos)) return null;
    const before = Object.fromEntries([...call.was].map(([fact, was]) => [fact, call.again.has(fact) ? null : was]));
    const { text, wordless } = readbackOf(before, flight.facts,
      { ...saying.wordsOf(call, flight), leavingFix: pilots.heldFix(flight) === call.heldAt ? null : call.heldAt });
    if (wordless.length && warnings.first(flight.id, wordless.join(', '))) log.warn('no words for an instruction, not read back', { flight: flight.callsign, instruction: wordless.join(', ') });
    return text;
  }

  function dropReadback(key, call) {
    readbacks.delete(key);
    warnings.passed(call.flightId);
  }

  /** The readbacks still to be made. */
  function waiting() {
    const said = [];
    for (const [key, call] of readbacks) {
      const now = saying.asSaid(call, readbackNow);
      if (now && !saying.isTooLate(call)) said.push(now); else dropReadback(key, call);
    }
    return said;
  }

  return {
    note,
    waiting,
    hasReadback: (flightId) => readbacksOf(flightId).length > 0,
    /** The call is on the air (`isSaid`), or could not be made. */
    over(id, { isSaid }) {
      for (const [key, call] of readbacks) {
        if (call.id !== id) continue;
        if (isSaid) saying.onAir(call);
        dropReadback(key, call);
      }
    },
    clear: () => readbacks.clear(),
  };
}

module.exports = { createCalls };
