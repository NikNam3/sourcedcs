'use strict';
// The hours of AIR PLAN: a line for each event, from its launch to its recovery, and below them the ship's courses and turns. A block is moved by dragging it, made longer or shorter at its right edge, in steps of five minutes.
const AirplanChart = (() => {
  const el = document.getElementById('aplot'), s = Sim.s, W = 558, PAST = 15, SPAN = 330, STEP = 5, HEAD = 58, ROW = 30, f = (v) => v.toFixed(1); let last = '', drag = null;
  const start = (w) => w.s ?? s.info[w.key]?.s ?? w.at, SUNSET = 882, DARK = SUNSET + 30; // the mockup's day; from half an hour after sunset it is Case III (6.4)
  const moved = (d) => (d.edge ? { at: d.at, len: Math.max(d.least, Math.min(90, Math.round((d.len + d.by) / STEP) * STEP)) } : { at: Math.round((d.at + d.by) / STEP) * STEP, len: d.len });
  /** @param {object[]} events the rows @param {(w) => string} trouble what is wrong with a window, or '' */
  function draw(events, trouble) {
    const from = s.now - PAST, to = from + SPAN, X = (t) => (t - from) * W / SPAN, end = HEAD + events.length * ROW, H = end + 42; let o = '';
    if (DARK < to) o += `<rect class="nt" x="${f(Math.max(0, X(DARK)))}" y="${HEAD}" width="${f(W - Math.max(0, X(DARK)))}" height="${end - HEAD}"/>`; if (SUNSET > from && SUNSET < to) o += `<path class="ss" d="M${f(X(SUNSET))} 34V${end}"/><text class="sst" x="${f(X(SUNSET) - 4)}" y="50" text-anchor="end">SS ${hhmm(SUNSET)}</text>`;
    for (let t = Math.ceil(from / 30) * 30; t < to; t += 30) { const x = X(t); o += `<path class="tk ${t % 60 ? '' : 'hr'}" d="M${f(x)} ${HEAD - 8}V${end}"/>`; if (t % 60 === 0 && x > 20 && x < W - 20) o += `<text x="${f(x)}" y="22" text-anchor="middle">${hhmm(t)}</text>`; }
    events.forEach((e, i) => {
      const y = HEAD + i * ROW; o += `<path class="rl" d="M0 ${y}H${W}"/>`; const a = e.launch, b = e.recover, has = (w) => w.len > 0; if (has(a) && has(b)) { const x0 = Math.max(0, X(a.closed ?? start(a) + a.len)), x1 = Math.min(W, X(start(b))); if (x1 > x0) o += `<path class="up" d="M${f(x0)} ${y + 15}H${f(x1)}"/>`; }
      for (const w of [a, b]) {
        if (!has(w)) continue; const q = s.info[w.key], t = start(w), x = X(t), n = (w.done ? (w.closed ?? t) - t : q?.e ? q.e - t : w.len) * W / SPAN; if (x > W || x + n < 0) continue;
        o += `<g class="wn ${w.done ? 'dn' : ''} ${w.s !== undefined && !w.done ? 'op' : ''} ${!w.done && trouble(w) ? 'bad' : ''} ${w.kind} ${drag?.key === w.key && drag.live ? 'gone' : ''}" data-k="${w.key}"><rect class="bx" x="${f(x)}" y="${y + 4}" width="${f(n)}" height="${ROW - 8}"/>${n > 15 ? `<text x="${f(x + n / 2)}" y="${y + 21}" text-anchor="middle">${w.kind === 'launch' ? 'L' : 'R'}</text>` : ''}<rect class="ed" data-edge="1" x="${f(x + n - 6)}" y="${y + 4}" width="10" height="${ROW - 8}"/></g>`;
        if (drag?.live && drag.key === w.key) { const m = moved(drag), gx = X(m.at); o += `<g class="gh"><rect x="${f(gx)}" y="${y + 4}" width="${f(m.len * W / SPAN)}" height="${ROW - 8}"/><text x="${f(gx + m.len * W / SPAN + 6)}" y="${y + 21}">${drag.edge ? m.len : hhmm(m.at)}</text></g>`; }
      }
    });
    o += `<path class="rl" d="M0 ${end}H${W}"/>`; const runs = [];
    for (const q of s.segs) { if (q.t1 <= from || q.t0 >= to) continue; const l = runs.at(-1); if (q.kind === 'S' && l?.kind === 'S' && Math.abs(l.h - q.from.h) < 1) l.t1 = q.t1; else if (q.kind !== 'S' && l && l.kind !== 'S') l.t1 = q.t1; else runs.push({ kind: q.kind, t0: q.t0, t1: q.t1, h: q.from.h }); }
    for (const q of runs) { const a = Math.max(0, X(q.t0)), b = Math.min(W, X(q.t1)); o += q.kind === 'S' ? `<path class="go" d="M${f(a)} ${end + 32}H${f(b)}"/>` + (b - a > 34 ? `<text x="${f((a + b) / 2)}" y="${end + 22}" text-anchor="middle">${n3(q.h)}</text>` : '') : `<rect class="tu" x="${f(a)}" y="${end + 28}" width="${f(Math.max(2, b - a))}" height="8"/>`; }
    o += `<path class="nw" d="M${f(X(s.now))} 30V${H}"/>`; if (o !== last) { el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.innerHTML = last = o; }
  }
  const find = (k) => Sim.list().find(q => q.key === k), minutes = (e) => (e.clientX - drag.x) / el.getBoundingClientRect().width * SPAN, drop = () => { drag = null; Sim.paint(); };
  el.addEventListener('pointerdown', (e) => {
    const k = e.target.closest('[data-k]')?.dataset.k, w = k && find(k); if (!w || w.done) return; e.preventDefault(); el.setPointerCapture(e.pointerId);
    drag = { key: k, x: e.clientX, edge: Boolean(e.target.dataset.edge), at: start(w), len: Math.round(w.len), least: w.s === undefined ? STEP : Math.ceil((s.now - w.s) / STEP) * STEP, fixed: w.s !== undefined, by: 0, live: false };
  });
  el.addEventListener('pointermove', (e) => { if (!drag) return; drag.by = minutes(e); if (Math.abs(e.clientX - drag.x) > 4 && (drag.edge || !drag.fixed)) drag.live = true; Sim.paint(); });
  el.addEventListener('pointerup', () => { const d = drag; drag = null; if (d?.live) { const m = moved(d), w = find(d.key); if (w && !w.done) { if (d.edge) Sim.change(d.key, 'len', m.len - w.len); else if (m.at !== w.at) Sim.change(d.key, 'at', m.at - w.at); } } Sim.paint(); });
  el.addEventListener('pointercancel', drop); document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag) drop(); });
  return { draw };
})();
