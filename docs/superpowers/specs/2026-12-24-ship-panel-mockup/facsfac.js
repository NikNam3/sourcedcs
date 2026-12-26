'use strict';
// MAP FACSFAC: what a FACSFAC controller works on. CRC's Center map as it is (docs/adr/0200: EuroScope's look, muted ground, mine cyan, another's grey, offered to me orange), no map of its own;
// the Navy's own system, FACTS (AN/FYK-39), is a computer display fed by digitized radar too, no photo of it was found. New on it is only the ship: her symbol with course and speed, where she goes next,
// her area (50 NM, cut at FACSFAC's border), the air officer's control zone (5 NM), the marshal radial with the stack.
const Facsfac = (() => {
  const el = document.getElementById('fmap'), s = Sim.s, F = FLIGHTS, f = F.f, W = 1180, H = 820, U = 220 / 60, X0 = (SHIP.MID[1] - 31.2) * 220 * SHIP.K, Y0 = (37.2 - SHIP.MID[0]) * 220, rad = PL.rad, n1 = (v) => v.toFixed(1), off = (p, b, r) => ({ x: p.x + r * Math.sin(rad(b)), y: p.y + r * Math.cos(rad(b)) });
  const NAMES = { n: ['SOUTH 1', 'SOUTH 2', 'WEST LOW', 'LARNACA APPROACH'], a: ['ERCAN', 'BEIRUT', 'DAMASCUS'] }, view = { x: 2, y: -4, k: 5.6 }, moved = new Map(), VECTOR = 1; let last = '', drag = null;
  const P = (p) => [W / 2 + (p.x - view.x) * view.k, H / 2 - (p.y - view.y) * view.k], xy = (p) => P(p).map(n1).join(' '), inside = (p) => p[0] > 4 && p[0] < W - 4 && p[1] > 4 && p[1] < H - 4;
  const areas = SeaMap.outlines('a'), own = SeaMap.outlines('b'), line = (c, d, name) => `<path class="${c}" d="${d}"/>` + (name ? `<path class="tip" d="${d}"><title>${name}</title></path>` : '');
  // a neighbour's old line ends where FACSFAC took the airspace over
  const GROUND = `<mask id="frest" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="6000" height="6000"><rect x="-2000" y="-2000" width="6000" height="6000" fill="#fff"/><path d="${own[0]}" style="fill:#000;stroke:none"/></mask>` + SeaMap.outlines('l').map(d => line('co', d)).join('') + '<g mask="url(#frest)">' + SeaMap.outlines('n').map((d, i) => line('se', d, NAMES.n[i])).join('') + areas.slice(0, -1).map((d, i) => line('se', d, NAMES.a[i])).join('') + line('ar', areas.at(-1), 'LTD-13') + '</g>' + own.map(d => line('se', d, 'FACSFAC SFC-FL305')).join('');
  const WORK = { STACK: 'M', APPROACH: 'A', BOLTER: 'A', OUT: 'D' };
  /** The ship's jets as FACSFAC sees them: who has one, and who is asked to take it. */
  function jets() {
    return f.jets.filter(j => !['DECK', 'ABOARD'].includes(j.state) && j.alt > 900).map(j => {
      const r = Math.hypot(j.x - Sim.here().x, j.y - Sim.here().y), mine = j.state === 'AWAY' || (j.state === 'INBOUND' && !j.checked), to = mine && j.state === 'INBOUND' && r < 56 ? 'MAR' : mine && j.gone ? 'S15' : null;
      return { key: j.id, j, side: String(j.side), type: j.type, x: j.x, y: j.y, alt: j.alt, own: mine ? 'FACSFAC' : WORK[j.state] ?? 'P', offer: j.offer === 'FACSFAC' && j.state === 'OUT' ? 'FACSFAC' : null, to, dest: 'CVN', ...speed(j) };
    });
  }
  function speed(j) { const m = moved.get(j.id), d = m ? s.now - m.t : 0; if (!m || d < 0 || d > 5) moved.set(j.id, { x: j.x, y: j.y, alt: j.alt, t: s.now, past: [] }); else if (d >= 0.1) { const dx = j.x - m.x, dy = j.y - m.y; moved.set(j.id, { x: j.x, y: j.y, alt: j.alt, t: s.now, h: RadarKeys.brg(dx, dy), kt: Math.hypot(dx, dy) / d * 60, up: (j.alt - m.alt) / d }); } const q = moved.get(j.id); return { h: q.h ?? 0, kt: q.kt ?? 0, up: q.up ?? 0 }; }
  function flight(t, boxes) {
    const p = P(t), mine = t.own === 'FACSFAC', asked = t.offer === 'FACSFAC', lvl = String(Math.round(t.alt / 100)).padStart(3, '0') + (t.up > 300 ? '\u2191' : t.up < -300 ? '\u2193' : ''), full = mine || asked;
    const say = full ? [[t.side, t.to ? `\u2192${t.to}` : asked ? `${t.from ?? 'DEP'}\u2192` : '', t.type].filter(Boolean).join(' '), `${lvl} N${Math.round(t.kt / 10) * 10} ${t.dest ?? ''}`.trim()] : [t.side, `${lvl} ${t.own}`], w = Math.max(...say.map(l => l.length)) * 7.3, at = LabelRoom.find(...p, w, 27, boxes, inside, [45, 135, 315, 225, 90, 270, 0, 180]);
    if (at) boxes.push(at.box); const v = off(t, t.h, t.kt * VECTOR / 60), [x, y] = p;
    return `<g class="${asked ? 'of' : mine ? 'me' : 'el'} ${full ? 'can' : ''}" data-t="${t.key}"><path d="M${n1(x)} ${n1(y - 5)}l5 5-5 5-5-5z"/>${t.kt > 30 ? `<path class="hi" d="M${n1(x)} ${n1(y)}L${xy(v)}"/>` : ''}` + (at ? `<path class="hi" d="M${n1(x + (at.end[0] - x) * 0.4)} ${n1(y + (at.end[1] - y) * 0.4)}L${at.end.map(n1).join(' ')}"/><rect class="hit" x="${n1(at.box[0] - 2)}" y="${n1(at.box[1])}" width="${n1(w + 4)}" height="27"/>` + say.map((l, i) => `<text x="${n1(at.box[0])}" y="${n1(at.box[1] + 11 + i * 13)}">${l}</text>`).join('') : '') + '</g>';
  }
  /** The ship and what belongs to her. */
  function vessel(c, boxes) {
    const p = c.ship, [x, y] = P(p), k = view.k, leg = c.leg, crs = leg?.crs, cas = f.cas.recover; let o = `<g clip-path="url(#fown)"><circle class="sa" cx="${n1(x)}" cy="${n1(y)}" r="${n1(50 * k)}"/></g><circle class="cz" cx="${n1(x)}" cy="${n1(y)}" r="${n1(5 * k)}"/>`;
    const way = []; for (const q of s.segs) { if (q.t1 <= s.now || q.t0 > s.now + 90) continue; const a = Math.max(0, (s.now - q.t0) / (q.t1 - q.t0)), n = q.kind === 'S' ? 1 : 10; for (let i = 0; i <= n; i++) way.push(xy(PL.step(q.from, q.kind, q.nm * (a + (1 - a) * i / n)))); } if (way.length > 1) o += `<path class="rt" d="M${way.join('L')}"/>`;
    if (crs !== undefined && cas > 1) { const b = crs + 171, at = leg.on ? p : leg.start ?? p, e = P(off(at, b, 40)); o += `<path class="st" d="M${xy(off(at, b, 21))}L${xy(off(at, b, 39))}"/>` + [21, 39].map(r => { const q = off(at, b, r); return `<path class="st" d="M${xy(off(q, b + 90, 1.2))}L${xy(off(q, b - 90, 1.2))}"/>`; }).join('') + `<text x="${n1(e[0] + 4)}" y="${n1(e[1] + 4)}">MARSHAL ${n3(b)}</text>`; boxes.push([e[0], e[1] - 8, 90, 16]); }
    const text = [`CVN C${cas}${crs === undefined ? '' : ` BRC ${n3(crs)}`}`, `${n3(p.h)} N${Math.round(p.kt)}`], at = LabelRoom.find(x, y, 105, 27, boxes, inside, [225, 135, 180, 315, 45]); if (at) boxes.push(at.box);
    return o + `<path class="ship" transform="translate(${n1(x)} ${n1(y)}) rotate(${n1(p.h)})" d="M-3.500 8V-5L0 -10L3.500 -5V8Z"/>` + (at ? text.map((l, i) => `<text class="sn" x="${n1(at.box[0])}" y="${n1(at.box[1] + 11 + i * 13)}">${l}</text>`).join('') : '');
  }
  let shown = [];
  function draw(c) {
    const z = view.k / U, [ox, oy] = P({ x: 0, y: 0 }), move = `translate(${n1(ox - X0 * z)} ${n1(oy - Y0 * z)}) scale(${z.toFixed(4)})`, over = OVERFLIGHTS.at(s.now).map(t => ({ ...t, from: t.own, up: 0 })), list = [...jets(), ...over].filter(t => inside(P(t))).sort((a, b) => (b.own === 'FACSFAC' || b.offer ? 1 : 0) - (a.own === 'FACSFAC' || a.offer ? 1 : 0)); shown = list;
    const [sx, sy] = P(c.ship), boxes = [[sx - 9, sy - 11, 18, 22], ...list.map(t => { const p = P(t); return [p[0] - 5, p[1] - 5, 10, 10]; })];
    const o = `<defs><clipPath id="fown"><path transform="${move}" d="${own[0]}"/></clipPath></defs><g transform="${move}">${GROUND}</g>${vessel(c, boxes)}${list.map(t => flight(t, boxes)).join('')}`; if (o !== last) el.innerHTML = last = o;
  }
  el.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const place = (e) => RadarKeys.place(el, { clientX: e.clientX, clientY: e.clientY * 1 }, W).map((v, i) => (i ? v * H / W : v)), sea = (p) => ({ x: view.x + (p[0] - W / 2) / view.k, y: view.y - (p[1] - H / 2) / view.k });
  el.addEventListener('wheel', (e) => { e.preventDefault(); const p = place(e), a = sea(p); view.k = Math.max(2.5, Math.min(40, view.k * Math.exp(-e.deltaY * 0.0015))); const b = sea(p); view.x += a.x - b.x; view.y += a.y - b.y; Sim.paint(); }, { passive: false });
  el.addEventListener('pointerdown', (e) => {
    const t = shown.find(q => String(q.key) === e.target.closest('.can')?.dataset.t); if (!t) { drag = [e.clientX, e.clientY]; return el.setPointerCapture(e.pointerId); }
    e.preventDefault(); if (t.offer === 'FACSFAC') { if (t.j) t.j.offered = -1; else OVERFLIGHTS.take(t.key, 'FACSFAC'); return Sim.paint(); }
    Popup.show(e.target.closest('.can'), { label: t.side, choices: (t.j ? ['MAR', 'S15'] : ['S15', 'EAST', 'BEIRUT']).map(x => [`\u2192${x}`, x, Boolean(t.j)]), on: t.to, pick: (x) => { OVERFLIGHTS.take(t.key, x); Sim.paint(); } });
  });
  el.addEventListener('pointermove', (e) => { if (!drag) return; const q = W / el.getBoundingClientRect().width / view.k; view.x -= (e.clientX - drag[0]) * q; view.y += (e.clientY - drag[1]) * q; drag = [e.clientX, e.clientY]; Sim.paint(); }); for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => { drag = null; });
  return { draw, view };
})();
