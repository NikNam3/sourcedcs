'use strict';

// The plot of FINAL, measured from a photo of the AN/SPN-46 console: elevation above, azimuth below, one range scale for both, touchdown at the
// left. A line for each mile and each 600 ft, wide near the ship and ever closer; the scale never changes.

import { html, NOTHING } from '../html.js';
import { fixed } from '../dial.js';
import { BALL_NM, FAR_NM, TOLERANCE, wantedFt } from './final-model.js';

const L = 44, R = 640, EL = { top: 34, base: 330 }, AZ = { top: 352, base: 536 }, TRACE = 572;
const HIGH_FT = 3000, WIDE_DEG = 3, LIMITS_NM = 2, TRAIL = 5;

const xOf = (nm) => L + (0.888 * (1 - 0.626 ** Math.max(0, nm)) + 0.012 * nm) * (R - L);
const yOfFt = (ft) => EL.base - (1 - 0.46 ** (Math.max(0, Math.min(HIGH_FT, ft)) / 600)) / (1 - 0.46 ** (HIGH_FT / 600)) * (EL.base - EL.top);
/** The jet flies to the left here, so its right is up. */
const yOfDeg = (deg) => (AZ.top + AZ.base) / 2 - Math.max(-WIDE_DEG, Math.min(WIDE_DEG, deg)) / WIDE_DEG * (AZ.base - AZ.top) / 2;

export const words = (x, y, text, cls = '', anchor = 'start') => html`<text class="${cls}" x="${fixed(x)}" y="${fixed(y)}" text-anchor="${anchor}">${text}</text>`;
const line = (d, cls = 'gd') => html`<path class="${cls}" d="${d}"/>`;
const curve = (yOf, far = FAR_NM) => line(`M${Array.from({ length: 91 }, (_, i) => { const nm = far * (i / 90) ** 2; return `${fixed(xOf(nm))} ${fixed(yOf(nm))}`; }).join('L')}`, 'ln');

const GRID = html`${line(`M${L} ${EL.top}H${R}V${EL.base}H${L}ZM${L} ${AZ.top}H${R}V${AZ.base}H${L}Z`)}
  ${Array.from({ length: FAR_NM - 1 }, (_, i) => line(`M${fixed(xOf(i + 1))} ${EL.top}V${EL.base}M${fixed(xOf(i + 1))} ${AZ.top}V${AZ.base}`))}
  ${[0, 1, 2, 3, 4, 5, 10].map(nm => words(xOf(nm), AZ.base + 15, nm || 'TD', 'sc', 'middle'))}
  ${[600, 1200, 1800, 2400].map(ft => html`${line(`M${L} ${fixed(yOfFt(ft))}H${R}`)}${ft > 1800 ? NOTHING : words(L - 6, yOfFt(ft) + 4, ft, 'sc', 'end')}`)}
  ${[-2, 2].map(deg => html`${line(`M${L} ${fixed(yOfDeg(deg))}H${R}`)}${words(L - 6, yOfDeg(deg) + 4, `${Math.abs(deg)}${deg > 0 ? 'R' : 'L'}`, 'sc', 'end')}`)}
  ${curve(nm => yOfFt(wantedFt(nm, TOLERANCE.high)), LIMITS_NM)}${curve(nm => yOfFt(wantedFt(nm, -TOLERANCE.low)), LIMITS_NM)}${curve(nm => yOfFt(wantedFt(nm)))}
  ${curve(() => yOfDeg(TOLERANCE.az), LIMITS_NM)}${curve(() => yOfDeg(-TOLERANCE.az), LIMITS_NM)}${curve(() => yOfDeg(0))}
  ${line(`M${fixed(xOf(BALL_NM))} ${fixed(yOfFt(wantedFt(BALL_NM)) - 7)}v14M${fixed(xOf(BALL_NM))} ${fixed(yOfDeg(0) - 7)}v14`, 'ln')}`;

/** The echo along the beam, as on the console: the pulse going out at the left, a peak where a jet is. */
function trace(jets) {
  const peak = (x, at, high) => high * Math.exp(-(((x - at) / 5) ** 2)), points = [];
  for (let x = L - 8; x <= R; x += 2) points.push(`${x} ${fixed(TRACE - Math.max(peak(x, L, 16), ...jets.map(j => peak(x, xOf(j.nm), 11))))}`);
  return line(`M${points.join('L')}`, 'tc');
}

/** One jet on one of the two plots; the followed one with its cross and where it was. The number stands on the far side of the line it is to hold. */
function blip(jet, { y, aim, trail, isBad, isMain, isMine }) {
  const x = xOf(jet.nm), isFar = x > R - 46, was = isMain ? trail.filter(([px, py]) => Math.hypot(px - x, py - y) > 11).slice(-TRAIL) : [];
  return html`<g class="${isMine && !isMain ? 'own' : ''}"${isMine && !isMain ? html` data-a="follow" data-v="${jet.id}"` : NOTHING}><circle class="hit" cx="${fixed(x)}" cy="${fixed(y)}" r="15"/>${was.map(([px, py]) => html`<circle class="tr" cx="${fixed(px)}" cy="${fixed(py)}" r="1.8"/>`)}
    <rect class="bl ${isMine ? '' : 'ot'}" x="${fixed(x - 8)}" y="${fixed(y - 3)}" width="16" height="6" rx="3" transform="rotate(-6 ${fixed(x)} ${fixed(y)})"/>${isMain ? line(`M${fixed(x - 11)} ${fixed(y)}h22M${fixed(x)} ${fixed(y - 11)}v22`, `hl ${isBad ? 'rd' : ''}`) : NOTHING}
    ${words(isFar ? x - 13 : x + 13, y > aim + 1 ? y + 18 : y - 9, jet.side, isMine ? 'sn' : 'sn ot', isFar ? 'end' : 'start')}</g>`;
}

/** @param {object[]} jets final-model.js jetsOnFinal @param {{ main: object|null, isMine: (jet) => boolean }} o */
export function plot(jets, { main, isMine }) {
  const drawn = [...jets].sort((a, b) => (a === main) - (b === main)).map((jet) => {
    const same = { isMain: jet === main, isMine: isMine(jet) };
    return html`${blip(jet, { ...same, y: yOfFt(jet.ft), aim: yOfFt(wantedFt(jet.nm)), isBad: jet.isHigh, trail: jet.trail.map(p => [xOf(p.nm), yOfFt(p.ft)]) })}
      ${blip(jet, { ...same, y: yOfDeg(jet.deg), aim: yOfDeg(0), isBad: jet.isWide, trail: jet.trail.map(p => [xOf(p.nm), yOfDeg(p.deg)]) })}`;
  });
  return html`${GRID}${trace(jets)}${drawn}`;
}
