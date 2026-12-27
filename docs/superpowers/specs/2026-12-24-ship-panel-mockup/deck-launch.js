'use strict';
// The launch as the aircraft handling officer plans it (CV NATOPS 5.1): which jets are in the event, in which order they go, the catapult of each, who has been told to taxi, what is broken. One record, on the jet itself (FLIGHTS): STATUS BOARD and DEPARTURE read the same.
// In DCS the pilot may take any catapult (Supercarrier guide, Launch Operations): the catapult is a word to him, and the panel follows where he really goes.
const DeckLaunch = (() => {
  const P = DeckPlan, J = DeckJets, F = FLIGHTS, f = F.f, seq = (x) => x.seq ??= x.id;
  /** Still to launch, first one first. */
  const list = (id) => f.jets.filter(x => x.event === id && x.state === 'DECK').sort((a, b) => seq(a) - seq(b)), all = (id) => [...f.jets.filter(x => x.event === id && x.launched).sort((a, b) => a.launched - b.launched), ...list(id)];
  const on = (x) => J.d.jets.find(j => j.fl === x), blocks = (k) => J.d.jets.filter(j => !J.hot(j) && P.onCat(j, k));
  /** Catapults for an event: what is given stays; the others get the free one with the fewest jets, the nearest of those. */
  function plan(id) {
    const out = new Map(), l = list(id), ok = [1, 2, 3, 4].filter(k => !blocks(k).length), n = { 1: 0, 2: 0, 3: 0, 4: 0 }; for (const x of l) { const k = on(x)?.up ?? x.cat; if (k) { out.set(x, k); n[k]++; } }
    for (const x of l) if (!out.has(x)) { const j = on(x), k = [...(ok.length ? ok : [1, 2, 3, 4])].sort((a, b) => n[a] - n[b] || (j ? P.near(j, P.CATS[a - 1]) - P.near(j, P.CATS[b - 1]) : 0) || a - b)[0]; out.set(x, k); n[k]++; }
    return out;
  }
  const catOf = (x) => plan(x.event).get(x) ?? 0, free = (x) => !on(x)?.up;
  const give = (x, k) => { x.cat = k; };
  /** Leave to taxi, and to which catapult. */
  function tell(x) { x.cat = catOf(x); x.told = true; }
  function swap(x, by) { const l = list(x.event), i = l.indexOf(x), y = l[i + by]; if (y) { const a = seq(x); x.seq = seq(y); y.seq = a; } }
  /** Into another event, as its last jet. */
  function event(x, id) { if (x.event === id) return; x.seq = Math.max(0, ...f.jets.map(seq)) + 1; Object.assign(x, { event: id, cat: null, told: false }); }
  const START = 5; // minutes from sitting in the jet to "up and ready" on the tower frequency (CNATRA P-816): ours
  const ready = (x) => { const j = on(x); return Boolean(j && Sim.s.now - j.since > START); };
  /** A player's jet is broken: it stays as a cold jet, its pilot takes another. */
  function broken(j) { const x = j.fl; Object.assign(x, { cat: null, told: false, needs: true }); Object.assign(j, { fl: null, up: null, mark: 'DOWN' }); }
  /** The jet for a pilot whose own broke: a spare, on deck or below; else any good one below. */
  function another(x) {
    const s = J.d.jets.find(j => !J.hot(j) && !j.way && j.mark === 'SPARE' && j.type === x.type); if (s) J.strike(s);
    const b = J.d.below, i = [(q) => q.mark === 'SPARE', (q) => !q.mark].map(t => b.findIndex(q => q.type === x.type && t(q))).find(n => n >= 0) ?? -1; if (i < 0) return false; x.side = b[i].side; return true;
  }
  /** Not where he was told to go. */
  const stray = (x) => { const u = on(x)?.up; return Boolean(u && x.told && x.cat && u !== x.cat); };
  /** Told to a catapult that another jet has taken. */
  const taken = (x, l = list(x.event)) => x.told && free(x) && l.some(y => y !== x && on(y)?.up === x.cat && stray(y));
  const stat = (x) => (x.launched ? hhmm(x.launched) : x.hold ? 'HOLD' : x.needs ? 'NO JET' : !on(x) ? '\u2013' : x.oncat ? 'ON CAT' : x.told ? 'TAXI' : ready(x) ? 'READY' : 'PARKED');
  /** Played by the simulation. */
  function auto(s) {
    for (const e of s.events) { const w = e.launch, l = list(e.id); if (!l.length) continue; const to = (w.s ?? w.at) - s.now;
      if (w.done) { const n = s.events.find(q => q.id > e.id && !q.launch.done && q.launch.len); if (n) for (const x of l) if (!on(x)?.up) event(x, n.id); }
      else if (to < 9) for (const x of l) { if (taken(x, l)) x.told = x.cat = null; if (!x.told && ready(x) && !x.hold && free(x)) tell(x); } }
  }
  return { list, all, on, blocks, plan, catOf, give, tell, swap, event, broken, another, stray, taken, stat, auto };
})();
