'use strict';
// The map: the strike group, its planned track, the marshal stack.
const MapView = (() => {
  document.getElementById('mapbox').innerHTML = MAP;
  const svg = document.getElementById('map'), g = document.getElementById('g'), FULL = svg.getAttribute('viewBox').split(' ').map(Number), NM = 220 / 60, K = SHIP.K;
  const CX = (SHIP.MID[1] - 31.2) * 220 * K, CY = (37.2 - SHIP.MID[0]) * 220, rad = PL.rad; let v = [...FULL], k = 1, seen = null, tracks = '';
  document.getElementById('pos').setAttribute('transform', `translate(${CX} ${CY}) scale(${NM})`);
  const off = (p, brg, r) => ({ x: p.x + r * Math.sin(rad(brg)), y: p.y + r * Math.cos(rad(brg)) }), f = (n) => n.toFixed(3);
  const line = (c, a, b, more = '') => `<line class="${c}" ${more} x1="${f(a.x)}" y1="${f(-a.y)}" x2="${f(b.x)}" y2="${f(-b.y)}"/>`;
  const ship = (p, h, n, c) => { const z = Math.max(0.9, 3.4 * k); return `<g transform="translate(${f(p.x)} ${f(-p.y)})"><path transform="rotate(${h}) scale(${z})" d="M0-.5L.22.4H-.22Z" fill="${c}"/><text class="nm sh ${n}" x="${z * 0.5}" y="${z * 0.95}">${n}</text></g>`; };
  const poly = (c, pts) => pts.length > 1 ? `<path class="${c}" d="M${pts.map(p => f(p.x) + ' ' + f(-p.y)).join('L')}"/>` : '';
  const points = (segs) => segs.flatMap(s => { const n = s.kind === 'S' ? 1 : Math.max(2, Math.ceil(s.nm / 0.15)); return Array.from({ length: n + 1 }, (_, i) => PL.step(s.from, s.kind, s.nm * i / n)); });
  function plans() {
    if (Sim.s.version === seen) return tracks; seen = Sim.s.version;
    const segs = Sim.s.segs, mine = Sim.s.hand ? segs : segs.filter(s => s.leg === 0), later = Sim.s.hand ? [] : Sim.s.legs.map((_, i) => i).slice(1);
    return tracks = later.map(i => { return poly('fut', points(segs.filter(s => s.leg === i))); }).join('') + poly('trk', points(mine));
  }
  function draw() {
    const { leg, phase, ship: p } = Sim.current(), at = leg && !leg.on ? leg.start : p; const S = (SHIP.SOUTH - SHIP.MID[0]) * 60; let o = [10, 20, 30, 40, 50].map(n => `<circle class="ring" cx="${f(p.x)}" cy="${f(-p.y)}" r="${n}"/><text class="rn" x="${f(p.x)}" y="${f(-p.y + n)}">${n}</text>`).join('') + line('south', { x: -45, y: S }, { x: 60, y: S }) + `<text class="sl" x="-20" y="${f(-S + 2.2)}">CARRIER LIMIT</text>` + poly('past', Sim.s.trail) + plans();
    if (leg?.times.some(x => x.w.kind === 'recover')) { const b = leg.crs + 171, e = leg.on ? '' : ' exp', m = off(at, b, 30); o += line('fin' + e, off(at, b, 1), off(at, b, 21)) + line('stk' + e, off(at, b, 21), off(at, b, 39)) + `<text x="${f(m.x + 9)}" y="${f(-m.y + 3)}">MARSHAL ${n3(b)}</text>`; }
    if (phase === 'LAUNCH') o += line('lane', off(p, p.h, 1), off(p, p.h, 10), 'stroke="#6db3f2"');
    if (phase === 'RECOVER') o += line('lane', off(p, p.h + 171, 1), off(p, p.h + 171, 10), 'stroke="#7ee0a1"');
    const z = Math.max(0.25, 1.0 * k), crs = leg ? leg.crs + 171 : 90, up = FLIGHTS.airborne().filter(j => j.checked), slot = new Map([...FLIGHTS.stack()].map((j, i) => [j, off(off(p, crs, 20 + i * 11 * k), crs - 90, 12 * k)]));
    for (const j of FLIGHTS.f.jets) if (j.state !== 'DECK' && j.state !== 'ABOARD') { const at = slot.get(j) ?? { x: j.x + z * 1.5, y: j.y - (up.includes(j) ? 9 * k : 0) + z * 0.2 }; // the stack's labels stand in a row beside it
      o += (slot.has(j) ? line('lead', j, at) : '') + `<circle class="${up.includes(j) ? 'mine' : 'else'}" cx="${f(j.x)}" cy="${f(-j.y)}" r="${z}"/><text class="nm jt" x="${f(at.x)}" y="${f(-at.y - (slot.has(j) ? 6 * k : 0))}">${j.side}<tspan x="${f(at.x)}" dy="1.1em">${String(Math.round(j.alt / 100)).padStart(3, '0')}</tspan></text>`; }
    g.innerHTML = o + ESCORTS.list().map(e => ship(e, e.h, e.type, '#cfd8df')).join('') + ship(p, p.h, 'CVN', '#e8b84b');
    if (follow) { const x = CX + p.x * NM - v[0] - v[2] / 2, y = CY - p.y * NM - v[1] - v[3] / 2; if (Math.hypot(x, y) > 0.2 * v[3]) view([v[0] + x * 0.1, v[1] + y * 0.1, v[2], v[3]]); }
    for (const i of ['ca', 'cb']) { const c = document.getElementById(i); c.setAttribute('cx', CX + p.x * NM); c.setAttribute('cy', CY - p.y * NM); }
  }
  function view(n) { v = n; k = v[2] / FULL[2]; svg.setAttribute('viewBox', v.join(' ')); svg.style.setProperty('--k', k); svg.classList.toggle('far', k > 0.45); }
  let follow = true; const near = () => { const p = Sim.here(), w = (location.hash ? 105 : 62) * NM, h = w * FULL[3] / FULL[2]; follow = true; view([CX + p.x * NM - w / 2, CY - p.y * NM - h / 2, w, h]); };
  svg.addEventListener('wheel', (e) => { e.preventDefault(); const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()), w = Math.min(FULL[2], Math.max(60, v[2] * Math.exp(e.deltaY * 0.0015))), r = w / v[2]; view([q.x - (q.x - v[0]) * r, q.y - (q.y - v[1]) * r, w, v[3] * r]); }, { passive: false });
  let drag = null; svg.onpointerdown = (e) => { follow = false; drag = [e.clientX, e.clientY]; svg.setPointerCapture(e.pointerId); }; svg.onpointerup = svg.onpointercancel = () => { drag = null; };
  svg.onpointermove = (e) => { if (!drag) return; const s = svg.getScreenCTM().a; view([v[0] - (e.clientX - drag[0]) / s, v[1] - (e.clientY - drag[1]) / s, v[2], v[3]]); drag = [e.clientX, e.clientY]; };
  near();
  return { draw, near, all: () => { follow = false; view([...FULL]); } };
})();
