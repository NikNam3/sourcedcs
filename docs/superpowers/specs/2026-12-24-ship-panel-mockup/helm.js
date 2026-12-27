'use strict';
// The HELM panel, for the Officer of the Deck: steering mode, course, rudder and speed, named and laid out as on the Navy's helm screens (NTSB MAR-19/01 fig. 5 and 6). Track control: a ship following a planned track by herself (IEC 62065). By hand an order holds at once; under track control the keys are off.
const Helm = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; }, { CROSS, DASH, short, across, head, side, open, clock } = DeckWind;
  let sure = false, timer = 0, failed = false;
  const keys = (a, list, v) => list.map(([t, x, tip, off]) => `<button data-a="${a}" data-v="${x}" title="${tip ?? ''}" class="${String(x) === String(v) ? 'on' : ''}" ${off ? 'disabled' : ''}>${t}</button>`).join('');
  /** The order in force: by hand as given, else what the planner steers now. */
  function order(ship) { if (s.hand) return s.hand; const g = ship.seg; return { crs: +n3(g ? g.kind === 'S' ? g.from.h : PL.step(g.from, g.kind, g.nm).h : ship.h), kt: Math.round(ship.kt), dir: null, rud: 15 }; }
  /** Minutes until a track leaves her area; 240 for never. */
  function edge(segs) { if (!PL.inSea(Sim.here())) return 0; let m = 0; while (m < 240 && PL.inSea(PL.at(segs, s.now + m))) m++; return m; }
  const left = (m) => (m >= 240 ? DASH : m ? clock(m) : 'OUTSIDE');

  const ENGINE = [['FLANK', 25], ['FULL', 20], ['STD', 15], ['2/3', 10], ['1/3', 5]], engine = (kt) => ENGINE.findLast(q => kt <= q[1])?.[1] ?? 25;
  function steering(ship, o) {
    const g = ship.seg, turn = g && g.kind !== 'S' ? g.kind[0] : '', rud = turn ? g.rud ?? 15 : 0, off = !s.hand, k = (a, l, v) => keys(a, l.map(([t, x, tip, no]) => [t, x, tip, off || no]), v), num = (a, tip, v) => `<button class="num" data-a="${a}" title="${tip}" ${off ? 'disabled' : ''}>${v}</button>`;
    put('hcomp', HelmGauges.compass(ship.h, o.crs) + HelmGauges.boxes([['HEADING', n3(ship.h)], ['SPEED', Math.round(ship.kt)], ['RUDDER', rud ? `${rud}${turn}` : '0']]) + HelmGauges.rudder(turn === 'L' ? -rud : rud)); put('hspeed', HelmGauges.speed(ship.kt, o.kt));
    put('hset', `<label>STEERING MODE</label><div class="keys two">${keys('mode', [['TRACK CONTROL', 'PLAN', 'She follows the track worked out for the air plan'], [sure ? 'DECK OPEN' : 'MANUAL', 'HAND', 'Course and speed are set here']], sure ? '' : s.hand ? 'HAND' : 'PLAN').replace('data-v="HAND" title', `data-v="HAND" ${sure ? 'data-ask="1"' : ''} title`)}</div>`
      + `<label>COURSE</label><div class="keys crs">${k('crs', [['-10', -10], ['-1', -1]])}${num('crs?', 'Type a course', n3(o.crs))}${k('crs', [['+1', 1], ['+10', 10]])}</div>`
      + `<div class="pair"><div><label>TURN</label><div class="keys two">${k('dir', [['LEFT', 'L', '', !turn], ['RIGHT', 'R', '', !turn]], turn)}</div></div><div><label>RUDDER</label><div class="keys two">${k('rud', [[5, 5, 'Wide turn, 1.5 NM'], [10, 10, '0.75 NM'], [15, 15, 'Standard rudder, 0.5 NM']], o.rud ?? 15)}</div></div></div>`
      + `<div class="keys">${k('wind', [['INTO WIND', 1, 'Course and speed for the best wind over the angled deck']])}</div>`);
    put('heng', k('eng', ENGINE, engine(o.kt))); put('hkt', `<label>KNOTS</label><div class="keys crs">${k('kt', [['-1', -1]])}${num('kt?', 'Type a speed', o.kt)}${k('kt', [['+1', 1]])}</div>`);
  }
  /** What she does now beside what the order brings. */
  function result(ship, o) {
    const segs = s.segs.filter(q => q.t1 > s.now), now = PL.wod(ship.h, ship.kt, s.wind), v = PL.wod(o.crs, o.kt, s.wind), q = segs.find(x => x.kind === 'S'), room = s.hand ? edge(segs) : null, td = (x, bad) => `<td class="${bad ? 'warn' : ''}">${x}</td>`, row = (k, tip, a, b) => `<tr title="${tip}"><th scope="row">${k}</th>${a}${b}</tr>`;
    put('hcmp', `<table><thead><tr><th></th><th>NOW</th><th>ORDERED</th></tr></thead><tbody>${row('COURSE', '', td(n3(ship.h)), td(n3(o.crs)))}${row('SPEED', 'Knots', td(Math.round(ship.kt)), td(o.kt))}${row('HEADWIND', `Along the angled deck, knots. At least ${SHIP.WMIN} for flying`, td(head(now)), td(head(v), short(v)))}${row('CROSSWIND', `Across the angled deck, knots. At most ${CROSS} for flying`, td(side(now)), td(side(v), across(v)))}${row('STEADY', 'When the turn is done', td(''), td(q ? hhmm(Math.max(q.t0, s.now)) : DASH))}${row('SEA ROOM', 'Until she leaves her area on this course', td(''), td(room === null ? DASH : left(room), room !== null && room < 15))}</tbody></table>`);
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

  const calm = () => { sure = false; clearTimeout(timer); }, ask = () => { sure = true; clearTimeout(timer); timer = setTimeout(() => { sure = false; Sim.paint(); }, 4000); };
  /** An order by hand holds at once. A new course goes the short way round until a side is pressed. */
  const change = (v) => { if (s.hand) Sim.setHand({ ...s.hand, ...v, kt: Math.max(5, Math.min(30, v.kt ?? s.hand.kt)) }); }, type = (b, label, ok, set) => Popup.show(b, { label, input: true, choices: [], ok, pick: (x) => { change(set(+x)); Sim.paint(); } });
  /** Taking her by hand ends the open window, so with the deck open it takes a second press. */
  function manual() { if (s.hand) return; if (open(Sim.current().phase) && !sure) return ask(); calm(); Sim.setHand({ ...order(Sim.here()), dir: null, rud: 15 }); }
  function act({ a, v }, b) {
    const d = s.hand; if (a === 'mode' && v === 'HAND') manual(); if (a === 'mode' && v === 'PLAN') { calm(); failed = false; if (d) Sim.setHand(null); } if (!d) return Sim.paint();
    if (a === 'crs') change({ crs: +n3(PL.n360(d.crs + +v)), dir: null }); if (a === 'kt') change({ kt: d.kt + +v }); if (a === 'eng') change({ kt: +v }); if (a === 'dir') change({ dir: v }); if (a === 'rud') change({ rud: +v });
    if (a === 'wind') { const h = PL.headings(s.wind)[0]; if (h) change({ crs: +n3(h.crs), kt: Math.round(h.kt), dir: null }); }
    if (a === 'crs?') return type(b, 'Course', (t) => /^\d{1,3}$/.test(t) && +t >= 1 && +t <= 360, (x) => ({ crs: x, dir: null })); if (a === 'kt?') return type(b, 'Knots', (t) => /^\d{1,2}$/.test(t) && +t >= 5 && +t <= 30, (x) => ({ kt: x })); Sim.paint();
  }
  const press = (e) => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) { e.preventDefault(); act(b.dataset, b); } };
  $('helm').addEventListener('pointerdown', press); $('helm').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); });
  /** The planner found no way: she goes on as she is, by hand. */
  const fail = () => { if (s.hand) return; const o = order(Sim.here()); failed = true; calm(); Sim.setHand(o); Sim.paint(); };
  return { draw, fail };
})();
