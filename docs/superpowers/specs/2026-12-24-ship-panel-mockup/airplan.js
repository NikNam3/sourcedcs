'use strict';
// The AIR PLAN panel, for air operations: the events with their launch and recovery times and the recovery tankers (CV NATOPS 3.1.1: event, launch time, recovery time, sunset). One line for one event; its hours beside it (airplan-chart.js).
// No picture of a real air plan was found: the content is the manual's, the look that of the ISIS boards.
const Airplan = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; }, { DASH, short, across, head, side, open, clock } = DeckWind, NAME = { launch: 'LAUNCH', recover: 'RECOVERY' }, tankers = {}; let gone = null;
  const todo = () => Sim.list().filter(w => !w.done), find = (k) => Sim.list().find(w => w.key === k), windAt = (w) => { const l = s.info[w.key]?.leg; return l ? PL.wod(l.crs, l.kt, s.wind) : null; }, tk = (e) => tankers[e.id] ?? 1;
  const waiting = (w) => (w.kind === 'recover' && FLIGHTS.nextRecovery(s)?.key === w.key ? FLIGHTS.stack().length : 0);
  /** What keeps a window from being as asked. */
  function trouble(w) {
    const i = s.info[w.key], v = windAt(w); if (s.hand) return w.at - s.now < 30 ? 'SHIP STEERED BY HAND' : ''; if (w.s === undefined && !i) return ''; if (i?.none) return 'NO TRACK'; if (i?.late >= 0.5) return `LATE ${Math.ceil(i.late)} MIN`; if (i?.cut >= 0.5) return `SHORT ${Math.ceil(i.cut)} MIN`; return v && (short(v) || across(v)) ? `WIND ${head(v)} ${side(v)}` : '';
  }
  const rows = () => s.events.filter(e => [e.launch, e.recover].some(w => w.len > 0) && (![e.launch, e.recover].every(w => w.done || !w.len) || s.now - Math.max(e.launch.closed ?? 0, e.recover.closed ?? 0) < 15));
  function top(c) {
    const now = PL.wod(c.ship.h, c.ship.kt, s.wind), w = todo()[0], i = w && s.info[w.key], l = c.leg, cell = (k, v, cls = '') => `<div><i>${k}</i><b class="${cls}">${v}</b></div>`, up = open(c.phase);
    put('ahead', cell('DECK', up ? c.phase === 'LAUNCH' ? 'LAUNCH' : 'RECOVERY' : 'CLOSED', up ? 'gn' : '') + cell(w?.s !== undefined ? 'TIME LEFT' : 'NEXT IN', w ? clock((w.s !== undefined ? i?.e ?? w.s + w.len : i?.s ?? w.at) - s.now) : DASH) + cell(up || (w && Sim.locked(w)) ? 'BRC' : 'EBRC', l ? n3(l.crs) : DASH) + cell('WIND', `${head(now)} ${side(now)}`, up && (short(now) || across(now)) ? 'em' : '')
      + `<div class="ab"><i title="As soon as the ship can">ASAP</i>${[['LAUNCH', 'launch'], ['RECOVER', 'recover']].map(([t, k]) => `<button data-a="now" data-v="${k}" ${s.hand || todo().some(x => x.kind === k && x.s !== undefined) ? 'disabled' : ''} class="${todo().some(x => x.kind === k && x.asap && x.s === undefined) ? 'on' : ''}">${t}</button>`).join('')}<button data-a="add" title="A launch and its recovery">ADD EVENT</button></div>`);
  }
  function table(list) {
    const two = (w) => { if (!w.len) return `<td colspan="2">${DASH}</td>`; const on = w.s !== undefined, bad = !w.done && trouble(w), at = hhmm(w.s ?? s.info[w.key]?.s ?? w.at); return w.done ? `<td class="gone">${at}</td><td class="gone">${Math.round(w.closed - (w.s ?? w.at))}</td>` : `<td class="${on ? 'live' : ''}"><button data-a="at" data-k="${w.key}" class="${bad ? 'attn' : ''}" title="${bad || (on ? 'Open now' : '')}">${at}</button></td><td><button data-a="len" data-k="${w.key}">${Math.round(w.len)}</button></td>`; };
    put('atab', `<table><colgroup><col style="width:46px"><col style="width:66px"><col style="width:46px"><col style="width:66px"><col style="width:46px"><col style="width:50px"></colgroup><thead><tr><th rowspan="2" title="Event">EVT</th><th colspan="2">LAUNCH</th><th colspan="2">RECOVERY</th><th rowspan="2" title="Recovery tankers">TKR</th></tr><tr><th>TIME</th><th>MIN</th><th>TIME</th><th>MIN</th></tr></thead><tbody>${list.map(e => `<tr><th scope="row">${e.id}</th>${two(e.launch)}${two(e.recover)}<td>${e.recover.len && !e.recover.done ? `<button data-a="tk" data-k="${e.id}">${tk(e) || DASH}</button>` : DASH}</td></tr>`).join('')}</tbody></table><div class="shp">SHIP</div>`);
  }
  function remarks() {
    const out = todo().map(w => [w, trouble(w)]).filter(x => x[1]).slice(0, 4).map(([w, t]) => `<p><b>${w.kind[0].toUpperCase()}${w.id}</b><span class="attn">${t}</span></p>`);
    if (gone) out.push(`<p><b>${gone.w.kind[0].toUpperCase()}${gone.w.id}</b><span>REMOVED</span><button data-a="restore">RESTORE</button></p>`); put('armk', `<h3>REMARKS</h3><div>${out.join('')}</div>`);
  }
  function draw(c) { const list = rows(); top(c); table(list); AirplanChart.draw(list, trouble); remarks(); }

  const time = (t) => { const v = Math.floor(+t / 100) * 60 + (+t % 100); return v + Math.round((s.now - v) / 1440) * 1440; };
  function remove(w) { const len = w.len; if (w.s !== undefined) return Sim.closeNow(); Sim.remove(w.key); const g = gone = { w, len }; setTimeout(() => { if (gone === g) { gone = null; Sim.paint(); } }, 10000); }
  /** The start: earlier, later, typed, or out of the plan. With jets holding for it, taking it out needs a second press that says how many. */
  function times(b, w, sure) {
    const on = w.s !== undefined, n = waiting(w), off = [sure ? `${n} WAITING, ${on ? 'CLOSE' : 'REMOVE'}` : on ? 'CLOSE' : 'REMOVE', 'x'];
    Popup.show(b, { label: 'Start', input: !on, choices: [...(on ? [] : [-10, -5, 5, 10, 20].map(q => [`${q > 0 ? '+' : ''}${q}`, w.at + q, w.at + q < s.now])), off], ok: (t) => /^([01]\d|2[0-3])[0-5]\d$/.test(t) && time(t) >= s.now, read: time, pick: (x) => { if (x === 'x') { if (n && !sure) return times(b, w, true); remove(w); } else if (+x !== w.at) Sim.change(w.key, 'at', +x - w.at); Sim.paint(); } });
  }
  function act(b) {
    const { a, v, k } = b.dataset, w = find(k); if (a === 'now') Sim.callNow(v); if (a === 'add') Sim.add(); if (a === 'restore' && gone) { Sim.restore(gone.w.key, gone.len); gone = null; } if (a === 'at' && w) return times(b, w);
    if (a === 'len' && w) return Popup.show(b, { label: 'Minutes', input: true, choices: [10, 15, 20, 25, 30, 40].map(n => [n, n, w.s !== undefined && n < s.now - w.s]), on: w.len, ok: (t) => /^\d{1,2}$/.test(t) && +t >= 1 && +t <= 90, pick: (x) => { Sim.change(k, 'len', +x - w.len); Sim.paint(); } });
    if (a === 'tk') return Popup.show(b, { choices: [[DASH, 0], ['1', 1], ['2', 2]], on: tankers[k] ?? 1, pick: (x) => { tankers[k] = +x; Sim.paint(); } }); Sim.paint();
  }
  const press = (e) => { const b = e.target.closest('button'); if (b && !b.disabled) { e.preventDefault(); act(b); } };
  $('airplan').addEventListener('pointerdown', press); $('airplan').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); });
  return { draw };
})();
