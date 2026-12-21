'use strict';

// The PAR picture (docs/adr/0112, 0190; V26-PLAN-PAR §4.5): every `sampleMs` the approaches in force (approach.js), the
// flights each PAR works (finals.js) with their plot, trail and headings, and the other returns in each approach's volume.
// This is the PAR's only state: per worked flight and approach the last fix, plot, plot time and trail.
//
// A plot is taken when DCS has moved the aircraft since the last one and it is inside the PAR's volume (geometry.js
// inCoverage). Otherwise the flight keeps its last plot and `plotAgeMs` grows on the injected wall clock (ADR 0096): the
// client's NO PLOT after 3 s (H115) reads it. A flight that is no longer worked loses its state, so one that comes back
// starts a fresh trail. With the elevation INOP (no TDZE) a plot carries no elevation figures (5-12-10).
//
// Other returns: every airborne track in an approach's volume that is not a flight worked on it, one plot each, no trail,
// no id and no label (ADR 0059: a PAR is a primary radar and identifies nobody; the human's ruling Q3: grey, unlabelled).

const geometry = require('./geometry.js');
const { approachesOf } = require('./approach.js');
const { workedFlights } = require('./finals.js');
const { headingsOf } = require('./headings.js');

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

/** The aircraft as geometry.js measures it, or null without a position. */
function pointOf(track) {
  if (!track || !fin(track.lat) || !fin(track.lon)) return null;
  return { lat: track.lat, lon: track.lon, altFt: fin(track.alt) ? track.alt * geometry.FT_PER_M : null, gsMs: track.groundSpeed, vsMs: track.verticalSpeed };
}

/** A plot with the INOP parts emptied. */
function plotUnder(sensor, plot) {
  if (sensor.elevation === 'INOP') for (const k of geometry.ELEVATION_KEYS) plot[k] = null;
  return plot;
}

/**
 * @param {object} d
 * @param {object} d.directory  @param {() => object} d.world the flight world
 * @param {(trackId) => object|null} d.trackOf a DCS track by id (tracks.js)  @param {() => object[]} d.tracks every DCS track
 * @param {(trackId) => boolean|null} d.airborneOf the track view's airborne (true only when known airborne)
 * @param {(lat, lon) => number|null} d.elevationFt  @param {(lat, lon) => number|null} d.variationAt
 * @param {(lat, lon) => number|null} d.convergenceAt
 * @param {(field) => ({ fromTrueDeg, speedKt }|null)} d.fieldWindOf the weather seam (§4.9)
 * @param {{ now(): number }} d.wallClock  @param {object} d.tuning tuning.js
 * @returns {{ tick(): object[], pictures(): object[] }} `tick` measures and keeps the pictures; `pictures` the last kept
 */
function createParSampler(d) {
  const { directory, world, trackOf, tracks, airborneOf, elevationFt, variationAt, convergenceAt, fieldWindOf, wallClock, tuning } = d;
  const state = new Map(); // `${end}\n${flightId}` -> { fix, plot, plotAt, trail }
  let last = [];

  function flightEntry(key, approach, worked, now, w) {
    let st = state.get(key);
    if (!st) { st = { fix: null, plot: null, plotAt: null, trail: [] }; state.set(key, st); }
    const trackId = w.flights[worked.flightId]?.bindings?.track;
    const track = trackId === undefined || trackId === null ? null : trackOf(trackId);
    const p = pointOf(track);
    if (p) {
      const fix = `${p.lat},${p.lon},${track.alt}`;
      if (fix !== st.fix && geometry.inCoverage(approach.ref, p, tuning.coverage)) {
        if (st.plot) {
          st.trail.push(geometry.trailEntry(st.plot));
          while (st.trail.length > tuning.trailPlots) st.trail.shift();
        }
        st.plot = plotUnder(approach.sensor, geometry.measure(approach.ref, p));
        st.plotAt = now;
      }
      st.fix = fix;
    }
    return {
      flightId: worked.flightId,
      positionIds: worked.positionIds,
      trackId: track ? String(track.id) : null,
      plot: st.plot,
      plotAgeMs: st.plotAt === null ? null : Math.max(0, now - st.plotAt),
      trail: st.trail.slice(),
      headings: headingsOf({ ref: approach.ref, track, wind: fieldWindOf(approach.field), variationAt, convergenceAt }),
    };
  }

  function othersOf(approach, workedTracks, all) {
    const out = [];
    for (const t of all) {
      const id = String(t.id);
      if (workedTracks.has(id) || airborneOf(id) !== true) continue;
      const p = pointOf(t);
      if (!p || !geometry.inCoverage(approach.ref, p, tuning.coverage)) continue;
      const m = plotUnder(approach.sensor, geometry.measure(approach.ref, p));
      out.push({ rangeNm: m.rangeNm, heightFt: m.heightFt, elevDevDeg: m.elevDevDeg, azDeg: m.azDeg });
    }
    return out.sort((a, b) => a.rangeNm - b.rangeNm || (a.azDeg ?? 0) - (b.azDeg ?? 0));
  }

  function tick() {
    const now = wallClock.now();
    const w = world();
    const worked = workedFlights(w, directory);
    const all = tracks();
    const seen = new Set();
    last = approachesOf({ directory, world: w, elevationFt, variationAt }).map((approach) => {
      const flights = (worked.get(approach.id) ?? []).map((wf) => {
        const key = `${approach.id}\n${wf.flightId}`;
        seen.add(key);
        return flightEntry(key, approach, wf, now, w);
      });
      const workedTracks = new Set(flights.map(f => f.trackId).filter(Boolean));
      return { ...approach, flights, others: othersOf(approach, workedTracks, all) };
    });
    for (const key of [...state.keys()]) if (!seen.has(key)) state.delete(key);
    return last;
  }

  return { tick, pictures: () => last };
}

module.exports = { createParSampler };
