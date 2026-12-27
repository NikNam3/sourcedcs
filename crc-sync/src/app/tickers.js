'use strict';

// Every timer the service runs, by name. start() (app.js) installs them, stop() clears them; the tests drive them by name
// instead of by clock. The Board's tickers (the NLA and obligations sweep, plan posting, correlation, handoff control, the
// transit sweep, the carrier, the old PAR monitor, the TOFI regime, conformance, metrics and the archiver) are gone with the Board
// (STATE-MODEL-PLAN-S2 Task 14, docs/wip/state-model-s2/cut-list.md): the flight runtime's two take their place.

const log = require('../log').logger('app');

// One sweep for the whole server, over only the radars somebody is actually looking through, and those the strips are tracked with
// (docs/adr/0213) — an unattended airfield's radar costs nothing. Illumination instants are computed rather than sampled (docs/adr/0043), so this interval is a delivery
// choice: it bounds how late a contact can appear, not whether it appears at all. 250ms against real scan periods of 2-3s is
// well inside the noise.
const COVERAGE_TICK_MS = 250;

/**
 * @param {object} d everything a tick reads or drives: wsHub, trackStore, collabStore, surveillance, theaterContext,
 *   missionClock, wallClock, picture (`{sensorSpecs, coverageEngine, sweptRadars, currentRadars, datalink}`), monitors
 *   (monitors.js: the conflict alert and broadcastEfspAlerts), `flightTickers` (the flight runtime's flight-recheck and
 *   flight-plans, src/flight-runtime/index.js), `atisTicker` (the runway in use from the wind, the automatic ATIS and the
 *   airport-state message, app/atis-wiring.js), `reportsTicker` (app/reports-wiring.js), `missionState` (`{ lastMissionData }`, kept by
 *   the gRPC handlers), `clockPolled` (`() => boolean`, true while app/sim-wiring.js really polls sim.time into the clock),
 *   `par` (app/par-wiring.js: `{ sampler, sampleMs }`, docs/adr/0190), `dcsOrders` (dcs-orders.js), `trafficTickers` (app/traffic-wiring.js, docs/adr/0194)
 * @returns {{name: string, periodMs: number, tick: Function}[]}
 */
function buildTickers({ wsHub, trackStore, collabStore, surveillance, theaterContext, missionClock, wallClock, picture, monitors, flightTickers, atisTicker, reportsTicker, clockPolled = () => false, par, dcsOrders, trafficTickers }) {
  if (!wallClock || typeof wallClock.now !== 'function') throw new Error('buildTickers needs the injected wallClock (rule 5)');
  if (!Array.isArray(flightTickers)) throw new Error('buildTickers needs the flight runtime\'s tickers');
  if (!atisTicker) throw new Error('buildTickers needs the ATIS ticker (app/atis-wiring.js)');
  if (!reportsTicker) throw new Error('buildTickers needs the weather reports\' ticker (app/reports-wiring.js)');
  if (!par) throw new Error('buildTickers needs the PAR (app/par-wiring.js)');
  if (!Array.isArray(trafficTickers)) throw new Error('buildTickers needs the traffic\'s tickers (app/traffic-wiring.js)');
  if (!dcsOrders) throw new Error('buildTickers needs the queue of orders to DCS (dcs-orders.js)');
  const { alerts, broadcastEfspAlerts, inhibitsChanged } = monitors;
  const { sensorSpecs, coverageEngine, sweptRadars, currentRadars, datalink } = picture;

  // The radar list itself changes under everyone — an AWACS takes off or lands, a ship spawns — and until this existed nothing
  // told a client about it. A GCI controller whose AWACS had just got airborne started receiving contacts through it while their
  // coverage panel still listed nothing and the "NO RADAR COVERAGE" banner stayed up, because coverage was only re-sent on
  // efsp-set-positions and on mission load. Compared by id set so the refresh fires once per takeoff, not once per tick.
  let lastRadarIds = '';
  let lastClockSource = missionClock.source;
  return [
    { name: 'signon-grace', periodMs: 1000, tick: () => wsHub.sweepPendingSignOffs() },
    { name: 'datalink-locks', periodMs: sensorSpecs.datalink.lockPollMs, tick: () => datalink.pollLocks() },
    { name: 'coverage', periodMs: COVERAGE_TICK_MS, tick: () => {
      const radars = currentRadars();
      const ids = radars.map(r => r.id).sort().join(',');
      if (ids !== lastRadarIds) {
        lastRadarIds = ids;
        wsHub.refreshAllCoverage();
      }
      coverageEngine.tick(sweptRadars(), trackStore.getAll(), wsHub.getMissionData(), wallClock.now());
    } },
    // An injected clock (a test's) has no sim.time poll to broadcast after each answer, so this does it: on the wall
    // clock every 5 s, and when the source changes. While the poll runs (clockPolled()) the poll's own callback does both; with no
    // SOT to ask the poll applies its one null and stops, and this does them again.
    { name: 'clock-source', periodMs: 5000, tick: () => {
      if (clockPolled()) return;
      const source = missionClock.source;
      if (source === 'WALL' || source !== lastClockSource) wsHub.broadcastGameTime();
      if (theaterContext.noteClock()) wsHub.broadcastTheater();
      lastClockSource = source;
    } },
    // ── Stale reaper — mirrors crc-desktop's original 12s track eviction, now
    // also evicts orphaned CollaborativeStore entries in the same tick. ─────
    { name: 'stale-reaper', periodMs: 5000, tick: () => {
      const n = trackStore.expireStale();
      const activeIds = new Set(trackStore.getAll().map(t => String(t.id)));
      const evicted = collabStore.evictStale(activeIds);
      surveillance.forget(activeIds);
      if (n > 0 || evicted > 0) log.info('expired stale tracks and evicted overlay entries', { tracks: n, overlayEntries: evicted });
    } },
    // Orders DCS never answered are given up, before the ships and the traffic send new ones (docs/adr/0224).
    { name: 'dcs-orders', periodMs: 1000, tick: () => dcsOrders.tick() },
    // The flight world's 1 Hz recheck (track bindings, track and clock events, the H189 revert) with the wire's 1 Hz check,
    // and the plan link (posting, purging, the SOT status outbox): src/flight-runtime/index.js.
    ...flightTickers,
    // After the flight world's tick: the runway in use from the wind, the ATIS on or off the air (docs/adr/0189).
    atisTicker,
    // What the ATIS and the forecast say of each airport, to the SOT when it changed (docs/adr/0192).
    reportsTicker,
    // What ended, started or moved in the airspaces since: each session's own delta (src/airspace/wire.js).
    { name: 'airspace', periodMs: 1000, tick: () => wsHub.sendAirspace() },
    // The PAR picture (docs/adr/0190): measured, then each PAR session its frame (src/par/; H115: under a second).
    { name: 'par', periodMs: par.sampleMs, tick: () => { par.sampler.tick(); wsHub.sendPar(); } },
    // A ship as she is, to the sessions at her (docs/adr/0226).
    { name: 'ship-picture', periodMs: 1000, tick: () => wsHub.sendShipPicture() },
    // CA stays on the wall clock: it only compares track ages, which tracks.js stamps in wall time, and shows no time of day.
    // Conformance, the hints and the airspace-entry alert are gone until stage 4 (1A).
    { name: 'conflict-alert', periodMs: 1000, tick: () => { const alerted = alerts.tick(wallClock.now()); if (inhibitsChanged() || alerted) broadcastEfspAlerts(); } },
    // The overflights: the aircraft, the automatic Center and the new flights, each on its own (docs/adr/0194).
    ...trafficTickers,
  ];
}

module.exports = { buildTickers, COVERAGE_TICK_MS };
