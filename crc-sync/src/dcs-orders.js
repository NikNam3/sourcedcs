'use strict';

// The one queue of orders to DCS (docs/adr/0197, 0224): whoever moves something in DCS sends its Lua through here, the traffic's
// aircraft (traffic/dcs-aircraft.js) and the ships (flight-runtime/ships/steering/dcs-ships.js). One for all of them, so together
// they never keep DCS busier than one alone.
//   - at most MOST_OPEN Evals are open. One without an answer after ANSWER_MS is given up, and nobody asks for PAUSE_MS
//   - a patient order leaves the last place free: an aircraft that must go around does not wait behind a ship
//   - nothing waits in here: who is told no asks again with what is true then
// Times are wall time: DCS answers in it, whatever the mission clock does.

const MOST_OPEN = 3;
const ANSWER_MS = 10_000;
const PAUSE_MS = 30_000;

/**
 * @param {object} d
 * @param {(lua: string) => Promise<object>} d.evalLua grpc-client.js @param {() => boolean} d.linkUp
 * @param {{ now(): number }} d.wallClock @param {{ warn }} d.log
 */
function createDcsOrders({ evalLua, linkUp, wallClock, log }) {
  const open = new Set();
  let pausedUntil = -Infinity;

  const canAsk = ({ isPatient = false } = {}) => linkUp() && open.size < MOST_OPEN - (isPatient ? 1 : 0) && wallClock.now() >= pausedUntil;

  return {
    canAsk,
    /**
     * Sends `lua`, which answers `{ ok }` or `{ ok = false, why }`; `done(ok, answer)` once, `answer` null without one.
     * @returns {boolean} whether it was sent
     */
    ask(what, lua, done, options) {
      if (!canAsk(options)) return false;
      const call = { at: wallClock.now(), settle(ok, why, answer = null) {
        if (!open.delete(call)) return; // given up, or of a mission that is gone
        if (!ok) log.warn('DCS did not do it', { what, why });
        done(ok, answer);
      } };
      open.add(call);
      Promise.resolve().then(() => evalLua(lua))
        .then((answer) => call.settle(answer?.ok === true, answer?.why ?? 'no answer to read', answer), (e) => call.settle(false, e?.message));
      return true;
    },
    /** Once a second, before anybody asks. */
    tick() {
      const now = wallClock.now();
      for (const call of [...open]) {
        if (now - call.at < ANSWER_MS) continue;
        pausedUntil = now + PAUSE_MS;
        call.settle(false, 'no answer');
      }
    },
    /** Another mission, or the link to DCS anew: what was open there is nobody's any more. */
    missionLoaded() {
      open.clear();
      pausedUntil = -Infinity;
    },
  };
}

module.exports = { createDcsOrders };
