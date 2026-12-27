'use strict';
// The AIR PLAN panel, for air operations: when the deck launches and recovers, and the recovery tankers (CV NATOPS 3.1.1: event, launch time, recovery time, sunset). The hours are a strip (airplan-chart.js); one window is picked, the next one when none is, and set in the line under it.
const Airplan = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; }, { DASH, short, across, head, side, open, clock } = DeckWind, NAME = { launch: 'LAUNCH', recover: 'RECOVERY' }, tankers = {}; let sure = null, timer = 0, picked = null, gone = null;
  const todo = () => Sim.list().filter(w => !w.done), windAt = (w) => { const l = s.info[w.key]?.leg; return l ? PL.wod(l.crs, l.kt, s.wind) : null; }, shown = () => (gone ? null : todo().find(w => w.key === picked) ?? todo()[0]), pickUp = (k) => { picked = k; gone = null; };
  const ask = (k) => { sure = k; clearTimeout(timer); timer = setTimeout(() => { sure = null; Sim.paint(); }, 4000); }, waiting = (w) => (w.kind === 'recover' && FLIGHTS.nextRecovery(s)?.key === w.key ? FLIGHTS.stack().length : 0);
  /** What keeps a window from being as asked. */
  function trouble(w) {
    const i = s.info[w.key], v = windAt(w); if (s.hand) return w.at - s.now < 30 ? 'MANUAL STEERING' : ''; if (w.s === undefined && !i) return ''; if (i?.none) return 'NO TRACK'; if (i?.late >= 0.5) return `LATE ${Math.ceil(i.late)}`; if (i?.cut >= 0.5) return `SHORT ${Math.ceil(i.cut)}`; return v && (short(v) || across(v)) ? 'WIND OUT OF LIMITS' : '';
  }
  const get = (k, v, cls = '', tip = '') => `<div class="rd" title="${tip}"><i>${k}</i><b class="${cls}">${v}</b></div>`, keys = (a, list, v) => list.map(([t, x, off]) => `<button data-a="${a}" data-v="${x}" class="${x === v ? 'on' : ''}" ${off ? 'disabled' : ''}>${t}</button>`).join('');
  function deck(c) {
    const now = PL.wod(c.ship.h, c.ship.kt, s.wind), up = open(c.phase);
    put('ahead', `<h3>FLIGHT DECK</h3><b class="${up ? 'open' : ''}">${up ? NAME[c.phase === 'LAUNCH' ? 'launch' : 'recover'] : 'CLOSED'}</b><i title="Wind over the angled deck: along, across">WIND</i><b class="${up && (short(now) || across(now)) ? 'warn' : ''}">${head(now)} ${side(now)}</b><span></span><i title="As soon as the ship can">ASAP</i><div class="keys">${keys('now', [['LAUNCH', 'launch'], ['RECOVER', 'recover']].map(([t, k]) => [t, k, s.hand || todo().some(x => x.kind === k && x.s !== undefined)]), todo().find(x => x.asap && x.s === undefined)?.kind)}</div><div class="keys"><button data-a="add" title="A launch and its recovery">ADD EVENT</button></div>`);
  }
  function line(w) {
    if (gone) return put('awin', `<h3>${gone.name}</h3><b>${gone.len ? 'REMOVED' : 'CLOSED'}</b><span></span>${gone.len ? '<div class="keys"><button data-a="restore">RESTORE</button></div>' : ''}`); if (!w) return put('awin', '');
    const on = w.s !== undefined, i = s.info[w.key], a = w.s ?? w.at, v = windAt(w), fixed = on || (i?.leg && Sim.locked(w)), key = (k, act, x, off) => `<div class="rd"><i>${k}</i><button data-a="${act}" ${off ? 'disabled' : ''}>${x}</button></div>`;
    put('awin', `<h3>${NAME[w.kind]} ${w.id}</h3>${key('START', 'at', hhmm(a), on)}${key('MIN', 'len', Math.round(w.len))}${get('END', hhmm(a + w.len))}${w.kind === 'recover' ? `<div class="rd"><i title="Recovery tankers">TANKERS</i><div class="keys">${keys('tk', [['0', 0], ['1', 1], ['2', 2]], tankers[w.id] ?? 1)}</div></div>` : ''}${get(fixed ? 'BRC' : 'EBRC', i?.leg ? n3(i.leg.crs) : DASH, '', fixed ? 'Fixed' : 'Expected, may still change')}${get('WIND', v ? `${head(v)} ${side(v)}` : DASH, v && (short(v) || across(v)) ? 'warn' : '', 'Over the angled deck: along, across')}${get(on ? 'TIME LEFT' : 'TIME TO GO', clock(on ? (i?.e ?? a + w.len) - s.now : (i?.s ?? a) - s.now))}<span></span><div class="keys"><button data-a="x" class="${sure === w.key ? 'ask' : ''}">${sure === w.key ? `${waiting(w)} WAITING` : on ? 'CLOSE' : 'REMOVE'}</button></div>`);
  }
  function alarms(c) {
    const now = PL.wod(c.ship.h, c.ship.kt, s.wind), out = open(c.phase) && (short(now) || across(now)) ? [['', 'WIND OUT OF LIMITS', 1]] : []; for (const w of todo()) { const t = trouble(w); if (t) out.push([w.key, `${NAME[w.kind]} ${w.id} ${t}`, 0]); }
    put('aalarm', `<h3>ALARM SUMMARY</h3><div>${out.slice(0, 5).map(([k, t, red]) => `<button data-a="pick" data-v="${k}" class="${red ? 'red' : 'yel'}">${t}</button>`).join('')}</div>`);
  }
  function draw(c) { const w = shown(); deck(c); AirplanChart.draw(w?.key ?? null, trouble); line(w); alarms(c); }

  const time = (t) => { const v = Math.floor(+t / 100) * 60 + (+t % 100); return v + Math.round((s.now - v) / 1440) * 1440; }, done = (fn) => (v) => { fn(v); Sim.paint(); };
  /** With jets holding for it, taking a recovery out needs a second press that says how many. */
  function remove(w) {
    if (waiting(w) && sure !== w.key) return ask(w.key); sure = null; clearTimeout(timer); picked = null; const on = w.s !== undefined, len = w.len; if (on) Sim.closeNow(); else Sim.remove(w.key); if (on && !w.done) return; // a jet on the approach keeps the deck open
    const g = gone = { key: w.key, len: on ? 0 : len, name: `${NAME[w.kind]} ${w.id}` }; setTimeout(() => { if (gone === g) { gone = null; Sim.paint(); } }, 10000); // the line stays on what went, so that a second press never takes the next window
  }
  function act(b) {
    const { a, v } = b.dataset, w = shown(), k = w?.key;
    if (a === 'at') return Popup.show(b, { label: 'Start', input: true, choices: [-10, -5, 5, 10, 20].map(n => [`${n > 0 ? '+' : ''}${n}`, w.at + n, w.at + n < s.now]), ok: (t) => /^([01]\d|2[0-3])[0-5]\d$/.test(t) && time(t) >= s.now, read: time, pick: done((x) => { picked = k; if (+x !== w.at) Sim.change(k, 'at', +x - w.at); }) });
    if (a === 'len') return Popup.show(b, { label: 'Minutes', input: true, choices: [10, 15, 20, 25, 30, 40].map(n => [n, n, w.s !== undefined && n < s.now - w.s]), on: w.len, ok: (t) => /^\d{1,2}$/.test(t) && +t >= 1 && +t <= 90, pick: done((x) => Sim.change(k, 'len', +x - w.len)) });
    if (a === 'pick' && v) pickUp(v); if (a === 'restore') { Sim.restore(gone.key, gone.len); pickUp(gone.key); } if (a === 'x') remove(w); if (a === 'tk') { picked = k; tankers[w.id] = +v; } if (a === 'now') pickUp(Sim.callNow(v).key); if (a === 'add') { gone = null; Sim.add(); } Sim.paint();
  }
  const press = (e) => { const b = e.target.closest('button'); if (b && !b.disabled) { e.preventDefault(); act(b); } };
  AirplanChart.listen((key, dragged) => { pickUp(key === picked && !dragged ? null : key); }); $('airplan').addEventListener('pointerdown', press); $('airplan').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); });
  return { draw };
})();
