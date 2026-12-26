'use strict';
// The yellow lines on the ship's radar. What a Position wants is a list of places by bearing and miles from the ship; here they become lines. `pt(bearing, miles)` gives a point on the screen.
const ShipMarks = (() => {
  const { text: put, f } = RadarKeys, rad = PL.rad, xy = (p) => p.map(f).join(' '), path = (p, c = 'rl') => `<path class="${c}" d="M${p.map(xy).join('L')}"/>`;
  /** A point `n` pixels beside a bearing. */
  const beside = ([x, y], b, n) => [x + Math.cos(rad(b)) * n, y + Math.sin(rad(b)) * n];
  /**
   * @param {{ rays?: number[][], arcs?: number[][], ticks?: Array[], paths?: { h: number, pts: number[][] }[], gaps?: { b, r, text, warn }[], ghosts?: { b, r, name }[] }} m rays [bearing, from, to]; arcs [miles, from, to]; ticks [bearing, miles, name]; paths in the ship's frame turned to `h`, points [right, ahead]
   * @returns {{ under: string, over: string, boxes: number[][] }} lines, then what stands on them, and the room that takes
   */
  function draw(m, pt, inside) {
    const sweep = (r, a, b) => Array.from({ length: 121 }, (_, i) => pt(a + (b - a) * i / 120, r)), boxes = []; let over = '', before = null;
    const word = ([x, y], t, c, w) => { if (!inside([x, y], 8)) return; boxes.push([x - w / 2, y - 7, w, 14]); over += put(x, y + 4, t, c, 'middle'); };
    const under = (m.rays ?? []).map(([b, a, z]) => path([pt(b, a), pt(b, z)])).join('') + (m.arcs ?? []).map(([r, a, z]) => path(sweep(r, a, z))).join('') + (m.ticks ?? []).map(([b, r]) => path([beside(pt(b, r), b, -5), beside(pt(b, r), b, 5)])).join('')
      + (m.paths ?? []).map(({ h, pts }) => path(pts.map(([x, y]) => pt(h + Math.atan2(x, y) * 180 / Math.PI, Math.hypot(x, y))), 'rl lo')).join('');
    for (const [b, r, name] of m.ticks ?? []) { const p = beside(pt(b, r), b, -15); if (name === undefined || (before && Math.hypot(p[0] - before[0], p[1] - before[1]) < 15)) continue; before = p; word(p, name, 'mk', 18); }
    for (const g of m.ghosts ?? []) { const p = pt(g.b, g.r); if (!inside(p, 8)) continue; over += `<circle class="gh" cx="${f(p[0])}" cy="${f(p[1])}" r="6"/>`; word(beside(p, g.b, -30), g.name, 'mg', 26); }
    for (const g of m.gaps ?? []) word(beside(pt(g.b, g.r), g.b, 16), g.text, g.warn ? 'mw' : 'mn', 26);
    return { under, over, boxes };
  }
  return { draw };
})();
