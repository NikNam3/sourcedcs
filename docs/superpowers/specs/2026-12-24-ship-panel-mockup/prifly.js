'use strict';
// The PRIFLY panel: the wind display, under it the lamps for the next aircraft (prifly-next.js) and the keys (prifly-keys.js). The status board is a panel of its own (prifly-board.js); the pattern is seen out of the window.
const Prifly = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s; let wind = '';
  const span = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  function draw(c) {
    const must = c.leg?.on ? c.leg.mustTurn : null, open = ['LAUNCH', 'RECOVER'].includes(c.phase) && c.win, end = open && s.info[c.win.key]?.e, up = FLIGHTS.airborne().some(j => j.state !== 'INBOUND');
    const h = WindEnvelope.draw(PL.wod(c.ship.h, c.ship.kt, s.wind), { least: SHIP.WMIN, name: open ? `${c.win.kind === 'launch' ? 'LAUNCH' : 'RECOVERY'} ${c.win.id}${end ? `, ${span(Math.max(0, Math.ceil(end - s.now)))} LEFT` : ''}` : '', heading: n3(PL.n360(c.ship.h)), brc: c.leg ? n3(c.leg.crs) : '\u2013', turn: must === null ? '\u2013' : hhmm(must), late: must !== null && must - s.now < 10 && up });
    if (h !== wind) $('pwind').innerHTML = wind = h; PriflyNext.draw(c); PriflyKeys.draw(c);
  }
  return { draw };
})();
