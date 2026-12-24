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
export const PHI = 0.618;                  // the golden-ratio point the autoscale keeps the track at (H115)
export const AUTOSCALE_FLOOR_NM = 10;      // autoscale shrinks the window down to 10 NM and stops there
export const NO_PLOT_MS = 3000;            // amber at 3 s without a plot (H115)
/** The controller's settings' first values (Settings -> PAR): elevation +1° / -0.5° (the lower safe limit, ADR 0123), azimuth ±1°. */
export const PAR_DEFAULTS = Object.freeze({ tolElHighDeg: 1, tolElLowDeg: 0.5, tolAzDeg: 1, autoscale: true });
// azMaxDeg: the azimuth window is fixed at ±3° (H164 FT-Q7 c, ADR 0139) until the controller zooms it with Shift+wheel
export const DEFAULT_VIEW = Object.freeze({ rMax: 10, hMax: 3500, azMaxDeg: 3 });
export const ZOOM_STEP = 1.15;
// azMaxDeg: the PAR's coverage is ±15° of the course (crc-sync config/par.json), so the window never opens wider
export const LIMITS = Object.freeze({ rMin: 0.5, rMax: 40, hMin: 150, azMinDeg: 0.25, azMaxDeg: 15 });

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

/** The window that keeps the track at the golden-ratio point, never under 10 NM (H115); the azimuth window is not autoscaled. */
export function autoscaleView(plot, { gpaDeg, tchFt, azMaxDeg = DEFAULT_VIEW.azMaxDeg } = {}) {
  const r = plot && fin(plot.rangeNm) ? Math.max(0, plot.rangeNm) : 0;
  const rMax = Math.max(AUTOSCALE_FLOOR_NM, r / PHI);
  const gpa = fin(gpaDeg) ? gpaDeg : 0;
  const hTrack = plot && fin(plot.heightFt) ? plot.heightFt : gpHeightFt(r, gpa, tchFt);
  const hMax = Math.max(gpHeightFt(rMax, gpa, tchFt) * 1.08, hTrack / PHI, LIMITS.hMin);
  return { rMax, hMax, azMaxDeg: fin(azMaxDeg) ? azMaxDeg : DEFAULT_VIEW.azMaxDeg };
}

/** A Shift+wheel on the azimuth scope zooms only the azimuth window, which autoscale leaves alone: it does not pause it (ADR 0139). */
export function zoomPausesAutoscale(scope, vertical) {
  return !(scope === 'az' && vertical);
}

/** One wheel step, anchored at touchdown. `vertical` (Shift) zooms this scope's height or angle, else the range of both. */
export function zoomView(view, scope, vertical, deltaY) {
  const z = deltaY > 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
  const v = { ...view };
  if (vertical) {
    if (scope === 'el') v.hMax = Math.max(LIMITS.hMin, v.hMax * z);
    else v.azMaxDeg = Math.min(LIMITS.azMaxDeg, Math.max(LIMITS.azMinDeg, v.azMaxDeg * z));
  } else {
    v.rMax = Math.min(LIMITS.rMax, Math.max(LIMITS.rMin, v.rMax * z));
  }
  return v;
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
 * Everything the readout writes as text, for one flight.
 * @param {object} i { flight (the frame's), approach (the frame's), record: { callsign, type, beacon }, sev, noPlot }
 */
export function readoutModel({ flight, approach, record = {}, sev = { el: '', az: '' }, noPlot = { amber: false, seconds: null } } = {}) {
  const sensor = approach?.sensor ?? {};
  const elInop = sensor.elevation === 'INOP';
  const azInop = sensor.azimuth === 'INOP';
  const p = flight?.plot ?? null;
  const tdze = valuesOf(approach).tdzeFt;
  const range = p && fin(p.rangeNm) ? (p.rangeNm < 0 ? `${MINUS}${Math.abs(p.rangeNm).toFixed(1)}` : p.rangeNm.toFixed(1)) : '—';
  const elFt = p && fin(p.elevDevFt) && !elInop ? Math.round(p.elevDevFt) : null;
  const elDeg = p && fin(p.elevDevDeg) && !elInop ? Math.round(p.elevDevDeg * 10) / 10 : null;
  const azDeg = p && fin(p.azDeg) && !azInop ? Math.sign(p.azDeg) * Math.round(Math.abs(p.azDeg) * 10) / 10 : null;
  const alt = p && fin(p.heightFt) && fin(tdze) && !elInop ? Math.round(tdze + p.heightFt) : null;
  return {
    callsign: record.callsign || '', type: record.type || '', beacon: record.beacon || '',
    gs: p && fin(p.gsKt) ? `${Math.round(p.gsKt)} kt` : '—',
    vs: p && fin(p.vsFpm) ? signed(Math.round(p.vsFpm)) : '—',
    range,
    // `EL 0.2° ↑ 35 ft`: the angle off the glidepath and the feet, above ↑ or below ↓
    el: elFt == null ? '—' : `${Math.abs(elDeg ?? 0).toFixed(1)}° ${elFt > 0 ? '↑' : elFt < 0 ? '↓' : ''} ${Math.abs(elFt)} ft`.replace(/\s+/g, ' '),
    az: azDeg == null ? '—' : `${Math.abs(azDeg).toFixed(1)}°${azDeg < 0 ? ' L' : azDeg > 0 ? ' R' : ''}`,
    alt: alt == null ? '—' : `${alt.toLocaleString('en-US')} ft`,
    elSev: elInop ? '' : sev.el,
    azSev: azInop ? '' : sev.az,
    elInop, azInop,
    inopReason: elInop || azInop ? sensorReasonText(sensor.reason) : '',
    noPlot: noPlot.amber ? (noPlot.seconds == null ? 'NO PLOT' : `NO PLOT ${noPlot.seconds} s`) : '',
  };
}
