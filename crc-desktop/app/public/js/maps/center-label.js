'use strict';

// The Center map's label, EuroScope's (docs/adr/0200): somebody else's flight has its callsign and level; mine also where
// it goes and what it is cleared to; the one under the pointer all of it. The same views and segments as the STARS block (track-label.js atcBlockLines). Pure.

import { atcAltitude, atcBlockLines, atcType, assignedPreviewText, receivedCodeText, remarksColor, remarksLabelText, trackIsIdent, trackName } from '../track-label.js';

const seg = (text, color = null, blink = false) => ({ text, color, blink });
const threes = (n) => String(n).padStart(3, '0');
const level = (ft) => threes(Math.round(ft / 100));
const CLIMB_FPM = 300;
const SAME_LEVEL_FT = 200;
const spaced = (parts) => parts.flatMap((s, i) => (i ? [seg(' '), s] : [s]));

const trend = (fpm) => (fpm > CLIMB_FPM ? '↑' : fpm < -CLIMB_FPM ? '↓' : '');

/** The cleared level while the flight is not at it; `always`, also then. */
function clearedLevel(assigned, currentFt, always) {
  if (!assigned) return '';
  if (assigned.altPreview) return assignedPreviewText(assigned);
  if (assigned.altBlock) return `${level(assigned.altBlock.lowFt)}B${level(assigned.altBlock.highFt)}`;
  if (!Number.isFinite(assigned.altFt)) return '';
  return !always && Number.isFinite(currentFt) && Math.abs(assigned.altFt - currentFt) <= SAME_LEVEL_FT ? '' : level(assigned.altFt);
}

/** What the flight is cleared to. Opened, every place of the line stands, an empty one as dashes, and the assigned code. */
function clearedLine(t, info, opened) {
  const empty = (dashes) => (opened ? dashes : '');
  const current = t.altitude?.source === 'MODE_C' ? t.altitude.ft : null;
  const received = info.assignedCode && t.label?.callsign ? receivedCodeText(t, info.assignedCode) : '';
  const { hdg } = info.assigned ?? {};
  return spaced([
    received && seg(received, info.receivedFlash || null, !!info.receivedFlash),
    seg(clearedLevel(info.assigned, current, opened) || empty('---')),
    seg(Number.isFinite(hdg) ? `H${threes(Math.round(hdg) % 360)}` : empty('H---')),
    seg(info.speedText || empty('S---')),
    info.atpa && seg(info.atpa.text, info.atpa.color),
    seg(opened && info.assignedCode ? `A${info.assignedCode}` : ''),
  ].filter(s => s && s.text));
}

/**
 * @param {object} t the contact @param {object} v atc-scope.js's view of it
 * @param {object} info what the STARS block takes, and `speedText` ('S250'), `next` (a fix), `destination`, `fpm`
 * @param {boolean} [opened] the pointer is on it: everything there is to read, whoever has the flight
 * @returns {Array<Array<{ text: string, color: string|null, blink: boolean }>>}
 */
export function centerBlockLines(t, v, info, opened = false) {
  if (v.kind === 'LDB' && opened) return [...atcBlockLines(t, v, info), [seg([trend(info.fpm), `N${Math.round(info.speedKt)}`].filter(Boolean).join(' '))]];
  if (v.kind === 'NONE' || v.kind === 'LDB') return atcBlockLines(t, v, info);
  const warnings = v.line0.length ? [spaced(v.line0.map(i => seg(i.text, i.color, i.blink)))] : [];
  const now = v.coast ? 'CST' : atcAltitude(t) || '---';
  const ident = trackIsIdent(t) ? [seg('ID', null, true)] : [];
  const name = seg(trackName(t), info.highlight || null);
  if (v.kind === 'PDB' && !opened) return [...warnings, [name], spaced([seg(now + trend(info.fpm)), ...ident])];

  const first = spaced([name, ...v.l1Suffix.map(i => seg(i.text, i.color || null, !!i.blink)), seg(v.recipient && `→${v.recipient}`), seg(atcType(t))].filter(s => s.text));
  const going = [now + trend(info.fpm), info.next, `N${Math.round(info.speedKt)}`, info.destination].filter(Boolean).join(' ');
  const second = spaced([seg(going), ...ident, ...(t.ssr?.duplicate ? [seg('DB', info.white || null)] : [])]);
  const cleared = clearedLine(t, info, opened);
  const remarks = remarksLabelText(info.remarks);
  return [...warnings, first, second, ...(cleared.length ? [cleared] : []), ...(remarks ? [[seg(remarks, remarksColor())]] : [])];
}
