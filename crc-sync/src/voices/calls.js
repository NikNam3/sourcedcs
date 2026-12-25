'use strict';

// The calls the simulated pilots have to make (docs/adr/0196). A call keeps no text, only what it is about; `waiting()` works
// the text out from the strip each time, so a call always says what the strip says now, or is gone.
//   a readback   one per flight and Position: each fact a controller changed, with what it was before the first change. What the
//                controller types meanwhile joins it; a change undone is no difference any more (phrases.js). A fact given again
//                as it was is said all the same: only an undo unsays. It ends with the last difference, with the human at the
//                Position, and once a human at the next Position has the pilot on the frequency.
//   a check-in   for a strip that says SENT to a Position a human works, at the time, fix or altitude it names, after the
//                flight's readback. It ends when the strip says otherwise: the Position heard from the pilot, or took them on
//                without a call (CI, or any instruction). One per frequency change; after a restart the pilots still SENT
//                call again. A MONITOR gets none (2-1-17 e).
// A readback that found no gap in `giveUpS` is dropped; a check-in is tried again.
// Where the aircraft is, a call says as the pilot last looked (`seen`), not as it is this instant: a climb alone must not change the
// text, or its sound would never be ready. The pilot looks again when a controller changes the strip, and after SEEN_MS.
//
// Only a controller's items are instructions, whoever the controller is; the pilot answers only where a human works.

const { sameValues } = require('../flight/facts/values-check.js');
const { conditionMet } = require('../flight/control-triggers.js');
const { createInputWarnings } = require('../flight-runtime/world-inputs.js');
const { QUIET, isSame, readbackOf, checkInOf } = require('./phrases.js');

const SECOND_MS = 1000;
/** Longer than the text to speech may take (speech/piper.js TIMEOUT_MS), so that a sound is ready before its text changes. */
const SEEN_MS = 30_000;

/** The flights an item changed, each with its facts' `{ fact, from, to }`. */
function factsByFlight(changes) {
  const flights = new Map();
  for (const { ref, from, to } of changes) {
    if (ref.type !== 'fact' || !from || !to) continue;
    flights.set(ref.subjectId, [...(flights.get(ref.subjectId) ?? []), { fact: ref.fact, from, to }]);
  }
  return flights;
}

/** Said to a pilot: no bookkeeping, and not a frequency that only was confirmed. */
const isInstruction = ({ fact, from, to }) => !QUIET.includes(fact)
  && !(fact === 'frequency' && from.state !== to.state && sameValues(from.values, to.values));

/**
 * @param {object} d
 * @param {object} d.pilots pilots.js
 * @param {{ readbackS: number[], checkInS: number[], giveUpS: number }} d.settings
 * @param {{ now() }} d.clock mission time, for what a strip says @param {{ now() }} d.wallClock how long a call waits
 * @param {() => number} d.random @param {{ warn }} d.log
 */
function createCalls({ pilots, settings, clock, wallClock, random, log }) {
  const readbacks = new Map(); // "<flight> <pos>" -> { id, flightId, pos, dueAt, was: Map(fact -> before), again: Set(fact), seen }
  const checkIns = new Map();  // flight id -> { id, flightId, pos, dueAt, version, isSaid, seen }
  const warnings = createInputWarnings();
  let made = 0;

  const later = ([from, to]) => wallClock.now() + (from + random() * (to - from)) * SECOND_MS;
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
    const call = readbacks.get(key) ?? { id: `r${made += 1}`, flightId: flight.id, pos, dueAt: 0, was: new Map(), again: new Set() };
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
      for (const call of [...readbacksOf(flightId), checkIns.get(flightId)]) if (call) call.seen = null;
    }
  }

  /** The check-ins the strips ask for now; those they no longer ask for are gone. */
  function lookForCheckIns() {
    const asked = new Set();
    for (const flight of pilots.all()) {
      const { state, version, values: { position, at } } = flight.facts.frequency;
      if (state !== 'SENT' || !position || !pilots.isHeard(position)) continue;
      asked.add(flight.id);
      if (checkIns.get(flight.id)?.version === version) continue;
      checkIns.delete(flight.id);
      if (readbacksOf(flight.id).length) continue;
      if (at !== null && !conditionMet(at, { now: clock.now(), track: pilots.trackOf(flight.id) })) continue;
      checkIns.set(flight.id, { id: `c${made += 1}`, flightId: flight.id, pos: position, dueAt: later(settings.checkInS), version, isSaid: false });
    }
    for (const id of checkIns.keys()) if (!asked.has(id)) checkIns.delete(id);
  }

  /** Another human has the pilot on their frequency. The automatic Center confirms at once, before a pilot could read back. */
  const isWithNext = ({ facts: { frequency: f } }, pos) => f.state === 'ON_FREQUENCY' && f.values.mode === 'CONTACT'
    && f.values.position !== pos && pilots.isHeard(f.values.position);

  /** What the words are made of, with what the pilot last saw. */
  function wordsOf(call, flight) {
    const now = wallClock.now();
    if (!call.seen || call.seen.altFt === null || now - call.seen.at > SEEN_MS) {
      const altFt = pilots.altFtOf(flight);
      call.seen = { at: now, altFt, unable: pilots.unableAt(flight, altFt) };
    }
    return pilots.wordsFor(flight, call.seen);
  }

  /** The readback as it is said now, null when there is nothing to say (any more). */
  function readbackNow(call, flight) {
    if (!pilots.isHeard(call.pos) || isWithNext(flight, call.pos)) return null;
    const before = Object.fromEntries([...call.was].map(([fact, was]) => [fact, call.again.has(fact) ? null : was]));
    const { text, wordless } = readbackOf(before, flight.facts, wordsOf(call, flight));
    if (wordless.length && warnings.first(flight.id, wordless.join(', '))) log.warn('no words for an instruction, not read back', { flight: flight.callsign, instruction: wordless.join(', ') });
    return text;
  }

  /** The call with its text and channel, or null: nothing to say, or nowhere to say it. */
  function asSaid(call, textOf) {
    const flight = pilots.get(call.flightId);
    const text = flight ? textOf(call, flight) : null;
    if (text === null) return null;
    const channel = pilots.channelOf(flight, call.pos);
    if (channel !== null) warnings.passed(call.pos);
    else if (warnings.first(call.pos, 'NO_FREQUENCY')) log.warn('no frequency for the pilots, they stay silent', { position: call.pos });
    return channel && { id: call.id, flight, channel, text, dueAt: call.dueAt };
  }

  function isTooLate(call) {
    if (wallClock.now() <= call.dueAt + settings.giveUpS * SECOND_MS) return false;
    if (warnings.first(`${call.pos} gap`, 'GAVE_UP')) log.warn('no gap on the frequency, or no SRS: a call given up', { position: call.pos });
    return true;
  }

  function dropReadback(key, call) {
    readbacks.delete(key);
    warnings.passed(call.flightId);
  }

  function readbacksWaiting() {
    const said = [];
    for (const [key, call] of readbacks) {
      const now = asSaid(call, readbackNow);
      if (now && !isTooLate(call)) said.push(now); else dropReadback(key, call);
    }
    return said;
  }

  function checkInsWaiting() {
    lookForCheckIns();
    const open = [...checkIns.values()].filter(c => !c.isSaid);
    for (const call of open) if (isTooLate(call)) call.dueAt = later(settings.checkInS);
    return open.map(call => asSaid(call, (c, flight) => checkInOf(c.pos, flight.facts, wordsOf(c, flight)))).filter(Boolean);
  }

  return {
    note,
    /** Every call still to be made, the one due first at the front. */
    waiting: () => [...readbacksWaiting(), ...checkInsWaiting()].sort((a, b) => a.dueAt - b.dueAt),
    /** The call is on the air (`isSaid`), or could not be made. */
    over(id, { isSaid }) {
      for (const [key, call] of readbacks) {
        if (call.id !== id) continue;
        if (isSaid) warnings.passed(`${call.pos} gap`);
        dropReadback(key, call);
      }
      for (const call of checkIns.values()) {
        if (call.id !== id) continue;
        if (isSaid) { call.isSaid = true; warnings.passed(`${call.pos} gap`); } else call.dueAt = later(settings.checkInS);
      }
    },
    clear() { readbacks.clear(); checkIns.clear(); },
  };
}

module.exports = { createCalls };
