'use strict';
// The APRT panel's ATIS frequencies (crc-sync docs/adr/0158 §5, docs/wip/DES-SSOT-P05-FREQ.md §5.4): an airport's UHF one
// and its optional VHF one are the SOT's records `<ICAO>/ATIS` and `<ICAO>/ATIS-VHF`, which crc-sync's `apt-config`
// message carries (`atis: { <ICAO>: { uhf, vhf } }`, `atisState`) and the ATIS loop transmits on. The last message is
// kept here, in memory only (no frequency in localStorage); the inputs show it and send `aptAtisFrequencySet`. The rest
// is pure: what is wrong with an input, the message an input sends, and a frequency another controller's ATIS holds.
// aprt-panel.js does the DOM and the loop.
import { bandOf } from '../radio/bands.js';

const MHZ_RE = /^\d{1,3}(\.\d{1,3})?$/;
const NO_RECORD = Object.freeze({ uhf: null, vhf: null });

let _atis = {};
let _atisState = 'NONE';

function mhzOf(value) {
  const t = String(value == null ? '' : value).trim();
  return MHZ_RE.test(t) ? Number(t) : null;
}

/** An `apt-config` message: its `atis` and `atisState` replace what was kept. */
export function setAtisRecords(msg) {
  const atis = msg && msg.atis && typeof msg.atis === 'object' ? msg.atis : {};
  _atis = Object.fromEntries(Object.entries(atis).map(([icao, r]) => [icao, { uhf: r && Number.isFinite(r.uhf) ? r.uhf : null, vhf: r && Number.isFinite(r.vhf) ? r.vhf : null }]));
  _atisState = msg && ['OK', 'OLD', 'NONE'].includes(msg.atisState) ? msg.atisState : 'NONE';
}

/** One airport's ATIS frequencies in MHz, each null with no record. */
export function atisRecordOf(icao) { return { ...(icao && _atis[icao] ? _atis[icao] : NO_RECORD) }; }

/** OK, OLD or NONE: the answer the records came with. */
export function atisRecordsState() { return _atisState; }

/**
 * The grey mark the ATIS inputs carry when the records are not OK (dark cockpit: show the problem, in grey): with no
 * answer (NONE) an empty input reads UNAVAILABLE, never like an airport with no ATIS frequency; with a kept answer (OLD)
 * the values are the last known ones. Null when OK.
 * @returns {{placeholder: string|null, title: string}|null}
 */
export function atisRecordsMark(state = _atisState) {
  if (state === 'NONE') return { placeholder: 'UNAVAILABLE', title: 'Frequencies unavailable: crc-sync has no answer from the SOT' };
  if (state === 'OLD') return { placeholder: null, title: 'OLD: the last known value, the SOT is unreachable' };
  return null;
}

/** What an input shows for a record: `251.000`, or empty with none. */
export function atisInputText(mhz) { return Number.isFinite(mhz) ? mhz.toFixed(3) : ''; }

/**
 * What is wrong with an ATIS frequency input, or null when nothing is. Empty is fine (it clears the record). The UHF
 * input only hints: crc-sync does not band-check it; a VHF value outside VHF is refused by crc-sync (atis-frequencies.js)
 * and is not sent.
 * @param {string} value
 * @param {'UHF'|'VHF'} band
 */
export function atisFreqProblem(value, band) {
  const t = String(value == null ? '' : value).trim();
  if (t === '') return null;
  const mhz = mhzOf(t);
  if (mhz == null || !(mhz > 0)) return 'Not a frequency in MHz.';
  if (bandOf(mhz) !== band) return `Not in the ${band} band.`;
  return null;
}

/**
 * The `aptAtisFrequencySet` an input sends on a change: `mhz` the typed value, null when empty (the record goes). Null
 * (nothing sent) with no ICAO, a value that is not a frequency, or a VHF one outside VHF.
 */
export function atisFrequencySetMessage(icao, band, text, requestId) {
  if (!icao) return null;
  const t = String(text == null ? '' : text).trim();
  const mhz = mhzOf(t);
  if (t !== '' && !(mhz > 0)) return null;
  if (band === 'VHF' && atisFreqProblem(t, band)) return null;
  return { type: 'aptAtisFrequencySet', icao, band, mhz: t === '' ? null : mhz, requestId };
}

/** The frequencies an airport's ATIS transmits on, in Hz: its UHF record, then its VHF one, with no repeat. */
export function atisRecordHz(icao) {
  const { uhf, vhf } = atisRecordOf(icao);
  const out = [];
  for (const mhz of [uhf, vhf]) {
    if (mhz == null) continue;
    const hz = Math.round(mhz * 1e6);
    if (!out.includes(hz)) out.push(hz);
  }
  return out;
}

/** The first of `freqsHz` another owner's ATIS is on, from crc-sync's `atis` list, or null. */
export function atisInUseElsewhere(active, freqsHz, ownerId) {
  for (const hz of freqsHz) {
    if ((active || []).some(a => a.frequency === hz && a.ownerId !== ownerId)) return hz;
  }
  return null;
}

/** `251.000` for 251000000 Hz. */
export function atisMhzText(hz) { return (hz / 1e6).toFixed(3); }

/** The status line for a frequency another controller's ATIS holds. */
export function atisInUseText(hz) { return `IN USE ${atisMhzText(hz)} (another client)`; }
