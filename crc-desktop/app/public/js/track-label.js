// What a contact is called and how its data block reads (crc-sync's
// docs/adr/0059).
//
// crc-sync sends a contact as its controller's sensors know it: a position,
// and only if a sensor could know them, a transponder code, an altitude, a
// datalink report, and who it is (its flight, a tag, or its track number).
// This file is the ONLY place that turns that into text. The map's data
// block, the track panel, the bind picker and the correlation badge all ask
// here, so a change to how a contact is named is one change.
//
// Wire shape (crc-sync/src/surveillance/presentation.js):
//   { id, lat, lon, domain: 'AIR'|'SEA' (ground vehicles are never sent, crc-sync docs/adr/0121), onGround, illuminatedAt, sources,
//     iffState, iffOverride,
//     label: { callsign, source: 'FLIGHT_DATA'|'DATALINK'|'TAG'|null, tag, trackNumber },
//     type, ssr: { code, ident, emergency } | null,
//     altitude: { ft, ref: 'QNH'|'STD', source: 'MODE_C'|'RADAR'|'DATALINK' } | null,
//     dl: { lock } | null }

import { aircraftTypes } from './picture.js';
import { EMERGENCY_COLOURS } from './colours.js';
import { settings } from './settings.js';
import { isAltitudeLimit, limitFt, limitTrend } from './altitude-limit.js';

const EMERGENCY_TAG = { HIJACK: 'HIJ', RADIO: 'RDF', GENERAL: 'EMR', LOST_LINK: 'LLK', INTERCEPT: 'INT' };

function _settings() {
  return settings || {};
}

/** Emergency colours, from the user's settings. */
export function emergencyColor(kind) {
  if (kind === 'HIJACK')  return EMERGENCY_COLOURS.hijack;
  if (kind === 'RADIO')   return EMERGENCY_COLOURS.radio;
  if (kind === 'GENERAL' || kind === 'LOST_LINK' || kind === 'INTERCEPT') return EMERGENCY_COLOURS.general;
  return '';
}

export function isAir(t)    { return !!t && t.domain === 'AIR'; }

// ── Remarks on the data block (docs/adr/0165) ─────────────────────────────
// The owner's Strip remarks (Block 9E / M8, filed.remarks) as the block's last line, in their own colour.

/** How many characters of the remarks a data block carries. */
export const REMARKS_LABEL_CHARS = 20;
export const REMARKS_DEFAULT_COLOR = '#c49cff';

/** The remarks line: whitespace folded onto one line, the first REMARKS_LABEL_CHARS characters. '' for none. */
export function remarksLabelText(remarks) {
  const line = String(remarks == null ? '' : remarks).replace(/\s+/g, ' ').trim();
  return Array.from(line).slice(0, REMARKS_LABEL_CHARS).join('').trimEnd();
}

/** The remarks line's colour, from the user's settings. */
export function remarksColor() {
  return _settings().colRemarks || REMARKS_DEFAULT_COLOR;
}

/** The contact's name: its flight, datalink name or tag; else its code; else its track number. */
export function trackName(t) {
  if (!t) return '';
  const label = t.label || {};
  return label.callsign || (t.ssr && t.ssr.code) || label.trackNumber || '';
}

/** The contact's own reference, never its flight's callsign: its code, else its track number. */
export function trackRef(t) {
  if (!t) return '';
  return (t.ssr && t.ssr.code) || (t.label && t.label.trackNumber) || String(t.id);
}

export function trackEmergency(t) { return (t && t.ssr && t.ssr.emergency) || null; }
export function trackIsIdent(t)   { return !!(t && t.ssr && t.ssr.ident); }

/**
 * The received beacon code as a data block shows it beside a name: only when it
 * is not the code the flight was assigned. JO 7110.65BB ¶5-4-6 e NOTE: "When the
 * beacon code received from the aircraft does not match the computer assigned
 * beacon code, the code received (ERAM, MEARTS) or the site-adapted code …
 * (STARS) will be displayed in the data block. When the aircraft changes to the
 * computer assigned code, the code is automatically removed from the data block."
 * A contact with no assigned code (no flight, or a flight with none) shows what
 * it squawks: nothing matches it. '' when it squawks nothing.
 * @param {string|null} [assignedCode]  the correlated flight's `identity.beaconAssigned`
 */
export function receivedCodeText(t, assignedCode) {
  const code = t && t.ssr && t.ssr.code;
  if (!code) return '';
  return assignedCode && String(assignedCode) === String(code) ? '' : code;
}

/**
 * The code line of the data block: an emergency always; otherwise the received
 * code, but only when a callsign already names the contact (else the code IS
 * the name, on the first line) and only when it is not the assigned code
 * (receivedCodeText).
 * @param {string|null} [assignedCode]  the correlated flight's assigned code
 * @returns {{text:string, color:string|null}}
 */
export function trackCodeTag(t, assignedCode = null) {
  const em = trackEmergency(t);
  if (em) return { text: EMERGENCY_TAG[em], color: emergencyColor(em) };
  const code = t && t.label && t.label.callsign ? receivedCodeText(t, assignedCode) : '';
  return { text: code, color: null };
}

// An altitude a transponder did not report is marked, so a controller can
// tell a radar's height estimate or a datalink report from Mode C.
const ALT_MARK = { MODE_C: '', RADAR: '*', DATALINK: 'L' };
const ALT_SOURCE_WORD = { MODE_C: 'Mode C', RADAR: 'radar height', DATALINK: 'datalink' };

/** '180' — hundreds of feet, as a data block writes it. '' when no sensor gives one. */
export function altitudeShort(t) {
  const a = t && t.altitude;
  if (!a) return '';
  return String(Math.round(a.ft / 100)).padStart(3, '0') + ALT_MARK[a.source];
}

/**
 * The carrier map's label (decisions H117: side numbers only in the carrier regime): '201 012' — the side number typed on the
 * flight's Strip and the altitude in hundreds of feet. A contact with no side number is named as everywhere else.
 */
export function sideAltText(t, sideNumber) {
  const name = sideNumber || trackName(t);
  return [name, altitudeShort(t)].filter(Boolean).join(' ');
}

/** 'FL180' or '4,500 ft', for the track panel. */
export function altitudeText(ft, ref) {
  if (!Number.isFinite(ft)) return '—';
  return ref === 'STD'
    ? `FL${String(Math.round(ft / 100)).padStart(3, '0')}`
    : `${Math.round(ft).toLocaleString('en-US')} ft`;
}

/** The track panel's altitude: value and where it came from, or '—'. */
export function altitudeLong(t) {
  const a = t && t.altitude;
  if (!a) return '—';
  const word = ALT_SOURCE_WORD[a.source];
  return a.source === 'MODE_C' ? altitudeText(a.ft, a.ref) : `${altitudeText(a.ft, a.ref)} (${word})`;
}

/** An assigned altitude (feet) as a controller writes it: FL above transition, feet below; feet when no theater is known (D10). */
export function assignedAltText(ft) {
  const ta = _settings().transitionAltFt;
  return ta != null && ft >= ta ? `FL${String(Math.round(ft / 100)).padStart(3, '0')}` : Number(ft).toLocaleString('en-US');
}

/**
 * An assigned altitude block ({lowFt, highFt}, docs/adr/0091) as 'FL220-FL240'. A limit (crc-sync docs/adr/0163, one
 * end null) is its canonical text `value` as the strip shows it ('<080', '>FL240'), or built from the feet without one.
 */
export function assignedBlockText(block, value = null) {
  if (isAltitudeLimit(block)) {
    if (value != null && String(value) !== '') return String(value);
    return `${block.lowFt == null ? '<' : '>'}${assignedAltText(limitFt(block))}`;
  }
  return `${assignedAltText(block.lowFt)}-${assignedAltText(block.highFt)}`;
}

/** The type the contact is known as (its flight plan's, or the datalink's), with its display label. */
export function typeText(t) {
  if (!t || !t.type) return '';
  const spec = aircraftTypes && aircraftTypes[t.type];
  return (spec && spec.label) || t.type;
}

/**
 * The data block's second line: altitude with climb/descent rate, when an
 * altitude is known, and ground speed from the track history.
 * @param {number} speedKt  from kinematics()
 * @param {number|null} fpm from verticalFpm(); null when no altitude history
 */
export function infoLine(t, speedKt, fpm) {
  const gs = `G${String(Math.round(speedKt || 0)).padStart(3, '0')}`;
  const alt = altitudeShort(t);
  if (!alt) return gs;
  if (fpm != null && Math.abs(fpm) > 100) {
    const vv = String(Math.min(99, Math.round(Math.abs(fpm) / 100))).padStart(2, '0');
    return `${alt}${fpm > 0 ? '↑' : '↓'}${vv} ${gs}`;
  }
  return `${alt} ${gs}`;
}

/**
 * One row of a contact picker: name, code, altitude and track number —
 * enough to tell two contacts apart when they share a code, which is exactly
 * when a controller is asked to pick.
 */
export function pickerText(t) {
  if (!t) return '';
  const name = trackName(t);
  const code = t.ssr && t.ssr.code;
  const tn = t.label && t.label.trackNumber;
  return [name, code !== name && code, altitudeShort(t), tn !== name && tn]
    .filter(Boolean).join(' · ');
}

/** Whether the contact gets a data block at all: aircraft always; ships once named. */
export function shouldLabel(t) {
  if (!t) return false;
  if (isAir(t)) return true;
  return !!(t.label && t.label.callsign);
}

/** A tag can name a contact only while nothing better does. */
export function tagEditable(t) {
  const source = t && t.label && t.label.source;
  return !source || source === 'TAG';
}

// ── The ATC (STARS) data block — crc-sync's docs/adr/0088 ────────────────
//
// A contact crc-sync sends with `scheme: 'ATC'` is drawn in the STARS layout:
// what it says depends on the controller's relation to it (atc-scope.js
// works that out), and the text itself is written here, like every other
// string a contact is shown with. Differences from the tactical block, all
// deliberate (STARS's own conventions):
//   - altitude is Mode C only, three digits, with no `*`/`L` mark and no climb
//     digits (a STARS `*` means pilot-reported);
//   - ground speed is in tens of knots (`28`, not `G280`), time-shared with
//     the aircraft type;
//   - emergencies are two letters (`EM`/`RF`/`HJ`/`LL`/`MI`, TC-17-61);
//   - an assigned altitude carries a trend arrow toward it: `A060↓ H250`.

export const ATC_EMERGENCY_TAG = { HIJACK: 'HJ', RADIO: 'RF', GENERAL: 'EM', LOST_LINK: 'LL', INTERCEPT: 'MI' };

/** The ATC scheme's emergency text for a contact, or '' (two letters, red on line 0). */
export function atcEmergencyTag(t) {
  const em = trackEmergency(t);
  return em ? ATC_EMERGENCY_TAG[em] || '' : '';
}

/** '120' — Mode C in hundreds of feet. '' for anything a transponder did not report. */
export function atcAltitude(t) {
  const a = t && t.altitude;
  if (!a || a.source !== 'MODE_C' || !Number.isFinite(a.ft)) return '';
  return String(Math.max(0, Math.round(a.ft / 100))).padStart(3, '0');
}

/** '28' — ground speed in tens of knots. */
export function atcSpeed(speedKt) {
  return String(Math.max(0, Math.round((speedKt || 0) / 10))).padStart(2, '0');
}

/**
 * 'A060↓ H250' — the flight's assigned altitude, with a trend arrow from its
 * current altitude toward it (STARS trend arrow; `docs/parallel/research/stars.md` [65 §5-14-4d]), and its assigned heading.
 * The heading is what the controller typed, already magnetic; nothing here
 * converts a bearing. '' when nothing is assigned.
 * @param {{altFt:number|null, hdg:number|null, noTrend?:boolean}} assigned
 * @param {number|null} reportedFt
 */
export function atcAssignedText(assigned, reportedFt) {
  if (!assigned) return '';
  const currentFt = assigned.noTrend ? null : reportedFt;
  const parts = [];
  // docs/adr/0164: an Alt+wheel preview, not sent yet: marked `?`, no trend arrow (nothing was issued).
  if (assigned.altPreview) parts.push(assignedPreviewText(assigned));
  else if (isAltitudeLimit(assigned.altBlock)) {
    // crc-sync docs/adr/0163: the strip's own text ('<080'), the arrow only when the flight is past the limit.
    parts.push(`${assignedBlockText(assigned.altBlock, assigned.altText)}${limitTrend(assigned.altBlock, currentFt)}`);
  } else if (assigned.altBlock) {
    const { lowFt, highFt } = assigned.altBlock;
    let trend = '';
    if (Number.isFinite(currentFt)) {
      if (currentFt < lowFt - 200) trend = '↑';
      else if (currentFt > highFt + 200) trend = '↓';
    }
    parts.push(`A${String(Math.round(lowFt / 100)).padStart(3, '0')}B${String(Math.round(highFt / 100)).padStart(3, '0')}${trend}`);
  } else if (Number.isFinite(assigned.altFt)) {
    let trend = '';
    if (Number.isFinite(currentFt) && Math.abs(assigned.altFt - currentFt) > 200) trend = assigned.altFt > currentFt ? '↑' : '↓';
    parts.push('A' + String(Math.round(assigned.altFt / 100)).padStart(3, '0') + trend);
  }
  if (Number.isFinite(assigned.hdg)) parts.push('H' + String(Math.round(assigned.hdg) % 360).padStart(3, '0'));
  return parts.join(' ');
}

/** An Alt+wheel preview (docs/adr/0164) as a data block writes an assigned altitude, marked `?`: 'A090?', 'A080B120?'. */
export function assignedPreviewText(assigned) {
  const h = (ft) => String(Math.round(ft / 100)).padStart(3, '0');
  const b = assigned.altBlock;
  const prefix = assigned.altPrefix || ''; // an at-or-below / at-or-above limit keeps its sign: '<090?'
  if (prefix) return `${prefix}${h(b ? b.lowFt : assigned.altFt)}?`;
  return `${b ? `A${h(b.lowFt)}B${h(b.highFt)}` : `A${h(assigned.altFt)}`}?`;
}

/** The type as a STARS block writes it: the flight plan's own designator (`F16`), never a display label. */
export function atcType(t) {
  return (t && t.type) || '';
}

/** Before a label's first line while the pilot is on this controller's frequency: ERAM's VCI, a dot here (docs/adr/0203). */
export const ON_FREQUENCY_MARK = '•';

/**
 * The lines of an ATC data block, each a list of segments `{text, color, blink}`.
 * `color: null` means the block's own colour. The caller (geojson.js) flattens
 * them into the map layer; nothing here knows about MapLibre.
 *
 * @param {object} t  the wire track
 * @param {object} v  atc-scope.js's view: { kind: 'FDB'|'PDB'|'LDB'|'NONE',
 *   line0: [{text,color,blink}], l1Suffix: [{text,color,blink}], recipient: string, coast: boolean }
 * @param {{speedKt:number, assigned?:object, assignedCode?:string|null, typePhase?:boolean, highlight?:string|null, remarks?:string}} info
 *   highlight: the correlated Strip's HIGHLIGHT colour, for the callsign;
 *   remarks: the owned Strip's remarks (panels/efsp/track-remarks.js), the FDB's last line in remarksColor() (docs/adr/0165);
 *   typePhase: the half of the time-share that shows the type instead of the speed;
 *   assignedCode: the flight's assigned beacon code, for the received code on line 3 (receivedCodeText);
 *   rulesMark: 'V' for a flight under VFR, behind the callsign;
 *   onFrequency: the pilot is on this controller's frequency;
 *   atpa: `{ text, color }`, the ATPA distance to the leader, last on line 3 (atpa-display.js; S4 Task 20)
 * @returns {Array<Array<{text:string,color:string|null,blink:boolean}>>}
 */
export function atcBlockLines(t, v, info = {}) {
  const seg = (text, color = null, blink = false) => ({ text, color, blink });
  const lines = [];
  const line0 = [];
  for (const item of v.line0 || []) {
    if (line0.length) line0.push(seg(' '));
    line0.push(seg(item.text, item.color || null, !!item.blink));
  }
  if (line0.length) lines.push(line0);
  if (v.kind === 'NONE') return lines;

  const ident = trackIsIdent(t);
  const alt = v.coast ? 'CST' : atcAltitude(t);
  const gs = atcSpeed(info.speedKt);
  const here = info.onFrequency ? [seg(ON_FREQUENCY_MARK)] : [];

  if (v.kind === 'LDB') {
    const label = t.label || {};
    const first = label.source === 'TAG' && label.tag ? label.tag : ((t.ssr && t.ssr.code) || '');
    const l1 = [seg(first)];
    if (ident) l1.push(seg(' '), seg('ID', null, true));
    lines.push(l1);
    if (alt) lines.push([seg(alt)]);
    return lines;
  }

  if (v.kind === 'PDB') {
    const l = [...here, seg(`${alt || '   '} ${gs}`)];
    if (ident) l.push(seg(' '), seg('ID', null, true));
    lines.push(l);
    return lines;
  }

  // FDB
  const l1 = [...here, seg(trackName(t), info.highlight || null)]; // the Strip's HIGHLIGHT (panels/efsp/track-highlight.js)
  if (info.rulesMark) l1.push(seg(` ${info.rulesMark}`));
  for (const item of v.l1Suffix || []) l1.push(seg(' '), seg(item.text, item.color || null, !!item.blink));
  lines.push(l1);
  const l2 = [seg(`${alt || '   '} `)];
  if (v.recipient) l2.push(seg(`${v.recipient} `));
  const type = atcType(t);
  if (ident) l2.push(seg('ID', null, true));
  else l2.push(seg(info.typePhase && type ? type : gs));
  // STARS: a duplicate beacon (crc-sync surveillance/duplicate-beacon.js) is a white DB on line 2 (S4 Task 10).
  if (t.ssr && t.ssr.duplicate) l2.push(seg(' '), seg('DB', info.white || null));
  lines.push(l2);
  const currentFt = t.altitude && t.altitude.source === 'MODE_C' ? t.altitude.ft : null;
  const asg = atcAssignedText(info.assigned, currentFt);
  // STARS line 3 (¶5-4-6 e NOTE): the received code while it is not the assigned one, before the assigned values.
  // A full data block is a flight's, which always has an assigned code (the Strip's BEACON); without one, no pair.
  const received = info.assignedCode && t.label && t.label.callsign ? receivedCodeText(t, info.assignedCode) : '';
  // A new received code flashes white until a click acknowledges it (`info.receivedFlash`, the colour; S4 Task 9).
  const l3 = [...(received ? [seg(received, info.receivedFlash || null, !!info.receivedFlash)] : []), ...(asg ? [seg(asg)] : []),
    ...(info.atpa ? [seg(info.atpa.text, info.atpa.color)] : [])];
  if (l3.length) lines.push(l3.flatMap((s, i) => (i ? [seg(' '), s] : [s])));
  const rmk = remarksLabelText(info.remarks);
  if (rmk) lines.push([seg(rmk, remarksColor())]);
  return lines;
}
