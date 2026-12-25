'use strict';
// The two instruments of SHIP, after the helm display on Nimitz and Bush: a white compass band under a fixed line, and the wind over the deck on a ring around the ship.
const ShipGauges = (() => {
  const f = (v) => v.toFixed(1), rad = PL.rad, at = (cx, cy, r, a) => `${f(cx + r * Math.sin(rad(a)))} ${f(cy - r * Math.cos(rad(a)))}`, side = (d) => ((d % 360) + 540) % 360 - 180;
  const band = (cx, cy, r, q, a, b) => `M${at(cx, cy, r, a)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${at(cx, cy, r, b)}L${at(cx, cy, q, b)}A${q} ${q} 0 ${b - a > 180 ? 1 : 0} 0 ${at(cx, cy, q, a)}Z`;
  /** Heading up; `order` is the ordered course. The band is spread: 50 degrees to each side fill it. */
  function compass(h, order) {
    const X = 160, Y = 158, R = 148, Q = 114, S = 1.56, END = 78; let o = `<path class="band" d="${band(X, Y, R, Q, -END, END)}"/>`;
    for (let d = Math.ceil((h - 50) / 2) * 2; d <= h + 50; d += 2) { const a = (d - h) * S, ten = d % 10 === 0; o += `<path class="tick" d="M${at(X, Y, R, a)}L${at(X, Y, R - (ten ? 11 : 6), a)}"/>`; if (ten && Math.abs(a) < END - 5) o += `<text class="dg" transform="translate(${at(X, Y, R - 24, a)}) rotate(${f(a)})" text-anchor="middle">${n3(PL.n360(d))}</text>`; }
    const a = Math.max(7 - END, Math.min(END - 7, side(order - h) * S)); o += `<path class="ord" d="M${at(X, Y, Q - 1, a)}L${at(X, Y, Q - 15, a - 5)}L${at(X, Y, Q - 15, a + 5)}Z"/><path class="lub" d="M${X} ${Y - R - 6}V${Y - Q}"/>`;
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
  return { compass, ring };
})();
