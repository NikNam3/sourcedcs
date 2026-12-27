'use strict';
// What the Air Boss tells one aircraft, and the simulated aircraft that do it: Charlie, spin, wave off, bingo, emergency, entry into the control zone (CV NATOPS 4.1.3, 6.2, 6.5.4, 6.8).
const TOWER = (() => {
  const F = FLIGHTS, f = F.f, { rel, go, climb, enter } = F.move, WORDS = { CLEAR: 'CLEAR ZONE', CHARLIE: 'CHARLIE', SPIN: 'SPIN', WAVEOFF: 'WAVE OFF', BINGO: 'BINGO', EMERG: 'EMERGENCY', HOLD: 'HOLD', GO: 'RELEASE' };
  const spot = (j, p) => { const h = PL.rad(p.h), dx = j.x - p.x, dy = j.y - p.y; return [dx * Math.cos(h) - dy * Math.sin(h), dx * Math.sin(h) + dy * Math.cos(h)]; };
  const legs = (j) => j.path.length - 2 - j.leg, open = () => f.deck === 'READY';
  /** The words that make sense for `j` now, `[word, value, off]`. */
  function words(j) {
    const visual = f.cas.recover === 1, k = { DECK: [j.hold ? 'GO' : 'HOLD'], ASK: ['CLEAR'], STBD: ['CHARLIE', 'EMERG'], SPIN: ['CHARLIE', 'BINGO', 'EMERG'], STACK: visual ? ['CHARLIE', 'BINGO', 'EMERG'] : [], PATTERN: j.path && legs(j) > 2 && !j.direct ? ['SPIN', 'WAVEOFF', 'BINGO', 'EMERG'] : ['WAVEOFF', 'EMERG'], APPROACH: j.r < 3 ? ['WAVEOFF'] : [] }[j.state] ?? [];
    return k.filter(w => !(w === 'EMERG' && j.emerg)).map(w => [WORDS[w], w, w === 'CHARLIE' && !open()]);
  }
  function direct(j, ship) { const at = spot(j, ship); enter(j, 'PATTERN', [at, ...(at[1] > -4 ? [[at[0] > 0 ? 2.5 : -2.5, -3.5]] : []), [0, -4], [0, -0.8], [0, 0]]); j.direct = true; }
  function tell(j, w, ship) {
    if (w === 'HOLD' || w === 'GO') j.hold = w === 'HOLD'; if (w === 'CLEAR') { j.state = 'STBD'; j.turn = null; } if (w === 'EMERG') j.emerg = true;
    if (w === 'CHARLIE') { if (j.state === 'STBD') direct(j, ship); else enter(j, 'PATTERN', [spot(j, ship), ...F.VISUAL.slice(j.state === 'SPIN' ? 2 : 1)]); }
    if (w === 'SPIN') { j.state = 'SPIN'; j.turn = null; j.since = f.now; } if (w === 'BINGO') { j.state = 'AWAY'; j.gone = true; }
    if (w === 'WAVEOFF') { j.missed = 'WAVE OFF'; j.again = (j.again ?? 0) + 1; j.direct = false; f.bolters++; if (f.cas.recover === 3) enter(j, 'BOLTER', [[0, 0], [0.2, 4], [-2.2, 4.6], [-2.2, -5], [0, -6]]); else enter(j, 'PATTERN', [spot(j, ship), [0.1, 1.5], [-1.2, 1.6], ...F.VISUAL.slice(5)]); }
  }
  /** A circle in the ship's frame, flown left or right hand. */
  function round(j, ship, d, x, r, hand, kt, ft, y = 0) { if (j.turn == null) { const [a, b] = spot(j, ship); j.turn = Math.atan2(b - y, a - x); } j.turn -= hand * kt / 60 / r * d; go(j, rel(ship, ship.h, y + r * Math.sin(j.turn), x + r * Math.cos(j.turn)), kt + 60, d); climb(j, ft, 2000, d); }
  let asked = 0;
  function tick(s, c, d) {
    const { ship, phase } = c, own = f.auto.prifly, run = phase === 'RECOVER' && open();
    if (f.visit && !f.jets.some(j => j.type === 'C2') && s.now > 858 && s.now < 900) { f.jets.push({ id: -1, side: 26, type: 'C2', said: 4.1, fuel: 4.1, event: 0, alt: 1000, ...rel(ship, ship.h + 120, 16), state: 'ASK', trail: [] }); asked = s.now; }
    for (const j of f.jets) {
      if (j.state === 'ASK') { const [a, b] = spot(j, ship); if (j.turn === undefined && Math.hypot(a - 4.6, b + 3.4) > 0.5) go(j, rel(ship, ship.h, -3.4, 4.6), 220, d); else round(j, ship, d, 4.6, 0.45, 1, 120, 1000, -3.4); if (own && j.turn !== undefined && s.now > asked + 22) tell(j, 'CLEAR', ship); }
      if (j.state === 'STBD') { round(j, ship, d, 2.6, 1.3, 1, 150, 500); if (own && run && !F.stack().length && F.committed().length < 2) tell(j, 'CHARLIE', ship); }
      if (j.state === 'SPIN') { round(j, ship, d, -1.3, 1.6, -1, 230, 1200); if (own && run && s.now - j.since > 2.5 && F.committed().length < 4) tell(j, 'CHARLIE', ship); }
      if (j.emerg && run && (['STACK', 'SPIN', 'STBD'].includes(j.state) || (j.state === 'PATTERN' && !j.direct && legs(j) > 2))) direct(j, ship);
    }
  }
  return { words, tell, tick };
})();
