'use strict';
// The wind over the angled deck as every bridge panel writes it, and its limits.
const DeckWind = (() => {
  const CROSS = 7, DASH = '\u2013', short = (v) => v.along < SHIP.WMIN - 0.5, across = (v) => Math.abs(v.cross) > CROSS + 0.05;
  const head = (v) => (v ? `${v.along < -0.5 ? '-' : ''}${Math.round(Math.abs(v.along))}` : DASH), side = (v) => { const x = v && Math.round(Math.abs(v.cross)); return v ? `${x}${x ? v.cross > 0 ? 'R' : 'L' : ''}` : DASH; };
  const open = (phase) => phase === 'LAUNCH' || phase === 'RECOVER', clock = (m) => { m = Math.max(0, Math.ceil(m)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
  return { CROSS, DASH, short, across, head, side, open, clock };
})();
