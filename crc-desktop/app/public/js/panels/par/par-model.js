'use strict';

// The PAR panel's model (decisions H115, H116, H141; ADR 0123, 0139; crc-sync docs/adr/0190, the `par-picture` frame).
// Pure: it imports nothing and touches no DOM, so the panel draws what this works out and the unit tests read it with no
// browser. Restored from the old panels/efsp/par-model.js, minus the Board: no terminal buttons (the calls are typed on the
// STRIPS command line, ADR 0178 §5), no client value limits or parse (the server checks what is typed), no glidepath
// alert (the human's ruling Q2), no trail filter (the server starts a fresh trail per approach).
//
// What the panel shows is a picture, never an instruction (H115): no required or suggested calls, no cadence. Colour is the
// dark-cockpit rule: grey unless a problem; red outside the controller's tolerance above DA; amber only for no plot for
// 3 s; orange-red for a scope that is INOP. Below DA the pilot decides, so nothing is coloured there (H116). The azimuth
// scope is in degrees only (ADR 0123). The tolerances are the controller's own display settings, not a rule: they colour
// the picture and nothing else.

export const FT_PER_NM = 6076.12;
export const NO_PLOT_MS = 3000;            // amber at 3 s without a plot (H115)
/** The controller's settings' first values (Settings -> PAR): elevation +1° / -0.5° (the lower safe limit, ADR 0123), azimuth ±1°. */
export const PAR_DEFAULTS = Object.freeze({ tolElHighDeg: 1, tolElLowDeg: 0.5, tolAzDeg: 1 });
/** The elevation window's height per mile of range, the same at every zoom: a glidepath always has the same slope on the screen (ADR 0215). */
export const FT_SHOWN_PER_NM = 350;
// The window never changes by itself (ADR 0215), only by the controller's wheel. azMaxDeg: ±2°, twice the tolerance (ADR 0215)
export const DEFAULT_VIEW = Object.freeze({ rMax: 10, hMax: 10 * FT_SHOWN_PER_NM, azMaxDeg: 2 });
export const ZOOM_STEP = 1.15;
export const TRAIL_STEP_NM = 0.2;          // a trail dot per 0.2 NM: closer, and five of them say nothing about the trend
// azMaxDeg: the PAR's coverage is ±15° of the course (crc-sync config/par.json), so the window never opens wider
export const LIMITS = Object.freeze({ rMin: 0.5, rMax: 40, azMinDeg: 0.25, azMaxDeg: 15 });

const RAD = Math.PI / 180;
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const MINUS = '−';

/** The values in force of an approach of the frame, by key: `{ tdzeFt, tchFt, dhFt, gpaDeg }`, null where none. */
export function valuesOf(approach) {
  const out = { tdzeFt: null, tchFt: null, dhFt: null, gpaDeg: null };
  for (const v of approach?.values ?? []) if (Object.hasOwn(out, v.key)) out[v.key] = fin(v.value) ? v.value : null;
  return out;
}

/**
 * The approach the scopes show: the controller's pick while the frame still has it. With none, the one shown before
 * (`keptId`) as long as it has a flight, so an arrival at another field never takes the scopes from the one being talked
 * down; when it has none, the first with a flight, else the first of the same field (the server's order: the end in use).
 * @param {{ shown: string[], taken: string[] }} [others] what the other PAR panels show: a new choice is none of it while there
 *   is another; and what of it is theirs (picked there, or in a panel opened before this one), which this one gives up
 */
export function shownApproach(approaches, pickId, keptId = null, others = { shown: [], taken: [] }) {
  const all = approaches ?? [];
  const has = (a) => a.flights?.length > 0;
  const picked = all.find(a => a.id === pickId);
  if (picked) return picked;
  const free = all.filter(a => !others.shown.includes(a.id));
  const list = free.length ? free : all;
  const kept = all.find(a => a.id === keptId);
  if (kept && has(kept) && !(free.length && others.taken.includes(keptId))) return kept;
  return list.find(has) ?? (kept && list.find(a => a.field === kept.field)) ?? list[0] ?? null;
}

/**
 * The flight the scopes show on an approach: the selected strip's flight when it is worked here, else the controller's pick
 * while it is still worked, else the one nearest touchdown (no plot counts as farthest), ties by flight id.
 */
export function shownFlight(approach, { pick = null, selected = null } = {}) {
  const list = approach?.flights ?? [];
  if (!list.length) return null;
  for (const id of [selected, pick]) { const f = id && list.find(x => x.flightId === id); if (f) return f; }
  const r = (f) => (fin(f.plot?.rangeNm) ? f.plot.rangeNm : Infinity);
  return [...list].sort((a, b) => r(a) - r(b) || (a.flightId < b.flightId ? -1 : 1))[0];
}

/** Glidepath height (ft above TDZE) at a range, offset by `offDeg` (a tolerance line). */
export function gpHeightFt(rangeNm, gpaDeg, tchFt, offDeg = 0) {
  return (fin(tchFt) ? tchFt : 0) + rangeNm * FT_PER_NM * Math.tan((gpaDeg + offDeg) * RAD);
}

/** Range (NM) at which the glidepath reaches DA; inside it no tolerance applies (H116). 0 without a DH or angle. */
export function rangeAtDaNm({ dhFt, tchFt, gpaDeg } = {}) {
  if (!fin(dhFt) || !fin(gpaDeg) || gpaDeg <= 0) return 0;
  return Math.max(0, (dhFt - (fin(tchFt) ? tchFt : 0)) / (FT_PER_NM * Math.tan(gpaDeg * RAD)));
}

/** Outside the controller's tolerance, per axis, above DA only: 'danger' or ''. On a line is inside; an INOP axis is never red. */
export function severity(plot, {
  rDaNm = 0, tolElHighDeg = PAR_DEFAULTS.tolElHighDeg, tolElLowDeg = PAR_DEFAULTS.tolElLowDeg, tolAzDeg = PAR_DEFAULTS.tolAzDeg,
} = {}) {
  const out = { el: '', az: '' };
  if (!plot || !fin(plot.rangeNm) || plot.rangeNm <= rDaNm) return out;
  if (fin(plot.elevDevDeg) && (plot.elevDevDeg > tolElHighDeg + 1e-9 || plot.elevDevDeg < -tolElLowDeg - 1e-9)) out.el = 'danger';
  if (fin(plot.azDeg) && Math.abs(plot.azDeg) > tolAzDeg + 1e-9) out.az = 'danger';
  return out;
}

/** How old the plot is now: its age when the frame left plus the time since it arrived. null with no plot. */
export function plotAgeNow(flight, receivedAtMs, nowMs) {
  if (!flight || !flight.plot) return null;
  const since = fin(receivedAtMs) && fin(nowMs) ? Math.max(0, nowMs - receivedAtMs) : 0;
  return (fin(flight.plotAgeMs) ? flight.plotAgeMs : 0) + since;
}

/**
 * NO PLOT, amber (H115): the plot is 3 s old or more, or there has been none for 3 s since the flight first came. Never
 * while both scopes are INOP: the failure says why there is nothing.
 * @returns {{ amber: boolean, seconds: number|null }}
 */
export function noPlotState(flight, sensor, { receivedAtMs, nowMs, firstSeenMs } = {}) {
  const none = { amber: false, seconds: null };
  if (!flight || (sensor?.elevation === 'INOP' && sensor?.azimuth === 'INOP')) return none;
  if (flight.plot) {
    const age = plotAgeNow(flight, receivedAtMs, nowMs);
    return age >= NO_PLOT_MS ? { amber: true, seconds: Math.floor(age / 1000) } : none;
  }
  return fin(firstSeenMs) && fin(nowMs) && nowMs - firstSeenMs >= NO_PLOT_MS ? { amber: true, seconds: null } : none;
}

/**
 * One wheel step, anchored at touchdown: range and height together, so the picture keeps its geometry (ADR 0215).
 * `vertical` (Shift) on the azimuth scope zooms its angle instead.
 */
export function zoomView(view, scope, vertical, delta) {
  const z = delta > 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
  if (scope === 'az' && vertical) return { ...view, azMaxDeg: clampTo(view.azMaxDeg * z, LIMITS.azMinDeg, LIMITS.azMaxDeg) };
  const rMax = clampTo(view.rMax * z, LIMITS.rMin, LIMITS.rMax);
  return { ...view, rMax, hMax: rMax * FT_SHOWN_PER_NM };
}

const hdg = (d) => (fin(d) ? String(Math.round(d) % 360 || 360).padStart(3, '0') : '');

/**
 * The needed and current headings as text (magnetic, H15). `offDeg` is current − needed the short way round (+ right of
 * the needed heading), null unless both are known; the azimuth scope's heading tick draws it.
 */
export function headingsModel(flight) {
  const h = flight?.headings ?? {};
  const needed = hdg(h.needed);
  const current = hdg(h.current);
  const offDeg = needed && current ? ((h.current - h.needed + 540) % 360) - 180 : null;
  const wind = fin(h.windFromMagnetic) && fin(h.windKt) ? `${hdg(h.windFromMagnetic)}/${Math.round(h.windKt)}` : '';
  const title = needed ? `Final heading in the field wind${wind ? ` (${wind})` : ''}` : 'No field wind';
  return { needed, current, wind, offDeg, title };
}

/** An azimuth axis label: the course is `0°`, otherwise the angle and the side (`0.5°L`, `1°R`). */
export function azAxisLabel(deg) {
  if (!fin(deg) || Math.abs(deg) < 1e-9) return '0°';
  return `${+Math.abs(deg).toFixed(2)}°${deg < 0 ? 'L' : 'R'}`;
}

/**
 * The plots of a trail that become dots: the first in each TRAIL_STEP_NM of range, so a dot stays where it was drawn. The
 * oldest plot is left out: whether it was the first there is not known any more.
 */
export function trailDots(trail) {
  const cell = (p) => Math.floor(p.rangeNm / TRAIL_STEP_NM);
  return (trail ?? []).filter((p, i, all) => i > 0 && cell(p) !== cell(all[i - 1]));
}

/** Where a value is drawn on a scope: clamped to the window's edge (a plot past it stays at the edge, never vanishes). */
export const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** A tick spacing that gives about `target` ticks across `span`. */
export function niceStep(span, target) {
  const raw = span / target;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return p * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10);
}

const SENSOR_REASON = Object.freeze({ NO_TDZE: 'no touchdown zone elevation' });

/** Why a scope is INOP, in words (a tooltip). */
export const sensorReasonText = (reason) => SENSOR_REASON[reason] || (reason ? String(reason) : '');

const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `${MINUS}${Math.abs(n)}` : '0');

/**
 * Everything the readout writes as text, for one flight: only what the scopes do not show (ADR 0215), so no range, no
 * deviation from the glidepath or the course.
 * @param {object} i { flight (the frame's), approach (the frame's), record: { callsign, type, beacon }, noPlot }
 */
export function readoutModel({ flight, approach, record = {}, noPlot = { amber: false, seconds: null } } = {}) {
  const sensor = approach?.sensor ?? {};
  const elInop = sensor.elevation === 'INOP';
  const azInop = sensor.azimuth === 'INOP';
  const p = flight?.plot ?? null;
  const tdze = valuesOf(approach).tdzeFt;
  const alt = p && fin(p.heightFt) && fin(tdze) && !elInop ? Math.round(tdze + p.heightFt) : null;
  return {
    callsign: record.callsign || '', type: record.type || '', beacon: record.beacon || '',
    gs: p && fin(p.gsKt) ? `${Math.round(p.gsKt)} kt` : '—',
    vs: p && fin(p.vsFpm) ? signed(Math.round(p.vsFpm)) : '—',
    alt: alt == null ? '—' : `${alt.toLocaleString('en-US')} ft`,
    elInop, azInop,
    inopReason: elInop || azInop ? sensorReasonText(sensor.reason) : '',
    noPlot: noPlot.amber ? (noPlot.seconds == null ? 'NO PLOT' : `NO PLOT ${noPlot.seconds} s`) : '',
  };
}
