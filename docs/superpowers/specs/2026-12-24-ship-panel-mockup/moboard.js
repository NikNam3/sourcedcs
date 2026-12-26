'use strict';
// The board of FORMATION: a maneuvering board, north up, the carrier in the middle, a ring for each mile and a line for each ten degrees (the Navy's paper form and its digital twin: Frantzen and Ehresman, Naval Postgraduate School, September 2001, hdl.handle.net/10945/1650, fig. 4 and 5).
// A ship is drawn as Navy displays do it (NTDS): a friendly surface ship a circle with its middle marked, a submarine its lower half, a line for its course. A station is a cross; a plain line joins them while the ship is on its way.
const Moboard = (() => {
  const el = document.getElementById('fboard'), W = 600, C = W / 2, R = 262, RINGS = 10, K = R / RINGS, rad = PL.rad, f = (v) => v.toFixed(1), at = (b, r) => [C + r * K * Math.sin(rad(b)), C - r * K * Math.cos(rad(b))];
  const text = (x, y, t, cls, a = 'middle') => `<text class="${cls}" x="${f(x)}" y="${f(y)}" text-anchor="${a}">${t}</text>`; let last = '';
  const GRID = (() => {
    let o = ''; for (let i = 1; i <= RINGS; i++) o += `<circle class="${i === RINGS ? 'rim' : i % 5 ? 'rg' : 'rg five'}" cx="${C}" cy="${C}" r="${f(i * K)}"/>`;
    for (let b = 0; b < 360; b += 10) { const [x0, y0] = at(b, b % 30 ? 1 : 0.4), [x1, y1] = at(b, RINGS), [x, y] = at(b, RINGS + 0.75); o += `<path class="${b % 30 ? 'rd' : 'rd main'}" d="M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}"/>${text(x, y + 4, String(b).padStart(3, '0'), 'bg')}`; }
    let d = ''; for (let b = 0; b < 360; b++) if (b % 10) { const [x0, y0] = at(b, RINGS), [x1, y1] = at(b, RINGS + (b % 5 ? 0.12 : 0.22)); d += `M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}`; } return `${o}<path class="rim" d="${d}"/>`;
  })();
  /** The deck's lanes: launching ahead, landing astern. */
  function lane(b, n) { return [-1, 1].map(z => { const dx = z * DeckLanes.CLEAR * K * Math.cos(rad(b)), dy = z * DeckLanes.CLEAR * K * Math.sin(rad(b)), [x, y] = at(b, n); return `<path class="ln" d="M${f(C + dx)} ${f(C + dy)}L${f(x + dx)} ${f(y + dy)}"/>`; }).join(''); }
  const plus = (x, y, n) => `M${f(x - n)} ${f(y)}h${2 * n}M${f(x)} ${f(y - n)}v${2 * n}`, symbol = (type, x, y) => (type === 'SSN' ? `<path class="sp" d="M${f(x - 7)} ${f(y)}A7 7 0 0 0 ${f(x + 7)} ${f(y)}"/>` : `<circle class="sp" cx="${f(x)}" cy="${f(y)}" r="7"/>`) + `<path class="sp" d="M${f(x - 1)} ${f(y)}h2"/>`;
  /** @param {object[]} ships { name, b, nm, h, st: [bearing, NM], away, lane } @param {{ i, st, bad }[]} drafts stations not accepted yet */
  function draw(cv, axis, ships, pick, drafts) {
    let o = GRID + lane(axis, DeckLanes.AHEAD) + lane(axis + DeckLanes.FINAL, DeckLanes.ASTERN), [ax, ay] = at(axis, RINGS), [cx, cy] = [C + 20 * Math.sin(rad(cv.h)), C - 20 * Math.cos(rad(cv.h))]; o += `<path class="axis" d="M${C} ${C}L${f(ax)} ${f(ay)}"/><circle class="cv" cx="${C}" cy="${C}" r="8"/><path class="cv" d="M${C - 1} ${C}h2"/><path class="cv" d="M${C} ${C}L${f(cx)} ${f(cy)}"/>`;
    ships.forEach((q, i) => {
      const [x, y] = at(q.b, q.nm), [sx, sy] = at(...q.st), h = rad(q.h), on = pick === i, right = x < W - 70; if (q.nm > RINGS + 0.5) return;
      o += `<g class="sh ${on ? 'pk' : ''} ${q.lane ? 'inway' : ''}" data-i="${i}">${q.away ? `<path class="way" d="M${f(x)} ${f(y)}L${f(sx)} ${f(sy)}"/>` : ''}${q.away ? `<path class="st" d="${plus(sx, sy, 6)}"/>` : ''}${symbol(q.type, x, y)}<path class="sp" d="M${f(x)} ${f(y)}l${f(Math.sin(h) * 20)} ${f(-Math.cos(h) * 20)}"/>${on ? `<rect class="lb" x="${f(right ? x + 9 : x - 12 - q.name.length * 7.5)}" y="${f(y + 7)}" width="${f(q.name.length * 7.5 + 3)}" height="14"/>` : ''}${text(x + (right ? 11 : -11), y + 18, q.name, 'nm', right ? 'start' : 'end')}<circle class="hit" cx="${f(sx)}" cy="${f(sy)}" r="13"/><circle class="hit" cx="${f(x)}" cy="${f(y)}" r="13"/></g>`;
    });
    for (const draft of drafts) { const q = ships[draft.i], [x, y] = at(q.b, q.nm), [sx, sy] = at(...draft.st); o += `<g class="new ${draft.bad ? 'no' : ''}"><path d="M${f(x)} ${f(y)}L${f(sx)} ${f(sy)}${plus(sx, sy, 7)}"/></g>`; }
    o += text(12, 20, 'RINGS 1 NM', 'bg', 'start') + text(W - 12, 20, `BRC ${n3(axis)}`, 'bg', 'end'); if (o !== last) el.innerHTML = last = o;
  }
  /** `pick(i)` a ship pressed, `move(i, bearing, NM)` while its station is dragged. */
  function listen(pick, move) {
    let i = null, from = null; const place = (e) => { const r = el.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width - C, y = C - (e.clientY - r.top) * W / r.height; return [PL.n360(Math.atan2(x, y) * 180 / Math.PI), Math.min(RINGS, Math.hypot(x, y) / K)]; };
    el.addEventListener('pointerdown', (e) => { const g = e.target.closest('[data-i]'); e.preventDefault(); if (!g) return pick(null); i = +g.dataset.i; from = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); pick(i); });
    el.addEventListener('pointermove', (e) => { if (i !== null && (from === null || Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 5)) { from = null; move(i, ...place(e)); } });
    for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { i = null; });
  }
  return { draw, listen };
})();
