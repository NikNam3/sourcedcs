'use strict';

// One PAR scope's SVG (decisions H115, H116; ADR 0123, 0139; crc-sync docs/adr/0190): elevation (feet above TDZE) or
// azimuth (degrees off the course seen from touchdown) against range from touchdown, touchdown at the left, mile marks.
//
// Elevation: the glidepath (the "A" cursor) from TCH over the threshold, the dashed tolerance lines from DA outward, a DA
// tick. Azimuth: the course at 0°, the dashed ±tolerance lines, the heading tick at the top. The shown flight: a magenta
// cross with a trail of TRAIL_DOTS that says where it is going, and an arrowhead at the window's edge when it is past it
// (ADR 0215); another worked flight: a grey diamond with its callsign; other returns: grey squares, no label (the human's ruling Q3: a PAR identifies nobody).
// Red, the cross and never its trail, only above DA outside the controller's tolerance; amber for no plot; an INOP scope orange-red with its reason.

import { azAxisLabel, clampTo, gpHeightFt, niceStep, trailDots } from './par-model.js';

const NS = 'http://www.w3.org/2000/svg';
const COL = Object.freeze({
  grid: '#181e24', faint: '#56616c', ref: '#5f6b76', refDash: '#46505a', plot: '#e58bff',
  other: '#6c7782', danger: '#ff5c5c', attn: '#e0a83c', bad: '#ff8a4c',
});
const PAD = Object.freeze({ L: 44, R: 8, T: 18, B: 16 });
const TRAIL_DOTS = 5;
const TRAIL_CLEAR_PX = 11;    // a trail dot nearer to the cross is under it
const HDG_TICK_SPAN_DEG = 10; // the heading tick's scale: ±10° around the needed heading

function sv(name, attrs, text) {
  const e = document.createElementNS(NS, name);
  for (const k of Object.keys(attrs || {})) e.setAttribute(k, attrs[k]);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The heading tick (H164 FT-Q5, ADR 0139): ±10° around the needed heading, the aircraft's own as a magenta mark. */
function headingTick(g, h, { L, R, T }) {
  if (!h || !h.needed) return;
  const w = Math.min(160, (R - L) * 0.4);
  const xMid = (L + R) / 2;
  const y = T + 4;
  const X = (off) => xMid + (clampTo(off, -HDG_TICK_SPAN_DEG, HDG_TICK_SPAN_DEG) / HDG_TICK_SPAN_DEG) * (w / 2);
  const tick = sv('g', { 'data-par-hdg-scale': '1' });
  tick.appendChild(sv('line', { x1: xMid - w / 2, x2: xMid + w / 2, y1: y, y2: y, stroke: COL.refDash }));
  for (let d = -HDG_TICK_SPAN_DEG; d <= HDG_TICK_SPAN_DEG; d += 5) tick.appendChild(sv('line', { x1: X(d), x2: X(d), y1: y, y2: y + 3, stroke: COL.refDash }));
  tick.appendChild(sv('line', { x1: xMid, x2: xMid, y1: y - 2, y2: y + 8, stroke: COL.ref, 'stroke-width': 1.5, 'data-par-hdg': 'needed' }));
  tick.appendChild(sv('text', { x: xMid, y: y + 18, 'text-anchor': 'middle', fill: COL.faint }, h.needed));
  if (h.offDeg !== null) {
    const off = Math.abs(h.offDeg) > HDG_TICK_SPAN_DEG;
    const x = X(h.offDeg);
    tick.appendChild(sv('path', { d: `M${x} ${y + 1}L${x + 4} ${y + 8}L${x - 4} ${y + 8}Z`, fill: off ? 'none' : COL.plot, stroke: COL.plot,
      'data-par-hdg': 'current', ...(off ? { 'data-clamped': '1' } : {}) }));
  }
  g.appendChild(tick);
}

/** The shown flight's cross; past the window's edge an arrowhead on it, pointing out (`edge` -1 the top, 1 the bottom). */
const cross = (x, y) => `M${x - 6} ${y}H${x + 6}M${x} ${y - 6}V${y + 6}`;
const arrowhead = (x, y, edge) => `M${x - 6} ${y - 7 * edge}L${x} ${y - edge}L${x + 6} ${y - 7 * edge}`;
const diamond = (x, y, s) => `M${x} ${y - s}L${x + s} ${y}L${x} ${y + s}L${x - s} ${y}Z`;

/**
 * @param {{ box: HTMLElement, svg: SVGElement }} scope
 * @param {'el'|'az'} kind
 * @param {object} c { view, values: { tchFt, dhFt, gpaDeg }, rDa, tolElHigh, tolElLow, tolAz, plot, trail, sev, noPlot,
 *   elInop, azInop, reason, headings, others: [{ rangeNm, heightFt, azDeg }], otherFlights: [{ plot, name }] }
 */
export function drawScope(scope, kind, c) {
  const svg = scope.svg;
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const w = Math.max(120, Math.round(scope.box.clientWidth || 600));
  const h = Math.max(60, Math.round(scope.box.clientHeight || (kind === 'el' ? 220 : 150)));
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const { L, T } = PAD;
  const R = w - PAD.R;
  const B = h - PAD.B;
  const v = c.view;
  const lo = kind === 'el' ? 0 : -v.azMaxDeg;
  const hi = kind === 'el' ? v.hMax : v.azMaxDeg;
  const X = (r) => L + (r / v.rMax) * (R - L);
  const Y = (y) => B - ((y - lo) / (hi - lo)) * (B - T);
  const clipId = `par-clip-${kind}`;
  const defs = sv('defs', {});
  const clip = sv('clipPath', { id: clipId });
  clip.appendChild(sv('rect', { x: L, y: T, width: R - L, height: B - T }));
  defs.appendChild(clip);
  const g = sv('g', {});
  const pg = sv('g', { 'clip-path': `url(#${clipId})` });
  svg.append(defs, g, pg);

  const rs = niceStep(v.rMax, 8);
  for (let r = 0; r <= v.rMax + 1e-9; r += rs) {
    g.appendChild(sv('line', { x1: X(r), x2: X(r), y1: T, y2: B, stroke: COL.grid }));
    g.appendChild(sv('text', { x: X(r), y: h - 3, 'text-anchor': r === 0 ? 'start' : 'middle', fill: COL.faint }, r === 0 ? 'TD' : String(+r.toFixed(2))));
  }
  const ys = niceStep(hi - lo, 4);
  for (let y = Math.ceil(lo / ys) * ys; y <= hi + 1e-9; y += ys) {
    g.appendChild(sv('line', { x1: L, x2: R, y1: Y(y), y2: Y(y), stroke: COL.grid }));
    g.appendChild(sv('text', { x: L - 4, y: Y(y) + 3, 'text-anchor': 'end', fill: COL.faint, 'data-par-axis': kind }, kind === 'el' ? String(Math.round(y)) : azAxisLabel(y)));
  }

  const inop = kind === 'el' ? c.elInop : c.azInop;
  scope.box.dataset.inop = inop ? '1' : '';
  if (inop) {
    svg.appendChild(sv('text', { x: (L + R) / 2, y: (T + B) / 2, 'text-anchor': 'middle', fill: COL.bad, 'data-par-inop': kind }, `${kind === 'el' ? 'EL' : 'AZ'} INOP`));
    if (c.reason) svg.appendChild(sv('title', {}, c.reason));
    return;
  }

  const line = (fn, dashed, tag) => {
    const from = dashed ? Math.min(c.rDa, v.rMax) : 0;
    let d = '';
    for (let i = 0; i <= 60; i++) {
      const rr = from + ((v.rMax - from) * i) / 60;
      d += `${i ? 'L' : 'M'}${X(rr).toFixed(1)} ${Y(fn(rr)).toFixed(1)}`;
    }
    pg.appendChild(sv('path', { d, fill: 'none', stroke: dashed ? COL.refDash : COL.ref, 'stroke-width': dashed ? 1 : 1.3,
      'stroke-dasharray': dashed ? '5 4' : 'none', 'data-par-line': tag }));
  };
  const { tchFt, dhFt, gpaDeg } = c.values;
  if (kind === 'el') {
    if (Number.isFinite(gpaDeg)) {
      line((rr) => gpHeightFt(rr, gpaDeg, tchFt), false, 'glidepath');
      line((rr) => gpHeightFt(rr, gpaDeg, tchFt, -c.tolElLow), true, 'tol-low');
      line((rr) => gpHeightFt(rr, gpaDeg, tchFt, c.tolElHigh), true, 'tol-high');
    }
    if (Number.isFinite(dhFt)) {
      const xd = X(c.rDa);
      const yd = Y(dhFt);
      pg.appendChild(sv('line', { x1: xd, x2: xd, y1: yd - 7, y2: yd + 7, stroke: COL.ref, 'data-par-line': 'da' }));
      pg.appendChild(sv('text', { x: xd + 4, y: yd + 15, fill: COL.faint }, 'DA'));
    }
  } else {
    line(() => 0, false, 'course');
    line(() => c.tolAz, true, 'tol-right');
    line(() => -c.tolAz, true, 'tol-left');
    headingTick(g, c.headings, { L, R, T });
  }

  const yOf = (p) => { const y = kind === 'el' ? p.heightFt : p.azDeg; return Number.isFinite(y) ? clampTo(y, lo, hi) : NaN; };
  const ok = (p) => p && Number.isFinite(p.rangeNm) && Number.isFinite(yOf(p));
  for (const o of (c.others || []).filter(ok)) {
    const x = X(o.rangeNm);
    const y = Y(yOf(o));
    pg.appendChild(sv('rect', { x: x - 3, y: y - 3, width: 6, height: 6, fill: COL.other, 'data-par-other': kind }));
  }
  for (const f of (c.otherFlights || []).filter(f => ok(f.plot))) {
    const x = X(f.plot.rangeNm);
    const y = Y(yOf(f.plot));
    pg.appendChild(sv('path', { d: diamond(x, y, 4), fill: COL.other, 'data-par-flight': kind }));
    pg.appendChild(sv('text', { x: x + 6, y: y - 4, fill: COL.other }, f.name));
  }
  if (!ok(c.plot)) return;
  const x = X(c.plot.rangeNm);
  const y = Y(yOf(c.plot));
  const trail = sv('g', { 'data-par-trail': kind });
  const dots = trailDots((c.trail || []).filter(ok)).map(p => [X(p.rangeNm), Y(yOf(p))]).filter(([tx, ty]) => Math.hypot(tx - x, ty - y) > TRAIL_CLEAR_PX);
  for (const [cx, cy] of dots.slice(-TRAIL_DOTS)) trail.appendChild(sv('circle', { cx, cy, r: 1.9, fill: COL.plot, opacity: 0.6 }));
  pg.appendChild(trail);
  const sev = kind === 'el' ? c.sev.el : c.sev.az;
  const value = kind === 'el' ? c.plot.heightFt : c.plot.azDeg;
  const edge = value > hi ? -1 : value < lo ? 1 : 0;
  pg.appendChild(sv('path', {
    d: edge ? arrowhead(x, y, edge) : cross(x, y), fill: 'none', stroke: c.noPlot ? COL.attn : sev === 'danger' ? COL.danger : COL.plot, 'stroke-width': 1.8,
    'data-par-plot': kind, 'data-level': c.noPlot ? 'attn' : (sev || ''), ...(edge ? { 'data-clamped': '1' } : {}),
  }));
}
