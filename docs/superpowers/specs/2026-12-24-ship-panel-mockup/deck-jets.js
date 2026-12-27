'use strict';
// What stands on the deck in the simulation. Here the cold jets, in DCS display objects moved by the handler; the players' jets are in deck-players.js.
// Cold jets keep out of the players' way: the DCS Supercarrier guide says where they may stand for a launch and for a recovery (deck-zones.js).
const DeckJets = (() => {
  const P = DeckPlan, f = FLIGHTS.f, TOW = 120, TAXI = 200, TRACTORS = 4, LANE = 0, d = { jets: [], below: [], set: 'LAUNCH', tight: 0 }; let seen = ''; // metres a minute, tows at once: ours
  f.auto.handler = true;
  const COLD = [[210, 'F14'], [403, 'FA18'], [204, 'F14'], [314, 'FA18'], [308, 'FA18'], [103, 'F14'], [302, 'FA18'], [321, 'FA18'], [407, 'FA18'], [316, 'FA18'], [600, 'E2'], [602, 'E2'], [721, 'S3']], BELOW = [[100, 'F14', 'DOWN'], [213, 'F14', 'SPARE'], [400, 'FA18'], [410, 'FA18', 'SPARE'], [414, 'FA18'], [612, 'H60']];
  const put = (side, type, [a, b, h], more) => ({ side, type, f: a, r: b, h, way: null, ...more });
  function reset() { Object.assign(d, { set: 'LAUNCH', tight: 0, below: BELOW.map(([side, type, mark]) => ({ side, type, mark, below: true })), jets: COLD.map(([s, t], i) => { const p = P.PLACES.LAUNCH[i]; return put(s, t, [p.f, p.r, p.h]); }) }); seen = ''; }
  const goal = (j) => (j.way ? j.way.to : j), hot = (j) => Boolean(j.fl), cold = () => d.jets.filter(j => !hot(j)), at = (n) => d.jets.find(j => P.spotOf(j) === n || P.spotOf(goal(j)) === n); // on it, or on the way to it
  /** Why a jet cannot stand there, or ''. */
  function refused(j, p) { if (!P.onDeck(p)) return 'NO ROOM'; const o = d.jets.find(x => x !== j && P.near(goal(x), p) < 9.5); return o ? `${o.side} IS THERE` : ''; }
  /** Up or down to the lane in the middle, along it, and to its place; a short way straight. */
  const path = (j, to) => (P.near(j, to) < 30 ? [to] : [{ f: j.f, r: LANE }, { f: to.f, r: LANE }, to]);
  function move(j, to, more) { j.landed = Boolean(more?.landed); j.way = { to, path: path(j, to), ...more }; }
  /** Off the deck at once: a display object is simply taken away. */
  function strike(j) { d.jets.splice(d.jets.indexOf(j), 1); d.below.push({ side: j.side, type: j.type, mark: j.mark, below: true }); }
  const lifts = () => [11, 12, 9, 10, 7, 8, 5, 6].filter(n => !at(n));
  /** Not over a spot kept for players; with no elevator free, after the jet that goes down before it. */
  function below(j) { const n = [11, 12, 9, 10, 7, 8, 5, 6].find(k => at(k) === j) ?? lifts().find(k => !P.KEEP[d.set].includes(k)) ?? [11, 12, 9, 10].find(k => at(k)?.way?.down) ?? 11; move(j, P.place(P.SPOTS[n]), { down: true }); }
  function raise(i) { const n = lifts().find(k => P.fits(d.set, P.place(P.SPOTS[k]))); if (!n) return false; const [q] = d.below.splice(i, 1); d.jets.push(put(q.side, q.type, P.SPOTS[n], { mark: q.mark })); return true; }
  /** Cold jets that stand where the guide wants no display object. Jets that came aboard in this recovery stand where DCS led them. */
  const inWay = () => cold().filter(j => !j.way && !j.landed && !P.fits(d.set, j));
  /** What a respot moves: each jet in the way with its new place, none if it goes below. What already stands well stays; broken jets go below first. */
  function plan(kind) {
    const list = P.PLACES[kind], to = new Map(), at = (x) => to.get(x) ?? goal(x), wrong = cold().filter(j => !P.fits(kind, goal(j))).sort((a, b) => (b.mark === 'DOWN') - (a.mark === 'DOWN') || (kind === 'LAUNCH' ? a.f - b.f : b.f - a.f));
    return wrong.map(j => { const p = j.mark === 'DOWN' ? null : (j.type === 'E2' ? [...list].reverse() : list).find(q => P.onDeck(q) && !d.jets.some(x => x !== j && P.near(at(x), q) < 9.5)); if (p) to.set(j, p); return [j, p]; });
  }
  function respot(kind) { d.set = kind; for (const [j, p] of plan(kind)) if (p) move(j, p); else below(j); }
  /** Minutes a respot would take if it began now. */
  const takes = (kind) => minutes(plan(kind).map(([j, p]) => [j, ...path(j, p ?? P.place(P.SPOTS[11]))]));
  const drive = (j, n) => { const w = j.way; while (n > 0 && w.path.length) { const t = w.path[0], q = P.near(j, t); if (q <= n) { j.f = t.f; j.r = t.r; n -= q; w.path.shift(); if (!w.path.length) j.h = w.to.h; } else { j.h = Math.atan2(t.r - j.r, t.f - j.f) * 180 / Math.PI; j.f += (t.f - j.f) / q * n; j.r += (t.r - j.r) / q * n; n = 0; } } if (!w.path.length) { j.way = null; if (w.down) { strike(j); } } };
  /** A launch whose last jet is off: the deck is no longer needed for it. */
  const gone = (x) => x.kind === 'launch' && x.s !== undefined && !f.jets.some(j => j.event === x.id && j.state === 'DECK');
  /** Played by the simulation: for the recovery as soon as the last jet of the launch is off, for the launch once the last one is aboard. */
  function handler(s, c) {
    const w = s.events.flatMap(e => [e.launch, e.recover]).filter(x => !x.done && x.len && !gone(x)).sort((a, b) => (a.s ?? a.at) - (b.s ?? b.at))[0], k = w?.kind === 'recover' ? 'RECOVERY' : 'LAUNCH';
    if (w && k !== seen && c.phase !== 'RECOVER') { seen = k; if (d.set !== k) respot(k); }
  }
  function tick(s, c, m) { if (f.auto.handler) handler(s, c); DeckPlayers.tick(s); for (const j of d.jets.filter(q => q.way && hot(q))) drive(j, TAXI * m); for (const j of d.jets.filter(q => q.way && !hot(q))) { if (!j.way.go && towed().length < TRACTORS && s.now - d.tight > 0.2) j.way.go = d.tight = s.now; if (j.way.go && !behind(j)) drive(j, TOW * m); } }
  const rest = (j) => j.way.path.reduce(([n, p], q) => [n + P.near(p, q), q], [0, j])[0], behind = (j) => towed().some(q => q !== j && P.near(q, j) < 20 && rest(q) < rest(j)); // a tow waits for the one before it
  const towed = () => d.jets.filter(q => q.way?.go && !hot(q)); // one after the other, a jet's length and more apart
  /** Minutes for these ways, shared among the tractors. */
  const minutes = (ways) => { const t = Array(TRACTORS).fill(0); for (const [from, ...way] of ways) { let p = from, n = 0; for (const q of way) { n += P.near(p, q); p = q; } t.sort((a, b) => a - b); t[0] += n / TOW; } return Math.max(...t); };
  /** Minutes until the tows are done. */
  const left = () => minutes(d.jets.filter(q => q.way && !hot(q)).map(j => [j, ...j.way.path]));
  return { d, put, reset, tick, goal, hot, at, refused, move, strike, below, raise, respot, takes, inWay, gone, left, towing: () => d.jets.filter(q => q.way && !hot(q)) };
})();
