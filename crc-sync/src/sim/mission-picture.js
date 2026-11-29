'use strict';

// The mission picture (docs/wip/DES-SSOT.md): crc-sync's own mission load (airports, navpoints, drawings, bullseyes from
// DCS-gRPC) joined with the theater the SOT names in sim.time. Nothing theater-dependent runs on the load alone: the ICAO
// codes, the theater message, the terrain cache and the wind-derived runways all wait until both are known.
// onReady runs then, and again when either the load or the theater changes. The same theater twice runs nothing.
// The load itself is crc-sync's own, not the SOT's: while no theater is known, onLoad gets it at once with `theatre`
// and every `icao` null (DES-SSOT rule 3: work on without the datum), and onReady sends it again filled in.

/**
 * @param {object} d
 * @param {{icaoFor: (theater: string, ...names: string[]) => string|null}|null} d.airfields src/airfields.js's index
 * @param {(picture: object) => void} d.onReady gets `{ ...missionData, theatre, airports }`, each airport with its `icao`
 * @param {(missionData: object) => void} [d.onLoad] a load while no theater is known: `theatre` and each `icao` null
 * @returns {{noteLoad: (missionData: object) => void, noteTheater: (theater: string|null) => void, last: () => object|null}}
 */
function createMissionPicture({ airfields, onReady, onLoad = () => {} }) {
  let load = null;
  let theater = null;
  let last = null;

  // An airport's `dcsNames` (display name, internal name) are only for the lookup: they do not go on the wire.
  function airportOf({ dcsNames, ...airport }) {
    const names = Array.isArray(dcsNames) ? dcsNames : [airport.name];
    return { ...airport, icao: theater && airfields ? airfields.icaoFor(theater, ...names) : null };
  }

  function run() {
    if (!load) return;
    if (!theater) { onLoad({ ...load, theatre: null, airports: (load.airports || []).map(airportOf) }); return; }
    last = { ...load, theatre: theater, airports: (load.airports || []).map(airportOf) };
    onReady(last);
  }

  return {
    noteLoad(missionData) {
      load = missionData || null;
      run();
    },
    // No theater (null or empty) is no news: the last one known stands.
    noteTheater(next) {
      if (typeof next !== 'string' || next === '' || next === theater) return;
      theater = next;
      run();
    },
    last: () => last,
  };
}

module.exports = { createMissionPicture };
