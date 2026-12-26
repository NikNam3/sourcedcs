'use strict';
// The FLIGHT DECK panel, in the look of the ISIS boards that hang beside the deck table on DVIDS 1548129, for the aircraft handling officer, who begins a respot early enough and moves no jet without a word of his (CV NATOPS 7.1, 5.10): is the landing area clear for the recovery, which catapults are free, where does the next player appear, and does a cold jet stand in the players' way (DCS Supercarrier Operations Guide pp. 100-106).
// A cold jet is dragged to its place and towed there; a player's jet taxies by itself and is only given its catapult.
const FlightDeck = (() => {
  const $ = (id) => document.getElementById(id), P = DeckPlan, J = DeckJets, d = J.d, s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) ($(id).tBodies?.[0] ?? $(id)).innerHTML = html[id] = h; }, { DASH, open, clock } = DeckWind, NAME = { launch: 'LAUNCH', recover: 'RECOVERY' }; let pick = null, held = null, drag = null, note = '', timer = 0;
  const say = (t) => { note = t; clearTimeout(timer); timer = setTimeout(() => { note = ''; Sim.paint(); }, 4000); }, start = (w) => w.s ?? s.info[w.key]?.s ?? w.at, coming = (kind) => Sim.list().filter(w => !w.done && !J.gone(w) && (!kind || w.kind === kind)).sort((a, b) => start(a) - start(b))[0];
  const LINES = 5, rows = (l, cols, n = LINES) => [...l, ...Array(Math.max(0, n - l.length)).fill(`<tr>${'<td></td>'.repeat(cols)}</tr>`)].join('');
  /** A cell that shows, and one that is pressed. */
  const show = (v, cls = '', tip = '', span = 1) => `<td colspan="${span}" title="${tip}"><span class="${cls}">${v}</span></td>`, key = (a, v, t, tip = '', on = false, span = 1) => `<td colspan="${span}" class="can ${on ? 'live' : ''}" data-a="${a}" data-v="${v}" role="button" tabindex="0" title="${tip}">${t}</td>`;
  const inArea = () => d.jets.filter(j => P.fouls(j)), blocks = (k) => d.jets.filter(j => !J.hot(j) && P.onCat(j, k)), stands = (k) => d.jets.find(j => j.up === k && !j.way);
  /** Jets of a recovery still to come. */
  const due = (w) => FLIGHTS.f.jets.filter(j => j.event === w.id && !['DECK', 'ABOARD'].includes(j.state)).length, fact = (k, v, tip = '') => `<span title="${tip}"><i>${k}</i><b>${v}</b></span>`;
  function head(w) { put('dkhead', (w ? fact(`${NAME[w.kind]} ${w.id}`, hhmm(start(w))) + fact('TO GO', w.s !== undefined ? 'OPEN' : clock(start(w) - s.now)) : fact('NEXT', DASH)) + fact('TOWS', J.towing().length || DASH, 'Jets still to be towed') + fact('DONE IN', J.towing().length ? clock(J.left()) : DASH, 'How long the tows still take') + fact('TIME', hhmm(Math.floor(s.now)))); }
  function board(w) {
    const near = w && start(w) - s.now < 15, foul = inArea(), next = (t) => DeckPlayers.spotFor(t) || 'NONE', hornet = next('FA18');
    put('dkcat', rows([1, 2, 3, 4].map(k => { const b = blocks(k), j = stands(k); return `<tr><th scope="row">${k}</th>${b.length ? show('BLOCKED', near && w.kind === 'launch' ? 'ask' : '', b.map(x => x.side).join(', ')) : j ? show(j.side) : show('CLEAR', 'ok')}</tr>`; }), 2));
    put('dkdeck', rows([['LANDING AREA', foul.length || 'CLEAR', foul.length ? near && w.kind === 'recover' ? 'ask' : '' : 'ok', foul.map(x => x.side).join(', ')], ['NEXT FA18', hornet, hornet === 'NONE' ? 'ask' : 'ok', 'DCS puts the next Hornet on this spot'], ['NEXT F14', next('F14'), '', 'DCS puts the next Tomcat on this spot'], ['ROOM TO PARK', DeckPlayers.free().length, '', 'Free places for jets that land']].map(([k, v, cls, tip]) => `<tr><th scope="row">${k}</th>${show(v, cls, tip)}</tr>`), 2));
    put('dkset', rows([['LAUNCH', 'Bow clear, cold jets aft, spots 5 to 8 free for players'], ['RECOVERY', 'Landing area, stern and island clear for players who land, cold jets on the bow']].map(([k, tip]) => `<tr>${key('set', k, k, tip, k === d.set)}</tr>`), 1));
    put('dkjet', rows(one(), 4));
    const two = [0, 1, 2, 3, 4].map(i => [d.below[i], d.below[i + LINES]].map((q, n) => (q ? key('up', i + n * LINES, q.side, 'Bring it up') + show(q.type) : '<td></td><td></td>')).join('')); put('dkhang', two.map(r => `<tr>${r}</tr>`).join(''));
  }
  /** The lines of the picked jet: what it is, then what can be done with it. */
  function one() {
    const j = pick && d.jets.includes(pick) ? pick : (pick = null), n = j && P.spotOf(j); if (!j) return []; const l = [`<th scope="row" colspan="2">${j.side}</th>${show(j.type, '', '', 2)}`];
    if (J.hot(j)) { l.push(show(`PLAYER, EVENT ${j.fl.event}`, '', '', 4)); if (j.fl.state === 'DECK') l.push(show('CATAPULT', '', '', 4), [1, 2, 3, 4].map(k => (j.up ? `<td class="${k === DeckPlayers.catOf(j) ? 'live' : ''}">${k}</td>` : key('cat', k, k, '', k === DeckPlayers.catOf(j)))).join('')); }
    else { if (!j.way) l.push(key('turn', -15, 'LEFT', 'Turn it 15 degrees', false, 2) + key('turn', 15, 'RIGHT', 'Turn it 15 degrees', false, 2)); else l.push(key('stop', 1, 'STOP TOW', '', false, 4)); if (!j.way?.down) l.push(key('below', 1, 'TO HANGAR', '', false, 4)); if (n && !j.way) l.push(key('open', n, 'OPEN SPOT', 'Takes the jet away at once: a player can appear here', false, 4)); }
    return l.map(r => `<tr>${r}</tr>`);
  }
  function alarms(w) {
    const out = [], rec = w?.kind === 'recover' ? w : null, foul = inArea().filter(j => j.fl?.state !== 'ABOARD'); if (rec && foul.length) { const to = start(rec) - s.now, late = to < J.left(); if (to < 15) out.push([`LANDING AREA FOUL, RECOVERY ${rec.id} ${hhmm(start(rec))}: ${foul.length > 3 ? `${foul.length} JETS` : foul.map(j => j.side).join(', ')}`, rec.s !== undefined || late]); }
    if (w?.kind === 'launch' && start(w) - s.now < 15) for (const k of [1, 2, 3, 4]) { const b = blocks(k); if (b.length) out.push([`CAT ${k} BLOCKED: ${b.map(j => j.side).join(', ')}`, w.s !== undefined]); } const near = w && start(w) - s.now < 15, way = J.inWay(), room = DeckPlayers.free().length; if (near && way.length) out.push([`IN THE TAXI ROUTE: ${way.length > 4 ? `${way.length} JETS` : way.map(j => j.side).join(', ')}`, 0]); if (rec && near && room < due(rec)) out.push([`ROOM TO PARK ${room}, ${due(rec)} TO COME`, 0]); if (!DeckPlayers.spotFor('FA18')) out.push(['NO SPOT FOR A PLAYER', 0]); if (note) out.push([note, 0]);
    put('dkalarm', rows(out.slice(0, 3).map(([t, red]) => `<tr>${show(t, red ? 'attn' : 'ask')}</tr>`), 1, 3));
  }
  function draw(c) { const w = coming(); head(w); board(w); const near = w && start(w) - s.now < 15; DeckView.draw(pick, drag, near && w.kind === 'recover', [1, 2, 3, 4].map(k => near && w.kind === 'launch' && blocks(k).length > 0)); alarms(w); }

  /** Close to a marked place a jet takes that place and its heading. */
  function snap(p, h) { const q = [...P.PARK].sort((a, b) => P.near(a, p) - P.near(b, p))[0]; return P.near(q, p) < 7 ? q : { ...p, h }; }
  const el = DeckView.el, drop = () => { held = drag = null; Sim.paint(); };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault(); const side = e.target.closest('[data-side]')?.dataset.side; pick = side ? d.jets.find(j => j.side === +side) ?? null : null;
    if (pick && !J.hot(pick)) { held = { x: e.clientX, y: e.clientY, h: pick.h }; el.setPointerCapture(e.pointerId); } Sim.paint();
  });
  el.addEventListener('pointermove', (e) => { if (!held || !pick || (!drag && Math.hypot(e.clientX - held.x, e.clientY - held.y) < 5)) return; const p = snap(DeckView.place(e), held.h); drag = { j: pick, p, bad: J.refused(pick, p), way: !P.fits(d.set, p) }; Sim.paint(); });
  el.addEventListener('pointerup', () => { if (drag) { if (drag.bad) say(`${drag.j.side}: ${drag.bad}`); else if (d.jets.includes(drag.j)) J.move(drag.j, drag.p); } drop(); });
  el.addEventListener('pointercancel', drop); document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && held) drop(); });
  el.addEventListener('wheel', (e) => { if (!held) return; e.preventDefault(); held.h += Math.sign(e.deltaY) * 15; if (drag) drag.p = { ...drag.p, h: held.h }; Sim.paint(); }, { passive: false });
  function act({ a, v }) {
    if (a === 'set') J.respot(v); if (a === 'up' && !J.raise(+v)) say('NO ELEVATOR FREE'); if (a === 'open') { if (pick) J.strike(pick); pick = null; } if (!pick) return;
    if (a === 'turn') pick.h += +v; if (a === 'stop') pick.way = null; if (a === 'below') J.below(pick); if (a === 'cat') pick.fl.cat = +v;
  }
  const press = (e) => { const b = e.target.closest('[data-a]'); if (b) { e.preventDefault(); act(b.dataset); Sim.paint(); } };
  $('flightdeck').addEventListener('pointerdown', press); $('flightdeck').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); });
  return { draw };
})();
