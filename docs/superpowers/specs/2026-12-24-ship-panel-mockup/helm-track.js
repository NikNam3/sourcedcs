'use strict';
// HELM's track: her area, where the ordered course takes her in the next hour, and where the one being set would.
const HelmTrack = (() => {
  const el = document.getElementById('htrack'), W = 300, H = 214, rad = PL.rad, f = (v) => v.toFixed(1), AHEAD = 60; let edge = null, south = null, k = 1, mx = 0, my = 0, last = '';
  /** The border of her area from the planner's places: where one is inside and the next is not. */
  function area() {
    south = SHIP.SOUTH; const G = 0.5, p = PL.SPOTS, x0 = Math.min(...p.map(q => q.x)) - 2, x1 = Math.max(...p.map(q => q.x)) + 2, y0 = Math.min(...p.map(q => q.y)) - 2, y1 = Math.max(...p.map(q => q.y)) + 2;
    k = Math.min((W - 12) / (x1 - x0), (H - 12) / (y1 - y0)); mx = (x0 + x1) / 2; my = (y0 + y1) / 2; const X = (x) => f(W / 2 + (x - mx) * k), Y = (y) => f(H / 2 - (y - my) * k), inside = (x, y) => PL.inSea({ x, y }); let d = '';
    for (let y = y0; y <= y1; y += G) for (let x = x0; x <= x1; x += G) { const a = inside(x, y); if (a !== inside(x + G, y)) d += `M${X(x + G / 2)} ${Y(y - G / 2)}V${Y(y + G / 2)}`; if (a !== inside(x, y + G)) d += `M${X(x - G / 2)} ${Y(y + G / 2)}H${X(x + G / 2)}`; }
    edge = `<path class="edge" d="${d}"/>`;
  }
  /** Points along a track from now on, a mark each ten minutes. */
  function way(segs, cls) {
    const s = Sim.s, pts = []; let marks = ''; for (let m = 0; m <= AHEAD; m += 1) { const p = PL.at(segs, s.now + m); if (!p) break; const x = W / 2 + (p.x - mx) * k, y = H / 2 - (p.y - my) * k; pts.push(`${f(x)} ${f(y)}`); if (m && m % 10 === 0) marks += `<circle class="${cls}" cx="${f(x)}" cy="${f(y)}" r="${m % 30 ? 1.6 : 3}"/>`; }
    return `<path class="${cls}" d="M${pts.join('L')}"/>${marks}`;
  }
  /** @param {object} ship @param {object[]|null} trial the segments of an order not accepted yet */
  function draw(ship, trial) {
    if (south !== SHIP.SOUTH) area(); const x = W / 2 + (ship.x - mx) * k, y = H / 2 - (ship.y - my) * k, h = rad(ship.h);
    const o = `${edge}${way(Sim.s.segs, trial ? 'was' : 'now')}${trial ? way(trial, 'new') : ''}<circle class="own" cx="${f(x)}" cy="${f(y)}" r="4.5"/><path class="own" d="M${f(x)} ${f(y)}l${f(Math.sin(h) * 13)} ${f(-Math.cos(h) * 13)}"/><path class="nth" d="M${W - 12} 26V8M${W - 16} 13l4 -6l4 6"/><text x="${W - 12}" y="38" text-anchor="middle">N</text><path class="nth" d="M8 ${H - 10}v4h${f(10 * k)}v-4"/><text x="${f(12 + 10 * k)}" y="${H - 5}">10 NM</text>`;
    if (o !== last) el.innerHTML = last = o;
  }
  return { draw };
})();
