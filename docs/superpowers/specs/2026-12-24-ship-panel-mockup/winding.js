'use strict';
// For the mockup only: a route with more legs than the planner's, to judge how one looks on the radar. The ship sails it, stays in her area and is in place for the same window at the same time.
const Winding = (() => {
  // the points between two windows: how far along the straight way, and how far to the side, NM
  const SHAPES = [
    [[0.02, 3.2], [0.4, 4.2], [0.5, -1.8], [0.85, -2.6]], [[0.12, -3.4], [0.3, 1.5], [0.62, 3.6], [0.8, -1.2]], [[-0.1, 3], [0.35, 4.4], [0.7, -2.4]], [[0.25, 3.2], [0.6, -2.8], [1.1, -2]], [[0.3, 3.4], [0.75, -2.4]], [[0.5, 3.5]]], FAST = 25, SHARP = 215;
  /** The parts through every point to `end`, or null when it leaves the area or needs more than FAST knots. */
  function through(p, end, shape, k, mins) {
    const dx = end.x - p.x, dy = end.y - p.y, d = Math.hypot(dx, dy) || 1, pts = shape.map(([a, side]) => ({ x: p.x + dx * a + dy / d * side * k, y: p.y + dy * a - dx / d * side * k })), parts = []; let q = p;
    for (let i = 0; i <= pts.length; i++) {
      const to = pts[i], on = pts[i + 1] ?? end, way = PL.transit(q, to ? { ...to, h: PL.n360(Math.atan2(on.x - to.x, on.y - to.y) * 180 / Math.PI) } : end, 0); if (way.off || way.parts.some(([kind, nm]) => kind !== 'S' && nm > SHARP * Math.PI / 180 * SHIP.R)) return null;
      for (const [kind, nm] of way.parts) { parts.push([kind, nm]); q = PL.step(q, kind, nm); }
    }
    const sum = (f) => parts.filter(f).reduce((a, x) => a + x[1], 0), turn = sum(x => x[0] !== 'S') / SHIP.TURN_KT * 60, kt = sum(x => x[0] === 'S') / (mins - turn) * 60;
    return mins > turn && kt <= FAST && kt >= SHIP.MIN_KT ? parts.map(([kind, nm]) => [kind, nm, kind === 'S' ? kt : SHIP.TURN_KT]) : null;
  }
  /** The planned segments with every way to a window bent. */
  function bend(segs, legs) {
    const out = segs.slice(); legs.forEach((leg, n) => {
      if (leg.on) return; const a = out.findIndex(q => q.leg === n && !q.on), b = out.findIndex(q => q.leg === n && q.on); if (a < 0 || b <= a) return; const { t0, from } = out[a]; let parts = null;
      for (const shape of n % 2 ? [SHAPES[1], SHAPES[0], SHAPES[3], SHAPES[2], ...SHAPES.slice(4)] : SHAPES) for (let k = 1.2; k > 0.45; k -= 0.1) for (const z of [1, -1]) parts ??= through(from, leg.start, shape, k * z, leg.openAt - t0); if (!parts) return;
      let t = t0, p = from; const way = parts.map(([kind, nm, kt]) => { const q = { t0: t, t1: t + nm / kt * 60, from: p, kind, nm, kt, leg: n, on: false }; t = q.t1; p = PL.step(p, kind, nm); return q; }); way.at(-1).t1 = leg.openAt; out.splice(a, b - a, ...way);
    });
    return out;
  }
  const box = document.createElement('div'); box.className = 'row'; document.getElementById('rates').after(box);
  const show = (on) => { Sim.s.bend = on ? bend : null; box.innerHTML = [['ROUTE PLANNED', false], ['ROUTE EXAMPLE', true]].map(([t, v]) => `<button data-v="${v}" class="${v === on ? 'on' : ''}">${t}</button>`).join(''); };
  box.onclick = (e) => { const v = e.target.dataset.v; if (v === undefined) return; show(v === 'true'); again(); Sim.paint(); };
  // the example starts with an hour's run, so a long route is there at once
  const again = () => { Sim.reset(); if (Sim.s.bend) { Sim.remove('r1'); Sim.change('l2', 'at', 30); } };
  show(['#SHIP', '#RADAR'].includes(location.hash)); again();
  return { again };
})();
