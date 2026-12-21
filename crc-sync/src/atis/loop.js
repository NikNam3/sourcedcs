'use strict';

// The ATIS loop (V26-PLAN-4A step 6, ADR 0187): crc-sync's automatic ATIS for every field of every facility file. Each
// tick, per field:
//   - on or off the air (on-air.js), from the staffing of the field's Facility, its `<ICAO>/ATIS` record
//     (frequencies.js), its observation (sim/field-observations.js) and the runway ends in use (runwayUse);
//   - on the air: the broadcast's content is its observation slot (letter.js observationSlot, the field's
//     atisObservationMin), its observation and its ends in use. When that changes, or the field comes back on the air,
//     the next letter (letter.js) and its text (text.js) go into the field's atis fact (world `broadcast`); the
//     transmitter (transmitter.js) keeps playing the fact's text on the field's frequencies;
//   - off the air: the fact goes OFF_AIR (world `offAir`, the wall time for the 12-hour rule) and the transmitter stops.
// view() is each off-air field's reason (the airport frame), onChange(fn) when it changes. A refused input is warned
// once (flight-runtime/world-inputs.js); an out-of-band VHF record once per problem.

const { offAirReason } = require('./on-air.js');
const { letterFor, observationSlot } = require('./letter.js');
const { atisText } = require('./text.js');
const { transmitHz } = require('./frequencies.js');
const { atisOf, endsInUse } = require('../flight/world-reads.js');
const { createWorldApplier } = require('../flight-runtime/world-inputs.js');

/**
 * @param {object} d
 * @param {object} d.directory the facility directory: fieldIds, facilityIds, fieldsOfFacility, positionsOf, endsOfField,
 *   atisObservationMin
 * @param {{ world(): object, apply(input): object }} d.store the flight store
 * @param {{ staffed(pos): boolean }} d.staffing flight-runtime/staffing.js
 * @param {{ mhzOf(icao): { uhf, vhf } }} d.frequencies atis/frequencies.js
 * @param {{ of(icao): object|null, airportOf(icao): object|null }} d.observations sim/field-observations.js
 * @param {() => string} d.weatherReason sim/weather-follower.js reason()
 * @param {{ keep(field, play): void, stop(field): void }} d.transmitter atis/transmitter.js
 * @param {{ now(): number }} d.clock the mission clock; d.wallClock wall time
 * @param {{ warn }} d.log
 */
function createAtisLoop(d) {
  const { directory, store, staffing, frequencies, observations, transmitter, clock, wallClock, log } = d;
  const applier = createWorldApplier({ apply: (input) => store.apply(input), log, what: 'ATIS' });
  const problems = new Set();
  const listeners = new Set();
  let reasons = {};

  const facilityOf = (field) => directory.facilityIds().find(f => directory.fieldsOfFacility(f).includes(field)) ?? null;
  const staffed = (field) => {
    const facility = facilityOf(field);
    return facility !== null && directory.positionsOf(facility).some(p => staffing.staffed(p));
  };
  const input = (field, kind, args) => ({ source: 'world', subjectId: field, fact: 'atis', kind, args });

  /** One field: its input (or null) and, on the air, its frequencies. */
  function plan(world, field) {
    const observation = observations.of(field);
    const ends = endsInUse(world, directory.endsOfField(field));
    const { hz, problem } = transmitHz(field, frequencies.mhzOf(field));
    if (problem && !problems.has(problem)) { problems.add(problem); log.warn('ATIS: not transmitting on it', { problem }); }
    const reason = offAirReason({ staffed: staffed(field), hasFrequency: hz.length > 0, observation, weatherReason: d.weatherReason(), ends });
    const fact = atisOf(world, field);
    if (reason !== null) {
      return { reason, input: fact.state === 'ON_AIR' ? input(field, 'offAir', { at: wallClock.now() }) : null };
    }
    const slot = observationSlot(clock.now(), directory.atisObservationMin(field));
    const key = JSON.stringify({ slot, observation, ends });
    if (fact.state === 'ON_AIR' && fact.key === key) return { reason, input: null, hz };
    const letter = letterFor({ prev: fact.letter === null ? null : fact, key, nowWall: wallClock.now() });
    const text = atisText({ name: observations.airportOf(field).name, letter, observedAt: slot, observation, ends });
    return { reason, input: input(field, 'broadcast', { letter, key, observedAt: slot, text }), hz };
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
    if (JSON.stringify(next) === JSON.stringify(reasons)) return;
    reasons = next;
    for (const fn of listeners) fn();
  }

  return {
    tick,
    view: () => ({ ...reasons }),
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

module.exports = { createAtisLoop };
