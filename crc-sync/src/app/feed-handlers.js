'use strict';

// What createApp's start() attaches to the DCS-gRPC and SRS clients' events, in this order, and stop() detaches again: unit
// telemetry into the TrackStore (but for the traffic's own aircraft, which app/traffic-wiring.js takes, and the ships' cold jets), the mission load
// (clearing the picture, then handing the load to the mission picture), status and weather. The game clock, the mission session and the theater are not here: app/sim-wiring.js follows the SOT,
// and what belonged to the old theater is re-derived when the mission picture is ready (app/sim-wiring.js).

const { wireCollabSession } = require('../collab-wiring');

/**
 * @param {object} d
 * @param {{noteLoad: Function}} d.missionPicture sim/mission-picture.js
 * @param {{takesUnit: Function, unitGone: Function, missionLoaded: Function}} d.traffic app/traffic-wiring.js
 * @param {{missionLoaded: Function}} d.dcsOrders src/dcs-orders.js
 * @param {{takesUnit: Function}} d.decks flight-runtime/ships/deck/index.js
 * @param {{refuel: Function}} d.tankers flight-runtime/ships/tanker/index.js
 * @param {{crashed: Function}} d.deckUnits flight-runtime/ships/deck/units.js
 * @returns {{attach: () => void, detach: () => void}}
 */
function createFeedHandlers({ grpcClient, srsClient, trackStore, surveillance, missionSession, wsHub, coverageEngine, collabStore, missionPicture, traffic, dcsOrders, decks, deckUnits, tankers }) {
  const { transponders } = surveillance;
  const attached = []; // [emitter, event, fn], so detach() removes exactly these
  const unsubscribe = []; // the mission session's listeners, removed by detach() too
  function on(emitter, event, fn) { emitter.on(event, fn); attached.push([emitter, event, fn]); }
  const grpcTap = { on: (event, fn) => on(grpcClient, event, fn) };

  function attach() {
    on(grpcClient, 'unit', (unitData) => {
      if (!traffic.takesUnit(unitData) && !decks.takesUnit(unitData)) trackStore.update(unitData);
    });
    on(grpcClient, 'gone', (id) => {
      if (traffic.unitGone(id)) return;
      trackStore.remove(id);
      transponders.release(id);
    });

    on(grpcClient, 'mission-load', (missionData) => {
      trackStore.clear();
      surveillance.clear();
      dcsOrders.missionLoaded();
      traffic.missionLoaded();
      // collabStore is NOT cleared here: a mission-load that does not roll the mission
      // session keeps the same unit ids (docs/adr/0094); a roll clears it (collab-wiring.js).
      // Every radar id, sweep phase and line-of-sight answer belonged to the
      // theater that just went away.
      coverageEngine.reset();
      // The track store counts the clear (tracks.js `clears`): the flight runtime's world feed keeps every binding
      // while the picture refills, STALE_MS after DCS's first update, and only then is a bound track still missing
      // gone (`radarId lost`, unbound, bound again on its code; world-feed/bindings.js, S5; end review R3a I3). A
      // mission-load keeps the DCS unit ids (docs/adr/0094), so the same contacts come back bound.
      // Do NOT clear the flight store here: flights are durably persisted and a bare mission-load (every gRPC connect)
      // MUST NOT end them (docs/adr/0002). They end only at the mission reset, which mission-session.js decides and
      // app/archive.js wires (S6, docs/adr/0108).
      // The theater-dependent half waits for the SOT's theater (sim/mission-picture.js).
      missionPicture.noteLoad(missionData);
    });

    on(grpcClient, 'refuel', (event) => tankers.refuel(event));
    on(grpcClient, 'crash', ({ unit }) => deckUnits.crashed(unit));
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
