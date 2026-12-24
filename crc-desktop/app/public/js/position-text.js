'use strict';

// A latitude or a longitude as a chart has it, `N36 58.0`, and what a controller types for one: that, or plain degrees. Pure, and a leaf.

const LETTERS = { lat: 'NS', lon: 'EW' }, MOST = { lat: 90, lon: 180 };

/** @param {'lat'|'lon'} axis @param {number|null|undefined} degrees */
export function axisText(axis, degrees) {
  if (!Number.isFinite(degrees)) return '';
  const tenths = Math.round(Math.abs(degrees) * 600), whole = Math.floor(tenths / 600);
  return `${LETTERS[axis][degrees < 0 ? 1 : 0]}${String(whole).padStart(axis === 'lat' ? 2 : 3, '0')} ${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
}

/** @returns {number|null} degrees, or null when it is no such value */
export function typedAxis(axis, text) {
  const t = text.trim().toUpperCase();
  const m = t.match(/^([NSEW])?\s*(-)?(\d{1,3}(?:\.\d+)?)(?:[\s°]+(\d{1,2}(?:\.\d+)?)['′]?)?°?$/);
  if (!m) return null;
  const [, letter, minus, whole, minutes] = m;
  if ((letter && !LETTERS[axis].includes(letter)) || (letter && minus) || Number(minutes) >= 60 || (minutes && whole.includes('.'))) return null;
  const size = Number(whole) + Number(minutes ?? 0) / 60;
  return size > MOST[axis] ? null : letter === LETTERS[axis][1] || minus ? -size : size;
}
