'use strict';
// The FINAL panel: the talkdown of one approach button (CV NATOPS 6.4.7.8: azimuth, glidepath, range). It reads and decides nothing: a trap, a bolter and a wave off are seen, not typed.
// The controller picks which jet the scopes follow; without a pick it is the nearest one of the button.
const Final = (() => {
  const $ = (id) => document.getElementById(id), svg = $('fscope'), s = Sim.s, F = FLIGHTS, f = F.f, S = FinalScope, RAD = Math.PI / 180, SEEN = 0.12, NEAR = 8, past = new WeakMap(); let lane = 'A', pick = null, last = '';
  /** The ship's glide slope for the wind over the deck (LSO NATOPS: 3.5, 3.75 from 32 kt, 4 from 38). The simulation flies 3.5 always. */
  const SLOPE = 3.5;
  function measure(j) {
    const h = j.alt + j.dy, right = -j.dx, r = Math.max(0.01, j.r), az = Math.atan2(right, r) / RAD; let p = past.get(j); if (!p || (p.length && p.at(-1)[0] < j.r - 0.5)) past.set(j, p = []);
    if (!p.length || p.at(-1)[0] - j.r >= SEEN) { p.push([j.r, h, az, right]); if (p.length > 14) p.shift(); }
    const live = j.r > S.BALL && j.r <= NEAR, bad = live && { el: h > S.wanted(r, SLOPE, S.TOL.high) || h < S.wanted(r, SLOPE, -S.TOL.low), az: Math.abs(az) > S.TOL.az };
    return { h, az, el: Math.atan2(h - S.wanted(r, SLOPE), r * 6076) / RAD, bad: bad || {}, p };
  }
  /** Heading that holds the final bearing in the wind over the angled deck, which already has the ship's own movement in it; and the jet's own. */
  function headings(c, j, m) {
    const w = PL.wod(c.ship.h, c.ship.kt, s.wind), fb = c.ship.h - 9, gs = F.closing(j.r), hold = Math.asin(w.cross / (gs + w.along)) / RAD, a = m.p.at(-3) ?? m.p[0], b = m.p.at(-1), dr = a[0] - b[0], drift = dr > 0.05 ? Math.atan2(b[3] - a[3], dr) / RAD : 0;
    return { need: fb + hold, now: fb + hold + drift, off: drift };
  }
  const word = () => f.deck === 'READY' && F.fouled(s.now) ? 'FOUL' : f.deck === 'LAUNCHING' ? 'LAUNCH' : f.deck;
  function draw(c) {
    const down = f.jets.filter(j => j.state === 'APPROACH').sort((a, b) => a.r - b.r), mine = down.filter(j => (j.btn ?? 'A') === lane);
    if (!mine.includes(pick)) pick = null; const j = pick ?? mine[0], turning = Boolean(c.ship.seg && c.ship.seg.kind !== 'S'), all = new Map(down.map(k => [k, measure(k)])), m = j && all.get(j), hd = j && headings(c, j, m);
    const jets = [...all].map(([k, q]) => ({ id: k.id, side: k.side, own: (k.btn ?? 'A') === lane, main: k === j, r: Math.max(0, k.r), h: q.h, az: q.az, bad: k === j ? q.bad : {}, trail: q.p }));
    const o = S.plot(SLOPE, jets) + FinalSide.draw(j, m, hd, turning ? 'TURN' : word()); if (o !== last) svg.innerHTML = last = o;
    const name = `${lane} \u25be`; if ($('flane').textContent !== name) $('flane').textContent = name;
  }
  // a jet of the own button on a scope takes the numbers
  svg.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-j]'); if (b) { pick = f.jets.find(j => j.id === +b.dataset.j); Sim.paint(); } });
  $('flane').onclick = () => Popup.show($('flane'), { choices: [['A', 'A'], ['B', 'B']], on: lane, pick: (v) => { lane = v; pick = null; Sim.paint(); } });
  return { draw };
})();
