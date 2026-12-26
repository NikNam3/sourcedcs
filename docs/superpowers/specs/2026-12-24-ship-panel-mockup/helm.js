'use strict';
// The HELM panel, for the Officer of the Deck: steering mode, course, rudder and speed, named and laid out as on the Navy's helm screens (NTSB MAR-19/01 fig. 5 and 6). Track control: a ship following a planned track by herself (IEC 62065). An order is set first, with the wind and the time to the edge it brings, and holds once accepted (IBNS: CANCEL, ACCEPT).
const Helm = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; }, { CROSS, DASH, short, across, head, side, open, clock } = DeckWind;
  let draft = null, sure = false, timer = 0, failed = false;
  const keys = (a, list, v) => list.map(([t, x, tip, off]) => `<button data-a="${a}" data-v="${x}" title="${tip ?? ''}" class="${String(x) === String(v) ? 'on' : ''}" ${off ? 'disabled' : ''}>${t}</button>`).join('');
  /** The order in force: by hand as given, else what the planner steers now. */
  function order(ship) { if (s.hand) return s.hand; const g = ship.seg; return { crs: +n3(g ? g.kind === 'S' ? g.from.h : PL.step(g.from, g.kind, g.nm).h : ship.h), kt: Math.round(ship.kt), dir: null, rud: 15 }; }
  /** Minutes until a track leaves her area; 240 for never. */
  function edge(segs) { if (!PL.inSea(Sim.here())) return 0; let m = 0; while (m < 240 && PL.inSea(PL.at(segs, s.now + m))) m++; return m; }
  const left = (m) => (m >= 240 ? DASH : m ? clock(m) : 'OUTSIDE');

  const ENGINE = [['FLANK', 25], ['FULL', 20], ['STD', 15], ['2/3', 10], ['1/3', 5]], engine = (kt) => ENGINE.findLast(q => kt <= q[1])?.[1] ?? 25;
  /** The rudder an order turns with, right above 0; 0 without a turn. */
  function rudderOf(ship, q) { const d = ((q.crs - ship.h + 540) % 360) - 180; return Math.abs(d) < 0.5 ? 0 : (q.rud ?? 15) * ((q.dir ?? (d > 0 ? 'R' : 'L')) === 'R' ? 1 : -1); }
  function steering(ship, o) {
    const g = ship.seg, turn = g && g.kind !== 'S' ? g.kind[0] : '', r = turn ? (g.rud ?? 15) * (turn === 'R' ? 1 : -1) : 0, d = draft ?? o, lit = draft ? (draft.dir ? draft.rud * (draft.dir === 'R' ? 1 : -1) : rudderOf(ship, draft)) : r;
    put('hcomp', HelmGauges.compass(ship.h, o.crs, draft?.crs) + HelmGauges.boxes([['HEADING', n3(ship.h)], ['SPEED', Math.round(ship.kt)], ['RUDDER', r ? `${Math.abs(r)}${r > 0 ? 'R' : 'L'}` : '0']]) + HelmGauges.rudder(r)); put('hspeed', HelmGauges.speed(ship.kt, o.kt, draft?.kt));
    put('hset', `<label>STEERING MODE</label><div class="keys two">${keys('mode', [['TRACK CONTROL', 'PLAN', 'She follows the track worked out for the air plan'], [sure && !draft ? 'DECK OPEN' : 'MANUAL', 'HAND', 'Course and speed are set here']], s.hand ? 'HAND' : 'PLAN')}</div>`
      + `<label>COURSE</label><div class="keys crs">${keys('crs', [['-10', -10], ['-1', -1]])}<button class="num" data-a="crs?" title="Type a course">${n3(d.crs)}</button>${keys('crs', [['+1', 1], ['+10', 10]])}</div>`
      + `<label>RUDDER</label><div class="keys rudk">${keys('rud', [['L15', -15, 'Standard rudder, 0.5 NM'], ['L10', -10, '0.75 NM'], ['L5', -5, 'Wide turn, 1.5 NM'], ['R5', 5, 'Wide turn, 1.5 NM'], ['R10', 10, '0.75 NM'], ['R15', 15, 'Standard rudder, 0.5 NM']], lit)}</div><div class="keys"><button data-a="wind" title="Course and speed for the best wind over the angled deck">INTO WIND</button></div>`);
    put('heng', ENGINE.map(([t, v]) => `<button data-a="eng" data-v="${v}" class="${engine(d.kt) === v ? 'on' : ''}">${t}</button>`).join('')); put('hkt', `<label>KNOTS</label><div class="keys crs">${keys('kt', [['-1', -1]])}<button class="num" data-a="kt?" title="Type a speed">${d.kt}</button>${keys('kt', [['+1', 1]])}</div>`);
  }
  /** What she does now beside what the order brings: the one in force, or in white one not accepted yet. */
  function result(ship, o) {
    const d = draft ?? o, segs = draft ? Sim.handWay(ship, draft) : s.segs.filter(q => q.t1 > s.now), now = PL.wod(ship.h, ship.kt, s.wind), v = PL.wod(d.crs, d.kt, s.wind), q = segs.find(x => x.kind === 'S'), room = draft || s.hand ? edge(segs) : null, td = (x, bad) => `<td class="${bad ? 'warn' : ''}">${x}</td>`, row = (k, tip, a, b) => `<tr title="${tip}"><th scope="row">${k}</th>${a}${b}</tr>`;
    put('hcmp', `<table class="${draft ? 'new' : ''}"><thead><tr><th></th><th>NOW</th><th>ORDERED</th></tr></thead><tbody>${row('COURSE', '', td(n3(ship.h)), td(n3(d.crs)))}${row('SPEED', 'Knots', td(Math.round(ship.kt)), td(d.kt))}${row('HEADWIND', `Along the angled deck, knots. At least ${SHIP.WMIN} for flying`, td(head(now)), td(head(v), short(v)))}${row('CROSSWIND', `Across the angled deck, knots. At most ${CROSS} for flying`, td(side(now)), td(side(v), across(v)))}${row('STEADY', 'When the turn is done', td(''), td(q ? hhmm(Math.max(q.t0, s.now)) : DASH))}${row('SEA ROOM', 'Until she leaves her area on this course', td(''), td(room === null ? DASH : left(room), room !== null && room < 15))}</tbody></table>`
      + `<div class="keys two"><button data-a="cancel" ${draft ? '' : 'disabled'}>CANCEL</button><button data-a="accept" class="${sure && draft ? 'ask' : draft ? 'go' : ''}" ${draft ? '' : 'disabled'}>${sure && draft ? 'DECK OPEN' : 'ACCEPT'}</button></div>`);
  }
  function wind(c) {
    const g = s.wind;
    put('hring', HelmGauges.ring(c.ship, g, CROSS)); put('hwind', `<div class="rd"><i>TRUE WIND</i><b>${n3(g.from)}/${g.kt}${g.gust ? `G${g.kt + g.gust}` : ''}</b></div>`);
  }
  /** The planner's next orders. By hand there are none. */
  function next() {
    const rows = s.hand ? [] : s.segs.filter(q => q.kind !== 'S' && q.t0 > s.now && q.t1 - q.t0 > 0.2).slice(0, 6), after = (q) => s.segs.find(x => x.kind === 'S' && x.t0 >= q.t1 - 1e-6);
    put('hnext', `<table><thead><tr><th>TIME</th><th>TURN</th><th>CRS</th><th>SPD</th></tr></thead><tbody>${Array.from({ length: 6 }, (_, i) => { const q = rows[i], a = q && after(q); return q ? `<tr><td>${hhmm(q.t0)}</td><td>${q.kind[0] === 'R' ? 'RIGHT' : 'LEFT'}</td><td>${n3(PL.step(q.from, q.kind, q.nm).h)}</td><td>${a ? Math.round(a.kt) : DASH}</td></tr>` : '<tr><td>&nbsp;</td><td></td><td></td><td></td></tr>'; }).join('')}</tbody></table>`);
  }
  function alarms(c) {
    const out = [], now = PL.wod(c.ship.h, c.ship.kt, s.wind), l = c.leg; if (failed) out.push(['TRACK CONTROL FAILED, STEER BY HAND', 1]); if (open(c.phase) && (short(now) || across(now))) out.push(['WIND OUT OF LIMITS', 1]);
    if (s.hand) { const m = edge(s.segs); if (m < 15) out.push([m ? `SEA ROOM ${clock(m)}` : 'OUTSIDE AREA', 1]); const w = Sim.list().find(x => !x.done); if (w && w.at - s.now < 30) out.push([`${w.kind === 'launch' ? 'LAUNCH' : 'RECOVERY'} ${w.id} ${hhmm(w.at)}`, 0]); } else if (l?.on && l.mustTurn - s.now < 10 && FLIGHTS.airborne().length) out.push([`MUST TURN ${hhmm(l.mustTurn)}`, 1]);
    put('halarm', `<h3>ALARM SUMMARY</h3><div>${out.map(([t, red]) => `<span class="${red ? 'red' : 'yel'}">${t}</span>`).join('')}</div>`);
  }
  function draw(c) { const o = order(c.ship); steering(c.ship, o); result(c.ship, o); wind(c); next(); alarms(c); }

  const calm = () => { sure = false; clearTimeout(timer); }, ask = () => { sure = true; clearTimeout(timer); timer = setTimeout(() => { sure = false; Sim.paint(); }, 4000); }, kt = (v) => Math.max(5, Math.min(30, v));
  const change = (v) => { calm(); draft = { ...(draft ?? { ...order(Sim.here()), dir: null, rud: 15 }), ...v }; }, type = (b, label, ok, set) => Popup.show(b, { label, input: true, choices: [], ok, pick: (x) => { change(set(+x)); Sim.paint(); } });
  /** Orders by hand end the open window, so with the deck open they take a second press. */
  function take(h) { if (!s.hand && open(Sim.current().phase) && !sure) return ask(); calm(); draft = null; Sim.setHand({ rud: 15, dir: null, ...h, kt: kt(h.kt) }); }
  function act({ a, v }, b) {
    const d = draft ?? order(Sim.here());
    if (a === 'mode' && v === 'PLAN') { calm(); draft = null; failed = false; if (s.hand) Sim.setHand(null); } if (a === 'mode' && v === 'HAND' && !s.hand) { draft = null; take(order(Sim.here())); }
    if (a === 'crs') change({ crs: +n3(PL.n360(d.crs + +v)) }); if (a === 'kt') change({ kt: kt(d.kt + +v) }); if (a === 'eng') change({ kt: +v }); if (a === 'rud') change({ rud: Math.abs(+v), dir: +v > 0 ? 'R' : 'L' });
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
