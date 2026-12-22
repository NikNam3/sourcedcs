'use strict';

// The ATIS loop (V26-PLAN-4A step 6, ADR 0189): crc-sync's automatic ATIS for every field of every facility file. Each
// tick, per field:
//   - on or off the air (on-air.js), staffed or not, from its `<ICAO>/ATIS` record (frequencies.js), its observation
//     (sim/field-observations.js) and the runway ends in use (runwayUse);
//   - on the air: the broadcast's content is its official observation and the time that was made
//     (official-observations.js), its ends in use and its runways not open (2-9-2: a change in pertinent data). When
//     that changes, or the field comes back on the air, the next letter (letter.js) and its text (text.js) go into the
//     field's atis fact (world `broadcast`); the transmitter (transmitter.js) keeps playing the fact's text on the
//     field's frequencies;
//   - off the air: the fact goes OFF_AIR (world `offAir`, the wall time for the 12-hour rule) and the transmitter stops.
// view() is each off-air field's reason (the airport-state message). A refused input is warned
// once (flight-runtime/world-inputs.js); an out-of-band VHF record once per problem.

const { offAirReason } = require('./on-air.js');
const { letterFor } = require('./letter.js');
const { atisText } = require('./text.js');
const { transmitHz } = require('./frequencies.js');
const { atisOf, endsInUse, runwaysNotOpen } = require('../flight/world-reads.js');
const { createWorldApplier } = require('../flight-runtime/world-inputs.js');

/**
 * @param {object} d
 * @param {object} d.directory the facility directory: fieldIds, endsOfField
 * @param {{ world(): object, apply(input): object }} d.store the flight store
 * @param {{ mhzOf(icao): { uhf, vhf } }} d.frequencies atis/frequencies.js
 * @param {{ of(icao): object|null, airportOf(icao): object|null }} d.observations sim/field-observations.js: the live
 *   ones, for on or off the air, and the airport
 * @param {{ of(icao): { observedAt, observation }|null }} d.official atis/official-observations.js: what is broadcast
 * @param {() => string} d.weatherReason sim/weather-follower.js reason()
 * @param {{ keep(field, play): void, stop(field): void }} d.transmitter atis/transmitter.js
 * @param {{ now(): number, source: string }} d.clock the mission clock; d.wallClock wall time
 * @param {{ warn }} d.log
 */
function createAtisLoop(d) {
  const { directory, store, frequencies, observations, official, transmitter, clock, wallClock, log } = d;
  const applier = createWorldApplier({ apply: (input) => store.apply(input), log, what: 'ATIS' });
  const problems = new Set();
  let reasons = {};

  const input = (field, kind, args) => ({ source: 'world', subjectId: field, fact: 'atis', kind, args });

  /** One field: its input (or null) and, on the air, its frequencies. */
  function plan(world, field) {
    const fieldEnds = directory.endsOfField(field);
    const ends = endsInUse(world, fieldEnds);
    const closed = runwaysNotOpen(world, fieldEnds);
    const { hz, problem } = transmitHz(field, frequencies.mhzOf(field));
    if (problem && !problems.has(problem)) { problems.add(problem); log.warn('ATIS: not transmitting on it', { problem }); }
    const reason = offAirReason({
      hasFrequency: hz.length > 0, observation: observations.of(field), weatherReason: d.weatherReason(),
      hasMissionTime: clock.source !== 'WALL', ends,
    });
    const fact = atisOf(world, field);
    if (reason !== null) {
      return { reason, input: fact.state === 'ON_AIR' ? input(field, 'offAir', { at: wallClock.now() }) : null };
    }
    const { observedAt, observation } = official.of(field);
    const key = JSON.stringify({ observedAt, observation, ends, closed });
    if (fact.state === 'ON_AIR' && fact.key === key) return { reason, input: null, hz };
    const letter = letterFor({ prev: fact.letter === null ? null : fact, key, nowWall: wallClock.now() });
    const text = atisText({ name: observations.airportOf(field).name, letter, observedAt, observation, ends, closed });
    return { reason, input: input(field, 'broadcast', { letter, key, observedAt, text }), hz };
  }

  function tick() {
    const plans = new Map(directory.fieldIds().map(field => [field, plan(store.world(), field)]));
    applier.run([...plans.values()].map(p => p.input).filter(Boolean));
    const world = store.world();
    const next = {};
    for (const [field, p] of plans) {
      const fact = atisOf(world, field);
      if (p.reason !== null) next[field] = p.reason;
      if (p.reason !== null || fact.state !== 'ON_AIR') { transmitter.stop(field); continue; }
      const { lat, lon, elev } = observations.airportOf(field);
      transmitter.keep(field, { text: fact.text, hz: p.hz, position: { lat, lon, alt: elev ?? 0 } });
    }
    reasons = next;
  }

  return {
    tick,
    view: () => ({ ...reasons }),
  };
}

module.exports = { createAtisLoop };
