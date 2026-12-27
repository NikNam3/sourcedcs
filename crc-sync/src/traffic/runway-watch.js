'use strict';

// What is on a runway, as the pilot of an arrival sees it: every aircraft and vehicle DCS reports. What counts as on it is the tower's
// own safety logic's (alerts/runway-occupancy.js). Also whether the arrival itself is on one, and whether a player is near.

const { runwayLayout, along } = require('../alerts/runway-layout.js');
const { occupancy } = require('../alerts/runway-occupancy.js');
const { targetOf } = require('../alerts/target.js');
const { finalNm } = require('../flight-runtime/track-geometry.js');
const { haversineM } = require('../geo.js');

const M_PER_NM = 1852;
const NEAR_FIELD_M = 10_000;
const TRAFFIC_NM = 5;
const ABOVE_M = 600;
const TAXIES_MS = 1.5;
const FLIES_KT = 60;   // as low as an aircraft on the ground, but this fast: it lands or takes off
const OVER_FT = 500;
const BESIDE_M = 10;
const AIRCRAFT = Object.freeze([1, 2]);
const ON_THE_GROUND = Object.freeze([1, 2, 3]); // DCS group categories: aeroplane, helicopter, ground vehicle

/**
 * @param {{ directory: { fieldOf(end), fieldLayout(field), runwayEnds(end), endGeometry(end) }, trackStore: { get(id), getAll() }, missionData(): object|null,
 *   convergenceAt(lat, lon): number|null, config: { arrivalSec, alignDeg, rollingKt } }} d `config` alerting.json's runwaySafety
 */
function createRunwayWatch({ directory, trackStore, missionData, convergenceAt, config }) {
  const layouts = new Map();
  function layoutOf(field) {
    if (!layouts.has(field)) layouts.set(field, runwayLayout(field, directory.fieldLayout(field)));
    return layouts.get(field);
  }
  /** The targets on each runway of the field, those among `tracks`. */
  function occupied(layout, tracks) {
    const ctx = { missionData: missionData(), convergenceAt };
    const near = tracks.filter(t => ON_THE_GROUND.includes(t.category) && Number.isFinite(t.lat)
      && haversineM(t.lat, t.lon, layout.origin.lat, layout.origin.lon) <= NEAR_FIELD_M);
    return occupancy(layout, near.map(t => targetOf(t, ctx)), config).onRunway;
  }

  return {
    /** @returns {object[]} the targets on the runway of `end`, without the track `except` */
    onRunway(end, except) {
      const layout = layoutOf(directory.fieldOf(end));
      return occupied(layout, trackStore.getAll().filter(t => t.id !== except)).get(layout.runways.find(r => r.ends.some(e => e.end === end)).id);
    },
    /** Whether nobody is on the runway of `end`, low over it, nor on final to it within `nm`, down to the threshold: the last 100 ft are flown too. */
    isFree(end, except, nm) {
      if (this.onRunway(end, except).length) return false;
      const ctx = { missionData: missionData(), convergenceAt };
      const layout = layoutOf(directory.fieldOf(end));
      const runway = layout.runways.find(r => r.ends.some(e => e.end === end));
      const isOver = ({ lat, lon, aglFt }) => aglFt !== null && aglFt <= OVER_FT && along(layout.local({ lat, lon }), runway.a, runway.b).dist <= runway.widthM / 2 + BESIDE_M;
      return !trackStore.getAll().some((t) => {
        if (t.id === except || !AIRCRAFT.includes(t.category) || !Number.isFinite(t.lat)) return false;
        const target = targetOf(t, ctx);
        if (target.airborne === false && !((target.groundSpeedKt ?? 0) >= FLIES_KT)) return false;
        if (isOver(target)) return true;
        return directory.runwayEnds(end).some((e) => { const d = finalNm(directory, target, target.courseTrue, e); return d !== null && d <= nm; });
      });
    },
    /** Every aircraft and vehicle on the ground of the field. */
    onTheGround(field, except) {
      const { origin } = layoutOf(field);
      const ctx = { missionData: missionData(), convergenceAt };
      return trackStore.getAll().filter(t => t.id !== except && ON_THE_GROUND.includes(t.category) && Number.isFinite(t.lat)
        && haversineM(t.lat, t.lon, origin.lat, origin.lon) <= NEAR_FIELD_M).map(t => targetOf(t, ctx)).filter(t => t.airborne === false);
    },
    isPlayerOnTheGround(field) { return this.onTheGround(field, null).some(t => Boolean(trackStore.get(t.trackId)?.player)); },
    /** How high over the ground of a field the track is, Infinity away from every field, null when that is not known. */
    aglFtOf(trackId) {
      const track = trackStore.get(trackId);
      if (!track || !missionData() || !Number.isFinite(track.alt)) return null;
      return targetOf(track, { missionData: missionData(), convergenceAt }).aglFt ?? Infinity;
    },
    /** @returns {object|null} the track's target when it is on, or low over, a runway of the field, whichever DCS chose */
    ownOn(field, trackId) {
      const track = trackStore.get(trackId);
      return track ? [...occupied(layoutOf(field), [track]).values()].flat()[0] ?? null : null;
    },
    /**
     * Whether something else may be why DCS does not land the track on `end`: a player's aircraft or a moving one near the field and not high
     * above it, or anything on the runway. A parked one without a player is none, DCS lands past it. The fleet's own are not looked at:
     * one is landed at a time.
     */
    isBusy(end, trackId) {
      const own = trackStore.get(trackId);
      const { origin } = layoutOf(directory.fieldOf(end));
      const isInTheWay = (t) => !t.simulated && AIRCRAFT.includes(t.category) && (Boolean(t.player) || (t.groundSpeed ?? 0) >= TAXIES_MS)
        && t.alt <= (own?.alt ?? Infinity) + ABOVE_M && haversineM(t.lat, t.lon, origin.lat, origin.lon) <= TRAFFIC_NM * M_PER_NM;
      return this.onRunway(end, trackId).length > 0 || trackStore.getAll().some(isInTheWay);
    },
    isPlayerWithin: (nm, { lat, lon }) => trackStore.getAll().some(t => t.player && haversineM(t.lat, t.lon, lat, lon) <= nm * M_PER_NM),
  };
}

module.exports = { createRunwayWatch };
