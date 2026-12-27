'use strict';
// Players' jets on the deck, by the rules of the DCS Supercarrier Operations Guide (pp. 53-56, 100-106): a player appears on the lowest spot with nothing on it; an F-14 also needs the spot beside it; after landing DCS leads the jet to a free place from the stern forward, else to elevator 4, else below.
const DeckPlayers = (() => {
  const P = DeckPlan, J = DeckJets, F = FLIGHTS, f = F.f, d = J.d, STAY = 4, EARLY = 28, ORDER = Object.keys(P.SPOTS).map(Number); let last = -9; // minutes a pilot sits in the jet after landing, and before a launch that its pilots appear: ours
  const wide = (j) => j?.type === 'F14', taken = (n) => d.jets.some(j => [j, J.goal(j)].some(p => P.near(p, P.place(P.SPOTS[n])) < 9)), beside = (n) => P.BESIDE[n] ?? [];
  /** Can this type use the spot now? */
  const usable = (n, type) => !taken(n) && beside(n).every(m => (type === 'F14' ? !taken(m) : !wide(J.at(m)))) && !(type === 'F14' && !P.WIDE.includes(n));
  const spotFor = (type) => ORDER.find(n => usable(n, type)) ?? 0;
  /** No spot left: the display jet on the lowest one that then fits makes room. */
  function makeRoom(type) { for (const n of ORDER) { const j = J.at(n); if (!j || J.hot(j) || j.way || (type === 'F14' && (!P.WIDE.includes(n) || beside(n).some(taken))) || (type !== 'F14' && beside(n).some(m => wide(J.at(m))))) continue; J.strike(j); return n; } return 0; }
  function appear(x, s) {
    if (x.needs) { if (!DeckLaunch.another(x)) return; x.needs = false; }
    const n = spotFor(x.type) || (f.auto.handler ? makeRoom(x.type) : 0); if (!n) return; const i = [(q) => q.side === x.side, (q) => q.type === x.type && !q.mark].map(t => d.below.findIndex(t)).find(k => k >= 0) ?? -1; if (i >= 0) d.below.splice(i, 1); // the player's jet is one of the air wing's
    d.jets.push(J.put(x.side, x.type, P.SPOTS[n], { fl: x, since: s.now })); last = s.now;
  }
  const open = (l, type) => l.find(q => (q.n ? usable(q.n, type) : !d.jets.some(j => [j, J.goal(j)].some(p => P.near(p, q) < 9))));
  const free = () => P.LAND.filter(q => open([q], 'FA18'));
  function park(j, x, s) { const p = open(P.LAND, j.type) ?? open([7, 8].map(n => ({ ...P.place(P.SPOTS[n]), n })), j.type); if (p) J.move(j, p, { landed: true }); else J.strike(j); x.parked = s.now; }
  const busy = (j, k) => d.jets.some(q => q !== j && P.near(J.goal(q), P.CATS[k - 1]) < 12);
  /** To the catapult he was told; the pilot of 306 takes another one, as DCS lets him. */
  function toCat(j) { const other = j.side === 306 && [1, 2, 3, 4].find(q => q !== j.fl.cat && !busy(j, q)), k = other || j.fl.cat, c = P.CATS[k - 1]; if (busy(j, k)) return; j.up = k; J.move(j, { f: c.f - 4, r: c.r, h: c.h }); }
  function tick(s) {
    if (f.auto.handler) DeckLaunch.auto(s);
    if (f.auto.handler && !spotFor('FA18')) makeRoom('FA18'); // before a player needs it: DCS picks the spot by itself
    if (s.now < last) last = -9; for (const j of [...d.jets]) if (J.hot(j) && !['DECK', 'ABOARD'].includes(j.fl.state)) d.jets.splice(d.jets.indexOf(j), 1);
    for (const x of f.jets) {
      const j = d.jets.find(q => q.fl === x), w = s.events.find(e => e.id === x.event)?.launch;
      if (x.state === 'DECK' && w?.len) { const to = (w.s ?? w.at) - s.now; if (!j && to < EARLY && s.now - last > 1.5) appear(x, s); if (j && !j.way && !j.up && x.told && s.now - j.since > 3) toCat(j); x.oncat = Boolean(j?.up && !j.way); }
      if (x.state === 'ABOARD' && !x.parked) { if (!j) d.jets.push(J.put(x.side, x.type, [-30, P.axis(-30), -9], { fl: x })); else if (s.now - x.trapped > 0.3 && !j.way) park(j, x, s); }
      if (x.parked && j && !j.way && s.now - x.parked > STAY) j.fl = null; // the player has left: a cold jet stands in its place
    }
  }
  return { EARLY, tick, spotFor, free };
})();
