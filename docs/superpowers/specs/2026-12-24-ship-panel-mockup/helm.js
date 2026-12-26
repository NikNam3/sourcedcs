'use strict';
// The HELM panel, for the Officer of the Deck: who steers, course, side, rudder and speed. An order is set first, with the wind and the time to the edge it brings, and holds once accepted (IBNS: CANCEL, ACCEPT).
const Helm = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; }, { CROSS, DASH, short, across, head, side, open, clock } = DeckWind;
  let draft = null, sure = false, timer = 0, failed = false;
  const keys = (a, list, v) => list.map(([t, x, tip, off]) => `<button data-a="${a}" data-v="${x}" title="${tip ?? ''}" class="${String(x) === String(v) ? 'on' : ''}" ${off ? 'disabled' : ''}>${t}</button>`).join('');
  /** The order in force: by hand as given, else what the planner steers now. */
  function order(ship) { if (s.hand) return s.hand; const g = ship.seg; return { crs: +n3(g ? g.kind === 'S' ? g.from.h : PL.step(g.from, g.kind, g.nm).h : ship.h), kt: Math.round(ship.kt), dir: null, rud: 15 }; }
  /** Minutes until a track leaves her area; 240 for never. */
  function edge(segs) { if (!PL.inSea(Sim.here())) return 0; let m = 0; while (m < 240 && PL.inSea(PL.at(segs, s.now + m))) m++; return m; }
  const left = (m) => (m >= 240 ? DASH : m ? clock(m) : 'OUTSIDE');

  function steering(ship, o) {
    const g = ship.seg, turn = g && g.kind !== 'S' ? g.kind[0] : '', r = turn ? (g.rud ?? 15) * (turn === 'R' ? 1 : -1) : 0;
    put('hcomp', HelmGauges.compass(ship.h, o.crs, draft?.crs) + HelmGauges.rudder(r)); put('hspeed', HelmGauges.ladder(ship.kt, o.kt, draft?.kt));
  }
  function orders(ship, o) {
    const d = draft ?? o, way = draft ? Sim.handWay(ship, draft) : null, was = PL.wod(o.crs, o.kt, s.wind), v = draft ? PL.wod(d.crs, d.kt, s.wind) : null, m = s.hand ? edge(s.segs) : null, n = way ? edge(way) : null, ready = (w) => { const q = w?.find(x => x.kind === 'S'); return q ? hhmm(q.t0) : DASH; };
    const td = (x, bad) => `<td class="${bad ? 'warn' : ''}">${x}</td>`, row = (k, tip, a, b, lim) => `<tr title="${tip}"><th scope="row">${k}</th>${a}${b}<td>${lim}</td></tr>`;
    put('hmode', `<div class="keys two">${keys('mode', [['PLAN', 'PLAN', 'The computer steers to the air plan'], [sure && !draft ? 'DECK OPEN' : 'MANUAL', 'HAND', 'The orders below']], s.hand ? 'HAND' : 'PLAN')}</div>`);
    put('hset', `<label>COURSE</label><div class="keys">${keys('crs', [['-10', -10], ['-5', -5]])}<button class="num" data-a="crs?" title="Type a course">${n3(d.crs)}</button>${keys('crs', [['+5', 5], ['+10', 10]])}</div>`
      + `<label>TURN</label><div class="keys">${keys('dir', [['LEFT', 'L'], ['SHORT', '', 'The short way round'], ['RIGHT', 'R']], d.dir ?? '')}</div>`
      + `<label>RUDDER</label><div class="keys">${keys('rud', [[5, 5, 'Wide turn, 1.5 NM'], [10, 10, '0.75 NM'], [15, 15, 'Standard rudder, 0.5 NM']], d.rud ?? 15)}</div>`
      + `<label>SPEED</label><div class="keys">${keys('kt', [['-5', -5], ['-1', -1]])}<button class="num" data-a="kt?" title="Type a speed">${d.kt}</button>${keys('kt', [['+1', 1], ['+5', 5]])}</div>`
      + `<label></label><div class="keys">${keys('wind', [['INTO WIND', 1, 'Course and speed for the best wind over the angled deck']])}</div>`);
    put('hcmp', `<table><thead><tr><th></th><th>ORDER</th><th>${draft ? 'NEW' : ''}</th><th>LIM</th></tr></thead><tbody>${row('CRS', 'Ordered course', td(n3(o.crs)), td(v ? n3(d.crs) : ''), '')}${row('SPD', 'Ordered speed, knots', td(o.kt), td(v ? d.kt : ''), '')}${row('HW', 'Along the angled deck, knots', td(head(was)), td(v ? head(v) : '', v && short(v)), SHIP.WMIN)}${row('XW', 'Across the angled deck, knots', td(side(was)), td(v ? side(v) : '', v && across(v)), CROSS)}${row('ON CRS', 'When the turn is done', td(ready(s.segs.filter(q => q.t1 > s.now))), td(way ? ready(way) : ''), '')}${row('EDGE', 'Until she leaves her area', td(m === null ? DASH : left(m), m !== null && m < 15), td(n === null ? '' : left(n), n !== null && n < 15), '')}</tbody></table>`
      + `<div class="keys two"><button data-a="cancel" ${draft ? '' : 'disabled'}>CANCEL</button><button data-a="accept" class="${sure && draft ? 'ask' : draft ? 'go' : ''}" ${draft ? '' : 'disabled'}>${sure && draft ? 'DECK OPEN' : 'ACCEPT'}</button></div>`);
  }
  function wind(c) {
    const now = PL.wod(c.ship.h, c.ship.kt, s.wind), g = s.wind, bad = open(c.phase), one = (k, v, w) => `<div class="rd"><i>${k}</i><b class="${w ? 'warn' : ''}">${v}</b></div>`;
    put('hring', HelmGauges.ring(c.ship, g, CROSS)); put('hwind', one('HW', head(now), bad && short(now)) + one('XW', side(now), bad && across(now)) + one('TRUE', `${n3(g.from)}/${g.kt}${g.gust ? `G${g.kt + g.gust}` : ''}`));
  }
  /** The planner's next orders. By hand there are none. */
  function next() {
    const rows = s.hand ? [] : s.segs.filter(q => q.kind !== 'S' && q.t0 > s.now && q.t1 - q.t0 > 0.2).slice(0, 6), after = (q) => s.segs.find(x => x.kind === 'S' && x.t0 >= q.t1 - 1e-6);
    put('hnext', `<table><thead><tr><th>TIME</th><th>TURN</th><th>CRS</th><th>SPD</th></tr></thead><tbody>${Array.from({ length: 6 }, (_, i) => { const q = rows[i], a = q && after(q); return q ? `<tr><td>${hhmm(q.t0)}</td><td>${q.kind[0] === 'R' ? 'RIGHT' : 'LEFT'}</td><td>${n3(PL.step(q.from, q.kind, q.nm).h)}</td><td>${a ? Math.round(a.kt) : DASH}</td></tr>` : '<tr><td>&nbsp;</td><td></td><td></td><td></td></tr>'; }).join('')}</tbody></table>`);
  }
  function alarms(c) {
    const out = [], now = PL.wod(c.ship.h, c.ship.kt, s.wind), l = c.leg; if (failed) out.push(['PLAN FAILED, STEER BY HAND', 1]); if (open(c.phase) && (short(now) || across(now))) out.push(['WIND OUT OF LIMITS', 1]);
    if (s.hand) { const m = edge(s.segs); if (m < 15) out.push([m ? `AREA EDGE ${clock(m)}` : 'OUTSIDE AREA', 1]); const w = Sim.list().find(x => !x.done); if (w && w.at - s.now < 30) out.push([`${w.kind === 'launch' ? 'LAUNCH' : 'RECOVERY'} ${w.id} ${hhmm(w.at)}`, 0]); } else if (l?.on && l.mustTurn - s.now < 10 && FLIGHTS.airborne().length) out.push([`MUST TURN ${hhmm(l.mustTurn)}`, 1]);
    put('halarm', `<h3>ALARM SUMMARY</h3><div>${out.map(([t, red]) => `<span class="${red ? 'red' : 'yel'}">${t}</span>`).join('')}</div>`);
  }
  function draw(c) { const o = order(c.ship); steering(c.ship, o); orders(c.ship, o); wind(c); next(); alarms(c); HelmTrack.draw(c.ship, draft ? Sim.handWay(c.ship, draft) : null); }

  const calm = () => { sure = false; clearTimeout(timer); }, ask = () => { sure = true; clearTimeout(timer); timer = setTimeout(() => { sure = false; Sim.paint(); }, 4000); }, kt = (v) => Math.max(5, Math.min(30, v));
  const change = (v) => { calm(); draft = { ...(draft ?? order(Sim.here())), ...v }; }, type = (b, label, ok, set) => Popup.show(b, { label, input: true, choices: [], ok, pick: (x) => { change(set(+x)); Sim.paint(); } });
  /** Orders by hand end the open window, so with the deck open they take a second press. */
  function take(h) { if (!s.hand && open(Sim.current().phase) && !sure) return ask(); calm(); draft = null; Sim.setHand({ rud: 15, dir: null, ...h, kt: kt(h.kt) }); }
  function act({ a, v }, b) {
    const d = draft ?? order(Sim.here());
    if (a === 'mode' && v === 'PLAN') { calm(); draft = null; failed = false; if (s.hand) Sim.setHand(null); } if (a === 'mode' && v === 'HAND' && !s.hand) { draft = null; take(order(Sim.here())); }
    if (a === 'crs') change({ crs: +n3(PL.n360(d.crs + +v)) }); if (a === 'kt') change({ kt: kt(d.kt + +v) }); if (a === 'dir') change({ dir: v || null }); if (a === 'rud') change({ rud: +v });
    if (a === 'wind') { const h = PL.headings(s.wind)[0]; if (h) change({ crs: +n3(h.crs), kt: Math.round(h.kt) }); }
    if (a === 'crs?') return type(b, 'Course', (t) => /^\d{1,3}$/.test(t) && +t >= 1 && +t <= 360, (x) => ({ crs: x })); if (a === 'kt?') return type(b, 'Knots', (t) => /^\d{1,2}$/.test(t) && +t >= 5 && +t <= 30, (x) => ({ kt: x }));
    if (a === 'cancel') { calm(); draft = null; } if (a === 'accept' && draft) take(draft); Sim.paint();
  }
  const press = (e) => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) { e.preventDefault(); act(b.dataset, b); } };
  $('helm').addEventListener('pointerdown', press); $('helm').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); });
  /** The planner found no way: she goes on as she is, by hand. */
  const fail = () => { if (s.hand) return; const o = order(Sim.here()); failed = true; draft = null; calm(); Sim.setHand(o); Sim.paint(); };
  return { draw, fail };
})();
