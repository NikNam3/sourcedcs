'use strict';
// The lines of the racetrack screen: the final bearing with its miles, the ship on it, the loop back to it with a short and a long turn. Not to scale across; the miles are even. A stretch is named; a place on it is a share of its length.
const RaceTrack = (() => {
  const arc = (cx, cy, rx, ry, a, b) => Array.from({ length: 33 }, (_, i) => { const t = (a + (b - a) * i / 32) * Math.PI / 180; return [cx + rx * Math.cos(t), cy - ry * Math.sin(t)]; });
  const make = (list) => {
    let from = 0; const out = {}, all = []; for (const [name, pts, lay] of list) { const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); const p = { name, pts, cum, len: cum.at(-1), from, lay }; from += p.len; out[name] = p; all.push(p); }
    const place = (s) => { const p = all.find(q => s <= q.from + q.len) ?? all.at(-1), d = Math.max(0, Math.min(p.len, s - p.from)); let i = 1; while (i < p.cum.length - 1 && p.cum[i] < d) i++; const k = (d - p.cum[i - 1]) / (p.cum[i] - p.cum[i - 1] || 1), [a, b] = [p.pts[i - 1], p.pts[i]]; return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, turn: Math.atan2(b[0] - a[0], a[1] - b[1]) * 180 / Math.PI, p }; };
    return { at: (name, share) => out[name].from + out[name].len * share, place, d: `M${all.flatMap(p => p.pts).map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}` };
  };
  const X = 330, LEFT = 180, SHIP = 262, NM = 42, Y = (nm) => SHIP + 40 + nm * NM, FAR = 11.5, TOP = 118, SHORT = Y(4.3), LONG = Y(6.6), mid = (X + LEFT) / 2, half = (X - LEFT) / 2;
  const turn = (y, ry) => arc(mid, y, half, ry, 180, 360), up = arc(mid, TOP, half, 62, 0, 180);
  /** Case III and the way round after a miss. */
  const final = make([['FINAL', [[X, Y(FAR)], [X, Y(0)]], 'right']]), again = make([['UP', [[X, SHIP - 40], ...up], 'left'], ['DOWN', [[LEFT, TOP], [LEFT, LONG]], 'left'], ['TURN', turn(LONG, 46), 'left']]);
  /** Case I and II: in along the starboard side, the break ahead of the ship, downwind, the short turn, the groove. */
  const visual = make([['INITIAL', [[X + 86, Y(FAR)], [X + 86, TOP]], 'right'], ['BREAK', [[X + 86, TOP], ...up], 'left'], ['DOWNWIND', [[LEFT, TOP], [LEFT, SHORT]], 'left'], ['180', turn(SHORT, 46), 'left'], ['GROOVE', [[X, SHORT], [X, Y(0)]], 'right']]);
  const d = `M${X} ${Y(FAR)}V${TOP}` + `M${up.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L')}V${LONG}` + [SHORT, LONG].map(y => `M${turn(y, 46).map(p => p.map(v => v.toFixed(1)).join(' ')).join('L')}`).join('');
  return { final, again, visual, d, X, Y, SHIP, FAR };
})();
