'use strict';

// The aircraft on a Ground map (docs/adr/0201): which it shows, which way each one points, its trail and its label. Pure but for the
// headings, which are remembered: an aircraft that stops still points where it was going.

import { haversineM, bearingDeg } from '../geo.js';
import { atcBlockLines, atcType, trackName } from '../track-label.js';

export const TARGET_COLOUR = '#fff249';
export const TRAIL_COLOURS = ['#00dbdb', '#00a0a0', '#006a6a', '#004848', '#003232'];
/** The ground a label stands on: departures, arrivals, everything else. */
const BOX = { outbound: '#000090', inbound: '#4a2414', other: '#3a3a3a' };
export const boxColour = (flow) => BOX[flow] ?? BOX.other;

const PATTERN_FT = 3500; // above the airfield, over the top of its control zone: what flies higher only passes over
const MOVED_M = 4;       // less is the jitter of a parked one

/** @param {object} t the contact @param {number} elevFt the airfield's */
export const groundShows = (t, elevFt) => t.onGround || t.altitude?.source !== 'MODE_C' || t.altitude.ft <= elevFt + PATTERN_FT;

const headings = new Map();
/** Degrees true, or null for one that has not moved since it was first seen. */
export function groundHeading(id, hist, t) {
  const now = { lat: t.lat, lon: t.lon };
  const from = [...hist].reverse().find(p => haversineM(p.lat, p.lon, now.lat, now.lon) >= MOVED_M);
  const still = hist.length > 1 && haversineM(hist.at(-2).lat, hist.at(-2).lon, hist.at(-1).lat, hist.at(-1).lon) < MOVED_M;
  if (from && !still) headings.set(id, bearingDeg(from.lat, from.lon, now.lat, now.lon));
  return headings.get(id) ?? null;
}

const seg = (text, color = null, blink = false) => ({ text, color, blink });
const spaced = (parts) => parts.flatMap((s, i) => (i ? [seg(' '), s] : [s]));

/** The label: the callsign; of an arrival, and under the pointer, the type too. What nobody has a flight for has one under the pointer only. */
export function groundBlockLines(t, v, info, opened = false) {
  if (v.kind === 'NONE' || v.kind === 'LDB') return opened || v.line0.length ? atcBlockLines(t, v, info) : [];
  const warnings = v.line0.length ? [spaced(v.line0.map(i => seg(i.text, i.color, i.blink)))] : [];
  const name = spaced([seg(trackName(t), info.highlight || null), v.recipient && seg(`→${v.recipient}`)].filter(Boolean));
  const type = (opened || info.flow === 'inbound') && atcType(t);
  return [...warnings, name, ...(type ? [[seg(type)]] : [])];
}
