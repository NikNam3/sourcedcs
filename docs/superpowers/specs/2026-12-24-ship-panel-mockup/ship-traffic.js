'use strict';
// Who has which jet, for every radar on the ship, and what all of them show alike.
const ShipTraffic = (() => {
  const f = FLIGHTS.f, D = DEPARTURES, PLATFORM = 5000; // ft: a jet changes from Marshal to Approach at platform at the latest (CV NATOPS 6.4.6)
  const FIELDS = [['LTAG', 37.002, 35.426], ['LTDA', 36.363, 36.282], ['LCGK', 35.236, 33.724], ['LCRA', 34.590, 32.988]].map(([id, la, lo]) => ({ id, x: (lo - SHIP.MID[1]) * 60 * SHIP.K, y: (la - SHIP.MID[0]) * 60 }));
  /** D Departure, M Marshal, A and B Approach, P tower, S not checked in, F FACSFAC. */
  function owner(j) {
    if (D.boss(j)) return 'P'; if (j.state === 'OUT') return j.handed ? 'F' : 'D'; if (j.state === 'APPROACH') return j.alt > PLATFORM ? 'M' : j.btn ?? 'A'; if (j.state === 'BOLTER') return j.btn ?? 'A';
    return { INBOUND: 'S', STACK: 'M', AWAY: 'F' }[j.state] ?? 'P';
  }
  const minute = (t) => `E${hhmm(t).slice(-2)}`;
  /** Every track as one Position sees it. @param {string} me its letter */
  function tracks(me) {
    const app = me === 'A' || me === 'B', line = app ? f.jets.filter(j => j.state === 'APPROACH').map(j => j.r) : [];
    const jets = f.jets.filter(j => !['DECK', 'ABOARD'].includes(j.state)).map(j => { const letter = owner(j), own = letter === me, next = own && j.state === 'APPROACH' ? Math.max(...line.filter(r => r < j.r)) : -Infinity; return { key: j.id, id: j.id, side: j.side, x: j.x, y: j.y, alt: j.alt, letter, own, gs: app, note: me === 'M' && j.state === 'STACK' && j.eat !== null ? minute(j.eat) : '', ahead: next > -Infinity ? j.r - next : undefined }; });
    return [...jets, ...f.tankers.map(t => ({ key: 't' + t.side, side: t.side, x: t.x, y: t.y, alt: t.alt * 1000, own: me === 'D', letter: 'D' })), ...ESCORTS.list().map((e, i) => ({ key: 'e' + i, ship: true, x: e.x, y: e.y }))];
  }
  const common = (c) => ({ course: c.leg ? c.leg.crs : null, cas: f.cas.recover, altimeter: 'ALT 29.92', fields: FIELDS, radials: [] });
  return { tracks, common, owner, PLATFORM };
})();
