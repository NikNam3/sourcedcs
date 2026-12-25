'use strict';
// The carrier control zone (5 NM, CV NATOPS 4.1.3), the ship in the middle, its bow up, to scale: the pattern in Case I and II, the final bearing in Case III.
const ZonePicture = (() => {
  const K = 40, W = 500, CX = 250, CY = 246, X = (r) => CX + r * K, Y = (a) => CY - a * K;
  const text = (x, y, t, c = '', a = 'start') => `<text class="${c}" x="${x}" y="${y + 4}" text-anchor="${a}">${t}</text>`;
  const RING = `<circle class="zn" cx="${CX}" cy="${CY}" r="${5 * K}"/>`, HULL = `<path class="sh" d="M${X(0) - 6} ${Y(0) + 12}L${X(0) - 8} ${Y(0) - 12} ${X(0)} ${Y(0) - 20} ${X(0) + 8} ${Y(0) - 9} ${X(0) + 6} ${Y(0) + 12}Z"/>`;
  const marks = (x) => [1, 2, 3, 4].map(n => `<path class="ln" d="M${x(n) - 5} ${Y(-n)}h10"/>` + (n > 1 ? text(x(n) - 9, Y(-n), n, 'sc', 'end') : '')).join('');
  const HOLD = `<circle class="ln" cx="${X(-2.4)}" cy="${Y(0)}" r="${2.2 * K}"/>`, OVAL = `<path class="ln" d="M${X(0.1)} ${Y(-4)}V${Y(1.2)}C${X(0.1)} ${Y(2)} ${X(-1.2)} ${Y(2)} ${X(-1.2)} ${Y(1.2)}V${Y(-0.4)}C${X(-1.2)} ${Y(-1.3)} ${X(0)} ${Y(-1.5)} ${X(0)} ${Y(-0.7)}V${Y(0)}"/>` + marks(() => X(0.1));
  const T = Math.tan(9 * Math.PI / 180), FINAL = `<path class="ln" d="M${X(0)} ${Y(0)}L${X(4.93 * T)} ${Y(-4.93)}"/>` + marks((n) => X(n * T)); let last = '';
  const LINES = { 1: HOLD + OVAL, 2: OVAL, 3: FINAL };
  /** A wind barb as on a weather chart: the staff points where the wind comes from, half a feather 5 kt, a whole one 10, a flag 50. */
  function barb(x, y, from, kt) {
    let n = Math.round(kt / 5) * 5, at = -40, o = `<circle class="wd" cx="0" cy="0" r="3"/>`; if (n < 5) return `<g transform="translate(${x} ${y})">${o}<circle class="wd" r="7"/></g>`; o += '<path class="wd" d="M0 -3V-40"/>'; if (n === 5) at += 6;
    for (; n >= 50; n -= 50, at += 11) o += `<path class="wd fl" d="M0 ${at}L14 ${at + 1}L0 ${at + 9}Z"/>`; for (; n >= 10; n -= 10, at += 6) o += `<path class="wd" d="M0 ${at}L14 ${at - 6}"/>`; if (n) o += `<path class="wd" d="M0 ${at}L7 ${at - 3}"/>`;
    return `<g transform="translate(${x} ${y}) rotate(${Math.round(from)})">${o}</g>`;
  }
  const JET = 'M0 -9L1.8 -2.5 7.5 2.5V4.5L1.8 3 3.5 7.5H-3.5L-1.8 3 -7.5 4.5V2.5L-1.8 -2.5Z', seen = new WeakMap();
  /** Which way an aircraft goes in the picture, from where it was before. */
  function way(j, r, a) { const q = seen.get(j); if (!q) { seen.set(j, { r, a, h: 0 }); return 0; } if (Math.hypot(r - q.r, a - q.a) > 0.04) { q.h = Math.round(Math.atan2(r - q.r, a - q.a) * 180 / Math.PI); q.r = r; q.a = a; } return q.h; }
  /** North on the ring: the picture turns with the ship. */
  const north = (h) => { const b = PL.rad(-h), at = (q) => `${(CX + q * K * Math.sin(b)).toFixed(1)} ${(CY - q * K * Math.cos(b)).toFixed(1)}`, [x, y] = at(5.42).split(' '); return `<path class="nt" d="M${at(4.85)}L${at(5.15)}"/><text class="no" x="${x}" y="${+y + 5}" text-anchor="middle">N</text>`; };
  /** `order`: the jets to land, first one first; `ships`: the escorts; `wind`: over the deck. */
  function draw(el, jets, order, ships, kind, wind) {
    const p = Sim.here(), h = PL.rad(p.h), rel = (j) => { const dx = j.x - p.x, dy = j.y - p.y; return [dx * Math.cos(h) - dy * Math.sin(h), dx * Math.sin(h) + dy * Math.cos(h)]; }; let o = RING + LINES[kind] + HULL; const taken = [[X(0) - 12, X(0) + 12, Y(0)], ...[2, 3, 4].map(n => { const x = kind === 3 ? X(n * T) : X(0.1); return [x - 18, x + 5, Y(-n)]; })];
    for (const e of ships) { const [r, a] = rel(e); if (Math.hypot(r, a) < 5) o += `<path class="es" transform="translate(${X(r).toFixed(1)} ${Y(a).toFixed(1)}) rotate(${(e.h - p.h).toFixed(0)})" d="M-2.5 6V-3L0 -7L2.5 -3V6Z"/>`; }
    const near = jets.map(j => [j, ...rel(j)]).filter(([, r, a]) => Math.hypot(r, a) <= 6 && Math.abs(r) < 6.1); for (const [, r, a] of near) taken.push([X(r) - 5, X(r) + 5, Y(a)]);
    for (const [j, r, a] of near) {
      const held = j.state === 'STACK', x = X(r), t = j.side + (held ? ` A${j.ang}` : ''), w = t.length * 8; let lx = r < -1.6 ? x - 13 - w : x + 13, ly = Y(a);
      if (lx < 2) lx = x + 13; if (lx + w > W - 2) lx = x - 13 - w; const hit = () => taken.some(([l, m, y]) => lx < m && lx + w > l && Math.abs(ly - y) < 14); // a label gives way to one already there
      for (let k = 1; k < 12 && hit(); k++) ly = Y(a) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 7; if (hit()) { lx = x - 13 - w; ly = Y(a); } taken.push([lx, lx + w, ly]);
      o += `<path class="${j.state === 'ASK' || j.emerg ? 'at' : 'ac'}" transform="translate(${x.toFixed(1)} ${Y(a).toFixed(1)}) rotate(${way(j, r, a)})" d="${JET}"/>` + (j === order[0] && !held && j.state !== 'ASK' ? `<circle class="nx" cx="${x.toFixed(1)}" cy="${Y(a).toFixed(1)}" r="12"/>` : '') + text(lx.toFixed(1), +ly.toFixed(1), t);
    }
    o += north(p.h) + barb(44, 56, wind.rel, wind.kt);
    if (o !== last) { el.setAttribute('viewBox', `0 0 ${W} 492`); el.innerHTML = last = o; }
  }
  return { draw, barb };
})();
