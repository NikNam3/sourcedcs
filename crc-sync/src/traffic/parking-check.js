'use strict';

// Whether DCS still has a field's parking places where its file says (config/ground/, docs/adr/0221). A DCS update may number them anew, and an
// aircraft would then be put or sent to a wrong one. Asked after each mission load and every few minutes; until DCS has said they are right, and when they are not,
// nobody is moved on our word at that field. The same answer says what the mission has standing there: a static aircraft takes a place as any other does,
// and which places DCS does not give: players' slots, or taken in a way nothing else shows.

const { haversineM } = require('../geo.js');
const { parkingLua, clearLua } = require('./dcs-parking-lua.js');

const SAME_M = 5;            // two places are more than 20 m apart
const ASK_AGAIN_MS = 10_000;
const LOOK_AGAIN_MS = 2 * 60_000;

/** The names of the file's places DCS does not have there. */
function wrongPlaces(spots, places) {
  const byId = new Map(places.map(([id, lat, lon]) => [id, { lat, lon }]));
  return spots.filter((s) => { const at = byId.get(s.id); return !at || haversineM(at.lat, at.lon, s.lat, s.lon) > SAME_M; }).map(s => s.name);
}

/**
 * @param {{ networks: { of(field) }, dcs: { askField(field, what, lua, done) }, runwayAt: (field) => { lat, lon }, wallClock: { now() }, log: { info, warn } }} d
 */
function createParkingCheck({ networks, dcs, runwayAt, wallClock, log }) {
  const known = new Map(); // field -> { isRight: boolean|null, askedAt, statics: { lat, lon, spanM, isAircraft, name }[], taken: ids, refused: ids }

  function ask(field, state) {
    if (wallClock.now() - state.askedAt < (state.isRight === null ? ASK_AGAIN_MS : LOOK_AGAIN_MS)) return;
    const isAsked = dcs.askField(field, 'places', parkingLua({ runwayAt: runwayAt(field) }), (ok, answer) => {
      if (!ok || !Array.isArray(answer.places) || known.get(field) !== state) return;
      const wrong = wrongPlaces(networks.of(field).spots, answer.places);
      const wasRight = state.isRight;
      state.isRight = wrong.length === 0;
      state.taken = answer.places.filter(([, , , isFree]) => isFree === false).map(([id]) => id);
      state.statics = (Array.isArray(answer.statics) ? answer.statics : []).map(([lat, lon, spanM, isAircraft, name = null]) => ({ lat, lon, spanM, isAircraft, name }));
      if (!state.isRight && wasRight !== false) log.warn('DCS has other parking places than the field\'s file: nobody is moved there', { field, places: wrong.slice(0, 10).join(' '), count: wrong.length });
    });
    if (isAsked) state.askedAt = wallClock.now();
  }

  return {
    /** Asks DCS where it has not said so yet. */
    isRight(field) {
      if (!known.has(field)) known.set(field, { isRight: null, askedAt: -Infinity, statics: [], taken: [], refused: new Set() });
      const state = known.get(field);
      ask(field, state);
      return state.isRight === true;
    },
    /** What the mission has standing at the field, none before DCS has said so. */
    staticsAt: (field) => known.get(field)?.statics ?? [],
    /** The ids of the places DCS gives nobody. */
    takenAt: (field) => [...(known.get(field)?.taken ?? []), ...(known.get(field)?.refused ?? [])],
    /** DCS put an aircraft somewhere else than into this place: not asked for again in this mission. */
    refuses(field, id) { known.get(field)?.refused.add(id); },
    /** Takes static objects of that name away from the field until the next mission load. */
    takeAway(field, names) {
      const state = known.get(field);
      return Boolean(state) && dcs.askField(field, 'clear', clearLua({ names }), (ok) => {
        if (!ok) return;
        state.statics = state.statics.filter(s => !names.includes(s.name));
        log.info('static aircraft in the way were taken away', { field, names: names.join(', ') });
      });
    },
    clear: () => known.clear(),
  };
}

module.exports = { createParkingCheck, wrongPlaces };
