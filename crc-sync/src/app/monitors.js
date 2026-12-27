'use strict';

// The monitors createApp runs, built in one place and handed back by name, plus the one function that composes
// efsp-alerts. After the switch-over (STATE-MODEL-PLAN-S2 Task 14) only the short-term conflict alert and MCI is left,
// reading the flight records through the Task 13 adapters (src/flight-runtime/adapters/): which tracks are flights,
// who has track control, which flights alert as tracked. Conformance, the airspace-entry alert, the obligations, the
// surveillance hints, the TOFI regime, the carrier tick, PAR and metrics are gone until stage 4
// (the human's 1A; carrier and tactical off, H204). Frames leave through `hubLink` (late-binding.js): the hub is built
// after this.

const { createAlerts } = require('../alerts');
const { mciShownAtFor, classDInhibitFor } = require('../alerts/conflict-roles');
const { createInhibits } = require('../alerts/inhibits');
const { createRunwayKind } = require('../alerts/runway-kind');
const { alertInhibit, towerState } = require('../alerts/inhibit-wire');
const { createArrivalRunwayKind } = require('../alerts/arrival-runway');
const { createLowAltitudeKind } = require('../alerts/low-altitude-kind');
const { createAtpaKind } = require('../alerts/atpa-kind');
const { indicatedAltFt } = require('../altimetry');
const { ATC_CLASSES } = require('../positions/position-coverage');
const { loadAlertingConfig } = require('../alerting-config');

/**
 * @param {object} deps
 * @param {object} deps.efsp the kept stores (src/efsp/index.js): `facility`
 * @param {object} deps.airspaces the one airspace reader (src/airspace/areas.js)
 * @param {object} deps.directory the facility directory (src/facility/directory.js): the runway safety logic's fields
 * @param {object} deps.flight the flight runtime's `adapters` (src/flight-runtime/index.js)
 * @param {{world: () => object}} deps.flightStore the flight runtime's store, whose relations inhibit pairs
 * @param {{minimaFor: Function, isLowAtShip: Function}} deps.ships the ships as measured (src/flight-runtime/ships/index.js)
 * @param {object} deps.missionClock
 * @param {object} deps.trackStore
 * @param {object} deps.surveillance `{ transponders, identity }`
 * @param {object} deps.theaterContext
 * @param {object} deps.grpcClient
 * @param {{get: () => object}} deps.hubLink
 * @param {{beacon?:Function, callsign?:Function}} [deps.trackSeams]
 * @param {{elevationAt:Function}|null} [deps.terrainStore] the ground under an MCI intruder (docs/adr/0118); null: sea level
 * @param {(type, end) => object|null} [deps.procedureOf] approaches/approaches.js
 */
function buildMonitors({ efsp, airspaces, directory, flight, flightStore, ships, missionClock, trackStore, surveillance, theaterContext, grpcClient, hubLink, trackSeams = {}, terrainStore = null, procedureOf }) {
  const { transponders, identity } = surveillance;
  const alertingConfig = loadAlertingConfig();

  const isAtcPosition = (positionId) => ATC_CLASSES.has(directory.positionClassOf(positionId));
  // docs/adr/0118 (H134 LT-RQ16 a, H136 VQ7 a, VQ8 a): CA between tracked (bound) contacts, MCI between a tracked one and
  // an untracked one that reports altitude, nothing between two untracked (src/alerts/).
  const inhibits = createInhibits(flightStore);
  // ASDE-X's runway safety logic (alerts/runway-kind.js): shown to each towered field's LC.
  const runway = createRunwayKind({
    directory, convergenceAt: (lat, lon) => theaterContext.convergenceAt(lat, lon), world: () => flightStore.world(),
    missionData: () => hubLink.get().getMissionData(), formationMemberTracks: inhibits.formationMemberTracks,
    callsignFor: (track) => (track ? (trackSeams.callsign || ((t) => identity.labelFor(t.id)))(track) : null),
    config: alertingConfig.runwaySafety, clock: missionClock,
  });
  // STARS ARV (alerts/arrival-runway.js): lined up with another runway than the one cleared to.
  const arrivalRunway = createArrivalRunwayKind({
    directory, flightOfTrack: (id) => flight.identity.flightOfTrack(id), missionData: () => hubLink.get().getMissionData(),
    convergenceAt: (lat, lon) => theaterContext.convergenceAt(lat, lon), config: alertingConfig.arrivalRunway,
  });
  // STARS MSAW (alerts/low-altitude-kind.js): the general terrain monitor and the approach path monitor, LA in line 0.
  const lowAltitude = terrainStore ? createLowAltitudeKind({
    terrainStore, directory, procedureOf, flightOfTrack: (id) => flight.identity.flightOfTrack(id),
    modeCFt: trackSeams.beacon
      ? (track) => (trackSeams.beacon(track) != null ? track.alt / 0.3048 : null)
      : (track) => (transponders.transponderOf(track) && Number.isFinite(track.alt) ? indicatedAltFt(track.alt, grpcClient.getWeather() || {}, theaterContext.transitionAltFt()) : null),
    missionData: () => hubLink.get().getMissionData(), convergenceAt: (lat, lon) => theaterContext.convergenceAt(lat, lon),
    isLowAtShip: ships.isLowAtShip,
    config: { lowAltitude: alertingConfig.lowAltitude, approachPath: alertingConfig.approachPath },
  }) : null;
  // ATPA (alerts/atpa-kind.js): the CWT wake and radar minima on every final, at the follower's track control.
  const atpa = createAtpaKind({ directory, flightOfTrack: (id) => flight.identity.flightOfTrack(id),
    missionData: () => hubLink.get().getMissionData(), convergenceAt: (lat, lon) => theaterContext.convergenceAt(lat, lon),
    config: alertingConfig.atpa });
  const trackControlOf = (flightId) => flight.flightControlOf(flightId).map(positionId => ({ facilityId: directory.facilityOf(positionId), positionId }));
  const controlsTrack = (positionId, trackId) => {
    const f = flight.identity.flightOfTrack(trackId);
    return !!f && trackControlOf(f.id).some(c => c.positionId === positionId);
  };
  const alerts = createAlerts({
    trackStore,
    kinds: [runway, arrivalRunway, atpa, ...(lowAltitude ? [lowAltitude] : [])],
    config: alertingConfig.conflictAlert,
    trackedFlights: () => flight.identity.trackedFlights(),
    // Formation members and MARSA participants are never compared (alerts/inhibits.js, from the relations; H207).
    ...inhibits,
    minimaFor: ships.minimaFor, // two at one ship (CV NATOPS 4.3)
    // A transponder that replies is Mode C here (surveillance/transponder.js); a test's seam answers with a code.
    reportsAltitude: trackSeams.beacon ? ((track) => trackSeams.beacon(track) != null) : ((track) => !!transponders.transponderOf(track)),
    mciShownAt: mciShownAtFor({ directory, isAtcPosition, terrainStore }),
    mciInhibited: classDInhibitFor({ airspaces, weather: () => grpcClient.getWeather(), transitionAltFt: () => theaterContext.transitionAltFt() }),
    // docs/adr/0145: only an ATC Position is shown an alert, so only one suppresses it; stamped in mission time.
    isAtcPosition,
    clock: missionClock,
    // docs/adr/0147 (H176): shown only at the Positions with track control of the aircraft (the flight's control fact).
    trackControlOf,
    // Alert text names each aircraft the way identity does (docs/adr/0059).
    callsignFor: trackSeams.callsign || ((track) => identity.labelFor(track.id)),
    // A VFR flight with no code is not on flight following: it alerts as untracked (alerts/conflict-roles.js).
    alertsAsTracked: flight.alertsAsTracked,
  });

  // The one place efsp-alerts is composed (docs/adr/0067): the whole alert state each time, every kind in one list.
  function broadcastEfspAlerts() {
    hubLink.get().broadcastEfspAlerts({
      alerts: alerts.getAll(),
      flashSec: alertingConfig.display.flashSec, // TC-17-61: how long a new line-0 alert flashes
      // Not sent: which sessions an alert is for (docs/adr/0147, 0118), asked per session by the hub.
      alertFor: (alert, positions) => alerts.deliverableTo(alert, positions),
      // docs/adr/0145: how it is shown to the session, `suppressedAt` its own Positions where a controller suppressed it.
      alertAs: (alert, positions) => alerts.presentFor(alert, positions),
      // S4 Task 13: the tower's inhibited targets and arrival-alerts-off, to a session holding an LC (alerts/inhibit-wire.js).
      // S4 Task 15: LA off without terrain (the list's LA OFF), and the tracks whose LA is inhibited, by a controller or as VFR.
      extraFor: (positions) => ({
        ...towerState(runway, directory.roleOf, positions),
        ...(!lowAltitude || lowAltitude.off() ? { lowAltitude: 'OFF' } : {}),
        ...(lowAltitude && lowAltitude.inhibitedTracks().length ? { laInhibited: lowAltitude.inhibitedTracks() } : {}),
      }),
      // The tower's runway inhibit message, answered here so the hub only routes it.
      alertInhibit: (session, msg) => alertInhibit(session, msg, { runway, lowAltitude, roleOf: directory.roleOf, controlsTrack }),
    });
  }

  // A flight that becomes VFR or IFR is switched off or on with no alert to say so.
  let saidInhibited = '';
  function inhibitsChanged() {
    const now = lowAltitude ? lowAltitude.inhibitedTracks().join() : '';
    const changed = now !== saidInhibited;
    saidInhibited = now;
    return changed;
  }

  return { alerts, runway, broadcastEfspAlerts, inhibitsChanged };
}

module.exports = { buildMonitors };
