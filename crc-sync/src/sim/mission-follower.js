'use strict';

// Follows the SOT's `sim.mission` (docs/wip/DES-SSOT.md): on every change on the stream, on a resync and each time the
// stream is live again, the answer is read again and applied to the MissionSession (mission-session.js). One read at a
// time: cues that come during a read give one more read after it, not one each. Without a SOT nothing is followed.

const log = require('../log').logger('sim-mission');

/**
 * @param {object} d
 * @param {{get: Function, subscribe: Function}|null} d.sot the sot-client (src/sot.js), or null
 * @param {{apply: Function}} d.session the MissionSession
 * @returns {{stop: () => void}}
 */
function followMission({ sot, session }) {
  if (!sot) return { stop() {} };
  let stopped = false;
  let reading = false;
  let again = false;

  // A throw from the session is its own failure, not a failed read.
  function apply(known) {
    try { session.apply(known); } catch (err) { log.error('sim.mission apply failed', { error: err && err.message }); }
  }

  async function read() {
    if (stopped) return;
    if (reading) { again = true; return; }
    reading = true;
    try {
      do {
        again = false;
        try {
          const known = await sot.get('sim', 'mission');
          if (!stopped) apply(known);
        } catch (err) {
          log.error('sim.mission read failed', { error: err && err.message });
        }
      } while (again && !stopped);
    } finally {
      reading = false;
    }
  }

  const subscription = sot.subscribe(['sim.mission'], {
    onChange: () => { read(); },
    onResync: () => { read(); },
    onState: (state) => { if (state === 'live') read(); },
  });
  return { stop() { stopped = true; subscription.close(); } };
}

module.exports = { followMission };
