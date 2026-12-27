'use strict';

// What every call of a pilot has in common, a readback (calls.js) or a call of his own (own-calls.js; docs/adr/0196): how long he
// waits, what he last saw, where it is said, and when it is given up.
//   Call { id, flightId, pos, dueAt, seen }
// Where the aircraft is, a call says as the pilot last looked (`seen`), not as it is this instant: a climb alone must not change the
// text, or its sound would never be ready. The pilot looks again when a controller changes the strip, and after SEEN_MS.

const { createInputWarnings } = require('../flight-runtime/world-inputs.js');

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

/**
 * @param {object} d
 * @param {object} d.pilots pilots.js @param {{ giveUpS: number }} d.settings
 * @param {{ now() }} d.wallClock how long a call waits @param {() => number} d.random @param {{ warn }} d.log
 */
function createSaying({ pilots, settings, wallClock, random, log }) {
  const warnings = createInputWarnings();

  return {
    warnings,
    /** A moment within `[from, to]` seconds from now. */
    later: ([from, to]) => wallClock.now() + (from + random() * (to - from)) * SECOND_MS,
    /** What the words are made of, with what the pilot last saw. */
    wordsOf(call, flight) {
      const now = wallClock.now();
      if (!call.seen || call.seen.altFt === null || now - call.seen.at > SEEN_MS) {
        const altFt = pilots.altFtOf(flight);
        call.seen = { at: now, altFt, unable: pilots.unableAt(flight, altFt), inbound: pilots.inbound.of(flight), landed: pilots.inbound.landedOn(flight), outbound: pilots.outbound.of(flight) };
      }
      return pilots.wordsFor(flight, call.seen);
    },
    /** The call with its text and channel, or null: nothing to say, or nowhere to say it. */
    asSaid(call, textOf) {
      const flight = pilots.get(call.flightId);
      const text = flight ? textOf(call, flight) : null;
      if (text === null) return null;
      const channel = pilots.channelOf(flight, call.pos);
      if (channel !== null) warnings.passed(call.pos);
      else if (warnings.first(call.pos, 'NO_FREQUENCY')) log.warn('no frequency for the pilots, they stay silent', { position: call.pos });
      return channel && { id: call.id, pos: call.pos, flight, channel, text, dueAt: call.dueAt };
    },
    isTooLate(call) {
      if (wallClock.now() <= call.dueAt + settings.giveUpS * SECOND_MS) return false;
      if (warnings.first(`${call.pos} gap`, 'GAVE_UP')) log.warn('no gap on the frequency, or no SRS: a call given up', { position: call.pos });
      return true;
    },
    /** The call went on the air: its Position's frequency had a gap. */
    onAir: (call) => warnings.passed(`${call.pos} gap`),
  };
}

module.exports = { createSaying, factsByFlight };
