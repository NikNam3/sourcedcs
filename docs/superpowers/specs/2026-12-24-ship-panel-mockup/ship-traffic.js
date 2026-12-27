'use strict';
// Who has which jet, and what each Position on the ship has to know about it, for all its radars.
const ShipTraffic = (() => {
  const s = Sim.s, F = FLIGHTS, f = F.f, D = DEPARTURES, PLATFORM = 5000; // ft: a jet changes from Marshal to Approach at platform at the latest (CV NATOPS 6.4.6)
  const FIELDS = [['LTAG', 37.002, 35.426], ['LTDA', 36.363, 36.282], ['LCGK', 35.236, 33.724], ['LCRA', 34.590, 32.988]].map(([id, la, lo]) => ({ id, x: (lo - SHIP.MID[1]) * 60 * SHIP.K, y: (la - SHIP.MID[0]) * 60 }));
  /** D Departure, M Marshal, A and B Approach, P tower, S not checked in, F FACSFAC. */
  function owner(j) {
    if (D.boss(j)) return 'P'; if (j.state === 'OUT') return j.handed ? 'F' : 'D'; if (j.state === 'APPROACH') return j.alt > PLATFORM ? 'M' : j.btn ?? 'A'; if (j.state === 'BOLTER') return j.btn ?? 'A';
    return { INBOUND: 'S', STACK: 'M', AWAY: 'F' }[j.state] ?? 'P';
  }
  /** Where a jet holds: on the marshal radial, its angels + 15 NM out. */
  const point = (j, out) => F.move.rel(Sim.here(), out, j.ang + 15);
  /** Minutes off the approach time: a jet not in its holding pattern yet by how far it is away (400 kt, the simulation's speed; the real one takes the measured speed), one on its way down by when it left. Whole minutes, from half a minute on. */
  function late(j, out) {
    if (j.eat === null || out === null) return ''; const at = point(j, out), v = j.state === 'APPROACH' ? j.com - j.eat : j.est ? 0 : s.now + Math.hypot(j.x - at.x, j.y - at.y) / 400 * 60 - j.eat, n = Math.round(v);
    return j.state === 'APPROACH' ? (n ? `${n > 0 ? '+' : '\u2212'}${Math.abs(n)}` : '') : n > 0 ? `+${n}` : '';
  }
  const LOOK = {
    /** Departure: the lowest on fuel, and the tanker each would go to (NAVEDTRA 14342, departure control's duties; CV NATOPS 6.10.1). */
    D: (j) => { if (!D.low().includes(j)) return {}; const t = f.tankers.find(q => q.to === j.id) ?? f.tankers.find(q => !q.sour); return { fuel: j.said.toFixed(1), lowest: j.said < 3, bright: true, tkr: t && { side: t.side, x: t.x, y: t.y } }; },
    /** Marshal: approach times and who will miss his; one that has not checked in stands out. */
    M: (j, letter, out) => letter === 'S' ? { bright: true } : letter === 'M' && f.cas.recover > 1 ? { note: j.state === 'STACK' && j.eat !== null ? `E${hhmm(j.eat).slice(-2)}` : '', late: late(j, out) } : {},
    /** Approach: speeds; the other Approach's jets are as bright as one's own, the next one ahead is often his. */
    A: (j, letter) => 'AB'.includes(letter) ? { gs: true, bright: true } : {},
  };
  /** Every track as one Position sees it. @param {string} me its letter */
  function tracks(me) {
    const c = Sim.current(), out = c.leg ? PL.n360(c.leg.crs + 171) : null, look = LOOK[me === 'B' ? 'A' : me];
    const jets = f.jets.filter(j => !['DECK', 'ABOARD'].includes(j.state)).map(j => { const letter = owner(j); return { key: j.id, id: j.id, side: j.side, x: j.x, y: j.y, alt: j.alt, letter, own: letter === me, ...look(j, letter, out) }; });
    return [...jets, ...f.tankers.map(t => ({ key: 't' + t.side, side: t.side, x: t.x, y: t.y, alt: t.alt * 1000, own: me === 'D', letter: 'D' })), ...ESCORTS.list().map((e, i) => ({ key: 'e' + i, ship: true, x: e.x, y: e.y }))];
  }
  const common = (c) => ({ course: c.leg ? c.leg.crs : null, cas: f.cas.recover, altimeter: 'ALT 29.92', fields: FIELDS, radials: [] });
  return { tracks, common, owner, point, PLATFORM };
})();
