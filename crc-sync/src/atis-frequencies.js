'use strict';

// An airport's ATIS frequencies are SOT records (docs/wip/DES-SSOT-P05-FREQ.md §5.4, docs/adr/0158 §5): `<ICAO>/ATIS`, the
// UHF one, and `<ICAO>/ATIS-VHF`, the optional VHF one, in frequencies.all, read from service-frequencies.js's last
// answer. crc-sync keeps none of its own: apt-config.js no longer has them.
//
// The APRT panel sets them with `aptAtisFrequencySet { icao, band, mhz, requestId }` (ws-hub.js): `mhz` a number puts the
// record (no `expect`: set and add are one), null deletes it (a 404 is done: the record is gone either way). It keeps
// aptConfigSet's gate, any connected session, not the Facility rule (§5.4). The VHF one must be in the VHF band
// (radio/bands.js) and is refused before the SOT otherwise; the SOT checks only the channel rule. The answer's reasons are
// the frequency ops' (efsp/frequency-send.js).
//
// view() is what the apt-config message carries, `{ atis: { <ICAO>: { uhf, vhf } }, atisState }`; onChange is called
// when an answer changes it. mhzOf(icao) is what the ATIS loop transmits on (atis-transmit.js).

const { bandOf } = require('./radio/bands');
const { splitKey } = require('./efsp/frequency-config');
const { outcomeOf, sendOwnChange } = require('./efsp/frequency-send');

const SERVICE = Object.freeze({ UHF: 'ATIS', VHF: 'ATIS-VHF' });
const BAND_OF_SERVICE = Object.freeze({ ATIS: 'uhf', 'ATIS-VHF': 'vhf' });

const refuse = (detail) => ({ ok: false, reason: 'VALIDATION_ERROR', detail });

/** The change a set sends, `{ key, body }`, or `{ refusal }`. */
function plan({ icao, band, mhz }) {
  if (!Object.hasOwn(SERVICE, band)) return { refusal: refuse(`band must be UHF or VHF, not ${JSON.stringify(band)}`) };
  const key = `${icao}/${SERVICE[band]}`;
  if (typeof icao !== 'string' || !splitKey(key)) return { refusal: refuse(`${JSON.stringify(icao)} is not an airport ICAO a frequency can be kept under`) };
  if (mhz === null) return { key, body: { op: 'delete', key } };
  if (typeof mhz !== 'number' || !Number.isFinite(mhz)) return { refusal: refuse('mhz must be a number of MHz, or null to clear') };
  if (band === 'VHF' && bandOf(mhz) !== 'VHF') return { refusal: refuse(`${mhz} MHz is not in the VHF band (118.000 to 136.975 MHz)`) };
  return { key, body: { op: 'put', key, record: { mhz } } };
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

  /** One aptAtisFrequencySet: resolves with `{ ok, reason?, detail? }`. */
  async function set(msg, actor) {
    const planned = plan(msg || {});
    if (planned.refusal) return planned.refusal;
    if (!serviceFrequencies) return outcomeOf(null);
    const answer = await sendOwnChange(serviceFrequencies, planned.key, planned.body, actor);
    if (planned.body.op === 'delete' && answer && answer.status === 404) return { ok: true };
    return outcomeOf(answer);
  }

  return { view, mhzOf, set };
}

module.exports = { createAtisFrequencies };
