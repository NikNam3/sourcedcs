'use strict';
// AIR PLAN's next hours: above, when the deck is open; below, the ship's courses and turns. A window is picked with a press, moved by dragging it, made longer or shorter at its right edge, in steps of five minutes.
const AirplanChart = (() => {
  const el = document.getElementById('aplot'), s = Sim.s, W = 860, PAST = 15, SPAN = 360, STEP = 5, TOP = 20, HIGH = 38, f = (v) => v.toFixed(1), SUNSET = 882; let last = '', drag = null;
  const label = (w) => `${w.kind[0].toUpperCase()}${w.id}`, start = (w) => w.s ?? s.info[w.key]?.s ?? w.at;
  /** What a drag has made of a window so far: its start and minutes. */
  const moved = (d) => (d.edge ? { at: d.at, len: Math.max(d.least, Math.min(90, Math.round((d.len + d.by) / STEP) * STEP)) } : { at: Math.round((d.at + d.by) / STEP) * STEP, len: d.len });
  /** @param {string|null} picked key of the picked window @param {(w) => string} trouble what is wrong with a window, or '' */
  function draw(picked, trouble) {
    const from = s.now - PAST, to = from + SPAN, X = (t) => (t - from) * W / SPAN, wide = (m) => m * W / SPAN; let o = '';
    for (let t = Math.ceil(from / 30) * 30; t < to; t += 30) o += `<path class="tk" d="M${f(X(t))} 17V92"/>` + (X(t) < W - 60 ? `<text class="hr" x="${f(X(t) + 4)}" y="12">${hhmm(t)}</text>` : '');
    if (SUNSET > from && SUNSET < to) o += `<path class="ss" d="M${f(X(SUNSET))} 17V74"/><text class="sst" x="${f(X(SUNSET) + 4)}" y="72">SUNSET</text>`;
    // the ship: each course once, a block for each turn
    const runs = []; for (const q of s.segs) { if (q.t1 <= from || q.t0 >= to) continue; const l = runs.at(-1); if (q.kind === 'S' && l?.kind === 'S' && Math.abs(l.h - q.from.h) < 1) l.t1 = q.t1; else if (q.kind !== 'S' && l && l.kind !== 'S') l.t1 = q.t1; else runs.push({ kind: q.kind, t0: q.t0, t1: q.t1, h: q.from.h }); }
    for (const q of runs) { const a = Math.max(0, X(q.t0)), b = Math.min(W, X(q.t1)); o += q.kind === 'S' ? `<path class="go" d="M${f(a)} 86H${f(b)}"/>` + (b - a > 27 ? `<text class="cr" x="${f((a + b) / 2)}" y="80" text-anchor="middle">${n3(q.h)}</text>` : '') : `<rect class="tu" x="${f(a)}" y="82" width="${f(Math.max(2, b - a))}" height="8"/>`; }
    let beyond = 0;
    for (const w of Sim.list()) {
      if (w.done) continue; const a = start(w), i = s.info[w.key], x = X(a), n = wide(i?.e ? i.e - a : w.len), bad = trouble(w); if (a >= to) { beyond++; continue; }
      const c = `wn ${w.s !== undefined ? 'op' : ''} ${bad ? 'bad' : ''} ${w.key === picked ? 'pk' : ''} ${drag?.key === w.key && drag.live ? 'gone' : ''}`, run = w.s !== undefined, l = run ? (x + n - X(s.now) > 24 ? X(s.now) + 6 : Math.max(0, x) + 5) : x + 5;
      o += `<g class="${c}" data-k="${w.key}"><rect class="bx" x="${f(x)}" y="${TOP}" width="${f(n)}" height="${HIGH}"/><text x="${f(l)}" y="${TOP + 16}" class="nr">${label(w)}</text>${n > 33 && !run ? `<text x="${f(l)}" y="${TOP + 31}">${hhmm(a)}</text>` : ''}<rect class="ed" data-edge="1" x="${f(x + n - 7)}" y="${TOP}" width="9" height="${HIGH}"/></g>`;
    }
    if (drag?.live) { const m = moved(drag), x = X(m.at); o += `<g class="gh"><rect x="${f(x)}" y="${TOP}" width="${f(wide(m.len))}" height="${HIGH}"/><text x="${f(x + 5)}" y="${TOP + 23}">${drag.edge ? m.len : hhmm(m.at)}</text></g>`; }
    if (beyond) o += `<text class="hr" x="${W}" y="12" text-anchor="end">+${beyond}</text>`;
    o += `<path class="nw" d="M${f(X(s.now))} 17V92"/>`; if (o !== last) { el.setAttribute('viewBox', `0 0 ${W} 94`); el.innerHTML = last = o; }
  }
  /** @param {(key: string) => void} pick */
  function listen(pick) {
    const minutes = (e) => (e.clientX - drag.x) / el.getBoundingClientRect().width * SPAN;
    el.addEventListener('pointerdown', (e) => {
      const k = e.target.closest('[data-k]')?.dataset.k, w = k && Sim.list().find(q => q.key === k); if (!w) return; e.preventDefault(); el.setPointerCapture(e.pointerId);
      drag = { key: k, x: e.clientX, edge: Boolean(e.target.dataset.edge), at: start(w), len: Math.round(w.len), least: w.s === undefined ? STEP : Math.ceil((s.now - w.s) / STEP) * STEP, fixed: w.s !== undefined, by: 0, live: false };
    });
    el.addEventListener('pointermove', (e) => { if (!drag) return; drag.by = minutes(e); if (Math.abs(e.clientX - drag.x) > 4 && (drag.edge || !drag.fixed)) drag.live = true; Sim.paint(); });
    el.addEventListener('pointerup', () => {
      const d = drag; drag = null; if (!d) return; pick(d.key, d.live); if (d.live) { const m = moved(d), w = Sim.list().find(q => q.key === d.key); if (w && !w.done) { if (d.edge) Sim.change(d.key, 'len', m.len - w.len); else if (m.at !== w.at) Sim.change(d.key, 'at', m.at - w.at); } } Sim.paint();
    });
    const drop = () => { drag = null; Sim.paint(); }; el.addEventListener('pointercancel', drop); document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag) drop(); });
  }
  return { draw, listen, label };
})();
