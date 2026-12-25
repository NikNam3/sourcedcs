'use strict';
// The DEPARTURE panel: the departure status board (NAVEDTRA 14342 11-B-8, 11-B-9; CV NATOPS 5.13, 6.10). Where the aircraft are is on the radar beside it (ship-radar.js); here is what no radar shows:
// who is on which radial, the level given in cloud, on top or not, ready or not, how many are still to launch; and the tanker with the low aircraft.
const Departure = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, F = FLIGHTS, f = F.f, D = DEPARTURES, R = ['', 'I', 'II', 'III'], html = {}, dash = '\u2013', put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; };
  const own = (fn) => (v) => { f.auto.departure = false; fn(v); Sim.paint(); }, jet = (id) => f.jets.find(j => j.id === +id);
  const event = () => s.events.find(e => e.launch.len && !e.launch.done) ?? s.events.findLast(e => e.launch.done && e.launch.len);
  const fact = (k, v, tip = '') => `<span title="${tip}"><i>${k}</i><b>${v}</b></span>`;
  function level(j) { if (j.rep !== 'POPEYE' && !j.fl) return ''; if (j.fl) return `<button data-fl="${j.id}">FL${j.fl}</button>`; const l = D.level(j); return l ? `<button class="m-sug" data-give="${j.id}" title="Record as given">FL${l}</button>` : `<button data-fl="${j.id}">${dash}</button>`; }
  function draw(c) {
    const e = event(), w = e?.launch, i = w && s.info[w.key], from = w?.s ?? i?.s ?? w?.at, up = D.mine(), near = f.jets.filter(D.boss), deck = f.jets.filter(j => j.state === 'DECK' && j.event === e?.id), rows = [...up, ...near, ...deck].map(j => ({ j, rad: (j.state === 'DECK' ? f.cas.launch : j.cas) === 1 ? j.rad ?? null : D.radial(j, c) }));
    const drr = D.drr(c), key = (r) => r === null || drr === null ? 999 : (r - drr + 540) % 360, gone = e ? f.jets.filter(j => j.event === e.id && j.launched).length : 0;
    rows.sort((a, b) => key(a.rad) - key(b.rad) || (a.j.state === 'DECK') - (b.j.state === 'DECK') || (a.j.launched ?? 0) - (b.j.launched ?? 0));
    put('dhead', e ? fact('EVENT', e.id) + fact('LAUNCH', w.done ? hhmm(w.s) + '-' + hhmm(w.closed) : `${hhmm(from)}-${hhmm(w.s === undefined ? from + w.len : i?.e ?? from + w.len)}`) + fact('CASE', R[f.cas.launch]) + fact('BRC', c.leg ? n3(c.leg.crs) : dash, 'Base recovery course') + fact('LAUNCHED', gone) + fact('TO GO', deck.length, 'Still to launch') : fact('EVENT', dash));
    put('drows', rows.map(({ j, rad }, k) => { const first = !k || rows[k - 1].rad !== rad, out = j.state === 'OUT' && !D.boss(j); return `<tr class="${first && k ? 'grp1' : ''} ${out ? 'can' : 'dimd'}" ${out ? `data-j="${j.id}"` : ''}><td class="rad">${first && rad !== null ? n3(rad) : ''}</td><th scope="row">${j.side}</th><td class="ty">${j.type}</td><td>${j.launched ? hhmm(j.launched) : ''}</td><td>${out ? level(j) : ''}</td><td class="m-st">${j.offer ? `<span class="of">${j.offer}</span>` : j.rep ?? ''}</td></tr>`; }).join(''));
    put('dtank', f.tankers.map((t, k) => `<tr><th scope="row">${t.side}</th><td class="ty">${t.type}</td><td><button data-give-t="${k}">${t.give.toFixed(1)}</button></td><td><button data-alt-t="${k}">${t.alt.toFixed(1)}</button></td><td><button data-to-t="${k}">${jet(t.to)?.side ?? dash}</button></td></tr>`).join(''));
    put('dlow', D.low().map(j => `<tr><th scope="row">${j.side}</th><td class="ty">${j.type}</td><td class="${j.said < 3 ? 'attn' : ''}">${j.said.toFixed(1)}</td><td class="m-st">${{ INBOUND: '', STACK: 'MARSHAL', APPROACH: `APP ${j.btn ?? ''}`, PATTERN: 'TOWER', BOLTER: j.missed }[j.state] ?? ''}</td></tr>`).join(''));
    put('ddrr', `DRR <b>${drr === null ? dash : n3(drr)}</b>`);
    radar(c, [...new Set(rows.map(r => r.rad).filter(r => r !== null))]);
    put('radio', f.radio.slice(-7).reverse().map(r => `<div>${hhmm(Math.floor(r.t))} &ldquo;${r.side}, ${r.text}.&rdquo;</div>`).join(''));
  }
  const LETTER = { INBOUND: 'S', STACK: 'M', PATTERN: 'P', SPIN: 'P', STBD: 'P', ASK: 'P', BOLTER: 'A', APPROACH: 'A', AWAY: 'F' };
  // the ship's divert fields: a list the ship sets, here an example
  const FIELDS = [['LTAG', 37.002, 35.426], ['LTDA', 36.363, 36.282], ['LCGK', 35.236, 33.724], ['LCRA', 34.590, 32.988]].map(([id, la, lo]) => ({ id, x: (lo - SHIP.MID[1]) * 60 * SHIP.K, y: (la - SHIP.MID[0]) * 60 }));
  function radar(c, radials) {
    const jets = f.jets.filter(j => !['DECK', 'ABOARD'].includes(j.state)).map(j => ({ key: j.id, id: j.id, side: j.side, x: j.x, y: j.y, alt: j.alt, own: j.state === 'OUT' && !j.handed && !D.boss(j), letter: D.boss(j) ? 'P' : j.state === 'OUT' ? 'D' : j.state === 'APPROACH' && j.r > 8 ? 'M' : LETTER[j.state] ?? '' }));
    ShipRadar.draw($('dradar'), { course: c.leg ? c.leg.crs : null, radials, altimeter: '29.96', fields: FIELDS, tracks: [...jets, ...f.tankers.map(t => ({ key: 't' + t.side, side: t.side, x: t.x, y: t.y, alt: t.alt * 1000, own: true, letter: 'D' })), ...ESCORTS.list().map((e, i) => ({ key: 'e' + i, ship: true, x: e.x, y: e.y }))] });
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
    if (d.toT) { const t = f.tankers[d.toT]; return Popup.show(b, { label: 'Receiver', choices: [[dash, ''], ...D.low().map(j => [`${j.side} ${j.said.toFixed(1)}`, j.id])], on: t.to ?? '', pick: own((x) => { t.to = +x || null; t.since = null; }) }); }
    if (row) menu(row, jet(row.dataset.j));
  });
  return { draw };
})();
