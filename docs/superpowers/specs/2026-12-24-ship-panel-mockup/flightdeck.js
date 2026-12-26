'use strict';
// The FLIGHT DECK panel, for the aircraft handling officer, who begins a respot early enough and moves no jet without a word of his (CV NATOPS 7.1, 5.10): is the landing area clear for the recovery, which catapults are free, where does the next player appear, and does a cold jet stand in the players' way (DCS Supercarrier Operations Guide pp. 100-106).
// A cold jet is dragged to its place and towed there; a player's jet taxies by itself and is only given its catapult.
const FlightDeck = (() => {
  const $ = (id) => document.getElementById(id), P = DeckPlan, J = DeckJets, d = J.d, s = Sim.s, html = {}, put = (id, h) => { if (html[id] !== h) $(id).innerHTML = html[id] = h; }, { DASH, open, clock } = DeckWind, NAME = { launch: 'LAUNCH', recover: 'RECOVERY' }; let pick = null, held = null, drag = null, note = '', timer = 0;
  const say = (t) => { note = t; clearTimeout(timer); timer = setTimeout(() => { note = ''; Sim.paint(); }, 4000); }, start = (w) => w.s ?? s.info[w.key]?.s ?? w.at, coming = (kind) => Sim.list().filter(w => !w.done && !J.gone(w) && (!kind || w.kind === kind)).sort((a, b) => start(a) - start(b))[0];
  const keys = (a, l, v) => l.map(([t, x, off, tip]) => `<button data-a="${a}" data-v="${x}" title="${tip ?? ''}" class="${x === v ? 'on' : ''}" ${off ? 'disabled' : ''}>${t}</button>`).join(''), get = (k, v, cls = '', tip = '') => `<div class="rd" title="${tip}"><i>${k}</i><b class="${cls}">${v}</b></div>`;
  const inArea = () => d.jets.filter(j => P.fouls(j)), blocks = (k) => d.jets.filter(j => !J.hot(j) && P.onCat(j, k)), stands = (k) => d.jets.find(j => j.up === k && !j.way);
  function head(c, w) {
    const foul = inArea(), near = w && start(w) - s.now < 15, soon = near && w.kind === 'recover', tow = J.towing().length;
    put('dkhead', get(w ? `${NAME[w.kind]} ${w.id}` : 'NEXT', w ? hhmm(start(w)) : DASH) + get(w?.s !== undefined ? 'OPEN' : 'TIME TO GO', w ? (w.s !== undefined ? 'NOW' : clock(start(w) - s.now)) : DASH) + get('LANDING AREA', foul.length ? `${foul.length} IN IT` : 'CLEAR', foul.length ? soon ? 'warn' : '' : 'ok')
      + [1, 2, 3, 4].map(k => { const b = blocks(k), j = stands(k); return get(`CAT ${k}`, b.length ? 'BLOCKED' : j ? j.side : 'CLEAR', b.length ? (near && w.kind === 'launch' ? 'warn' : '') : j ? '' : 'ok', b.map(x => x.side).join(', ')); }).join('')
      + `<span></span>${get('TOWS', tow ? `${tow}, ${clock(J.left())}` : DASH, '', 'Jets still to be towed, and how long it takes')}<div class="rd"><i title="Sets the deck: only what stands in the way is moved">RESPOT FOR</i><div class="keys">${keys('set', [['LAUNCH', 'LAUNCH', false, 'Bow clear, cold jets aft, spots 5 to 8 free for players'], ['RECOVERY', 'RECOVERY', false, 'Landing area, stern and island clear for players who land, cold jets on the bow']], d.set)}</div></div>`);
  }
  /** Jets of a recovery still to come. */
  const due = (w) => FLIGHTS.f.jets.filter(j => j.event === w.id && !['DECK', 'ABOARD'].includes(j.state)).length;
  function one() {
    const room = DeckPlayers.free().length;
    const j = pick && d.jets.includes(pick) ? pick : (pick = null), n = j && P.spotOf(j);
    const left = !j ? '<h3>JET</h3><b class="dim">NONE SELECTED</b>' : `<h3>${j.side} ${j.type}</h3>` + (J.hot(j) ? get('PILOT', 'PLAYER') + get('EVENT', j.fl.event) + (j.fl.state === 'DECK' ? `<div class="rd"><i>CATAPULT</i><div class="keys sm">${keys('cat', [1, 2, 3, 4].map(k => [k, k, Boolean(j.up)]), DeckPlayers.catOf(j))}</div></div>` : '')
      : `<div class="rd"><i>TURN</i><div class="keys sm">${keys('turn', [['\u21ba', -15, Boolean(j.way), 'Left, 15 degrees'], ['\u21bb', 15, Boolean(j.way), 'Right, 15 degrees']])}</div></div><div class="keys">${keys('stop', j.way ? [['STOP TOW', 1]] : [])}${keys('below', [['TO HANGAR', 1, Boolean(j.way?.down)]])}${n ? keys('open', [['OPEN SPOT', n, Boolean(j.way), 'Takes the jet away at once: a player can appear here']]) : ''}</div>`);
    put('dkone', `<div class="who">${left}</div>${[['HORNET', 'FA18'], ['TOMCAT', 'F14']].map(([k, t]) => { const q = DeckPlayers.spotFor(t); return get(`NEXT ${k}`, q ? `SPOT ${q}` : 'NO SPOT', q ? 'ok' : t === 'FA18' ? 'warn' : '', 'DCS puts the next player on this spot'); }).join('')}${get('ROOM TO PARK', room, '', 'Free places for jets that land')}<div class="rd hang"><i>HANGAR</i><div class="low">${d.below.map((q, i) => `<button data-a="up" data-v="${i}" title="Bring it up">${DeckView.icon(q.type)}${q.side}</button>`).join('')}</div></div>`);
  }
  function alarms(c, w) {
    const out = [], rec = w?.kind === 'recover' ? w : null, foul = inArea().filter(j => j.fl?.state !== 'ABOARD'); if (rec && foul.length) { const to = start(rec) - s.now, late = to < J.left(); if (to < 15) out.push([`LANDING AREA FOUL, RECOVERY ${rec.id} ${hhmm(start(rec))}: ${foul.length > 3 ? `${foul.length} JETS` : foul.map(j => j.side).join(', ')}`, rec.s !== undefined || late]); }
    if (w?.kind === 'launch' && start(w) - s.now < 15) for (const k of [1, 2, 3, 4]) { const b = blocks(k); if (b.length) out.push([`CAT ${k} BLOCKED: ${b.map(j => j.side).join(', ')}`, w.s !== undefined]); } const near = w && start(w) - s.now < 15, way = J.inWay(), room = DeckPlayers.free().length; if (near && way.length) out.push([`IN THE TAXI ROUTE: ${way.length > 4 ? `${way.length} JETS` : way.map(j => j.side).join(', ')}`, 0]); if (rec && near && room < due(rec)) out.push([`ROOM TO PARK ${room}, ${due(rec)} TO COME`, 0]); if (!DeckPlayers.spotFor('FA18')) out.push(['NO SPOT FOR A PLAYER', 0]); if (note) out.push([note, 0]);
    put('dkalarm', `<h3>ALARM SUMMARY</h3><div>${out.slice(0, 4).map(([t, red]) => `<span class="${red ? 'red' : 'yel'}">${t}</span>`).join('')}</div>`);
  }
  function draw(c) { const w = coming(); head(c, w); one(); const near = w && start(w) - s.now < 15; DeckView.draw(pick, drag, near && w.kind === 'recover', [1, 2, 3, 4].map(k => near && w.kind === 'launch' && blocks(k).length > 0)); alarms(c, w); }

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
  const press = (e) => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) { e.preventDefault(); act(b.dataset); Sim.paint(); } };
  $('flightdeck').addEventListener('pointerdown', press); $('flightdeck').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); });
  return { draw };
})();
