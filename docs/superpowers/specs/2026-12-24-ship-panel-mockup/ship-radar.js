'use strict';
// The ship's air radar, one screen each for Departure, Marshal, Approach A and Approach B: centred on the ship and moving with it, north up, to scale. The picture under the lines is received (radar-video.js) as on the bridge's radar.
// Look: the CATCC radar of USS Gerald R. Ford (DVIDS 8006315) and the older CATCC scopes (Navy photos of 2004 and 2005): green rings, gold map lines, amber labels, white echoes as wide as the beam, a bearing scale round the square edge.
// Ranges, rings set apart from the range, the ship's line at the bottom, blue for what is read and green for what is set: the CATCC screen of USS John C. Stennis, 2007 (Navy photo 070303-N-9928E-103), with the approach and departure controllers' screens of 2006 (060505-N-9079D-025, 061209-N-5248R-001).
// Set: AN/SPN-43, 50 NM (NAVEDTRA FC volume, chapter 2). Its beam and turning rate are not in our sources, the values are ours. Ours too: what the labels say (side number, altitude, speed for the one picked; the others dimmer with their Position's letter), the vectors.
/** @param {string} svg @param {string} canvas ids on the page @param {{ scale: number, rings: number }} start */
const ShipRadar = (svg, canvas, start) => {
  const { f, text: put, press, slide, next, brg } = RadarKeys, $ = (id) => document.getElementById(id), s = Sim.s, el = $(svg), W = 640, C = W / 2, EDGE = 26, R = C - EDGE, END = W - EDGE, rad = PL.rad;
  const SCALES = [15, 30, 60, 120], RINGS = [0, 2, 5, 10, 20, 40], VECTORS = [0, 1, 2, 3], TRAILS = [0, 0.5, 1, 2], set = { ...start, gain: 50, vector: 1, trail: 1 }, moved = new Map();
  let last = '', now = { tracks: [] }, pick = null, cursor = null, mark = null, held = false, bar = false, due = 0, wheel = 0;
  const far = (ft) => 1.23 * (Math.sqrt(130) + Math.sqrt(Math.max(0, ft))), // radar horizon: the antenna about 130 ft up
    range = () => SCALES[set.scale], xy = (p) => p.map(f).join(' '), pt = (b, r) => { const k = R / range(); return [C + r * k * Math.sin(rad(b)), C - r * k * Math.cos(rad(b))]; };
  /** Where a bearing meets the square, `d` outside it. */
  const edge = (b, d = 0) => { const x = Math.sin(rad(b)), y = -Math.cos(rad(b)), k = (R + d) / Math.max(Math.abs(x), Math.abs(y)); return [C + x * k, C + y * k]; };
  const video = RadarVideo.start($(canvas), () => ({ own: Sim.here(), now: s.now, wind: s.wind, range: range() * Math.SQRT2, gain: set.gain, sea: 60, trail: set.trail, ships: now.tracks.map(t => ({ id: String(t.key), x: t.x, y: t.y, ...speed(t), len: t.ship ? 0.09 : 0.02, db: t.ship ? 58 : 66, far: t.ship ? undefined : far(t.alt) })) }), SeaMap.shore,
    { rpm: 15, beam: 1.7, step: 1 / 12, memory: 2, land: -4, square: true, straight: false, speed: () => Math.min(8, Math.max(1, Sim.rate?.() ?? 1)), echo: (d) => { const v = Math.min(236, 34 + d * 9); return [v * 0.94, v * 0.98, v]; }, trail: (a) => [a * 0.36, a * 0.4, a * 0.44] });
  /** Course and speed over the sea, from where it was. */
  function speed(t) { const m = moved.get(t.key); return { h: m?.h ?? 0, kt: m?.kt ?? 0 }; }
  function follow(tracks) {
    const live = new Set(tracks.map(t => t.key)); for (const k of moved.keys()) if (!live.has(k)) moved.delete(k);
    for (const t of tracks) { const m = moved.get(t.key), d = m ? s.now - m.t : 0; if (!m || d < 0 || d > 5) moved.set(t.key, { x: t.x, y: t.y, t: s.now }); else if (d >= 0.1) { const dx = t.x - m.x, dy = t.y - m.y; moved.set(t.key, { x: t.x, y: t.y, t: s.now, h: brg(dx, dy), kt: Math.hypot(dx, dy) / d * 60 }); } }
  }
  const inside = (p, m = 0) => Math.max(Math.abs(p[0] - C), Math.abs(p[1] - C)) < R - m;
  const SCALE = Array.from({ length: 72 }, (_, i) => { const b = i * 5, [x, y] = edge(b, 15); return `<path class="tk" d="M${xy(edge(b))}L${xy(edge(b, b % 10 ? 3 : 5))}"/>` + (b % 10 ? '' : put(x, y + 4, n3(b || 360), 'bs', 'middle')); }).join('');
  /** Marshal's and Approach's lines: stretches of a bearing, arcs, ticks with their miles or angels. */
  function marks(m) {
    const line = (p) => `<path class="rl" d="M${p.map(xy).join('L')}"/>`, sweep = (r, from, to) => Array.from({ length: 41 }, (_, i) => pt(from + (to - from) * i / 40, r));
    return (m.rays ?? []).map(([b, from, to]) => line([pt(b, from), pt(b, to)])).join('') + (m.arcs ?? []).map(([r, from, to]) => line(sweep(r, from, to))).join('') + (m.ticks ?? []).map(([b, r]) => { const [x, y] = pt(b, r), s1 = Math.cos(rad(b)) * 5, c1 = Math.sin(rad(b)) * 5; return line([[x - s1, y - c1], [x + s1, y + c1]]); }).join('');
  }
  const names = (m) => (m?.ticks ?? []).filter(t => t[2] !== undefined).map(([b, r, name]) => { const [x, y] = pt(b, r); return { x: x - Math.cos(rad(b)) * 15, y: y - Math.sin(rad(b)) * 15, name }; }).filter((q, i, l) => !i || Math.hypot(q.x - l[i - 1].x, q.y - l[i - 1].y) > 10.5 || i % Math.ceil(11 / Math.hypot(q.x - l[i - 1].x, q.y - l[i - 1].y)) === 0);
  function lines(d) {
    if (d.marks) return marks(d.marks); if (d.course === null) return ''; let o = `<path class="rl" d="M${C} ${C}L${xy(pt(d.course, d.radials.length ? 7 : 10))}"/>`; if (!d.radials.length) return o;
    const off = d.radials.map(r => ((r - d.course + 540) % 360) - 180), lo = Math.min(0, ...off), hi = Math.max(0, ...off), p = []; for (let a = lo; a <= hi + 0.01; a += (hi - lo) / 40 || 1) p.push(xy(pt(d.course + a, 10)));
    return o + `<path class="rl" d="M${p.join('L')}"/>` + (range() > 10 ? d.radials.map(r => `<path class="rl" d="M${xy(pt(r, 10))}L${xy(edge(r))}"/>`).join('') : '');
  }
  const pair = (y, k, v) => put(END - 104, y, k, 'bk') + put(END - 8, y, v, 'bl', 'end');
  /**
   * @param {{ course: number|null, radials: number[], altimeter: string, cas: number, marks?: object, fields: { id, x, y }[], tracks: { key, side, x, y, alt, letter, own, id, note, gs, ahead }[] }} d a track with `ship` set is another ship: an echo with no label; `note` or `gs` (speed) stands behind the altitude of one's own
   */
  function draw(d) {
    now = d; follow(d.tracks); const ship = Sim.here(), k = R / range(), step = set.rings, X = (q) => [C + q.dx * k, C - q.dy * k];
    let o = `<g clip-path="url(#${svg}q)"><g transform="translate(${f(C - ship.x * k)} ${f(C + ship.y * k)}) scale(${k.toFixed(3)})">${SeaMap.land}</g>`; for (let r = step; r && r < range() * 1.42; r += step) o += `<circle class="rr" cx="${C}" cy="${C}" r="${f(r * k)}"/>`;
    o += lines(d) + `<path class="sh" transform="translate(${C} ${C}) rotate(${ship.h.toFixed(0)})" d="M-3 7V-5L0 -9L3 -5V7Z"/>`;
    if (mark) { const r = mark.r * k; o += `<path class="eb" d="M${C} ${C}L${xy(edge(mark.b))}"/><circle class="eb" cx="${C}" cy="${C}" r="${f(r)}"/>`; }
    const list = d.tracks.filter(t => !t.ship).map(t => ({ ...t, q: video.seen.get(String(t.key)) })).filter(t => t.q?.ok).map(t => ({ ...t, p: X(t.q) })).filter(t => inside(t.p, 4)).sort((a, b) => b.own - a.own || a.side - b.side), low = END - 14 * d.fields.length - 54, named = names(d.marks).filter(q => inside([q.x, q.y], 8));
    const boxes = [[C - 9, C - 11, 18, 22], [EDGE, EDGE, 104, 54], [END - 112, EDGE, 112, 98], [C - 128, END - 34, 256, 34], ...named.map(q => [q.x - 9, q.y - 7, 18, 14]), [END - 112, END - 56, 112, 56], [EDGE, low, 126, END - low], ...list.map(t => [t.p[0] - 5, t.p[1] - 5, 10, 10])];
    for (const t of list) {
      const [x, y] = t.p, one = t.key === pick, say = [String(t.side), String(Math.round(t.alt / 100)).padStart(3, '0') + (!t.own ? ` ${t.letter}` : t.note ? ` ${t.note}` : t.gs && speed(t).kt ? ` ${Math.round(speed(t).kt / 10) * 10}` : '')], w = Math.max(...say.map(l => l.length)) * 7.3, at = LabelRoom.find(x, y, w, 26, boxes, inside), v = speed(t), n = v.kt * set.vector / 60 * k, h = [Math.sin(rad(v.h)), -Math.cos(rad(v.h))]; if (at) boxes.push(at.box);
      const r = at ? Math.hypot(at.end[0] - x, at.end[1] - y) : 1;
      o += `<g class="${t.own ? 'mi' : 'el'} can" data-t="${t.key}" ${t.id !== undefined && t.own ? `data-j="${t.id}"` : ''}><circle class="hit" cx="${f(x)}" cy="${f(y)}" r="10"/><circle cx="${f(x)}" cy="${f(y)}" r="3"/>${n > 5 ? `<path class="ve" d="M${xy([x + h[0] * 3, y + h[1] * 3])}L${xy([x + h[0] * n, y + h[1] * n])}"/>` : ''}${one ? `<path d="M${f(x - 9)} ${f(y - 5)}v-4h4m10 0h4v4m0 10v4h-4m-10 0h-4v-4"/>` : ''}` + (at ? `<path d="M${xy([x + (at.end[0] - x) / r * 3, y + (at.end[1] - y) / r * 3])}L${xy(at.end)}"/><rect class="hit" x="${f(at.box[0])}" y="${f(at.box[1])}" width="${f(w)}" height="26"/>` + say.map((l, i) => put(at.box[0], at.box[1] + 11 + i * 13, l)).join('') : '') + '</g>';
    }
    for (const q of named) o += put(q.x, q.y + 4, q.name, 'mk', 'middle');
    const one = list.find(t => t.key === pick), m = cursor && inside(cursor) ? cursor : null, L = EDGE + 8, deg = (b) => n3(Math.round(b) || 360), [hx, hy] = edge(ship.h);
    // left what is set, right what is read; the divert fields above the settings
    o += '</g>' + SCALE + `<path class="hd" transform="translate(${xy([hx, hy])}) rotate(${f(ship.h)})" d="M0 0L-5 10H5Z"/><g class="rd">`
      + press('out', L, EDGE + 8, 20, put(L + 10, EDGE + 21, '\u2212', '', 'middle'), 'Longer range') + put(L + 44, EDGE + 23, range(), 'big', 'middle') + press('in', L + 68, EDGE + 8, 20, put(L + 78, EDGE + 21, '+', '', 'middle'), 'Shorter range') + press('rings', L, EDGE + 32, 88, put(L + 4, EDGE + 45, `RINGS ${step || 'OFF'}`), 'Range rings, NM')
      + d.fields.map((q, i) => put(L, low + 12 + i * 14, q.id, 'bl') + put(L + 40, low + 12 + i * 14, deg(brg(q.x - ship.x, q.y - ship.y)), 'bl') + put(L + 92, low + 12 + i * 14, Math.round(Math.hypot(q.x - ship.x, q.y - ship.y)), 'bl', 'end')).join('')
      + put(C, END - 21, `TIME ${hhmm(s.now)}  C:${d.cas}  ${d.altimeter}`, 'bl', 'middle') + put(C, END - 7, `${d.course === null ? '' : `FB ${n3(d.course - 9)}  BRC ${n3(d.course)}  `}HDG ${n3(ship.h)}  SPD ${Math.round(ship.kt)}`, 'bl', 'middle')
      + slide('GAIN', END - 33, set.gain, 'Gain', L) + press('trail', L, END - 25, 58, put(L + 4, END - 12, `TRL ${set.trail || 'OFF'}`), 'Trails, minutes') + press('vector', L + 64, END - 25, 58, put(L + 68, END - 12, `VEC ${set.vector || 'OFF'}`), 'Vectors, minutes')
      + (one ? put(END - 104, EDGE + 18, one.side, 'hi') + pair(EDGE + 33, 'BRG', deg(brg(one.q.dx, one.q.dy))) + pair(EDGE + 47, 'RNG', f(Math.hypot(one.q.dx, one.q.dy))) + pair(EDGE + 61, 'ALT', String(Math.round(one.alt / 100)).padStart(3, '0')) + pair(EDGE + 75, 'GS', Math.round(speed(one).kt / 10) * 10) + (one.ahead === undefined ? '' : pair(EDGE + 89, 'AHEAD', f(one.ahead))) : '')
      + (mark ? pair(END - 40, 'EBL', deg(mark.b)) + pair(END - 26, 'VRM', f(mark.r)) : '') + (m ? pair(END - 10, 'CURSOR', `${deg(brg(m[0] - C, C - m[1]))}/${(Math.hypot(m[0] - C, m[1] - C) / k).toFixed(0)}`) : '') + '</g>';
    if (o !== last) { last = o; el.firstElementChild.innerHTML = o; }
  }
  el.setAttribute('viewBox', `0 0 ${W} ${W}`); el.innerHTML = `<g></g><defs><clipPath id="${svg}q"><rect x="${EDGE}" y="${EDGE}" width="${2 * R}" height="${2 * R}"/></clipPath></defs>`;
  const place = (e) => RadarKeys.place(el, e, W), go = (n) => { const v = Math.max(0, Math.min(SCALES.length - 1, n)); if (v !== set.scale) { set.scale = v; video.renew(); Sim.paint(); } };
  const measure = (p) => { mark = { b: brg(p[0] - C, C - p[1]), r: Math.hypot(p[0] - C, p[1] - C) / R * range() }; }, gain = (p) => { set.gain = Math.max(0, Math.min(100, Math.round((p[0] - EDGE - 54) / 0.62))); due ||= setTimeout(() => { due = 0; video.renew(); }, 120); };
  el.addEventListener('wheel', (e) => { e.preventDefault(); wheel += e.deltaY; if (Math.abs(wheel) >= 60) { go(set.scale + Math.sign(wheel)); wheel = 0; } }, { passive: false });
  // line and ring of the measurement follow the button while it is held; a press on the ship takes them away
  el.addEventListener('pointerdown', (e) => {
    const p = place(e), b = e.target.closest('[data-b]')?.dataset.b, t = e.target.closest('[data-t]')?.dataset.t; if (b === 'in' || b === 'out') return go(set.scale + (b === 'in' ? -1 : 1));
    if (b === 'rings') set.rings = next(RINGS, set.rings); if (b === 'vector') set.vector = next(VECTORS, set.vector); if (b === 'trail') { set.trail = next(TRAILS, set.trail); video.renew(); } if (b === 'GAIN') { bar = true; el.setPointerCapture(e.pointerId); gain(p); }
    if (t) pick = now.tracks.find(q => String(q.key) === t)?.key ?? null; else if (!b && inside(p)) { if (mark && Math.hypot(p[0] - C, p[1] - C) < 12) mark = null; else { held = true; el.setPointerCapture(e.pointerId); measure(p); } } Sim.paint();
  });
  for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => { held = bar = false; });
  el.addEventListener('pointermove', (e) => { cursor = place(e); if (held && inside(cursor)) measure(cursor); if (bar) gain(cursor); Sim.paint(); }); el.addEventListener('pointerleave', () => { cursor = null; });
  return { draw, set };
};
