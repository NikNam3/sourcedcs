'use strict';
// The bridge's radar screen: the received picture (radar-video.js), and over it the lines, the tracked ships and the boxes in the corners.
// Symbols: IMO SN.1/Circ.243/Rev.2, tables 1 and 2 (tracked ship: small circle with a dashed vector; selected: four corners; dangerous: bold red, flashing until acknowledged; route: dotted, turns as circles;
// bearing line and range marker dashed). The Navy says the AN/SPS-73 on its bridges meets the IMO requirements; its own screen was not found, so the boxes follow the captures in NTSB MAR-20/02 fig. 6 and Furuno's FAR-21x7 manual 1.9.
// A ship being acquired: a broken circle. Range scales and rings: Furuno SP-3. Ours: the numbers in CPA LIMIT, our ships' types as their names, the deck's lines ahead and astern.
const BridgeRadar = (() => {
  const $ = (id) => document.getElementById(id), el = $('spic'), W = 680, C = W / 2, R = 292, SCALES = [[0.75, 0.25], [1.5, 0.25], [3, 0.5], [6, 1], [12, 2], [24, 4], [48, 8], [96, 16]], { CLEAR, AHEAD, ASTERN, FINAL } = DeckLanes, LIMIT = { nm: 2, min: 30 }, VECTORS = [3, 6, 12, 30], TRAILS = [0, 3, 6, 12, 30], DB = { CG: 50, DDG: 46 };
  const set = { scale: 4, gain: 50, sea: 45, vector: 6, trail: 6 }, acked = new Set(); let last = '', pick = null, cursor = null, mark = null, held = false;
  const s = Sim.s, f = (v) => v.toFixed(1), rad = PL.rad, brg = (dx, dy) => (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360, off = (p, b, r) => ({ x: p.x + r * Math.sin(rad(b)), y: p.y + r * Math.cos(rad(b)) }), deg = (b) => f(b % 360).padStart(5, '0');
  const text = (x, y, t, c = '', a = 'start') => `<text class="${c}" x="${f(x)}" y="${f(y)}" text-anchor="${a}">${t}</text>`;
  // What the antenna can meet: a submerged submarine gives nothing back.
  const surface = () => [...ESCORTS.list().map((e, i) => ({ id: `e${i}`, name: e.type, x: e.x, y: e.y, h: e.h, kt: e.kt, len: 0.09, db: DB[e.type] })).filter(e => e.name !== 'SSN'), ...TRAFFIC.at(s.now).map(c => ({ id: `c${c.id}`, name: String(c.id).padStart(2, '0'), x: c.x, y: c.y, h: c.h, kt: c.kt, len: 0.15, db: 56 }))];
  const video = RadarVideo.start($('svid'), () => ({ own: Sim.here(), now: s.now, wind: s.wind, range: SCALES[set.scale][0], gain: set.gain, sea: set.sea, trail: set.trail, ships: surface() }), ShipRadar.shore), track = makeTracker(video, LIMIT);

  const compass = (() => {
    let o = ''; for (let b = 0; b < 360; b++) { const n = b % 10 ? b % 5 ? 3 : 5 : 8, sin = Math.sin(rad(b)), cos = -Math.cos(rad(b)); o += `M${f(C + R * sin)} ${f(C + R * cos)}L${f(C + (R + n) * sin)} ${f(C + (R + n) * cos)}`; }
    let t = ''; for (let b = 0; b < 360; b += 10) t += text(C + (R + 20) * Math.sin(rad(b)), C - (R + 20) * Math.cos(rad(b)) + 3.5, String(b).padStart(3, '0'), 'bs', 'middle'); return `<circle class="cs" cx="${C}" cy="${C}" r="${R}"/><path class="cs" d="${o}"/>${t}`;
  })();
  function route(X, range) {
    const pts = [], turns = [], named = []; /* a time that would lie on an earlier one is left out */ for (const q of s.segs) {
      if (q.t1 <= s.now || q.t0 > s.now + 100) continue; const a = Math.max(0, (s.now - q.t0) / (q.t1 - q.t0)), n = q.kind === 'S' ? 1 : 12; if (q.kind !== 'S' && q.t0 > s.now) turns.push([X(q.from), hhmm(q.t0)]);
      for (let i = 0; i <= n; i++) pts.push(X(PL.step(q.from, q.kind, q.nm * (a + (1 - a) * i / n))));
    }
    return (pts.length ? `<path class="rt" d="M${pts.map(p => p.map(f).join(' ')).join('L')}"/>` : '') + turns.map(([p, t]) => { const room = range <= 24 && !named.some(q => Math.abs(q[0] - p[0]) < 32 && Math.abs(q[1] - p[1]) < 13); if (room) named.push(p); return `<circle class="wp" cx="${f(p[0])}" cy="${f(p[1])}" r="4"/>` + (room ? text(p[0] + 8, p[1] + 13, t, 'ro') : ''); }).join('');
  }
  /** The deck's two lines, as a lane: launching ahead, landing astern. */
  function lane(X, ship, b, n) { const e = off(ship, b, n); return [-1, 1].map(z => { const p = X(off(ship, b + 90, CLEAR * z)), q = X(off(e, b + 90, CLEAR * z)); return `<path class="ln" d="M${p.map(f).join(' ')}L${q.map(f).join(' ')}"/>`; }).join(''); }
  function target(t, q, tr, k, range, one, danger) {
    const x = C + q.dx * k, y = C - q.dy * k, r = 6, v = tr.kt === undefined ? null : off({ x: 0, y: 0 }, tr.h, tr.kt * set.vector / 60);
    return `<g class="tg ${danger ? acked.has(t.id) ? 'dg' : 'dg fl' : ''}" data-c="${t.id}"><circle cx="${f(x)}" cy="${f(y)}" r="${r}" class="${tr.stage === 'steady' ? '' : 'aq'}"/>${v ? `<path class="ve" d="M${f(x)} ${f(y)}L${f(x + v.x * k)} ${f(y - v.y * k)}"/>` : ''}${one ? `<path d="M${f(x - 11)} ${f(y - 6)}v-5h5m12 0h5v5m0 12v5h-5m-12 0h-5v-5"/>` : ''}${range > 24 ? '' : text(x + 14, y + 15, t.name)}<rect class="hit" x="${f(x - 11)}" y="${f(y - 11)}" width="22" height="22"/></g>`;
  }
  const pair = (y, k, v, c = '') => text(W - 122, y, k, 'k') + text(W - 8, y, v, c, 'end'), press = (id, x, y, w, body, tip) => `<g class="bt" data-b="${id}"><title>${tip}</title><rect x="${x}" y="${y}" width="${w}" height="18"/>${body}</g>`;
  const slide = (id, y, v, tip) => text(8, y, id, 'k') + `<g class="bt" data-b="${id}"><title>${tip}</title><rect x="52" y="${y - 10}" width="66" height="12"/><path class="lv" d="M54 ${y - 4}h${f(v * 0.62)}"/></g>`;
  function draw(_, { leg, ship }) {
    const [range, ring] = SCALES[set.scale], k = R / range, X = (p) => [C + (p.x - ship.x) * k, C - (p.y - ship.y) * k], all = surface(), tracks = track(s.now, ship), alarm = (id) => id[0] === 'c' && Boolean(tracks.get(id)?.cpa?.close);
    for (const id of acked) if (!alarm(id)) acked.delete(id);
    // the ship picked, else the stranger that comes closest
    const ahead = (t) => { const c = tracks.get(t.id).cpa; return !c ? 98 : c.min > 0 ? c.nm : 99; }, one = all.find(t => t.id === pick && tracks.has(t.id)) ?? all.filter(t => t.id[0] === 'c' && tracks.has(t.id)).sort((a, b) => ahead(a) - ahead(b))[0], q = one && video.seen.get(one.id), tr = one && tracks.get(one.id), sin = Math.sin(rad(ship.h)), cos = -Math.cos(rad(ship.h));
    let o = `<g transform="translate(${f(C - ship.x * k)} ${f(C + ship.y * k)}) scale(${k.toFixed(3)})" class="mp">${ShipRadar.land}<path class="so" d="M-60 ${-(SHIP.SOUTH - SHIP.MID[0]) * 60}H90"/></g>`;
    for (let r = ring; r < range - 0.01; r += ring) o += `<circle class="rr" cx="${C}" cy="${C}" r="${f(r * k)}"/>`;
    if (leg) o += lane(X, ship, leg.crs, AHEAD) + (leg.times.some(x => x.w.kind === 'recover') ? lane(X, ship, leg.crs + FINAL, ASTERN) : '');
    o += route(X, range) + `<path class="hl" d="M${C} ${C}L${f(C + R * sin)} ${f(C + R * cos)}M${f(C - 9 * cos)} ${f(C + 9 * sin)}L${f(C + 9 * cos)} ${f(C - 9 * sin)}"/>`;
    if (mark) { const [mx, my] = [Math.sin(rad(mark.b)), -Math.cos(rad(mark.b))]; o += `<path class="eb" d="M${C} ${C}L${f(C + R * mx)} ${f(C + R * my)}"/><circle class="eb" cx="${C}" cy="${C}" r="${f(mark.r * k)}"/>`; }
    for (const t of all) { const p = video.seen.get(t.id); if (tracks.has(t.id) && Math.hypot(p.dx, p.dy) < range) o += target(t, p, tracks.get(t.id), k, range, t === one, alarm(t.id)); }
    const c = tr?.cpa, m = cursor && Math.hypot(cursor[0] - C, cursor[1] - C) < R ? cursor : null, red = one && alarm(one.id) ? 'rd' : '';
    // left what is set, right what is read
    const page = `<g clip-path="url(#ppi)">${o}</g>${compass}`
      + press('out', 8, 8, 20, text(18, 21, '\u2212', '', 'middle'), 'Longer range') + text(52, 23, range, 'big', 'middle') + press('in', 76, 8, 20, text(86, 21, '+', '', 'middle'), 'Shorter range') + text(8, 42, `RINGS ${ring} NM`, 'k') + text(8, 57, 'N UP', 'k')
      + slide('GAIN', W - 53, set.gain, 'Gain') + slide('SEA', W - 38, set.sea, 'Sea clutter suppression') + press('trail', 6, W - 31, 70, text(9, W - 18, `TRAIL ${set.trail || 'OFF'}`), 'Trails, minutes') + press('vector', 78, W - 31, 56, text(81, W - 18, `VECT ${set.vector}`), 'Vectors, minutes')
      + (q ? text(W - 122, 18, one.name, 'hi') + pair(33, 'BRG', deg(brg(q.dx, q.dy))) + pair(48, 'RNG', Math.hypot(q.dx, q.dy).toFixed(2)) + (c ? pair(63, 'CSE', deg(tr.h)) + pair(78, 'SPD', f(tr.kt)) + pair(93, 'CPA', c.nm.toFixed(2), red) + pair(108, 'TCPA', (c.min < 0 ? '-' : '') + String(Math.min(99, Math.abs(Math.round(c.min)))).padStart(2, '0'), red) : '') : '')
      + (mark ? pair(W - 53, 'EBL', deg(mark.b)) + pair(W - 38, 'VRM', mark.r.toFixed(2)) : '') + (m ? pair(W - 23, 'CURSOR', deg(brg(m[0] - C, C - m[1]))) + text(W - 8, W - 8, (Math.hypot(m[0] - C, m[1] - C) / k).toFixed(2), '', 'end') : '');
    if (page !== last) { last = page; el.firstElementChild.innerHTML = page; }
  }
  const place = (e) => { const b = el.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * W, (e.clientY - b.top) / b.height * W]; }, next = (l, v) => l[(l.indexOf(v) + 1) % l.length];
  const go = (n) => { const v = Math.max(0, Math.min(SCALES.length - 1, n)); if (v === set.scale) return; set.scale = v; video.renew(); Sim.paint(); };
  el.setAttribute('viewBox', `0 0 ${W} ${W}`); el.innerHTML = `<g></g><defs><clipPath id="ppi"><circle cx="${C}" cy="${C}" r="${R}"/></clipPath></defs>`;
  // bearing line and range marker: put down with the button, and they follow it while it is held
  const measure = (p) => { mark = { b: brg(p[0] - C, C - p[1]), r: Math.min(R, Math.hypot(p[0] - C, p[1] - C)) / R * SCALES[set.scale][0] }; };
  // GAIN and SEA follow the button while it is held; the picture is worked out again a few times a second meanwhile
  let bar = null, due = 0;
  const slideTo = (p) => { set[bar] = Math.max(0, Math.min(100, Math.round((p[0] - 54) / 0.62))); due ||= setTimeout(() => { due = 0; video.renew(); }, 120); };
  let wheel = 0; el.addEventListener('wheel', (e) => { e.preventDefault(); wheel += e.deltaY; if (Math.abs(wheel) >= 60) { go(set.scale + Math.sign(wheel)); wheel = 0; } }, { passive: false });
  el.addEventListener('pointerdown', (e) => {
    const p = place(e), b = e.target.closest('[data-b]')?.dataset.b, c = e.target.closest('[data-c]')?.dataset.c, r = Math.hypot(p[0] - C, p[1] - C);
    if (b === 'in' || b === 'out') return go(set.scale + (b === 'in' ? -1 : 1));
    if (b === 'vector') set.vector = next(VECTORS, set.vector); if (b === 'trail') set.trail = next(TRAILS, set.trail);
    if (b === 'GAIN' || b === 'SEA') { bar = b.toLowerCase(); el.setPointerCapture(e.pointerId); slideTo(p); } if (b === 'trail') video.renew();
    if (c) { pick = c; acked.add(c); } else if (!b && r < R) { if (mark && r < 12) mark = null; else { held = true; el.setPointerCapture(e.pointerId); measure(p); } }
    Sim.paint();
  });
  for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => { held = false; bar = null; });
  el.addEventListener('pointermove', (e) => { cursor = place(e); if (held) measure(cursor); if (bar) slideTo(cursor); Sim.paint(); }); el.addEventListener('pointerleave', () => { cursor = null; });
  return { draw, tracks: () => track(s.now, Sim.here()), renew: video.renew, set };
})();
