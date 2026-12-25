'use strict';

// An airport's ATIS frequencies are SOT records (docs/wip/DES-SSOT-P05-FREQ.md §5.4, docs/adr/0158 §5): `<ICAO>/ATIS`, the
// UHF one, and `<ICAO>/ATIS-VHF`, the optional VHF one, in frequencies.all, read from service-frequencies.js's last
// answer. crc-sync keeps none of its own.
//
// They are set as every other station frequency, on the frequency wire (frequencies/frequency-wire.js), from a Position of the
// airport's Facility. The VHF one must be in the VHF band (radio/bands.js, atisBandProblem): refused there before the SOT,
// which checks only the channel rule.
//
// view() is what the airport frame carries, `{ atis: { <ICAO>: { uhf, vhf } }, atisState }`; onChange is called
// when an answer changes it. mhzOf(icao) is what the ATIS loop transmits on, in Hz through transmitHz (atis/loop.js).

const { BANDS, bandOf } = require('../radio/bands');
const { splitKey } = require('../frequencies/frequency-config');

const SERVICE = Object.freeze({ UHF: 'ATIS', VHF: 'ATIS-VHF' });
const BAND_OF_SERVICE = Object.freeze({ ATIS: 'uhf', 'ATIS-VHF': 'vhf' });

const mhzEdge = (khz) => (khz / 1000).toFixed(3);

/**
 * The ATIS band rule (docs/adr/0158 §5), the one owner of it: a refusal detail when `key` is an airport's VHF ATIS
 * (`<ICAO>/ATIS-VHF`) and `mhz` is not in the VHF band, else null. Every other key: null. The frequency wire
 * and transmitHz (below) ask it.
 */
function atisBandProblem(key, mhz) {
  const split = splitKey(key);
  if (!split || split.service !== SERVICE.VHF || bandOf(mhz) === 'VHF') return null;
  return `${mhz} MHz is not in the VHF band (${mhzEdge(BANDS.VHF.minKhz)} to ${mhzEdge(BANDS.VHF.maxKhz)} MHz): ${key} is a VHF ATIS`;
}

/**
 * @param {object} d
 * @param {object|null} d.serviceFrequencies service-frequencies.js's instance, or null (no frequencies at all)
 * @param {() => void} [d.onChange] an answer changed view()
 */
function createAtisFrequencies({ serviceFrequencies, onChange = () => {} }) {
  function view() {
    const state = serviceFrequencies ? serviceFrequencies.state() : 'NONE';
    const atis = {};
    for (const row of serviceFrequencies ? serviceFrequencies.getAll() : []) {
      const field = BAND_OF_SERVICE[row.service];
      if (!field) continue;
      if (!atis[row.owner]) atis[row.owner] = { uhf: null, vhf: null };
      atis[row.owner][field] = row.mhz;
    }
    const sorted = {};
    for (const icao of Object.keys(atis).sort()) sorted[icao] = atis[icao];
    return { atis: sorted, atisState: state };
  }

  let said = JSON.stringify(view());
  if (serviceFrequencies) {
    serviceFrequencies.watch(() => {
      const now = JSON.stringify(view());
      if (now === said) return;
      said = now;
      onChange();
    });
  }

  /** One airport's ATIS frequencies in MHz, each null when it has no record. */
  function mhzOf(icao) {
    const record = (service) => (serviceFrequencies && typeof icao === 'string' ? serviceFrequencies.recordOf(`${icao}/${service}`) : null);
    const uhf = record(SERVICE.UHF);
    const vhf = record(SERVICE.VHF);
    return { uhf: uhf ? uhf.mhz : null, vhf: vhf ? vhf.mhz : null };
  }

  return { view, mhzOf };
}

/**
 * An airport's ATIS frequencies as transmitted, in Hz, UHF first: none without a UHF record. A VHF record outside the
 * VHF band (an admin hand change, which skips crc-sync's check) is skipped, never transmitted, and named in `problem`.
 * One record equal to the other is one transmit.
 * @param {string} icao
 * @param {{ uhf: number|null, vhf: number|null }} mhz mhzOf's answer
 * @returns {{ hz: number[], problem: string|null }}
 */
function transmitHz(icao, { uhf, vhf }) {
  if (uhf == null) return { hz: [], problem: null };
  const problem = vhf == null ? null : atisBandProblem(`${icao}/ATIS-VHF`, vhf);
  const hzOf = (m) => Math.round(m * 1e6);
  return { hz: [...new Set(vhf != null && !problem ? [hzOf(uhf), hzOf(vhf)] : [hzOf(uhf)])], problem };
}

module.exports = { createAtisFrequencies, atisBandProblem, transmitHz };
