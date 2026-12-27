'use strict';
// The wind display over the Air Boss's seat, after the MORIAH repeater MFCR-15 (seen in Pri-Fly on George H.W. Bush): the wind as a dot on a polar grid, the blue area is where launch or recovery is allowed.
const WindEnvelope = (() => {
  const X = 200, Y = 262, K = 3.6, TOP = 40, ACROSS = 7, ANGLE = 9, f = (v) => v.toFixed(1), rad = PL.rad;
  /** `kt` from `rel` degrees right of the bow. */
  const at = (kt, rel) => `${f(X + kt * K * Math.sin(rad(rel)))} ${f(Y - kt * K * Math.cos(rad(rel)))}`;
  const text = (x, y, t, c, a = 'middle') => `<text class="${c}" x="${f(x)}" y="${f(y)}" text-anchor="${a}">${t}</text>`;
  const GRID = (() => {
    let o = ''; for (let n = 5; n <= TOP; n += 5) o += `<circle class="gr" cx="${X}" cy="${Y}" r="${n * K}"/>`;
    for (let d = 0; d < 360; d += 10) { o += `<path class="gr" d="M${at(5, d)}L${at(TOP, d)}"/>`; if (d % 30 === 0) o += text(X + 162 * Math.sin(rad(d)), Y - 162 * Math.cos(rad(d)) + 5, d, 'gn'); }
    return o + [10, 20, 30, 40].map(n => text(X, Y + n * K + (n === TOP ? -4 : 4), n, 'ye')).join('');
  })();
  /** At least `least` knots along the angled deck, at most ACROSS over it. */
  function area(least) {
    const p = (cross, along) => at(Math.hypot(cross, along), Math.atan2(cross, along) * 180 / Math.PI - ANGLE), far = Math.sqrt(TOP * TOP - ACROSS * ACROSS), r = TOP * K;
    return `<path class="okw" d="M${p(-ACROSS, least)}L${p(-ACROSS, far)}A${r} ${r} 0 0 1 ${p(ACROSS, far)}L${p(ACROSS, least)}Z"/>`;
  }
  const box = (x, w, k, v, c = '') => `<rect class="bx" x="${x}" y="8" width="${w}" height="46"/>${text(x + w / 2, 34, v, `dv ${c}`)}${text(x + w / 2, 49, k, 'cp')}`;
  const inside = (w, least) => w.along >= least - 0.5 && Math.abs(w.cross) <= ACROSS;
  /** `wind` over the deck, `name` the window it is judged for, `brc` and `turn` as text. */
  function draw(wind, { least, name, heading, brc, turn, late }) {
    const ok = inside(wind, least), bad = name && !ok ? 'rd' : '', dir = ((Math.round(wind.rel) % 360) + 360) % 360;
    return box(8, 74, 'WIND DIR', n3(dir), bad) + box(86, 74, 'WIND SPEED', Math.round(wind.kt), bad) + box(164, 74, 'HEADING', heading) + box(242, 72, 'BRC', brc) + box(318, 74, 'TURN', turn, late ? 'ye' : '')
      + area(least) + GRID + `<circle class="dot ${ok ? 'gd' : 'rd'}" cx="${at(Math.min(wind.kt, TOP + 2), wind.rel).replace(' ', '" cy="')}" r="6"/>` + text(X, 452, name, 'nm');
  }
  return { draw, inside };
})();
