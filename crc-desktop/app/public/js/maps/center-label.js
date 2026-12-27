'use strict';

// The Center map's label, EuroScope's, and the opened label of an Approach map (docs/adr/0200, 0203): somebody else's flight has its callsign and level; mine also where
// it goes, who has the airspace it flies into and what it is cleared to; the one under the pointer all of it, where a value with a `field`
// can be clicked to change it (label-fields.js). The same views and segments as the STARS block (track-label.js atcBlockLines). Pure.

import { ON_FREQUENCY_MARK, atcAltitude, atcBlockLines, atcType, assignedPreviewText, receivedCodeText, remarksColor, remarksLabelText, trackIsIdent, trackName } from '../track-label.js';

const seg = (text, color = null, blink = false) => ({ text, color, blink });
const valued = (field, text, color = null) => ({ ...seg(text, color), field });
const threes = (n) => String(n).padStart(3, '0');
const level = (ft) => threes(Math.round(ft / 100));
const CLIMB_FPM = 300;
const SAME_LEVEL_FT = 200;
const spaced = (parts) => parts.flatMap((s, i) => (i ? [seg(' '), s] : [s]));

export const trend = (fpm) => (fpm > CLIMB_FPM ? '↑' : fpm < -CLIMB_FPM ? '↓' : '');

/** The cleared level while the flight is not at it; `always`, also then. */
export function clearedLevel(assigned, currentFt, always) {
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
    valued('vertical', clearedLevel(info.assigned, current, opened) || empty('---')),
    ...(info.crossings ?? []).map(text => valued('vertical', text)),
    valued('heading', Number.isFinite(hdg) ? `H${threes(Math.round(hdg) % 360)}` : empty('H---')),
    valued('speed', info.speedText || empty('S---')),
    info.atpa && seg(info.atpa.text, info.atpa.color),
    seg(opened && info.assignedCode ? `A${info.assignedCode}` : ''),
  ].filter(s => s && s.text));
}

/**
 * @param {object} t the contact @param {object} v atc-scope.js's view of it
 * @param {object} info what the STARS block takes, and `speedText` ('S250'), `next` (a fix), `nextPosition` (who has the airspace it
 *   flies into), `crossings` ('120@KEMER'), `destination`, `fpm`, `side` (the side number of a ship's aircraft, said instead of its callsign)
 * @param {boolean} [opened] the pointer is on it: everything there is to read, whoever has the flight
 * @returns {Array<Array<{ text: string, color: string|null, blink: boolean, field?: string }>>}
 */
export function centerBlockLines(t, v, info, opened = false) {
  if (v.kind === 'LDB' && opened) return [...atcBlockLines(t, v, info), [seg([trend(info.fpm), `N${Math.round(info.speedKt)}`].filter(Boolean).join(' '))]];
  if (v.kind === 'NONE' || v.kind === 'LDB') return atcBlockLines(t, v, info);
  const warnings = v.line0.length ? [spaced(v.line0.map(i => seg(i.text, i.color, i.blink)))] : [];
  const now = v.coast ? 'CST' : atcAltitude(t) || '---';
  const ident = trackIsIdent(t) ? [seg('ID', null, true)] : [];
  const name = valued('callsign', !info.side ? trackName(t) : opened ? `${trackName(t)} ${info.side}` : info.side, info.highlight || null);
  const rules = info.rulesMark ? [seg(info.rulesMark)] : [];
  const here = info.onFrequency ? [seg(ON_FREQUENCY_MARK)] : [];
  if (v.kind === 'PDB' && !opened) return [...warnings, [...here, ...spaced([name, ...rules])], spaced([seg(now + trend(info.fpm)), ...ident])];

  const toward = v.recipient ? `→${v.recipient}` : info.nextPosition || (opened ? '--' : '');
  const first = [...here, ...spaced([name, ...rules, ...v.l1Suffix.map(i => seg(i.text, i.color || null, !!i.blink)), valued('next', toward), seg(atcType(t))].filter(s => s.text))];
  const going = [seg(now + trend(info.fpm)), valued('direct', info.next || (opened ? '---' : '')), seg(`N${Math.round(info.speedKt)}`), seg(info.destination ?? '')];
  const second = spaced([...going.filter(s => s.text), ...ident, ...(t.ssr?.duplicate ? [seg('DB', info.white || null)] : [])]);
  const cleared = clearedLine(t, info, opened);
  const remarks = remarksLabelText(info.remarks);
  return [...warnings, first, second, ...(cleared.length ? [cleared] : []), ...(remarks ? [[seg(remarks, remarksColor())]] : [])];
}
