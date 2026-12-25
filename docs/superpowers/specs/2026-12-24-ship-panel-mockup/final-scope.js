'use strict';
// The plot of FINAL, measured from a photo of the AN/SPN-46 console: elevation above, azimuth below, one range scale for both, touchdown at the left.
// A line for each mile and each 600 ft, wide near the ship and ever closer with range and height; the scale never changes, so nothing zooms.
// The carrier's glidepath starts level: 1,200 ft to the tipover, then down at the ship's glide slope (CV NATOPS 6.4.7.8).
const FinalScope = (() => {
  const LEVEL = 1200, FT = 6076.12, BALL = 0.75, TRAIL = 5, HOOK = 60, FAR = 10, HIGH = 3000, WIDE = 3, LIMITS = 2, TOL = { high: 1, low: 0.5, az: 1 }, rad = PL.rad;
  const L = 44, R = 640, EL = { t: 34, b: 330 }, AZ = { t: 352, b: 536 }, TRACE = 572, f = (v) => v.toFixed(1);
  const X = (r) => L + (0.888 * (1 - 0.626 ** Math.max(0, r)) + 0.012 * r) * (R - L), YE = (h) => EL.b - (1 - 0.46 ** (Math.max(0, Math.min(HIGH, h)) / 600)) / (1 - 0.46 ** (HIGH / 600)) * (EL.b - EL.t), YA = (a) => (AZ.t + AZ.b) / 2 + Math.max(-WIDE, Math.min(WIDE, a)) / WIDE * (AZ.b - AZ.t) / 2;
  const slope = (r, gs, off = 0) => HOOK + r * FT * Math.tan(rad(gs + off)), tip = (gs) => (LEVEL - HOOK) / (FT * Math.tan(rad(gs)));
  /** Height wanted at range r; `off` degrees for a tolerance line, which runs level from the tipover outward. */
  const wanted = (r, gs, off = 0) => off ? slope(Math.min(r, tip(gs)), gs, off) : Math.min(LEVEL, slope(r, gs));
  const text = (x, y, t, c = '', a = 'start') => `<text class="${c}" x="${f(x)}" y="${f(y)}" text-anchor="${a}">${t}</text>`, line = (Y, fn, c, far = FAR) => { const p = []; for (let i = 0; i <= 90; i++) { const r = far * (i / 90) ** 2; p.push(`${f(X(r))} ${f(Y(fn(r)))}`); } return `<path class="${c}" d="M${p.join('L')}"/>`; };
  function grid(gs) {
    let o = `<path class="gd" d="M${L} ${EL.t}H${R}V${EL.b}H${L}ZM${L} ${AZ.t}H${R}V${AZ.b}H${L}Z"/>`;
    for (let r = 1; r < FAR; r++) o += `<path class="gd" d="M${f(X(r))} ${EL.t}V${EL.b}M${f(X(r))} ${AZ.t}V${AZ.b}"/>`; for (const r of [0, 1, 2, 3, 4, 5, 10]) o += text(X(r), AZ.b + 15, r || 'TD', 'sc', 'middle');
    for (const h of [600, 1200, 1800, 2400]) o += `<path class="gd" d="M${L} ${f(YE(h))}H${R}"/>` + (h > 1800 ? '' : text(L - 6, YE(h) + 4, h, 'sc', 'end')); for (const a of [-2, 2]) o += `<path class="gd" d="M${L} ${f(YA(a))}H${R}"/>` + text(L - 6, YA(a) + 4, `${Math.abs(a)}${a > 0 ? 'R' : 'L'}`, 'sc', 'end');
    o += line(YE, (r) => wanted(r, gs, TOL.high), 'ln', LIMITS) + line(YE, (r) => wanted(r, gs, -TOL.low), 'ln', LIMITS) + line(YE, (r) => wanted(r, gs), 'ln') + line(YA, () => TOL.az, 'ln', LIMITS) + line(YA, () => -TOL.az, 'ln', LIMITS) + line(YA, () => 0, 'ln');
    return o + `<path class="ln" d="M${f(X(BALL))} ${f(YE(wanted(BALL, gs)) - 7)}v14M${f(X(BALL))} ${f(YA(0) - 7)}v14"/>`;
  }
  /** The echo along the beam, as on the console: the pulse going out at the left, a peak where a jet is. */
  const trace = (jets) => { const p = []; for (let x = L - 8; x <= R; x += 2) { const y = Math.max(16 * Math.exp(-(((x - L) / 5) ** 2)), ...jets.map(j => 11 * Math.exp(-(((x - X(j.r)) / 5) ** 2))), 0); p.push(`${x} ${f(TRACE - y)}`); } return `<path class="tc" d="M${p.join('L')}"/>`; };
  /** One jet on one of the two plots: its radar return, for the followed one the cross and where it was. `aim` is the line's place, the number stands on the other side. */
  function jet(j, Y, v, aim, trail, bad) {
    const x = X(j.r), y = Y(v), below = y > aim + 1; let o = j.main ? trail.filter(([r, w]) => Math.hypot(X(r) - x, Y(w) - y) > 11).slice(-TRAIL).map(([r, w]) => `<circle class="tr" cx="${f(X(r))}" cy="${f(Y(w))}" r="1.8"/>`).join('') : '';
    o += `<rect class="bl ${j.own ? '' : 'ot'}" x="${f(x - 8)}" y="${f(y - 3)}" width="16" height="6" rx="3" transform="rotate(-6 ${f(x)} ${f(y)})"/>` + (j.main ? `<path class="hl ${bad ? 'rd' : ''}" d="M${f(x - 11)} ${f(y)}h22M${f(x)} ${f(y - 11)}v22"/>` : '');
    const far = x > R - 46; return `<g ${j.own && !j.main ? `class="own" data-j="${j.id}"` : ''}><circle cx="${f(x)}" cy="${f(y)}" r="15" fill="#0000"/>${o}${text(far ? x - 13 : x + 13, below ? y + 18 : y - 9, j.side, j.own ? 'sn' : 'sn ot', far ? 'end' : 'start')}</g>`;
  }
  /** jets [{ id, side, own, main, r, h, az, bad: {el, az}, trail: [[r, h, az]] }] */
  function plot(gs, jets) {
    const on = jets.filter(j => j.r <= FAR);
    return grid(gs) + trace(on) + on.sort((a, b) => a.main - b.main).map(j => jet(j, YE, j.h, YE(wanted(j.r, gs)), j.trail.map(t => [t[0], t[1]]), j.bad.el) + jet(j, YA, j.az, YA(0), j.trail.map(t => [t[0], t[2]]), j.bad.az)).join('');
  }
  return { plot, wanted, tip, text, TOL, BALL, LEVEL, FAR };
})();
