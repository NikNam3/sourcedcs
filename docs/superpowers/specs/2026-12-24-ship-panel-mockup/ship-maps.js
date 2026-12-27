'use strict';
// MAP CVN MARSHAL and MAP CVN APPROACH: the ship's radar (ship-radar.js) with what the Position works with, Marshal with time, Approach with distance. How it is shown is ours; places and limits are CV NATOPS'.
const ShipMaps = (() => {
  const F = FLIGHTS, f = F.f, me = { channel: 'A' }, back = (c) => PL.n360(c.leg.crs + 171), m = ShipRadar('marshalmaps', 'marshalmapv', { scale: 1, rings: 10, offset: true, share: 0.7 }), a = ShipRadar('approachmaps', 'approachmapv', { scale: 0, rings: 5, offset: true, share: 0.65 });
  /** Case II and III: the marshal radial with the holding point of each jet (6.4.1) and the 50 NM circle, where they are identified. Case I: overhead, inside 5 NM. */
  function marshal(c) {
    const stack = F.stack(), marks = !c.leg ? {} : f.cas.recover === 1 ? { arcs: [[5, 0, 360]] } : { arcs: [[50, 0, 360]], rays: [[back(c), 21, Math.max(31, ...stack.map(j => j.ang + 16))]], ticks: (stack.length ? stack.map(j => j.ang) : [6]).map(n => [back(c), n + 15, n]) };
    m.draw({ ...ShipTraffic.common(c), marks, toward: c.leg && f.cas.recover > 1 ? back(c) : null, tracks: ShipTraffic.tracks('M') });
  }
  const PATTERN = (() => { const arc = (y, from) => Array.from({ length: 17 }, (_, i) => [-1.1 + 1.1 * Math.cos((from + i * 11.25) * Math.PI / 180), y + 1.1 * Math.sin((from + i * 11.25) * Math.PI / 180)]); return [[0, 0.5], ...arc(4, 0), ...arc(-4, 180)]; })();
  /** Where a jet in the bolter pattern would be if it were on the final bearing already: as many minutes out as it needs to join, 5 NM. */
  function joins(j) {
    const P = F.BOLT, leg = (i) => Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); let t = 0, r = 5; for (let i = j.leg; i < P.length - 1; i++) t += (leg(i) - (i === j.leg ? j.part : 0)) / (i >= P.length - 3 ? 125 : 230) * 60;
    for (; t > 0; t -= 0.05) r += F.closing(r) * 0.05 / 60; return r;
  }
  /** Least miles behind the jet ahead, by where the one behind is (4.3.1); enough height between them serves as well (4.3.2). */
  const least = (r) => (r > 12 ? 3 : r > 5 ? 2 : 1.5), clear = (x, y) => Math.abs(x.alt - y.alt) >= (y.r > 12 ? 1000 : 800);
  function approach(c) {
    if (!c.leg || f.cas.recover === 1) return a.draw({ ...ShipTraffic.common(c), marks: {}, toward: null, tracks: ShipTraffic.tracks(me.channel) });
    const b = back(c), again = f.jets.filter(j => j.state === 'BOLTER').map(j => ({ r: joins(j), alt: 1200, name: j.side })), line = [...f.jets.filter(j => j.state === 'APPROACH').map(j => ({ r: j.r, alt: j.alt })), ...again].sort((x, y) => x.r - y.r);
    // more than 8 NM apart is no question of spacing
    const gaps = line.slice(1).map((y, i) => ({ b, r: (line[i].r + y.r) / 2, text: (y.r - line[i].r).toFixed(1), warn: Math.round((y.r - line[i].r) * 10) / 10 < least(y.r) && !clear(line[i], y) })).filter((g, i) => line[i + 1].r - line[i].r <= 8);
    // 12 NM: the arc for one not on the final bearing yet (6.4.7.3); 8: landing configuration (6.4.7.2); a jet that missed turns back at 4 (6.4.8)
    a.draw({ ...ShipTraffic.common(c), toward: b, tracks: ShipTraffic.tracks(me.channel), marks: { rays: [[b, 0.5, 22]], arcs: [[12, b - 30, b + 30]], ticks: [3, 8, 10, 12].map(n => [b, n, n]), paths: f.cas.recover === 3 ? [{ h: c.leg.crs - 9, pts: PATTERN }] : [], ghosts: again.map(g => ({ b, r: g.r, name: g.name })), gaps } });
  }
  /** For the mockup: one jet of the stack is still far out, so that somebody is late. */
  function strays() { const next = () => F.stack().filter(x => x.eat !== null).sort((x, y) => x.eat - y.eat)[0]; for (let i = 0; i < 1500 && !(next()?.eat - Sim.s.now < 1.2); i++) Sim.tick(0.05);
    const c = Sim.current(), j = F.stack().filter(x => x.eat !== null).sort((x, y) => x.eat - y.eat)[1]; if (!j || !c.leg) return; const p = F.move.rel(F.move.rel(Sim.here(), back(c), j.ang + 15), back(c) - 60, (j.eat - Sim.s.now + 2) * 6.67); Object.assign(j, { x: p.x, y: p.y, est: false }); }
  return { marshal, approach, me, strays };
})();
