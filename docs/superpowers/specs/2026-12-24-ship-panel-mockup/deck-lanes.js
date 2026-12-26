'use strict';
// The two lanes that must be free of ships: ahead of the bow for a launch, astern on the final for a recovery. The radar draws them, SHIP says when a ship is in one.
const DeckLanes = (() => {
  const CLEAR = 0.5, AHEAD = 7, ASTERN = 10, FINAL = 171, rad = PL.rad, brg = (dx, dy) => (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
  /** `b` from the recovery course. The plane guard is meant to be close. */
  function inWay(b, r) { const on = (a, far) => r < far + 1 && Math.cos(rad(b - a)) > 0 && Math.abs(r * Math.sin(rad(b - a))) < CLEAR; return r > 1 && (on(0, AHEAD) || on(FINAL, ASTERN)); }
  /** The escorts in the way, with true bearing and distance: where it is with the deck open, where it is going before. */
  const blocked = (ship, open) => ESCORTS.list().map((e) => { const dx = e.x - ship.x, dy = e.y - ship.y; return { ...e, b: brg(dx, dy), nm: Math.hypot(dx, dy) }; }).filter(e => (open ? inWay(e.b - Sim.s.ref, e.nm) : inWay(e.brg, e.r)));
  return { CLEAR, AHEAD, ASTERN, FINAL, inWay, blocked };
})();
