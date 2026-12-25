'use strict';
// The PRIFLY panel. On top what is read, at the bottom what the Air Boss decides for the deck, a click on an aircraft's line what is decided for it (CV NATOPS 4.1.3, 5.2, 6.5).
const Prifly = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, F = FLIGHTS, f = F.f, R = ['', 'I', 'II', 'III'], MOST = 6, ROWS = 8, PLAN = 5, dme = (j) => Math.hypot(j.x - Sim.here().x, j.y - Sim.here().y), html = {}; let sure = false;
  const put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; }, set = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
  function status(j) {
    if (j.state === 'ASK') return 'REQ ZONE'; if (j.emerg) return 'EMERGENCY'; if (j.state === 'STBD') return 'STBD DELTA'; if (j.state === 'SPIN') return 'SPIN';
    if (j.state === 'STACK') return f.cas.recover === 1 ? `ANG ${j.ang}` : 'MARSHAL'; if (j.state === 'APPROACH') return `${Math.max(0, j.r).toFixed(1)} NM`; if (j.state === 'BOLTER') return j.missed;
    const n = j.path.length - 2 - j.leg; return n === 0 ? 'GROOVE' : j.direct ? 'STRAIGHT IN' : n < 3 ? '180' : n === 3 ? 'DOWNWIND' : j.again ? j.missed : n === 4 ? 'BREAK' : 'INITIAL';
  }
  const RANK = { SPIN: 200, STACK: 300, STBD: 400, ASK: 500 }, LEFT = (j) => j.emerg ? -1 : j.state === 'PATTERN' ? j.path.length - j.leg - j.part / 100 : RANK[j.state] ? RANK[j.state] + (j.ang ?? 0) : 50 + dme(j);
  /** The deck now, and why: foul by itself while a jet is in the landing area (6.5.3). */
  const inArea = () => f.jets.find(j => j.state === 'ABOARD' && s.now - j.trapped < F.CLEAR), word = () => f.deck === 'READY' && inArea() ? 'FOUL' : f.deck === 'LAUNCHING' ? 'LAUNCH' : f.deck;
  const waiting = () => f.jets.filter(j => ['STACK', 'SPIN', 'STBD'].includes(j.state)).length;
  function plan(c) {
    const all = Sim.list().filter(w => !w.done).slice(0, PLAN);
    put('ppl', all.map(w => { const i = s.info[w.key], a = w.s ?? i?.s ?? w.at, on = w === c.win && w.s !== undefined, n = f.jets.filter(j => j.event === w.id && !j.gone && (w.kind === 'launch' ? j.state === 'DECK' : j.state !== 'ABOARD')).length, m = Math.max(0, Math.ceil((on ? i?.e ?? a : a) - s.now)); return `<tr class="${on ? 'on' : ''}"><th scope="row">${w.kind === 'launch' ? 'LAUNCH' : 'RECOVERY'} ${w.id}</th><td>${hhmm(a)}-${hhmm(i?.e ?? a + w.len)}</td><td title="Aircraft">${n}</td><td class="m-st" title="${on ? 'Minutes left' : 'Minutes to go'}">${on ? '' : '-'}${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}</td></tr>`; }).join(''));
  }
  const seg = (name, list, on) => `<div class="seg" role="group" aria-label="${name}">${list.map(([t, v, off, cls]) => `<button data-a="${name}" data-v="${v}" class="${v === on ? 'on' : ''} ${cls ?? ''}" ${off ? 'disabled' : ''}>${t}</button>`).join('')}</div>`, group = (label, body, tip = '') => `<div class="grp" title="${tip}"><i>${label}</i>${body}</div>`;
  function decide(c) {
    const live = { LAUNCH: 'LAUNCHING', RECOVER: 'READY' }[c.phase], r = F.ramp(s), n = waiting(); if (!live) sure = false;
    put('pbar', group('LAUNCH CASE', seg('launch', [1, 2, 3].map(k => [R[k], k, !F.caseOk('launch', k)]), f.cas.launch)) + group('RECOVERY CASE', seg('recover', [1, 2, 3].map(k => [R[k], k, !F.caseOk('recover', k)]), f.cas.recover))
      + group('DECK', seg('deck', [[sure ? `${n} WAITING` : 'CLOSED', 'CLOSED', false, sure ? 'ask' : ''], ['FOUL', 'FOUL'], ['LAUNCH', 'LAUNCHING', live !== 'LAUNCHING'], ['READY', 'READY', live !== 'READY']], f.deck))
      + group(['', 'CHARLIE', 'BREAK', 'RAMP'][f.cas.recover], `<button data-a="ramp" ${r === null ? 'disabled' : ''}>${r === null ? '\u2013' : hhmm(r)}</button>`, 'The deck is ready for the first jet') + group('DELTA', `<button data-a="delta" class="${f.delta ? 'wait' : ''}" ${f.cas.recover === 1 && r !== null ? '' : 'disabled'}>${f.delta ?? '\u2013'}</button>`, 'Minutes') + group('MIN WIND', `<button data-a="wmin">${SHIP.WMIN}</button>`, 'Over the deck, asked of the bridge'));
  }
  function draw(c) {
    const order = F.airborne().filter(j => j.state !== 'INBOUND').sort((a, b) => LEFT(a) - LEFT(b)), ev = s.events.find(e => !e.launch.done && e.launch.len), go = ev ? f.jets.filter(j => j.event === ev.id && (j.state === 'DECK' || j.launched)) : [], W = PL.wod(c.ship.h, c.ship.kt, s.wind), x9 = Math.round(Math.abs(W.cross));
    const on = ['LAUNCH', 'RECOVER'].includes(c.phase), must = c.leg?.on ? c.leg.mustTurn : null, now = word(), inside = order.filter(j => j.state === 'PATTERN').length, w = c.win, i = w && s.info[w.key];
    set('pdv', now); $('pd').dataset.s = now; set('pds', f.closing ? 'CLOSING' : now === 'FOUL' && f.deck === 'READY' ? `${inArea().side} IN AREA` : on && i ? `${Math.max(0, Math.ceil(i.e - s.now))} MIN LEFT` : '');
    set('pwv', `${W.along < 0 ? '-' : ''}${Math.round(Math.abs(W.along))}`); set('pws', `XW ${x9}${x9 ? W.cross > 0 ? 'R' : 'L' : ''}`); $('pw').classList.toggle('attn', on && (W.along < SHIP.WMIN - 0.5 || Math.abs(W.cross) > 7));
    set('pbv', c.leg ? n3(c.leg.crs) : '\u2013'); set('pbs', must !== null ? `TURN ${hhmm(must)}` : c.ship.seg && c.ship.seg.kind !== 'S' ? 'TURNING' : c.leg?.openAt > s.now ? `STEADY ${hhmm(c.leg.openAt)}` : ''); $('pb').classList.toggle('attn', must !== null && must - s.now < 10 && order.length > 0);
    const low = Math.min(...order.map(j => j.said ?? 99)); set('plv', String(order.length)); set('pls', low < 99 ? `LOW ${low.toFixed(1)}` : ''); $('pl').classList.toggle('attn', low < 3); set('ptv', f.cas.recover < 3 ? `${inside}/${MOST}` : '\u2013'); $('pt').classList.toggle('attn', inside > MOST);
    plan(c); decide(c);
    put('prr', order.slice(0, ROWS).map((j, k) => `<tr data-j="${j.id}" class="${['STACK', 'STBD'].includes(j.state) && !j.emerg ? 'dimd' : ''} ${TOWER.words(j).length ? 'can' : ''}"><td class="sq">${k + 1}</td><th scope="row">${j.side}</th><td class="ty">${j.type}</td><td class="${j.said < 3 ? 'attn' : ''}">${j.said?.toFixed(1) ?? ''}</td><td class="m-st ${j.state === 'ASK' || j.emerg ? 'attn' : ''}">${status(j)}</td></tr>`).join(''));
    put('plr', go.map((j, k) => `<tr data-j="${j.id}" class="${j.launched ? 'dimd' : 'can'}"><td class="sq">${k + 1}</td><th scope="row">${j.side}</th><td class="ty">${j.type}</td><td></td><td class="m-st ${j.hold ? 'attn' : ''}">${j.launched ? hhmm(j.launched) : j.hold ? 'HOLD' : `CAT ${k % 4 + 1}`}</td></tr>`).join(''));
    ZonePicture.draw($('ppic'), f.jets.filter(j => !['DECK', 'ABOARD'].includes(j.state)), order, ESCORTS.list(), f.cas.recover, W);
  }
  const time = (t) => { const v = Math.floor(+t / 100) * 60 + (+t % 100); return v + Math.round((s.now - v) / 1440) * 1440; };
  const own = (fn) => (v) => { f.auto.prifly = false; fn(v); Sim.paint(); };
  /** Closing the deck lets the ship turn; with aircraft waiting it takes a second click (human). */
  function deck(v) { if (v === 'CLOSED') { if (waiting() && Sim.current().phase === 'RECOVER' && !sure) { sure = true; return; } sure = false; F.setDeck(F.committed().length ? f.deck : v); Sim.closeNow(); } else { sure = false; F.setDeck(v); } }
  $('prifly').addEventListener('pointerdown', (e) => {
    const row = e.target.closest('tr[data-j]'), b = e.target.closest('button'); if (sure && b?.dataset.v !== 'CLOSED') sure = false;
    if (row) { const j = f.jets.find(x => x.id === +row.dataset.j), list = j ? TOWER.words(j) : []; if (list.length) { e.preventDefault(); Popup.show(row, { label: String(j.side), choices: list, pick: (w) => { TOWER.tell(j, w, Sim.here()); Sim.paint(); } }); } return; }
    if (!b || b.disabled) return; e.preventDefault(); const { a, v } = b.dataset;
    if (a === 'launch' || a === 'recover') own(() => { if (f.cas[a] !== +v) F.setCase(a, +v); })(); if (a === 'deck') own(deck)(v);
    if (a === 'ramp') Popup.show(b, { label: 'Ready deck', input: true, choices: [2, 4, 6, 10].map(n => [`+${n}`, F.ramp(s) + n]), ok: (t) => /^([01]\d|2[0-3])[0-5]\d$/.test(t) && time(t) >= s.now, read: time, pick: own((x) => F.setRamp(+x)) });
    if (a === 'delta') Popup.show(b, { label: 'Delta, minutes', input: true, choices: [4, 6, 8, 10, 12].map(n => [n, n]), on: f.delta, ok: (t) => /^\d{1,2}$/.test(t) && +t >= 4 && +t % 2 === 0, pick: own((x) => F.setDelta(s, +x)) });
    if (a === 'wmin') Popup.show(b, { label: 'Minimum wind, knots', input: true, choices: [20, 22, 24, 26, 28].map(n => [n, n]), on: SHIP.WMIN, ok: (t) => /^\d\d$/.test(t) && +t >= 15 && +t <= 30, pick: (x) => { SHIP.WMIN = +x; Sim.setWind(s.wind); Sim.paint(); } });
  });
  return { draw };
})();
