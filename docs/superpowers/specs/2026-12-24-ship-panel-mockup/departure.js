'use strict';
// The DEPARTURE panel, after the ISIS departure screen (Navy photo 020801-N-7871M-001: CASE, LAUNCH, DRR, EBRC, BRC, TIME, ALT; MSN, ATD, BTN, STAT, PROFILE; TANKERS SIDE, STAT, ST/GIVE, TIME, ANG; RECEIVERS SIDE, ST/TM; COMMENTS; TO GO; a blue L/C)
// and what the board is for (NAVEDTRA 14342 11-B-8, CV NATOPS 5.13, 6.10). Where the aircraft are is on the radar beside it (ship-radar.js). Ours: TYPE for MSN, RAD, no BTN, the tanker of each receiver, L/C read as launch complete, S as sweet.
const Departure = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, F = FLIGHTS, f = F.f, D = DEPARTURES, ALT = '29.92', html = {}, dash = '\u2013', put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; };
  const own = (fn) => (v) => { f.auto.departure = false; fn(v); Sim.paint(); }, jet = (id) => f.jets.find(j => j.id === +id);
  const LINES = 21, SPARE = 6, flying = (e) => D.mine().some(j => j.event === e.id) || f.jets.some(j => j.event === e.id && D.boss(j));
  /** The launch on top: the one running, else the last one while its aircraft are still here, else the next. */
  function event() { const next = s.events.find(e => e.launch.len && !e.launch.done), old = s.events.findLast(e => e.launch.done && e.launch.len); return next?.launch.s === undefined && old && flying(old) ? old : next ?? old; }
  const fact = (k, v, tip = '') => `<span title="${tip}"><i>${k}</i><b>${v}</b></span>`;
  function level(j) { if (j.rep !== 'POPEYE' && !j.fl) return ''; if (j.fl) return `<button data-fl="${j.id}">FL${j.fl}</button>`; const l = D.level(j); return l ? `<button class="m-sug" data-give="${j.id}" title="Record as given">FL${l}</button>` : `<button data-fl="${j.id}">${dash}</button>`; }
  const radialOf = (j, c) => (j.state === 'DECK' ? f.cas.launch : j.cas) === 1 ? j.rad ?? null : D.radial(j, c), fill = (rows, n, cols) => { while (rows.length < n) rows.push(`<tr>${'<td></td>'.repeat(cols)}</tr>`); return rows.join(''); };
  function draw(c) {
    const e = event(), w = e?.launch, i = w && s.info[w.key], from = w?.s ?? i?.s ?? w?.at, drr = D.drr(c), key = (r) => r === null || drr === null ? 999 : (r - drr + 540) % 360;
    const shown = s.events.filter(x => x === e || (x.launch.len && (flying(x) || x.launch.s !== undefined && !x.launch.done))), of = (x) => f.jets.filter(j => j.event === x.id && (j.launched || j.state === 'DECK')).map(j => ({ j, rad: radialOf(j, c) })).sort((a, b) => key(a.rad) - key(b.rad) || a.j.id - b.j.id);
    const deck = e ? f.jets.filter(j => j.state === 'DECK' && j.event === e.id).length : 0, off = e && !deck && f.jets.some(j => j.event === e.id && j.launched);
    put('dhead', fact('EVENT', e?.id ?? dash) + `<span><i>CASE</i><b class="cs">${f.cas.launch}</b><i>LAUNCH</i><b>${e ? hhmm(from) : dash}</b></span>` + `<button id="ddrr" title="Departure reference radial: the squadrons' radials are counted from it"><i>DRR:</i><b>${drr === null ? dash : n3(drr)}</b></button>` + fact(c.leg?.on ? 'BRC:' : 'EBRC:', c.leg ? n3(c.leg.crs) : dash, c.leg?.on ? 'Base recovery course' : 'Expected base recovery course') + fact('TIME', hhmm(Math.floor(s.now))) + fact('ALT:', ALT, 'Altimeter'));
    const line = ({ j, rad }) => { const mine = j.state === 'OUT' && !D.boss(j) && !j.handed; return `<tr class="${mine ? 'can' : j.state === 'DECK' ? '' : 'gone'}" ${mine ? `data-j="${j.id}"` : ''}><td>${j.event}</td><th scope="row">${j.side}</th><td>${j.type}</td><td>${j.launched ? hhmm(j.launched) : ''}</td><td>${rad === null ? '' : n3(rad)}</td><td>${j.launched ? j.rep ?? '' : ''}</td><td>${mine ? (j.offer ? `<span class="ask" title="Told to switch, not there yet">${j.offer}</span>` : level(j)) : D.boss(j) ? 'TOWER' : j.handed ? j.offer ?? '' : ''}</td></tr>`; };
    put('drows', fill(shown.flatMap((x, n) => [...(n ? [`<tr>${'<td></td>'.repeat(7)}</tr>`] : []), ...of(x).map(line)]), LINES, 7)); put('dgo', `<i>TO GO</i><b>${deck}</b>`); $('dlc').hidden = !off;
    put('dtank', fill(f.tankers.map((t, k) => `<tr><th scope="row">${t.side}</th><td><button class="${t.sour ? 'attn' : 'ok'}" data-sour-t="${k}" title="${t.sour ? 'Sour: its hose does not work' : 'Sweet: its hose works'}">${t.sour ? 'SOUR' : 'S'}</button></td><td>${t.st.toFixed(1)}/<button data-give-t="${k}">${t.give.toFixed(1)}</button></td><td>${t.time === undefined ? '' : hhmm(t.time)}</td><td><button data-alt-t="${k}">${t.alt.toFixed(1)}</button></td></tr>`), SPARE, 5));
    put('dlow', fill(D.low().map(j => { const t = f.tankers.find(q => q.to === j.id); return `<tr><th scope="row">${j.side}</th><td><span class="${j.said < 3 ? 'em' : ''}">${j.said.toFixed(1)}</span>${j.saidAt === undefined ? '' : `/${hhmm(j.saidAt).slice(2)}`}</td><td><button data-tkr="${j.id}">${t?.side ?? dash}</button></td></tr>`; }), SPARE, 3));
    radar(c, [...new Set(shown.flatMap(of).filter(({ j }) => !j.handed && (j.state === 'OUT' || j.state === 'DECK')).map(r => r.rad).filter(r => r !== null))]);
    put('radio', f.radio.slice(-7).reverse().map(r => `<div>${hhmm(Math.floor(r.t))} &ldquo;${r.side}, ${r.text}.&rdquo;</div>`).join(''));
  }
  $('dnotes').innerHTML = Array.from({ length: 6 }, (_, k) => `<input aria-label="Comment ${k + 1}" maxlength="42" value="${k ? '' : '207 TACAN DOWN'}">`).join('');
  const LETTER = { INBOUND: 'S', STACK: 'M', PATTERN: 'P', SPIN: 'P', STBD: 'P', ASK: 'P', BOLTER: 'A', APPROACH: 'A', AWAY: 'F' };
  // the ship's divert fields: a list the ship sets, here an example
  const FIELDS = [['LTAG', 37.002, 35.426], ['LTDA', 36.363, 36.282], ['LCGK', 35.236, 33.724], ['LCRA', 34.590, 32.988]].map(([id, la, lo]) => ({ id, x: (lo - SHIP.MID[1]) * 60 * SHIP.K, y: (la - SHIP.MID[0]) * 60 }));
  function radar(c, radials) {
    const jets = f.jets.filter(j => !['DECK', 'ABOARD'].includes(j.state)).map(j => ({ key: j.id, id: j.id, side: j.side, x: j.x, y: j.y, alt: j.alt, own: j.state === 'OUT' && !j.handed && !D.boss(j), letter: D.boss(j) ? 'P' : j.state === 'OUT' ? 'D' : j.state === 'APPROACH' && j.r > 8 ? 'M' : LETTER[j.state] ?? '' }));
    ShipRadar.draw({ course: c.leg ? c.leg.crs : null, radials, altimeter: ALT, fields: FIELDS, tracks: [...jets, ...f.tankers.map(t => ({ key: 't' + t.side, side: t.side, x: t.x, y: t.y, alt: t.alt * 1000, own: true, letter: 'D' })), ...ESCORTS.list().map((e, i) => ({ key: 'e' + i, ship: true, x: e.x, y: e.y }))] });
  }
  /** The words for one aircraft, from its line or its label on the radar. */
  function menu(anchor, j) { Popup.show(anchor, { label: String(j.side), choices: D.words(j), on: j.rep, pick: (w) => { if (w !== 'RADIAL') return own((x) => D.tell(s, j, x))(w); num(anchor, 'Radial', Object.values(D.OFFSET).map(o => PL.n360(D.drr(Sim.current()) + o)).map(x => [n3(x), x]), j.rad, (t) => /^\d{1,3}$/.test(t) && +t >= 1 && +t <= 360, (x) => { j.rad = +x; delete j.fly.out; }); } }); }
  $('dradar').addEventListener('pointerdown', (e) => { const g = e.target.closest('[data-j]'); if (g) { e.preventDefault(); const j = jet(g.dataset.j); if (j) menu(g, j); } });
  const num = (anchor, label, choices, on, test, pick) => Popup.show(anchor, { label, input: true, choices, on, ok: test, pick: own(pick) });
  $('departure').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button'), row = e.target.closest('tr[data-j]'), c = Sim.current(); if (!b && !row) return; e.preventDefault(); const d = b?.dataset ?? {};
    if (b?.id === 'ddrr') return num(b, 'Departure reference radial', [-40, -20, 0, 20, 40].filter(() => c.leg).map(x => PL.n360(Math.round(c.leg.crs) + x)).map(x => [n3(x), x]), D.drr(c), (t) => /^\d{1,3}$/.test(t) && +t >= 1 && +t <= 360, (x) => { f.drr = +x; });
    if (d.give) { const j = jet(d.give); return own(() => { j.fl = D.level(j); })(); }
    if (d.fl) { const j = jet(d.fl), t = D.taken(j); return num(b, 'Flight level', D.LEVELS.map(l => [`FL${l}`, l, t.has(l)]), j.fl, (x) => /^\d{3}$/.test(x) && +x >= 180 && +x <= 400 && !t.has(+x), (l) => { j.fl = +l; }); }
    if (d.giveT) { const t = f.tankers[d.giveT]; return num(b, 'Give, thousands of pounds', [], null, (x) => /^\d{1,2}(\.\d)?$/.test(x), (x) => { t.give = +x; }); }
    if (d.altT) { const t = f.tankers[d.altT]; return num(b, 'Altitude, thousands of feet', [[2.5, 2.5], ['5.0', 5], ['10.0', 10], ['15.0', 15]], t.alt, (x) => /^\d{1,2}(\.\d)?$/.test(x) && +x >= (f.cas.recover === 3 ? 2.5 : 1.5), (x) => { t.alt = +x; }); }
    if (d.sourT) return own(() => { const t = f.tankers[d.sourT]; t.sour = !t.sour; if (t.sour) { t.to = null; t.since = null; } })();
    if (d.tkr) { const j = jet(d.tkr); return Popup.show(b, { label: 'Tanker', choices: [[dash, ''], ...f.tankers.map((t, k) => [`${t.side} ${t.give.toFixed(1)}`, String(k), t.sour])], on: String(f.tankers.findIndex(t => t.to === j.id)), pick: own((x) => { for (const t of f.tankers) if (t.to === j.id) { t.to = null; t.since = null; } if (x !== '') { const t = f.tankers[x]; t.to = j.id; t.since = null; } }) }); }
    if (row) menu(row, jet(row.dataset.j));
  });
  return { draw };
})();
