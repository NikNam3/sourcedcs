'use strict';
// The plan of FORMATION: stations around the carrier with her course for flying up, so they stand still while she turns. No radar: a station is the ship's symbol on its place; the ship itself is a small dot, shown only while she is on her way.
// Symbols: a friendly surface ship is a circle with its middle marked, a submarine its lower half (NTDS shapes).
const StationPlan = (() => {
  const el = document.getElementById('fboard'), W = 600, C = W / 2, RINGS = 10, K = 27, SNAP = [5, 0.5], rad = PL.rad, f = (v) => v.toFixed(1), at = (b, r) => [C + r * K * Math.sin(rad(b)), C - r * K * Math.cos(rad(b))];
  const text = (x, y, t, cls, a = 'middle') => `<text class="${cls}" x="${f(x)}" y="${f(y)}" text-anchor="${a}">${t}</text>`; let last = '';
  /** A lane that must stay free, as an area. */
  const lane = (b, n) => { const s = DeckLanes.CLEAR * K, [x, y] = at(b, n), dx = s * Math.cos(rad(b)), dy = s * Math.sin(rad(b)); return `<path class="lane-a" d="M${f(C - dx)} ${f(C - dy)}L${f(x - dx)} ${f(y - dy)}L${f(x + dx)} ${f(y + dy)}L${f(C + dx)} ${f(C + dy)}Z"/>`; };
  const BASE = (() => {
    let o = lane(0, DeckLanes.AHEAD) + lane(DeckLanes.FINAL, DeckLanes.ASTERN); for (let i = 2; i <= RINGS; i += 2) { const [x, y] = at(45, i); o += `<circle class="ring" cx="${C}" cy="${C}" r="${i * K}"/>${text(x + 3, y - 3, i, 'tx', 'start')}`; }
    for (let b = 0; b < 360; b += 30) { const [x, y] = at(b, RINGS + 0.55), [a, c] = at(b, RINGS), [d, e] = at(b, RINGS - 0.25); o += `<path class="ring" d="M${f(a)} ${f(c)}L${f(d)} ${f(e)}"/>${text(x, y + 4, String(b).padStart(3, '0'), 'tx')}`; }
    return `${o}<path class="hull" d="M${C} ${C - 17}L${C + 5} ${C - 9}V${C + 16}H${C - 5}V${C - 9}Z"/>`;
  })();
  const LANES = text(C + 18, C - K, 'LAUNCH', 'tx', 'start') + (() => { const [x, y] = at(DeckLanes.FINAL, DeckLanes.ASTERN); return text(x + 18, y - 6, 'LANDING', 'tx', 'start'); })();
  const shape = (type, x, y) => (type === 'SSN' ? `<path class="sy" d="M${f(x - 8)} ${f(y - 2)}A8 8 0 0 0 ${f(x + 8)} ${f(y - 2)}"/>` : `<circle class="sy" cx="${f(x)}" cy="${f(y)}" r="8"/>`) + `<circle class="mid" cx="${f(x)}" cy="${f(y)}" r="1.5"/>`;
  /** @param {object[]} ships { type, name, old: station in force, st: the one shown, pos: [bearing, NM] now, moved, bad, lane, away, mins } @param {number|null} pick @param {boolean} held one is being dragged */
  function draw(ships, pick, held, brc) {
    let o = BASE + LANES + text(12, 20, `BRC ${brc}`, 'brc', 'start');
    ships.forEach((q, i) => {
      const [x, y] = at(...q.st), [ox, oy] = at(...q.old), [px, py] = at(...q.pos), on = pick === i, r = x < W - 80 && !(Math.abs(x - C) < 14 && i % 2);
      o += `<g class="sh ${on ? 'pk' : ''} ${q.bad ? 'no' : q.lane ? 'warn-l' : ''} ${q.moved ? 'mv' : ''}" data-i="${i}">${q.moved ? `<path class="mvl" d="M${f(ox)} ${f(oy)}L${f(x)} ${f(y)}"/><circle class="old" cx="${f(ox)}" cy="${f(oy)}" r="4"/>` : ''}${q.away && !q.moved ? `<path class="way" d="M${f(px)} ${f(py)}L${f(x)} ${f(y)}"/><circle class="pos" cx="${f(px)}" cy="${f(py)}" r="3"/>` : ''}${shape(q.type, x, y)}`
        + text(x + (r ? 13 : -13), y + 4, q.name, 'nm', r ? 'start' : 'end') + (q.moved || (q.away && q.mins) ? text(x + (r ? 13 : -13), y + 17, held && on ? `${n3(q.st[0])} ${q.st[1].toFixed(1)}` : q.mins, 'mi', r ? 'start' : 'end') : '') + `<circle class="hit" cx="${f(x)}" cy="${f(y)}" r="15"/></g>`;
    });
    if (o !== last) el.innerHTML = last = o;
  }
  /** `pick(i)` a ship pressed, `move(i, bearing, NM)` while it is dragged, `end()` when it is let go. */
  function listen(pick, move, end) {
    let i = null, from = null; const place = (e) => { const r = el.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width - C, y = C - (e.clientY - r.top) * W / r.height, [b, n] = SNAP; return [Math.round(PL.n360(Math.atan2(x, y) * 180 / Math.PI) / b) * b % 360, Math.min(RINGS, Math.max(n, Math.round(Math.hypot(x, y) / K / n) * n))]; };
    el.addEventListener('pointerdown', (e) => { const g = e.target.closest('[data-i]'); e.preventDefault(); if (!g) return pick(null); i = +g.dataset.i; from = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); pick(i); });
    el.addEventListener('pointermove', (e) => { if (i !== null && (from === null || Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 5)) { from = null; move(i, ...place(e)); } });
    for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { i = null; end(); });
  }
  return { draw, listen };
})();
