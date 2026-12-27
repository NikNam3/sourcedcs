'use strict';

// How the ship's panels write a value. Pure; unknown is a dash.

export const DASH = '\u2013';
const MINUTE_MS = 60_000;

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
/** 001 to 360. */
export const deg3 = (v) => (isNumber(v) ? String((Math.round(v) + 359) % 360 + 1).padStart(3, '0') : DASH);
export const wholeOf = (v) => (isNumber(v) ? String(Math.round(v)) : DASH);
export const hhmm = (ms) => (isNumber(ms) ? new Date(ms).toISOString().slice(11, 16).replace(':', '') : DASH);
/** Hours and minutes from now, up to the next minute; 0:00 when it is past. */
export function clock(ms) {
  if (!isNumber(ms)) return DASH;
  const m = Math.max(0, Math.ceil(ms / MINUTE_MS));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}
/** The wind along the landing area, and across it with its side. */
export const along = (over) => wholeOf(over?.alongKt);
export function across(over) {
  if (!isNumber(over?.acrossKt)) return DASH;
  const kt = Math.abs(over.acrossKt);
  return `${kt}${kt ? (over.acrossKt > 0 ? 'R' : 'L') : ''}`;
}
/** Hundreds of feet as altitudes are said to jets: 6.5 is thousands. */
export const thousands = (ft) => (isNumber(ft) ? (ft / 1000).toFixed(1) : DASH);
/** Fuel in thousands of pounds. */
export const fuel = (lb) => (isNumber(lb) ? (lb / 1000).toFixed(1) : '');
/** A DCS type as the boards write it: FA18, F14, E2; any other as it is. */
export const shortType = (type) => (/^(FA?-\d+|[A-Z]+-\d+)/.exec(type ?? '')?.[1] ?? type ?? '').replace('-', '');
