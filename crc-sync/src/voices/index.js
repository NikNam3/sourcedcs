'use strict';

// The voices of the simulated pilots (docs/adr/0196): a hub that reads the flight store and sends sound. It writes no fact and
// keeps no strip state. One way through: the strips (pilots.js, calls.js, own-calls.js, arrival-calls.js, departure-calls.js, self-announce.js, unable-calls.js, tanker-calls.js, repeats.js, phrases.js) -> the text to
// speech (speech/piper.js) -> SRS (radio.js), driven by speaker.js on one ticker.

const { fixAt } = require('../flight-runtime/track-geometry.js');
const { createPilots } = require('./pilots.js');
const { createCalls } = require('./calls.js');
const { createOwnCalls } = require('./own-calls.js');
const { createTankerCalls } = require('./tanker-calls.js');
const { createArrivalCalls } = require('./arrival-calls.js');
const { createUnableCalls } = require('./unable-calls.js');
const { createSelfAnnounce } = require('./self-announce.js');
const { createRepeats } = require('./repeats.js');
const { createInbound } = require('./inbound.js');
const { createOutbound } = require('./outbound.js');
const { createDepartureCalls } = require('./departure-calls.js');
const { createSaying } = require('./saying.js');
const { createPiper } = require('../speech/piper.js');
const { createPilotRadio } = require('./radio.js');
const { createSpeaker } = require('./speaker.js');

/**
 * @param {object} d
 * @param {{ url: string, fetch? }} d.piper @param {object} d.settings settings.js
 * @param {{ store, lookupsFor, directory }} d.flight the flight runtime @param {(pos) => string} d.whoWorks
 * @param {(facilityId) => object} d.positionFrequencies @param {() => number|null} d.transitionAltFt
 * @param {(icao: string) => string|null} d.airportName
 * @param {Function} d.createConnection radio.js's @param {{ now() }} d.clock mission time @param {{ now() }} d.wallClock
 * @param {() => number} d.random @param {object} [d.timers] @param {{ warn, info }} d.log
 * @returns {{ tick(): void, canRepeat(flightId, hats): boolean, repeat(flightId, hats): boolean, unable(flightId, hats, runwayEnd): void,
 *   stop(): void }} repeats.js's and unable-calls.js's
 */
function createVoices({ piper, settings, flight, whoWorks, positionFrequencies, transitionAltFt, airportName, createConnection, clock, wallClock,
  random, timers, log }) {
  const { store, lookupsFor, directory } = flight;
  const pilots = createPilots({ store, lookupsFor, directory, whoWorks, positionFrequencies, transitionAltFt, airportName, settings,
    inbound: createInbound({ store, lookupsFor, directory }),
    outbound: createOutbound({ store, lookupsFor, directory }),
    pointOf: (name) => fixAt(flight.pointIndex(), name) });
  const saying = createSaying({ pilots, settings, wallClock, random, log });
  const readbacks = createCalls({ pilots, saying, settings, reportedFix: (id) => own.reportedFix(id), log });
  const own = createOwnCalls({ pilots, saying, hasReadback: readbacks.hasReadback, settings, clock });
  const arrivals = createArrivalCalls({ pilots, saying, hasReadback: readbacks.hasReadback, settings, wallClock });
  const departures = createDepartureCalls({ pilots, saying, hasReadback: readbacks.hasReadback, settings });
  const repeats = createRepeats({ pilots, saying, settings });
  const unables = createUnableCalls({ pilots, saying, settings });
  const announced = createSelfAnnounce({ pilots, saying, directory, settings });
  const tanker = createTankerCalls({ store, pilots, saying, settings });
  const calls = {
    /** Every call still to be made, the one due first at the front. */
    waiting: () => [...readbacks.waiting(), ...own.waiting(), ...arrivals.waiting(), ...departures.waiting(), ...unables.waiting(), ...announced.waiting(), ...tanker.waiting(), ...repeats.waiting()].sort((a, b) => a.dueAt - b.dueAt),
    over(id, how) { readbacks.over(id, how); own.over(id, how); arrivals.over(id, how); departures.over(id, how); unables.over(id, how); announced.over(id, how); tanker.over(id, how); repeats.over(id, how); },
  };
  const radio = createPilotRadio({ createConnection, wallClock, timers });
  const speaker = createSpeaker({ calls, pilots, piper: createPiper({ ...piper, log }), radio, settings, wallClock });

  store.onChange(({ items }) => items.forEach(item => { readbacks.note(item); own.note(item); arrivals.note(item); unables.note(item); tanker.note(item); }));
  store.onReset(() => { readbacks.clear(); own.clear(); arrivals.clear(); departures.clear(); unables.clear(); announced.clear(); tanker.clear(); repeats.clear(); });

  /** The frequencies the pilots listen on: each one's, where a human works. */
  const channels = () => pilots.all().map(f => [f, pilots.positionOf(f.facts)]).filter(([, pos]) => pilots.isHeard(pos))
    .map(([f, pos]) => pilots.channelOf(f, pos)).filter(Boolean);

  return {
    tick() {
      if (transitionAltFt() === null) return; // no theater: no altitude can be said
      const waiting = calls.waiting();
      radio.tune([...channels(), ...waiting.map(c => c.channel)]);
      speaker.say(waiting);
    },
    canRepeat: repeats.canRepeat,
    repeat: repeats.repeat,
    unable: unables.unable,
    stop: radio.stop,
  };
}

module.exports = { createVoices };
