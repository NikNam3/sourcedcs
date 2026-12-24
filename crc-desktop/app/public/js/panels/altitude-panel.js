'use strict';

// ALTITUDE: the altitude to give DCS's API for the altitude an altimeter shows. The barometric arithmetic is altimetry.js, a hand copy
// of crc-sync's; the way back from indicated to true is needed nowhere else, so it is searched for here.

import { apiToIndicated } from '../altimetry.js';
import { everyDocument } from '../windows.js';
import { element } from './flight/element.js';
import { settingHeading, settingRow } from './settings/parts.js';

const INHG_TO_PA = 3386.389;

/** The API altitude, in feet, that an altimeter shows as `indFt`. */
export function indicatedToApi(indFt, seaPa, T0) {
  const off = (ft) => apiToIndicated(ft, seaPa, T0) - indFt;
  let lo = indFt - Math.max(2000, Math.abs(indFt) * 0.5), hi = indFt + Math.max(2000, Math.abs(indFt) * 0.5);
  for (let i = 0; i < 20 && off(lo) * off(hi) > 0; i++) { lo -= 5000; hi += 5000; }
  for (let i = 0; i < 100; i++) {
    const mid = 0.5 * (lo + hi), at = off(mid);
    if (Math.abs(at) < 0.001) return mid;
    if (off(lo) * at <= 0) hi = mid; else lo = mid;
  }
  return 0.5 * (lo + hi);
}

function numberField(id, value, step) {
  const input = element('input', 'set-text set-axis');
  Object.assign(input, { type: 'number', id, value, step });
  return input;
}

export function initAltitudePanel() {
  const temp = numberField('tool-alt-temp', '15', '1'), qnh = numberField('tool-alt-qnh', '29.92', '0.01'), indicated = numberField('tool-alt-ind', '10000', '100');
  const result = element('b', 'set-result'); result.id = 'tool-alt-result';
  const draw = () => {
    const [t, q, ind] = [temp, qnh, indicated].map(i => parseFloat(i.value));
    result.textContent = [t, q, ind].some(Number.isNaN) ? '—' : `${Math.round(indicatedToApi(ind, q * INHG_TO_PA, t + 273.15)).toLocaleString('en-US')} ft`;
  };
  for (const input of [temp, qnh, indicated]) input.addEventListener('input', draw);
  everyDocument.getElementById('altitude-panel').replaceChildren(settingHeading('ALTIMETER TO API'), settingRow('Temperature °C', [temp]), settingRow('QNH inHg', [qnh]), settingRow('Indicated ft', [indicated]), settingRow('API altitude', [result]));
  draw();
}
