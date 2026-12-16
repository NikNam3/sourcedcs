'use strict';

// Vertical limits of airspaces and booked blocks (docs/wip/DES-AIRSPACE.md §3.1, §6.2). A Limit is the SOT's
// `{ value, unit }`, `MSL` and `AGL` in feet, `FL` in hundreds of feet, or null: the surface as a floor, no upper limit as a
// ceiling. A Band is `{ floor, ceiling }`. Pure.

const open = (limit) => limit === null || limit === undefined;

/**
 * @param {Limit} limit
 * @param {{ openFt: number, groundFt?: number }} how what a null limit is; the ground under an AGL one (unknown: sea level, ADR 0118)
 * @returns {number} feet
 */
function limitFt(limit, { openFt, groundFt = 0 }) {
  if (open(limit)) return openFt;
  if (limit.unit === 'FL') return limit.value * 100;
  return limit.unit === 'AGL' ? (groundFt ?? 0) + limit.value : limit.value;
}

/** Is `altFt` in the band? Its edges are in it; no altitude is in no band. */
function inBand(altFt, { floor, ceiling }, groundFt) {
  if (!Number.isFinite(altFt)) return false;
  return altFt >= limitFt(floor, { openFt: -Infinity, groundFt }) && altFt <= limitFt(ceiling, { openFt: Infinity, groundFt });
}

/** The band in feet for comparing it with another, as the SOT does: an AGL floor is the surface, an AGL ceiling unlimited. */
function bandFt({ floor, ceiling }) {
  return { lo: floor?.unit === 'AGL' ? 0 : limitFt(floor, { openFt: 0 }), hi: ceiling?.unit === 'AGL' ? Infinity : limitFt(ceiling, { openFt: Infinity }) };
}

/** Do two bands meet? A shared edge does. */
function bandsMeet(a, b) {
  const [p, q] = [bandFt(a), bandFt(b)];
  return p.lo <= q.hi && q.lo <= p.hi;
}

function limitText(limit, none) {
  if (open(limit)) return none;
  if (limit.unit === 'FL') return `FL${String(limit.value).padStart(3, '0')}`;
  return limit.unit === 'AGL' ? `${limit.value} AGL` : String(limit.value);
}

/** "5000–15000", "GND–FL120", "500 AGL–5000", "GND–UNL". */
const bandText = ({ floor, ceiling }) => `${limitText(floor, 'GND')}–${limitText(ceiling, 'UNL')}`;

const FLOOR_OPEN = ['GND', 'SFC'];
const CEILING_OPEN = ['UNL'];

/** One typed limit: `050` hundreds of feet, `5000` feet, `FL150`; undefined when it is none. */
function readLimit(word, openWords, transitionAltFt) {
  if (openWords.includes(word)) return null;
  const level = /^FL(\d{3})$/.exec(word);
  if (level) return { value: Number(level[1]), unit: 'FL' };
  if (!/^\d{3,5}$/.test(word)) return undefined;
  const ft = word.length === 3 ? Number(word) * 100 : Number(word);
  const isLevel = Number.isFinite(transitionAltFt) && ft >= transitionAltFt && ft % 100 === 0;
  return isLevel ? { value: ft / 100, unit: 'FL' } : { value: ft, unit: 'MSL' };
}

/**
 * A typed block: `090B180`, `050 150`, `5000-FL150`, `GND-050`.
 * @param {string} text
 * @param {number|null} transitionAltFt the theater's; null writes feet
 * @returns {{ floor: Limit, ceiling: Limit } | { refusal: 'BAD_BLOCK', detail: string }}
 */
function readBlock(text, transitionAltFt) {
  const typed = text.trim().toUpperCase();
  const words = typed.replace(/^(\d{3})B(\d{3})$/, '$1 $2').split(/[\s–-]+/);
  const bad = { refusal: 'BAD_BLOCK', detail: `not a block: ${typed}` };
  if (words.length !== 2) return bad;
  const floor = readLimit(words[0], FLOOR_OPEN, transitionAltFt);
  const ceiling = readLimit(words[1], CEILING_OPEN, transitionAltFt);
  if (floor === undefined || ceiling === undefined) return bad;
  const { lo, hi } = bandFt({ floor, ceiling });
  return lo < hi ? { floor, ceiling } : bad;
}

module.exports = { limitFt, inBand, bandFt, bandsMeet, bandText, readBlock };
