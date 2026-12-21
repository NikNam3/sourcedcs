'use strict';

// The PAR (docs/adr/0190, V26-PLAN-PAR §4.5, §4.9): the sampler over the flight records, the DCS tracks and the terrain,
// and its wire, built here with their seams so createApp only hands the wire to the hub and the tick to the tickers.
//
// The two weather seams (§4.9, wired at the v26-wx merge): `fieldWindOf` (the field's wind, for the needed heading) from
// the ATIS's field observations (sim/field-weather.js, ADR 0188; calm reads 0 kt), and `inUseOf` (the runway in use, for
// the approaches' order) from the end's `runwayUse` fact (ADR 0189): in use for a PAR when ARRIVALS or BOTH. No
// observation: null ("FIN HDG —"); no place: null. Nothing in src/par/ requires a weather module.

const { createParSampler } = require('../par/sampler.js');
const { createParWire } = require('../par/wire.js');
const { loadParTuning } = require('../par/tuning.js');
const { runwayUseOf } = require('../flight/world-reads.js');

const FT_PER_M = 3.28084;

/** A field observation's wind as the PAR reads it (true, from; calm is 0 kt), or null. */
const parWindOf = (observation) => (observation && observation.wind
  ? { fromTrueDeg: observation.wind.fromTrue, speedKt: observation.wind.calm ? 0 : observation.wind.speedKt } : null);

/** Whether an end is in use for arrivals (runwayUse ARRIVALS or BOTH), or null when it has no place. */
function inUseFrom(world, end) {
  const use = runwayUseOf(world, end);
  return use ? use.use === 'ARRIVALS' || use.use === 'BOTH' : null;
}

/**
 * @param {object} d
 * @param {object} d.directory the facility directory
 * @param {object} d.flight the flight runtime: `store.world()`, `trackView.viewOf(trackId)`
 * @param {object} d.trackStore the DCS tracks (tracks.js)
 * @param {{ elevationAt(lon, lat): number|null }} d.terrainStore the DCS terrain cache, metres
 * @param {object} d.theaterContext variationAt, convergenceAt
 * @param {(session) => string[]} d.hatsOf
 * @param {{ now(): number }} d.wallClock  @param {{ now(): number }} d.missionClock
 * @param {(field) => object|null} [d.observationOf] the field's observation (app/atis-wiring.js); none: no wind
 * @param {(end) => boolean|null} [d.inUseOf] a test's; the end's runwayUse fact otherwise
 * @param {object} [d.tuning] tuning.js's (a test's); read from config/par.json otherwise
 * @returns {{ sampler: object, wire: object, sampleMs: number }}
 */
function createParWiring(d) {
  const { directory, flight, trackStore, terrainStore, theaterContext, hatsOf, wallClock, missionClock } = d;
  const tuning = d.tuning ?? loadParTuning();
  const sampler = createParSampler({
    directory,
    world: () => flight.store.world(),
    trackOf: (id) => trackStore.get(id),
    tracks: () => trackStore.getAll(),
    airborneOf: (id) => flight.trackView.viewOf(id)?.airborne ?? null,
    elevationFt: (lat, lon) => { const m = terrainStore.elevationAt(lon, lat); return Number.isFinite(m) ? m * FT_PER_M : null; },
    variationAt: (lat, lon) => theaterContext.variationAt(lat, lon),
    convergenceAt: (lat, lon) => theaterContext.convergenceAt(lat, lon),
    fieldWindOf: (field) => (d.observationOf ? parWindOf(d.observationOf(field)) : null),
    wallClock,
    tuning,
  });
  const wire = createParWire({ pictures: () => sampler.pictures(), hatsOf, directory, inUseOf: d.inUseOf ?? ((end) => inUseFrom(flight.store.world(), end)), clock: missionClock });
  return { sampler, wire, sampleMs: tuning.sampleMs };
}

module.exports = { createParWiring, parWindOf, inUseFrom };
