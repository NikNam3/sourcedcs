'use strict';

// What createApp's start() attaches to the DCS-gRPC and SRS clients' events, in this order, and stop() detaches again: unit
// telemetry into the TrackStore, the mission load (clearing the picture, then handing the load to the mission picture),
// status and weather. The game clock, the mission session and the theater are not here: app/sim-wiring.js follows the SOT,
// and what belonged to the old theater is re-derived when the mission picture is ready (app/sim-wiring.js).

const { wireCollabSession } = require('../collab-wiring');

/**
 * @param {object} d
 * @param {{lastMissionData: object|null}} d.missionState written here on every mission load, read by the airport-weather ticker
 * @param {{noteLoad: Function}} d.missionPicture sim/mission-picture.js
 * @returns {{attach: () => void, detach: () => void}}
 */
function createFeedHandlers({ grpcClient, srsClient, trackStore, surveillance, missionSession, wsHub, correlationReconciler, coverageEngine, collabStore, missionState, missionPicture }) {
  const { transponders } = surveillance;
  const attached = []; // [emitter, event, fn], so detach() removes exactly these
  const unsubscribe = []; // the mission session's listeners, removed by detach() too
  function on(emitter, event, fn) { emitter.on(event, fn); attached.push([emitter, event, fn]); }
  const grpcTap = { on: (event, fn) => on(grpcClient, event, fn) };

  function attach() {
    on(grpcClient, 'unit', (unitData) => {
      trackStore.update(unitData);
    });
    on(grpcClient, 'gone', (id) => { trackStore.remove(id); transponders.release(id); });

    on(grpcClient, 'mission-load', (missionData) => {
      missionState.lastMissionData = missionData;
      trackStore.clear();
      surveillance.clear();
      // collabStore is NOT cleared here: a mission-load that does not roll the mission
      // session keeps the same unit ids (docs/adr/0094); a roll clears it (collab-wiring.js).
      // Every radar id, sweep phase and line-of-sight answer belonged to the
      // theater that just went away.
      coverageEngine.reset();
      // And so did every track id. This is defect D1 in its most brutal form —
      // nothing about any airframe changed and every contact was re-minted — so
      // every Strip's correlation is dropped with a warning naming why, and the
      // next tick re-binds each one on its beacon code. §6.6 rule 3 permits
      // exactly two outcomes on an identity change; this does both, in order,
      // rather than leaving a stale binding pointing at a contact that is gone.
      correlationReconciler.resetPicture('MISSION_RELOAD');
      // Do NOT add efsp.boardStore.clear()/efsp.flightDataStore.clear() here — EFSP
      // Strips are durably persisted and a bare mission-load (every gRPC connect) MUST NOT clear them (docs/adr/0002). The Board is
      // cleared only by the mission reset, which mission-session.js decides and app.js wires (docs/adr/0108).
      // The theater-dependent half waits for the SOT's theater (sim/mission-picture.js).
      missionPicture.noteLoad(missionData);
    });

    on(grpcClient, 'status', (state) => wsHub.setGrpcStatus(state));
    on(grpcClient, 'weather', (data) => wsHub.setWeather(data));
    unsubscribe.push(...wireCollabSession({ grpcClient: grpcTap, missionSession, collabStore })); // docs/adr/0094

    on(srsClient, 'status', (state) => wsHub.setSrsStatus(state));
  }

  function detach() {
    for (const [emitter, event, fn] of attached.splice(0)) emitter.removeListener(event, fn);
    for (const off of unsubscribe.splice(0)) off();
  }

  return { attach, detach };
}

module.exports = { createFeedHandlers };
