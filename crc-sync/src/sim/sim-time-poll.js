'use strict';

// Reads the SOT's `sim.time` into the mission clock (mission-clock.js) every 5 s, the cadence the old DCS-gRPC time
// poll had. The first read does not wait an interval. A read still running when the next interval comes is not
// doubled: sot-client gives up after its own timeout, and the next interval asks again.
// Without a SOT (`sot === null`) the clock is told so once (WALL, NOT_CONFIGURED) and nothing is polled.

const log = require('../log').logger('sim-time');

const DEFAULT_INTERVAL_MS = 5000;
const UNREACHABLE = Object.freeze({ state: 'NONE', reason: 'UNREACHABLE' });

/**
 * @param {object} d
 * @param {{get: Function}|null} d.sot the sot-client (src/sot.js), or null
 * @param {{apply: Function}} d.clock the MissionClock
 * @param {(known: object|null) => void} d.onApplied runs after every apply (the hub's game-time broadcast)
 * @param {number} [d.intervalMs]
 * @returns {() => void} stop
 */
function startSimTimePoll({ sot, clock, onApplied, intervalMs = DEFAULT_INTERVAL_MS }) {
  function applied(known) {
    clock.apply(known);
    try { onApplied(known); } catch (err) { log.error('onApplied failed', { error: err && err.message }); }
  }
  if (!sot) {
    applied(null);
    return () => {};
  }
  let busy = false;
  let stopped = false;
  async function read() {
    if (busy || stopped) return;
    busy = true;
    try {
      const known = await sot.get('sim', 'time');
      if (!stopped) applied(known);
    } catch (err) {
      // sot-client answers an outage itself; a throw here is a bug, and the clock is still told it has no answer.
      log.error('sim.time read failed', { error: err && err.message });
      if (!stopped) applied(UNREACHABLE);
    } finally {
      busy = false;
    }
  }
  read();
  const timer = setInterval(read, intervalMs);
  return () => { stopped = true; clearInterval(timer); };
}

module.exports = { startSimTimePoll, DEFAULT_INTERVAL_MS };
