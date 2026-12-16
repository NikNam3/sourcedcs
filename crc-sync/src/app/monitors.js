'use strict';

// The monitors createApp runs, built in one place and handed back by name, plus the one function that composes
// efsp-alerts. After the switch-over (STATE-MODEL-PLAN-S2 Task 14) only the short-term conflict alert and MCI is left,
// reading the flight records through the Task 13 adapters (src/flight-runtime/adapters/): which tracks are flights,
// who has track control, which flights alert as tracked. Conformance, the airspace-entry alert, the obligations, the
// surveillance hints, the TOFI regime, the carrier tick, PAR, metrics and the CA/MCI exemptions are gone until stage 4
// (the human's 1A; carrier and tactical off, H204). Frames leave through `hubLink` (late-binding.js): the hub is built
// after this.

const { ConflictAlertMonitor, mciFloorFt } = require('../conflict-alert');
const { ATC_CLASSES } = require('../efsp/position-coverage');
const { loadAlertingConfig } = require('../alerting-config');
const { indicatedAltFt } = require('../altimetry');

const FT_PER_M = 3.28084;

/**
 * @param {object} deps
 * @param {object} deps.efsp the kept stores (src/efsp/index.js): `facility`
 * @param {object} deps.airspaces the one airspace reader (src/airspace/areas.js)
 * @param {object} deps.flight the flight runtime's `adapters` (src/flight-runtime/index.js)
 * @param {object} deps.missionClock
 * @param {object} deps.trackStore
 * @param {object} deps.surveillance `{ transponders, identity }`
 * @param {object} deps.theaterContext
 * @param {object} deps.grpcClient
 * @param {{get: () => object}} deps.hubLink
 * @param {{beacon?:Function, callsign?:Function}} [deps.trackSeams]
 * @param {{elevationAt:Function}|null} [deps.terrainStore] the ground under an MCI intruder (docs/adr/0118); null: sea level
 */
function buildMonitors({ efsp, airspaces, flight, missionClock, trackStore, surveillance, theaterContext, grpcClient, hubLink, trackSeams = {}, terrainStore = null }) {
  const { transponders, identity } = surveillance;
  const facility = efsp.facility;
  const alertingConfig = loadAlertingConfig();

  // docs/adr/0118 (H134 LT-RQ16 a, H136 VQ7 a, VQ8 a): CA between tracked (bound) contacts, MCI between a tracked one and
  // an untracked one that reports altitude, nothing between two untracked. No exemption until stage 4 (1A).
  const conflictAlertMonitor = new ConflictAlertMonitor({
    trackStore,
    config: alertingConfig.conflictAlert,
    trackedFlights: () => flight.identity.trackedFlights(),
    activeMarsaFor: flight.activeMarsaFor,
    flightSizeOf: flight.flightSizeOf,
    isCarrierFlight: flight.isCarrierFlight,
    // A transponder that replies is Mode C here (surveillance/transponder.js); a test's seam answers with a code.
    reportsAltitude: trackSeams.beacon ? ((track) => trackSeams.beacon(track) != null) : ((track) => !!transponders.transponderOf(track)),
    mciShownAt: (intruder, facilityId, positionId) => mciShownAt(intruder, facilityId, positionId),
    // No MCI inside Class D (conflict-alert.js header). An area's limits are indicated feet (I4).
    mciInhibited: (track) => {
      if (!Number.isFinite(track.lat) || !Number.isFinite(track.lon) || !Number.isFinite(track.alt)) return false;
      const altFt = indicatedAltFt(track.alt, grpcClient.getWeather(), theaterContext.transitionAltFt());
      const j = airspaces.jurisdictionAt({ lat: track.lat, lon: track.lon, altFt });
      return !!j && j.airspaceClass === 'D';
    },
    // docs/adr/0145: only an ATC Position is shown CA, so only one suppresses it; the suppression is stamped in mission time.
    isAtcPosition: (positionId) => ATC_CLASSES.has(facility.getPositionClass(positionId)),
    clock: missionClock,
    // docs/adr/0147 (H176): shown only at the Positions with track control of the aircraft (the flight's control fact).
    trackControlOf: (flightId) => flight.flightControlOf(flightId).map(positionId => ({ facilityId: facility.facilityOf(positionId), positionId })),
    // Alert text names each aircraft the way identity does (docs/adr/0059).
    callsignFor: trackSeams.callsign || ((track) => identity.labelFor(track.id)),
    // A VFR flight with no code is not on flight following: it alerts as untracked (conflict-alert.js header).
    alertsAsTracked: flight.alertsAsTracked,
  });

  /**
   * docs/adr/0118: is an MCI with this intruder shown at this Position? An ATC Position, MCI not inhibited there (JO 7210.3EE
   * para 12-6-12 d), and the intruder above its Facility's base altitude (para 12-6-12 b, 8-2-5 b). AGL needs the ground:
   * where terrain is not known (no terrain cache for the theater, docs/adr/0133) the ground is taken as sea level (ours); the
   * high-terrain rule of para 8-2-5 b applies only where it is known.
   */
  function mciShownAt(intruder, facilityId, positionId) {
    if (!ATC_CLASSES.has(facility.getPositionClass(positionId))) return false;
    const mci = facility.getModeCIntruder(facilityId);
    if (mci.inhibitedPositions.includes(positionId)) return false;
    if (!intruder || !Number.isFinite(intruder.alt)) return false;
    const altFt = intruder.alt * FT_PER_M;
    const groundM = terrainStore && typeof terrainStore.elevationAt === 'function' ? terrainStore.elevationAt(intruder.lon, intruder.lat) : null;
    const groundFt = Number.isFinite(groundM) ? groundM * FT_PER_M : null;
    return altFt > mciFloorFt(mci, groundFt);
  }

  // The one place efsp-alerts is composed (docs/adr/0067): the whole alert state each time, so every slice is sent.
  function broadcastEfspAlerts() {
    hubLink.get().broadcastEfspAlerts({
      conflictAlert: conflictAlertMonitor.getAll(),
      // Not sent: which sessions an MCI is for (docs/adr/0118), asked per session by the hub.
      conflictAlertFor: (conflict, positions) => conflictAlertMonitor.deliverableTo(conflict, positions),
      // docs/adr/0145: how it is shown to the session, `suppressedAt` its own Positions where a controller suppressed it.
      conflictAlertAs: (conflict, positions) => conflictAlertMonitor.presentFor(conflict, positions),
    });
  }

  return { conflictAlertMonitor, broadcastEfspAlerts };
}

module.exports = { buildMonitors };
