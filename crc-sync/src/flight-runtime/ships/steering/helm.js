'use strict';

// What the system itself does about who steers a ship (state page H4, H5; docs/adr/0224): the world inputs of the fact shipOrder.
//   lose     a jet holds her and she is within alarmEdgeMin of the edge of her sea, or the planner has no track for her at all. She keeps
//            her course and speed, and BRIDGE is told why
//   resume   nobody works BRIDGE, no jet holds her and her deck is closed, and the planner has a way again. After a course by hand only
//            when BRIDGE has been empty for EMPTY_MIN: somebody who signed off with her on a course must not leave her to the coast

const { SHIP } = require('../../../ship/tuning.js');
const { MINUTE_MS } = require('../../../flight/ship/limits.js');

const EMPTY_MIN = Object.freeze({ HAND: 5, NO_WAY: 1, EDGE: 1 }); // local; a minute, so that a restart has its controllers back first
const TRY_MS = MINUTE_MS; // between two looks for a way

function createHelm() {
  const empty = new Map(); // ship -> { since, triedAt }, wall time
  return {
    /**
     * @param {string} ship
     * @param {object} q
     * @param {object} q.order the fact shipOrder @param {Route|null} q.route @param {object} q.her shipPosition's
     * @param {number|null} q.edgeMin until she leaves her sea as she goes @param {boolean} q.isHeld @param {boolean} q.isDeckOpen
     * @param {boolean} q.isBridgeStaffed somebody works BRIDGE or covers it @param {() => Route|null} q.tryPlan @param {number} q.wallNow
     * @returns {{ kind: 'lose'|'resume', args: object }|null}
     */
    due(ship, { order, route, her, edgeMin, isHeld, isDeckOpen, isBridgeStaffed, tryPlan, wallNow }) {
      if (order.state === 'TRACK_CONTROL') {
        empty.delete(ship);
        const why = route?.trouble?.reason ?? (isHeld && edgeMin !== null && edgeMin < SHIP.alarmEdgeMin ? 'EDGE' : null);
        return why && { kind: 'lose', args: { why, courseDeg: her.courseDeg, kt: her.kt } };
      }
      if (isBridgeStaffed || isHeld || isDeckOpen) { empty.delete(ship); return null; }
      if (!empty.has(ship)) empty.set(ship, { since: wallNow, triedAt: -Infinity });
      const e = empty.get(ship);
      if (wallNow - e.since < EMPTY_MIN[order.values.why] * MINUTE_MS || wallNow - e.triedAt < TRY_MS) return null;
      e.triedAt = wallNow;
      const plan = tryPlan();
      return plan && !plan.trouble ? { kind: 'resume', args: {} } : null;
    },
  };
}

module.exports = { createHelm };
