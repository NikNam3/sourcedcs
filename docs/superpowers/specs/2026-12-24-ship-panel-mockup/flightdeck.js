'use strict';
// The FLIGHT DECK panel, in the look of the ISIS boards that hang beside the deck table on DVIDS 1548129, for the aircraft handling officer, who begins a respot early enough and moves no jet without a word of his (CV NATOPS 7.1, 5.10): is the landing area clear for the recovery, which catapults are free, where does the next player appear, and does a cold jet stand in the players' way (DCS Supercarrier Operations Guide pp. 100-106).
// A cold jet is dragged to its place and towed there; a player's jet taxies by itself and is told when, and to which catapult. The tables are in deck-board.js, the buttons in deck-keys.js.
const FlightDeck = (() => {
  const $ = (id) => document.getElementById(id), P = DeckPlan, J = DeckJets, L = DeckLaunch, d = J.d, s = Sim.s; let pick = null, held = null, drag = null, note = '', timer = 0;
  const say = (t) => { note = t; clearTimeout(timer); timer = setTimeout(() => { note = ''; Sim.paint(); }, 4000); };
  /** The picked jet; a pilot of the launch list may have none yet. */
  function picked() { if (!pick) return null; if (pick.none) { const j = L.on(pick.fl); return j ? pick = j : pick.fl.state === 'DECK' ? pick : pick = null; } return d.jets.includes(pick) || d.below.includes(pick) ? pick : pick = null; }
  /** The jet with this side number: on deck, in the launch list, in the hangar. */
  function find(side) { const j = d.jets.find(q => q.side === side); if (j) return j; const x = FLIGHTS.f.jets.find(q => q.side === side && q.state === 'DECK'); return x ? { none: true, fl: x, side, type: x.type } : d.below.find(q => q.side === side) ?? null; }
  function draw(c) { const w = DeckBoard.coming(), near = w && DeckBoard.start(w) - s.now < 15; DeckBoard.draw(w, picked(), note); DeckKeys.draw(picked()); DeckView.draw(pick, drag, near && w.kind === 'recover', [1, 2, 3, 4].map(k => near && w.kind === 'launch' && L.blocks(k).length > 0)); }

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
    if (a === 'set') J.respot(v); const j = picked(), x = j?.fl; if (!j) return;
    if (a === 'up') { const { side } = j; if (J.raise(d.below.indexOf(j))) pick = find(side); else say('NO ELEVATOR FREE'); }
    if (a === 'open') { J.strike(j); pick = null; } if (a === 'turn') j.h += +v; if (a === 'stop') j.way = null; if (a === 'below') J.below(j); if (a === 'mark') { if (x) L.broken(j); else j.mark = j.mark === v ? undefined : v; }
    if (a === 'cat') L.give(x, +v); if (a === 'swap') L.swap(x, +v); if (a === 'event') L.event(x, +v); if (a === 'taxi') L.tell(x);
  }
  const press = (e) => { const b = e.target.closest('[data-a]'), row = e.target.closest('[data-pick]'); if (!row && (!b || b.disabled)) return; e.preventDefault(); if (row) pick = find(+row.dataset.pick); else act(b.dataset); Sim.paint(); };
  $('flightdeck').addEventListener('pointerdown', press); $('flightdeck').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); });
  return { draw };
})();
