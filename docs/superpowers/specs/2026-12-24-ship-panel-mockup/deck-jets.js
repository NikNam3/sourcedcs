'use strict';
// What stands on the deck in the simulation: cold jets (in DCS display objects, moved by the handler), and players' jets, which appear on the open spot, taxi to their catapult and, back from their flight, park on the bow.
// DCS puts a player on the lowest spot with nothing on it. So exactly one spot is kept open; on every other one stands a jet or, with none, gear.
const DeckJets = (() => {
  const P = DeckPlan, F = FLIGHTS, f = F.f, TOW = 120, TAXI = 200, TRACTORS = 4, LANE = 0, STAY = 4, d = { jets: [], below: [], open: 7, set: 'LAUNCH', tight: 0 }; let seen = '', last = 0; // metres a minute, tows at once, minutes a pilot sits in the jet after landing: ours
  f.auto.handler = true;
  const COLD = [[103, 'F14', 5], [110, 'F14', 8], [204, 'F14', 14], [210, 'F14', 16], [302, 'FA18', 6], [308, 'FA18', 10], [314, 'FA18', 12], [403, 'FA18', 15]], AFT = [[407, 'FA18'], [410, 'FA18'], [213, 'F14'], [316, 'FA18'], [321, 'FA18'], [414, 'FA18']], STILL = [[600, 'E2', -35, 14, -90], [602, 'E2', -78, 21, -90], [721, 'S3', 66, 32, -90]];
  const put = (side, type, [a, b, h], more) => ({ side, type, f: a, r: b, h, way: null, ...more });
  function reset() { Object.assign(d, { open: 7, set: 'LAUNCH', tight: 0, below: [{ side: 100, type: 'F14' }, { side: 400, type: 'FA18' }, { side: 612, type: 'H60' }], jets: [...COLD.map(([s, t, n]) => put(s, t, P.SPOTS[n])), ...AFT.map(([s, t], i) => put(s, t, P.LAYOUT.LAUNCH[i])), ...STILL.map(([s, t, ...p]) => put(s, t, p))] }); seen = ''; last = 0; }
  const goal = (j) => (j.way ? j.way.to : j), hot = (j) => Boolean(j.fl), cold = () => d.jets.filter(j => !hot(j)), at = (n) => d.jets.find(j => P.spotOf(j) === n || P.spotOf(goal(j)) === n); // on it, or on the way to it
  /** Why a jet cannot stand there, or ''. */
  function refused(j, p) { if (!P.onDeck(p)) return 'NO ROOM'; const o = d.jets.find(x => x !== j && P.near(goal(x), p) < 9.5); return o ? `${o.side} IS THERE` : P.spotOf(p) === d.open ? 'SPOT IS OPEN' : ''; }
  /** Up or down to the lane in the middle, along it, and to its place; a short way straight. */
  const path = (j, to) => (P.near(j, to) < 30 ? [to] : [{ f: j.f, r: LANE }, { f: to.f, r: LANE }, to]);
  function move(j, to, more) { j.way = { to, path: path(j, to), hot: hot(j), ...more }; }
  function open(n) { const j = at(n); if (!P.SPOTS[n] || (j && (hot(j) || j.way))) return; if (j) { d.jets.splice(d.jets.indexOf(j), 1); d.below.push({ side: j.side, type: j.type }); } d.open = n; }
  /** The next spot for a player: one with only gear on it, else one a cold jet gives up. */
  function next() { const all = Object.keys(P.SPOTS).map(Number), n = all.find(k => !at(k)) ?? all.find(k => !hot(at(k)) && !at(k).way); d.open = 0; if (n) open(n); }
  function below(j) { const l = [11, 12, 5, 6, 9, 10].find(n => n !== d.open && (!at(n) || at(n) === j)) ?? (d.open === 11 ? 12 : 11), [a, b, h] = P.SPOTS[l]; move(j, { f: a, r: b, h }, { down: true }); }
  function raise(i) { const n = [11, 12, 5, 6, 9, 10, 8, 7].find(k => k !== d.open && !at(k)); if (!n) return false; const [q] = d.below.splice(i, 1); d.jets.push(put(q.side, q.type, P.SPOTS[n])); return true; }
  /** Sets the deck for a launch or a recovery. What already stands well stays; what finds no place goes below. */
  function respot(kind) {
    d.set = kind; const list = P.LAYOUT[kind].map(([a, b, h]) => ({ f: a, r: b, h })), other = P[kind === 'LAUNCH' ? 'BOW' : 'AFT'], wrong = cold().filter(j => other.some(([a, b]) => Math.hypot(a - goal(j).f, b - goal(j).r) < 7) || (kind === 'RECOVERY' && P.fouls(goal(j)))).sort((a, b) => (kind === 'LAUNCH' ? a.f - b.f : b.f - a.f));
    for (const j of wrong) { const p = list.find(q => !refused(j, q)); if (p) move(j, p); else below(j); }
  }
  const drive = (j, n) => { const w = j.way; while (n > 0 && w.path.length) { const t = w.path[0], q = P.near(j, t); if (q <= n) { j.f = t.f; j.r = t.r; n -= q; w.path.shift(); if (!w.path.length) j.h = w.to.h; } else { j.h = Math.atan2(t.r - j.r, t.f - j.f) * 180 / Math.PI; j.f += (t.f - j.f) / q * n; j.r += (t.r - j.r) / q * n; n = 0; } } if (!w.path.length) { j.way = null; if (w.down) { d.jets.splice(d.jets.indexOf(j), 1); d.below.push({ side: j.side, type: j.type }); } } };
  const catOf = (j) => j.fl.cat ?? (f.jets.filter(x => x.event === j.fl.event).indexOf(j.fl) % 4) + 1;
  function players(s) {
    for (const j of [...d.jets]) if (hot(j) && !['DECK', 'ABOARD'].includes(j.fl.state)) d.jets.splice(d.jets.indexOf(j), 1);
    for (const x of f.jets) {
      const j = d.jets.find(q => q.fl === x), w = s.events.find(e => e.id === x.event)?.launch;
      if (x.state === 'DECK' && w?.len) {
        const to = (w.s ?? w.at) - s.now; if (!j && to < 28 && d.open && s.now - last > 1.5 && !at(d.open)) { d.jets.push(put(x.side, x.type, P.SPOTS[d.open], { fl: x, since: s.now })); last = s.now; next(); }
        if (j && !j.way && !j.up && to < 9 && s.now - j.since > 3) { const c = P.CATS[catOf(j) - 1]; if (!d.jets.some(q => q !== j && P.near(goal(q), c) < 12)) { j.up = catOf(j); move(j, { f: c.f - 4, r: c.r, h: c.h }); } }
      }
      if (x.state === 'ABOARD' && !x.parked) { if (!j) d.jets.push(put(x.side, x.type, [-30, P.axis(-30), -9], { fl: x })); else if (s.now - x.trapped > 0.3 && !j.way) { const p = P.BOW.map(([a, b, h]) => ({ f: a, r: b, h })).find(q => !refused(j, q)); if (p) { move(j, p); x.parked = s.now; } } }
      if (x.parked && j && !j.way && s.now - x.parked > STAY) j.fl = null; // the player has left: a cold jet stands in its place
    }
  }
  /** Played by the simulation: aft once a recovery is over, to the bow once a launch is. */
  function handler(s, c) { const w = s.events.flatMap(e => [e.launch, e.recover]).filter(x => !x.done && x.len).sort((a, b) => (a.s ?? a.at) - (b.s ?? b.at))[0], k = w && w.kind === 'recover' ? 'RECOVERY' : 'LAUNCH', busy = ['LAUNCH', 'RECOVER'].includes(c.phase); if (w && k !== seen && !busy) { seen = k; if (d.set !== k) respot(k); } }
  function tick(s, c, m) { if (f.auto.handler) handler(s, c); players(s); for (const j of d.jets.filter(q => q.way && hot(q))) drive(j, TAXI * m); for (const j of d.jets.filter(q => q.way && !hot(q))) { if (!j.way.go && towed().length < TRACTORS && s.now - d.tight > 0.2) j.way.go = d.tight = s.now; if (j.way.go && !behind(j)) drive(j, TOW * m); } if (!d.open) next(); }
  const rest = (j) => j.way.path.reduce(([n, p], q) => [n + P.near(p, q), q], [0, j])[0], behind = (j) => towed().some(q => q !== j && P.near(q, j) < 20 && rest(q) < rest(j)); // a tow waits for the one before it
  const towed = () => d.jets.filter(q => q.way?.go && !hot(q)); // one after the other, a jet's length and more apart
  /** Minutes until the tows are done. */
  const left = () => { const t = Array(TRACTORS).fill(0); for (const j of d.jets.filter(q => q.way && !hot(q))) { let p = j, n = 0; for (const q of j.way.path) { n += P.near(p, q); p = q; } t.sort((a, b) => a - b); t[0] += n / TOW; } return Math.max(...t); };
  return { d, reset, tick, goal, hot, at, refused, move, open, below, raise, respot, catOf, left, towing: () => d.jets.filter(q => q.way && !hot(q)) };
})();
