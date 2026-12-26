'use strict';
// Every escort is a ship of its own: it steers for its station on the carrier, with its own turn rate, speed and acceleration.
const makeEscorts = (PL) => {
  const TYPES = [['CG', 271, 4.7], ['CG', 90, 4.7], ['DDG', 147, 6], ['DDG', 214, 6], ['DDG', 16, 6.3], ['DDG', 345, 6.2], ['SSN', 38, 6.4], ['SSN', 325, 5.9], ['DDG', 180, 5]];
  const LIMIT = { minKt: 4, maxKt: 30, turnPerMin: 360 / (2 * Math.PI * SHIP.R / SHIP.TURN_KT * 60) * 1.15, ktPerMin: 20, closeKt: 14 };
  const rad = PL.rad, station = (cv, ref, brg, r) => ({ x: cv.x + r * Math.sin(rad(ref + brg)), y: cv.y + r * Math.cos(rad(ref + brg)) });
  // a formation is a list of stations, one for each ship: bearing on the recovery course, NM
  const FORMS = { 'FLIGHT OPS': TYPES.map(([, b, r]) => [b, r]), COLUMN: [[0, 2], [180, 2], [180, 4], [180, 6], [0, 4], [0, 6], [0, 8], [0, 10], [180, 8]] }, FIXED = Object.keys(FORMS), GUARD = [165, 0.55];
  /** What is ordered: a formation's name ('' once a ship was moved), every ship's station, the plane guard or -1. */
  const start = () => ({ name: FIXED[0], st: FORMS[FIXED[0]].map(q => [...q]), guard: -1 }), placed = (o, i) => (o.guard === i ? GUARD : o.st[i]); let ships = [], given = start();
  const set = (o) => { given = o; ships.forEach((s, i) => { [s.brg, s.r] = placed(o, i); }); };
  const save = (n, st) => { FORMS[n] = st.map(q => [...q]); }, drop = (n) => { if (!FIXED.includes(n)) delete FORMS[n]; };
  const state = () => { const far = Math.max(0, ...ships.map(s => s.off)); return { ...given, far, mins: far < 0.4 ? 0 : Math.ceil(far / LIMIT.closeKt * 60) }; };
  const reset = (cv, ref) => { given = start(); const n = {}; ships = TYPES.map(([type, brg, r]) => ({ type, name: `${type} ${n[type] = (n[type] ?? 0) + 1}`, brg, r, ...station(cv, ref, brg, r), h: cv.h, kt: cv.kt || 10, off: 0 })); };
  /** `mins` on: the carrier's own course and speed, plus what closes the distance to the station. */
  function tick(cv, ref, mins) {
    for (const s of ships) {
      const g = station(cv, ref, s.brg, s.r), dx = g.x - s.x, dy = g.y - s.y; s.off = Math.hypot(dx, dy);
      const c = s.off < 0.02 ? 0 : Math.min(LIMIT.closeKt, s.off * 20) / s.off; let ax = 0, ay = 0; for (const o of [cv, ...ships]) { if (o === s) continue; const ex = s.x - o.x, ey = s.y - o.y, q = Math.hypot(ex, ey), near = o === cv ? 0.5 : 1; if (q < near && q > 1e-6) { const p = 16 * (1 - q / near) / q; ax += ex * p - ey * p * 0.6; ay += ey * p + ex * p * 0.6; } }
      const vx = cv.kt * Math.sin(rad(cv.h)) + dx * c + ax, vy = cv.kt * Math.cos(rad(cv.h)) + dy * c + ay;
      const want = Math.atan2(vx, vy) / Math.PI * 180, turn = ((want - s.h + 540) % 360 + 360) % 360 - 180, step = LIMIT.turnPerMin * mins;
      s.h = PL.n360(s.h + Math.max(-step, Math.min(step, turn)));
      const kt = Math.min(LIMIT.maxKt, Math.max(LIMIT.minKt, Math.hypot(vx, vy) * Math.max(0.3, Math.cos(rad(turn))))), dk = LIMIT.ktPerMin * mins;
      s.kt += Math.max(-dk, Math.min(dk, kt - s.kt)); s.x += s.kt * mins / 60 * Math.sin(rad(s.h)); s.y += s.kt * mins / 60 * Math.cos(rad(s.h));
    }
  }
  return { FORMS, FIXED, GUARD, placed, reset, tick, set, save, drop, state, list: () => ships };
};
const PL = makePlanner(GRID), ESCORTS = makeEscorts(PL);
