'use strict';
// The ship's radar, centred on the ship and moving with it, north up, to scale. Look: the CATCC radar of USS Gerald R. Ford (DVIDS photo 8006315, 2023): dark green rings, gold map lines,
// amber labels with a small circle, white radar returns that fade, a bearing scale round the square edge, the cursor's bearing and range in cyan.
// Not readable in the photo, so ours: what the label's lines say (side number, altitude), the others dimmer with their Position's letter, the ship's heading as a mark on the scale.
const ShipRadar = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, W = 640, C = W / 2, EDGE = 26, RANGE = 55, SWEEP = 5 / 60, BEAM = 2.2, FADE = [1, 0.45, 0.2, 0.08], seen = new Map(), R = C - EDGE; let range = RANGE, last = '', at = -1, cursor = null;
  const xy = (p) => p.map(v => v.toFixed(1)).join(' '), text = ([x, y], t, c, a = 'middle') => `<text class="${c}" x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${a}">${t}</text>`;
  const pt = (brg, r) => { const k = R / range; return [C + r * k * Math.sin(PL.rad(brg)), C - r * k * Math.cos(PL.rad(brg))]; };
  /** Where a bearing meets the square, `d` pixels outside it. */
  const edge = (brg, d = 0) => { const a = Math.sin(PL.rad(brg)), b = -Math.cos(PL.rad(brg)), k = (R + d) / Math.max(Math.abs(a), Math.abs(b)); return [C + a * k, C + b * k]; };
  /** What the radar saw at its last sweep, and the three sweeps before. */
  function sweep(list) {
    if (s.now - at < SWEEP && s.now >= at) return; at = s.now; const live = new Set(list.map(t => t.key));
    for (const k of seen.keys()) if (!live.has(k)) seen.delete(k);
    for (const t of list) { const q = seen.get(t.key); seen.set(t.key, { ...t, past: q ? [[q.x, q.y], ...q.past].slice(0, 3) : [] }); }
  }
  // Coast and areas, once: from the map's outlines, in NM as the ship's own place. An edge two countries share is a border, not a coast.
  let shore = [];
  const land = (() => {
    const box = new DOMParser().parseFromString(MAP, 'text/html'), u = 220 / 60, at = ([x, y]) => [x / u - (SHIP.MID[1] - 31.2) * 60 * SHIP.K, (37.2 - SHIP.MID[0]) * 60 - y / u];
    const shapes = (c) => [...new Set([...box.querySelectorAll(`path.${c}`)].map(p => p.getAttribute('d')))].flatMap(d => d.split('M').slice(1).map(q => q.replace('Z', '').split('L').map(v => v.trim().split(' ').map(Number))));
    const near = (p) => p[0] > -250 && p[0] < 1300 && p[1] > -250 && p[1] < 1350, count = new Map(), id = (a, b) => [a.join(), b.join()].sort().join('|'), rings = shapes('l'); shore = rings.filter(r => r.some(near)).map(r => [...r, r[0]].map(at));
    for (const r of rings) for (let i = 1; i < r.length; i++) count.set(id(r[i - 1], r[i]), (count.get(id(r[i - 1], r[i])) ?? 0) + 1);
    let coast = ''; for (const r of rings) { let on = false; for (let i = 1; i < r.length; i++) { if (count.get(id(r[i - 1], r[i])) > 1 || !near(r[i])) { on = false; continue; } const f = (p) => at(p).map((v, k) => (k ? -v : v).toFixed(2)).join(' '); coast += on ? `L${f(r[i])}` : `M${f(r[i - 1])}L${f(r[i])}`; on = true; } }
    const areas = [...shapes('b'), ...shapes('a').slice(-1)].map(r => 'M' + r.map(p => at(p).map((v, k) => (k ? -v : v).toFixed(2)).join(' ')).join('L') + 'Z').join('');
    return `<path class="co" d="${coast}"/><path class="ar" d="${areas}"/>`;
  })();
  const crossing = (a, b) => a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];
  const SIDES = [315, 45, 270, 90, 225, 135, 0, 180];
  function scale(heading) {
    let o = ''; for (let b = 0; b < 360; b += 5) o += b % 10 ? `<path class="tk" d="M${xy(edge(b))}L${xy(edge(b, 3))}"/>` : `<path class="tk" d="M${xy(edge(b))}L${xy(edge(b, 5))}"/>` + text(edge(b, 15), n3(b || 360), 'bs');
    const [x, y] = edge(heading); return o + `<path class="hd" transform="translate(${xy([x, y])}) rotate(${heading.toFixed(1)})" d="M0 0L-5 10H5Z"/>`;
  }
  /** The echo: as wide as the beam, across the bearing from the ship. */
  function echo(p, k, big) { const dx = p[0] - C, dy = p[1] - C, r = Math.hypot(dx, dy) || 1, h = Math.max(big ? 9 : 6, r * PL.rad(BEAM) * (big ? 1.8 : 1.3)) / 2; return `<path class="ec${big ? ' bg' : ''}" opacity="${FADE[k]}" d="M${xy([p[0] - dy / r * h, p[1] + dx / r * h])}L${xy([p[0] + dy / r * h, p[1] - dx / r * h])}"/>`; }
  /**
   * @param {SVGElement} el
   * @param {{ course: number|null, radials: number[], altimeter: string, fields: { id, x, y }[], tracks: { key, side, x, y, alt, letter, own, id }[] }} d a track with `ship` set is another ship: a return with no label
   */
  function draw(el, d) {
    const ship = Sim.here(), k = R / range, X = (p) => [C + (p[0] - ship.x) * k, C - (p[1] - ship.y) * k], inside = (p, m = 0) => Math.max(Math.abs(p[0] - C), Math.abs(p[1] - C)) < R - m; sweep(d.tracks);
    const step = range > 30 ? 10 : range > 12 ? 5 : 1; let o = `<g clip-path="url(#sq)"><g transform="translate(${(C - ship.x * k).toFixed(1)} ${(C + ship.y * k).toFixed(1)}) scale(${k.toFixed(3)})">${land}</g>`; for (let r = step; r < range * 1.42; r += step) o += `<circle class="rr" cx="${C}" cy="${C}" r="${(r * k).toFixed(1)}"/>`;
    if (d.course !== null) {
      o += `<path class="rl" d="M${C} ${C}L${xy(pt(d.course, d.radials.length ? 7 : 10))}"/>`;
      if (d.radials.length) {
        const off = d.radials.map(r => ((r - d.course + 540) % 360) - 180), lo = Math.min(0, ...off), hi = Math.max(0, ...off), p = []; for (let a = lo; a <= hi + 0.01; a += (hi - lo) / 40 || 1) p.push(xy(pt(d.course + a, 10)));
        o += `<path class="rl" d="M${p.join('L')}"/>`; for (const r of d.radials) o += `<path class="rl" d="M${xy(pt(r, 10))}L${xy(edge(r))}"/>`;
      }
    }
    o += `<path class="sh" transform="translate(${C} ${C}) rotate(${ship.h.toFixed(0)})" d="M-3 7V-5L0 -9L3 -5V7Z"/>`;
    const list = [...seen.values()].filter(t => !t.ship).map(t => ({ ...t, p: X([t.x, t.y]) })).filter(t => inside(t.p, 4)).sort((a, b) => b.own - a.own || a.side - b.side), boxes = [[C - 9, C - 11, 18, 22], [W - EDGE - 82, W - EDGE - 52, 82, 52], [EDGE, W - EDGE - 14 * d.fields.length - 24, 100, 14 * d.fields.length + 24], ...list.map(t => [t.p[0] - 5, t.p[1] - 5, 10, 10])];
    let marks = '', labels = '';
    for (const e of seen.values()) if (e.ship) { e.past.forEach((q, i) => { marks += echo(X(q), i + 1, true); }); marks += echo(X([e.x, e.y]), 0, true); }
    for (const t of list) {
      const [x, y] = t.p, lines = [String(t.side), String(Math.round(t.alt / 100)).padStart(3, '0') + (t.own ? '' : ` ${t.letter}`)], w = Math.max(...lines.map(l => l.length)) * 7.3, h = 26; let box = null, end = null;
      for (const n of [16, 28, 42, 60, 78]) { for (const a of SIDES) { const e = [x + n * Math.sin(PL.rad(a)), y - n * Math.cos(PL.rad(a))], b = [a > 180 ? e[0] - w - 3 : a % 180 ? e[0] + 3 : e[0] - w / 2, a === 0 ? e[1] - h - 2 : a === 180 ? e[1] + 2 : a === 315 || a === 45 ? e[1] - h + 6 : a === 90 || a === 270 ? e[1] - h / 2 : e[1] - 6, w, h]; if (!inside([b[0], b[1]]) || !inside([b[0] + w, b[1] + h]) || boxes.some(q => crossing(b, q))) continue; box = b; end = e; break; } if (box) break; }
      t.past.forEach((q, i) => { marks += echo(X(q), i + 1); }); marks += echo(t.p, 0);
      const can = t.id !== undefined && t.own, r = Math.hypot(end ? end[0] - x : 1, end ? end[1] - y : 0); if (box) boxes.push(box);
      labels += `<g class="${t.own ? 'mi' : 'el'} ${can ? 'can' : ''}" ${can ? `data-j="${t.id}"` : ''}><circle class="hit" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="10"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3"/>${box ? `<path d="M${xy([x + (end[0] - x) / r * 3, y + (end[1] - y) / r * 3])}L${xy(end)}"/>` + lines.map((l, i) => `<text x="${box[0].toFixed(1)}" y="${(box[1] + 11 + i * 13).toFixed(1)}">${l}</text>`).join('') : ''}</g>`;
    }
    const m = cursor && inside(cursor) ? [cursor[0] - C, C - cursor[1]] : null, L = W - EDGE - 78, T = W - EDGE - 42;
    o += `<g filter="url(#wash)">${marks}</g>${labels}</g>` + scale(ship.h) + text([L, T], `RINGS ${step}`, 'cy', 'start') + (m ? text([L, T + 14], `BRG ${n3(Math.round((Math.atan2(m[0], m[1]) * 180 / Math.PI + 360) % 360) || 360)}`, 'cy', 'start') + text([L, T + 28], `RNG ${(Math.hypot(...m) / k).toFixed(1)}`, 'cy', 'start') : '');
    const B = W - EDGE - 14 * d.fields.length; o += text([EDGE + 8, B - 14], d.altimeter, 'cy', 'start') + d.fields.map((q, i) => { const x = q.x - ship.x, y = q.y - ship.y; return `<text class="cy" xml:space="preserve" x="${EDGE + 8}" y="${B + 4 + i * 14}">${q.id} ${n3(Math.round((Math.atan2(x, y) * 180 / Math.PI + 360) % 360) || 360)} ${String(Math.round(Math.hypot(x, y))).padStart(3)}</text>`; }).join('');
    if (o !== last) { last = o; el.setAttribute('viewBox', `0 0 ${W} ${W}`); el.innerHTML = `<defs><clipPath id="sq"><rect x="${EDGE}" y="${EDGE}" width="${2 * R}" height="${2 * R}"/></clipPath><filter id="wash" x="0" y="0" width="${W}" height="${W}" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="0.8"/></filter></defs>${o}`; }
  }
  const el = $('dradar');
  el.addEventListener('wheel', (e) => { e.preventDefault(); range = Math.max(6, Math.min(120, range * (e.deltaY > 0 ? 1.15 : 1 / 1.15))); Sim.paint(); }, { passive: false }); el.ondblclick = () => { range = RANGE; Sim.paint(); };
  el.addEventListener('pointermove', (e) => { const b = el.getBoundingClientRect(); cursor = [(e.clientX - b.left) / b.width * W, (e.clientY - b.top) / b.height * W]; }); el.addEventListener('pointerleave', () => { cursor = null; });
  return { draw, land, shore };
})();
