'use strict';
// What the Air Boss sets: the beacon, the end of the window, both Cases, the ready time, Delta, the minimum wind (CV NATOPS 4.1.3, 5.2, 6.5). The beacon goes green only by hand, after the wind was looked at.
const PriflyKeys = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, F = FLIGHTS, f = F.f, R = ['', 'I', 'II', 'III']; let sure = false, html = '';
  const LIVE = { LAUNCH: 'LAUNCHING', RECOVER: 'READY' }, inArea = () => f.jets.find(j => j.state === 'ABOARD' && s.now - j.trapped < F.CLEAR), waiting = () => f.jets.filter(j => ['STACK', 'SPIN', 'STBD'].includes(j.state)).length;
  const group = (label, body, tip = '') => `<div class="grp" title="${tip}"><i>${label}</i><div>${body}</div></div>`, key = (a, v, t, { on, off, cls = '' } = {}) => `<button data-a="${a}" data-v="${v}" class="${cls} ${on ? 'on' : ''}" ${off ? 'disabled' : ''}>${t}</button>`;
  const cases = (what) => [1, 2, 3].map(k => key(what, k, R[k], { on: f.cas[what] === k, off: !F.caseOk(what, k) })).join('');
  function draw(c) {
    const live = LIVE[c.phase], green = live !== undefined && f.deck === live, land = live === 'READY', r = F.ramp(s), jet = inArea(), foul = land && (!green || jet); if (!live) sure = false;
    const h = group('BEACON', `${key('beacon', 'RED', '', { on: !green, off: !live, cls: 'lamp r' })}${key('beacon', 'GREEN', '', { on: green, off: !live, cls: 'lamp g' })}`, 'Green: launch or land. Red: nobody')
      + group('DECK STATUS', `<span class="stat ${land ? foul ? 'r' : 'g' : ''}" title="The light at the landing area: foul by itself while a jet is in it">${land ? foul ? 'FOUL' : 'CLEAR' : ''}</span>`)
      + group('WINDOW', key('close', '', f.closing ? 'CLOSING' : sure ? `${waiting()} WAITING` : 'CLOSE', { off: !live || f.closing, cls: `wide ${sure ? 'ask' : ''}` }), 'Ends it now and gives the ship back to the bridge')
      + group('LAUNCH CASE', cases('launch')) + group('RECOVERY CASE', cases('recover'))
      + group(['', 'CHARLIE', 'BREAK', 'RAMP'][f.cas.recover], key('ramp', '', r === null ? '\u2013' : hhmm(r), { off: r === null }), 'The deck is ready for the first jet')
      + group('DELTA', key('delta', '', f.delta ?? '\u2013', { off: f.cas.recover !== 1 || r === null, cls: f.delta ? 'ask' : '' }), 'Minutes') + group('MIN WIND', key('wmin', '', SHIP.WMIN), 'Knots over the deck, asked of the bridge');
    if (h !== html) $('pbar').innerHTML = html = h;
  }
  const time = (t) => { const v = Math.floor(+t / 100) * 60 + (+t % 100); return v + Math.round((s.now - v) / 1440) * 1440; };
  const own = (fn) => (v) => { f.auto.prifly = false; fn(v); Sim.paint(); };
  /** Closing lets the ship turn; with aircraft waiting it takes a second click (human). */
  function close() { if (waiting() && Sim.current().phase === 'RECOVER' && !sure) { sure = true; return; } sure = false; if (!F.committed().length) F.setDeck('CLOSED'); Sim.closeNow(); }
  $('pbar').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return; e.preventDefault(); const { a, v } = b.dataset; if (a !== 'close') sure = false;
    if (a === 'beacon') own(() => F.setDeck(v === 'RED' ? 'FOUL' : LIVE[Sim.current().phase] ?? 'CLOSED'))(); if (a === 'close') own(close)();
    if (a === 'launch' || a === 'recover') own(() => { if (f.cas[a] !== +v) F.setCase(a, +v); })();
    if (a === 'ramp') Popup.show(b, { label: 'Ready deck', input: true, choices: [2, 4, 6, 10].map(n => [`+${n}`, F.ramp(s) + n]), ok: (t) => /^([01]\d|2[0-3])[0-5]\d$/.test(t) && time(t) >= s.now, read: time, pick: own((x) => F.setRamp(+x)) });
    if (a === 'delta') Popup.show(b, { label: 'Delta, minutes', input: true, choices: [4, 6, 8, 10, 12].map(n => [n, n]), on: f.delta, ok: (t) => /^\d{1,2}$/.test(t) && +t >= 4 && +t % 2 === 0, pick: own((x) => F.setDelta(s, +x)) });
    if (a === 'wmin') Popup.show(b, { label: 'Minimum wind, knots', input: true, choices: [20, 22, 24, 26, 28].map(n => [n, n]), on: SHIP.WMIN, ok: (t) => /^\d\d$/.test(t) && +t >= 15 && +t <= 30, pick: (x) => { SHIP.WMIN = +x; Sim.setWind(s.wind); Sim.paint(); } });
  });
  return { draw };
})();
