'use strict';
// MAP CVN MARSHAL and MAP CVN APPROACH: the ship's radar (ship-radar.js) with the lines of the Position. Which lines are drawn is ours; the places are CV NATOPS'.
const ShipMaps = (() => {
  const f = FLIGHTS.f, me = { channel: 'A' }, back = (c) => PL.n360(c.leg.crs + 171), m = ShipRadar('marshalmaps', 'marshalmapv', { scale: 1, rings: 10 }), a = ShipRadar('approachmaps', 'approachmapv', { scale: 1, rings: 10 });
  /** Case II and III: the marshal radial with the holding point of each jet, its angels + 15 NM (6.4.1). Case I: overhead, inside 5 NM. */
  function marshal(c) {
    const stack = FLIGHTS.stack(), marks = !c.leg ? {} : f.cas.recover === 1 ? { arcs: [[5, 0, 360]] } : { rays: [[back(c), 21, Math.max(31, ...stack.map(j => j.ang + 16))]], ticks: (stack.length ? stack.map(j => j.ang) : [6]).map(n => [back(c), n + 15, n]) };
    m.draw({ ...ShipTraffic.common(c), marks, tracks: ShipTraffic.tracks('M') });
  }
  /** The final bearing out to where jets turn onto it, 20 NM, the arc at 12 for one that is not on it yet (6.4.7.3), 10 NM, landing configuration at 8 (6.4.7.2), 3 NM. */
  function approach(c) {
    const b = c.leg && back(c), marks = !c.leg || f.cas.recover === 1 ? {} : { rays: [[b, 0.5, 20]], arcs: [[12, b - 30, b + 30]], ticks: [3, 8, 10, 12].map(n => [b, n, n]) };
    a.draw({ ...ShipTraffic.common(c), marks, tracks: ShipTraffic.tracks(me.channel) });
  }
  return { marshal, approach, me };
})();
