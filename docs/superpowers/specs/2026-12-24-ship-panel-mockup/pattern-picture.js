'use strict';
// The Case I and II landing pattern as a picture: the ship in the middle, its bow up, to scale. The holding circle is on the port side (CV NATOPS 6.2.1).
const PatternPicture = (() => {
  const K = 42, CX = 218, CY = 190, X = (r) => CX + r * K, Y = (a) => CY - a * K, IN = 5.4;
  const text = (x, y, t, c = '', a = 'start') => `<text class="${c}" x="${x}" y="${y + 4}" text-anchor="${a}">${t}</text>`;
  const LINES = `<circle class="ln da" cx="${X(-2.4)}" cy="${Y(0)}" r="${2.2 * K}"/><path class="ln" d="M${X(0.1)} ${Y(-5)}V${Y(1.2)}C${X(0.1)} ${Y(2)} ${X(-1.2)} ${Y(2)} ${X(-1.2)} ${Y(1.2)}V${Y(-0.4)}C${X(-1.2)} ${Y(-1.3)} ${X(0)} ${Y(-1.5)} ${X(0)} ${Y(-0.7)}V${Y(0)}"/>`
    + [1, 2, 3, 4, 5].map(n => `<path class="ln" d="M${X(0.1) - 5} ${Y(-n)}H${X(0.1) + 5}"/>` + text(X(0.1) - 10, Y(-n), n, 'sc', 'end')).join('') + `<path class="sh" d="M${X(0) - 6} ${Y(0) + 12}L${X(0) - 8} ${Y(0) - 12} ${X(0)} ${Y(0) - 20} ${X(0) + 8} ${Y(0) - 9} ${X(0) + 6} ${Y(0) + 12}Z"/>`;
  let last = new WeakMap();
  /** `jets` in the pattern bright, in the stack with their angels, others grey. */
  function draw(el, jets) {
    const p = Sim.here(), h = PL.rad(p.h); let o = LINES; const taken = [[190, 250, Y(0)]]; // the ship's own place
    for (const j of jets) { const dx = j.x - p.x, dy = j.y - p.y, x = X(dx * Math.cos(h) - dy * Math.sin(h)); taken.push([x - 5, x + 5, Y(dx * Math.sin(h) + dy * Math.cos(h))]); }
    for (const j of jets) {
      const dx = j.x - p.x, dy = j.y - p.y, right = dx * Math.cos(h) - dy * Math.sin(h), ahead = dx * Math.sin(h) + dy * Math.cos(h); if (right < -5 || right > 1.6 || ahead > 4.3 || ahead < -IN) continue;
      const held = j.state === 'STACK', x = X(right), t = j.side + (held ? ` A${j.ang}` : ''), w = t.length * 7.3; let lx = right < -1.6 && held ? x - 9 - w : x + 9, ly = Y(ahead);
      if (lx < 2) lx = x + 9; if (lx + w > 288) lx = x - 9 - w; const hit = () => taken.some(([a, b, y]) => lx < b && lx + w > a && Math.abs(ly - y) < 13); // a label gives way to one already there
      for (let k = 1; k < 12 && hit(); k++) ly = Y(ahead) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 7; if (hit()) { lx = x - 9 - w; ly = Y(ahead); } taken.push([lx, lx + w, ly]); o += `<circle class="${j.state === 'OUT' ? 'dm' : 'ac'}" cx="${x.toFixed(1)}" cy="${Y(ahead).toFixed(1)}" r="4"/>` + text(lx.toFixed(1), +ly.toFixed(1), t, held || j.state === 'OUT' ? 'sc' : '');
    }
    if (last.get(el) !== o) { el.setAttribute('viewBox', '0 0 290 440'); el.innerHTML = o; last.set(el, o); }
  }
  return { draw, clear: (el) => last.delete(el) };
})();
