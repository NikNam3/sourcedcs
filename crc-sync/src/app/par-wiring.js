'use strict';

// The PAR (docs/adr/0190, V26-PLAN-PAR §4.5, §4.9): the sampler over the flight records, the DCS tracks and the terrain,
// and its wire, built here with their seams so createApp only hands the wire to the hub and the tick to the tickers.
//
// The two weather seams wait for the weather branch (v26-wx) to merge: `fieldWindOf` (the field's wind, for the needed
// heading) and `inUseOf` (the runway in use, for the approaches' order). Until then they answer null: the panel shows
// "FIN HDG —" and orders by worked flights, then file order. Nothing in src/par/ requires a weather module.

const { createParSampler } = require('../par/sampler.js');
const { createParWire } = require('../par/wire.js');
const { loadParTuning } = require('../par/tuning.js');

const FT_PER_M = 3.28084;

/**
 * @param {object} d
 * @param {object} d.directory the facility directory
 * @param {object} d.flight the flight runtime: `store.world()`, `trackView.viewOf(trackId)`
 * @param {object} d.trackStore the DCS tracks (tracks.js)
 * @param {{ elevationAt(lon, lat): number|null }} d.terrainStore the DCS terrain cache, metres
 * @param {object} d.theaterContext variationAt, convergenceAt
 * @param {(session) => string[]} d.hatsOf
 * @param {{ now(): number }} d.wallClock  @param {{ now(): number }} d.missionClock
 * @param {(field) => ({ fromTrueDeg, speedKt }|null)} [d.fieldWindOf] the weather seam, null until v26-wx is wired
 * @param {(end) => boolean|null} [d.inUseOf] the runway-in-use seam, null until v26-wx is wired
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
    fieldWindOf: d.fieldWindOf ?? (() => null),
    wallClock,
    tuning,
  });
  const wire = createParWire({ pictures: () => sampler.pictures(), hatsOf, directory, inUseOf: d.inUseOf ?? (() => null), clock: missionClock });
  return { sampler, wire, sampleMs: tuning.sampleMs };
}

module.exports = { createParWiring };
