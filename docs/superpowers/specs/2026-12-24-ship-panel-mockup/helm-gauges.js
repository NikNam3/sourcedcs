'use strict';
// The instruments of HELM, after the helm display on Nimitz and Bush: a white compass band under a fixed line, the rudder's band below it, and the wind over the deck on a ring around the ship.
// The speed ladder with its engine orders follows the throttles of the Navy's bridge system (NTSB MAR-19/01 fig. 6).
const HelmGauges = (() => {
  const f = (v) => v.toFixed(1), rad = PL.rad, at = (cx, cy, r, a) => `${f(cx + r * Math.sin(rad(a)))} ${f(cy - r * Math.cos(rad(a)))}`, side = (d) => ((d % 360) + 540) % 360 - 180;
  const band = (cx, cy, r, q, a, b) => `M${at(cx, cy, r, a)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${at(cx, cy, r, b)}L${at(cx, cy, q, b)}A${q} ${q} 0 ${b - a > 180 ? 1 : 0} 0 ${at(cx, cy, q, a)}Z`;
  /** Heading up; `order` is the ordered course, `trial` one not accepted yet. The band is spread: 50 degrees to each side fill it. */
  function compass(h, order, trial) {
    const X = 160, Y = 158, R = 148, Q = 114, S = 1.56, END = 78; let o = `<path class="band" d="${band(X, Y, R, Q, -END, END)}"/>`;
    for (let d = Math.ceil((h - 50) / 2) * 2; d <= h + 50; d += 2) { const a = (d - h) * S, ten = d % 10 === 0; o += `<path class="tick" d="M${at(X, Y, R, a)}L${at(X, Y, R - (ten ? 11 : 6), a)}"/>`; if (ten && Math.abs(a) < END - 5) o += `<text class="dg" transform="translate(${at(X, Y, R - 24, a)}) rotate(${f(a)})" text-anchor="middle">${n3(PL.n360(d))}</text>`; }
    const mark = (crs, cls) => { const a = Math.max(7 - END, Math.min(END - 7, side(crs - h) * S)); return `<path class="${cls}" d="M${at(X, Y, Q - 1, a)}L${at(X, Y, Q - 15, a - 5)}L${at(X, Y, Q - 15, a + 5)}Z"/>`; };
    o += `${mark(order, 'ord')}${trial === undefined ? '' : mark(trial, 'try')}<path class="lub" d="M${X} ${Y - R - 6}V${Y - Q}"/><text class="cap" x="${X}" y="82" text-anchor="middle">HEADING</text><text class="val" x="${X}" y="106" text-anchor="middle">${n3(h)}</text>`;
    return o;
  }
  /** `ship` and `wind` true; the green arc is where the wind may come from at its strength now, `limit` knots across the angled deck. */
  function ring(ship, wind, limit) {
    const X = 88, Y = 88, R = 82, Q = 58, x = wind.kt * Math.sin(rad(wind.from)) + ship.kt * Math.sin(rad(ship.h)), y = wind.kt * Math.cos(rad(wind.from)) + ship.kt * Math.cos(rad(ship.h)), kt = Math.hypot(x, y), rel = Math.atan2(x, y) * 180 / Math.PI - ship.h, w = Math.asin(Math.min(1, limit / Math.max(kt, 0.1))) * 180 / Math.PI;
    let o = `<circle class="ringb" cx="${X}" cy="${Y}" r="${(R + Q) / 2}" stroke-width="${R - Q}"/>`;
    for (let d = 0; d < 360; d += 10) { o += `<path class="tick" d="M${at(X, Y, R, d)}L${at(X, Y, R - (d % 30 ? 5 : 8), d)}"/>`; if (d % 30 === 0) o += `<text class="dg sm" x="${f(X + (Q + 8) * Math.sin(rad(d)))}" y="${f(Y - (Q + 8) * Math.cos(rad(d)) + 3.5)}" text-anchor="middle">${d > 180 ? 360 - d : d}</text>`; }
    o += `<path class="ok" d="${band(X, Y, Q - 2, Q - 8, -9 - w, -9 + w)}"/><path class="hull" d="M${X} ${Y - 34}L${X + 8} ${Y - 20}V${Y + 32}H${X - 8}V${Y - 20}Z"/><path class="angle" d="M${X + 6} ${Y + 30}L${X - 4} ${Y - 26}"/>`;
    return kt < 1 ? o : `${o}<path class="needle" d="M${at(X, Y, Q - 10, rel)}L${at(X, Y, 12, rel)}"/><path class="head" d="M${at(X, Y, 8, rel)}L${at(X, Y, 22, rel - 18)}L${at(X, Y, 22, rel + 18)}Z"/>`;
  }
  /** Degrees of rudder, right above 0; the band hangs below the compass, as on the real display. */
  function rudder(deg) {
    const X = 160, Y = 96, R = 142, Q = 116, S = 1.7, MAX = 35, a = (d) => 180 - d * S; let o = `<path class="band" d="${band(X, Y, R, Q, a(MAX), a(-MAX))}"/>`;
    for (let d = -MAX; d <= MAX; d += 5) { const ten = d % 10 === 0; o += `<path class="tick" d="M${at(X, Y, Q, a(d))}L${at(X, Y, Q + (ten ? 9 : 6), a(d))}"/>`; if (ten) o += `<text class="dg sm" x="${f(X + (R - 8) * Math.sin(rad(a(d))))}" y="${f(Y - (R - 8) * Math.cos(rad(a(d))) + 3.5)}" text-anchor="middle">${Math.abs(d)}</text>`; }
    return `${o}<path class="rud" d="M${at(X, Y, Q - 2, a(deg))}L${at(X, Y, Q - 17, a(deg) - 5)}L${at(X, Y, Q - 17, a(deg) + 5)}Z"/><text class="cap" x="${X}" y="158" text-anchor="middle">RUDDER</text><text class="val" x="${X}" y="182" text-anchor="middle">${deg ? `${Math.abs(deg)}${deg > 0 ? 'R' : 'L'}` : '0'}</text>`;
  }
  const ORDERS = [['1/3', 0, 5], ['2/3', 5, 10], ['STD', 10, 15], ['FULL', 15, 20], ['FLANK', 20, 30]];
  /** Her speed as a bar, the ordered one as a mark beside it; the engine order it belongs to is lit. */
  function ladder(kt, order, trial) {
    const H = 236, Y = (v) => 8 + (30 - v) / 30 * H; let o = `<rect class="well" x="30" y="${Y(30)}" width="14" height="${H}"/><rect class="bar" x="30" y="${f(Y(kt))}" width="14" height="${f(Y(0) - Y(kt))}"/>`;
    for (let v = 0; v <= 30; v++) o += `<path class="sc" d="M48 ${f(Y(v))}h${v % 5 ? 5 : 10}"/>${v % 5 ? '' : `<text class="cap" x="62" y="${f(Y(v) + 4)}">${v}</text>`}`;
    for (const [n, a, b] of ORDERS) o += `<g class="eo ${order > a && order <= b ? 'lit' : ''}"><rect x="84" y="${f(Y(b))}" width="50" height="${f(Y(a) - Y(b))}"/><text x="109" y="${f((Y(a) + Y(b)) / 2 + 4)}" text-anchor="middle">${n}</text></g>`;
    const mark = (v, cls) => `<path class="${cls}" d="M28 ${f(Y(v))}l-13 -6v12z"/>`; return o + mark(order, 'ord') + (trial === undefined ? '' : mark(trial, 'try'));
  }
  return { compass, rudder, ladder, ring };
})();
