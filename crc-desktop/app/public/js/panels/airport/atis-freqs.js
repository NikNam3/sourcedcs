'use strict';
// A field's ATIS frequencies (crc-sync docs/adr/0158 §5, 0189): its UHF one and its optional VHF one are the SOT's records `<ICAO>/ATIS` and
// `<ICAO>/ATIS-VHF`, which crc-sync's `airport-state` message carries (`atis: { <ICAO>: { uhf, vhf } }`, `atisState`). The last message is kept
// here, in memory only. The airport panel shows them; they are set in the FREQUENCIES panel (panels/efsp/frequency-panel.js). A leaf.

let _atis = {};
let _state = 'NONE';

/** An `airport-state` message: its `atis` and `atisState` replace what was kept. */
export function setAtisRecords(msg) {
  const atis = msg && msg.atis && typeof msg.atis === 'object' ? msg.atis : {};
  _atis = Object.fromEntries(Object.entries(atis).map(([icao, r]) => [icao, [r?.uhf, r?.vhf].filter(Number.isFinite)]));
  _state = msg && ['OK', 'OLD', 'NONE'].includes(msg.atisState) ? msg.atisState : 'NONE';
}

/** `251.000 / 121.500`, empty with no record; `OLD` behind the last known ones, and with no answer at all that they are unavailable. */
export function atisFrequencyText(icao) {
  if (_state === 'NONE') return 'FREQ UNAVAILABLE';
  const text = (_atis[icao] ?? []).map(mhz => mhz.toFixed(3)).join(' / ');
  return _state === 'OLD' && text ? `${text} OLD` : text;
}
