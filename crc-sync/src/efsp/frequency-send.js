'use strict';

// One change to the SOT's frequencies.all and the outcome its answer gives (docs/adr/0171, docs/wip/DES-SSOT-P05-FREQ.md
// §5.3). Shared by the frequency ops (wire/families/frequency.js) and the APRT panel's ATIS frequencies
// (atis/frequencies.js); the SOT's answer becomes an outcome in sot-outcome.js.

const log = require('../log').logger('efsp:frequency-send');

/**
 * Sends `body` for `key` through service-frequencies.js and resolves with the SOT's answer (a throw becomes an answer
 * with no status). The key is noted as crc-sync's own change before the send and dropped when the send fails (not a
 * 200), so the SFA hand-change warning stays right.
 * @param {{sendChange: Function, noteOwnChange: Function, dropOwnChange: Function}} frequencies
 * @param {string} key
 * @param {object} body
 * @param {{sub: string, name: string}} actor
 */
async function sendOwnChange(frequencies, key, body, actor) {
  frequencies.noteOwnChange(key);
  let answer;
  try {
    answer = await frequencies.sendChange(body, actor);
  } catch (err) {
    log.warn('send to the SOT failed', { key, error: err && err.message });
    answer = { ok: false, status: 0, error: (err && err.message) || 'send failed' };
  }
  if (!(answer && answer.ok === true) && !(answer && answer.status === 200)) frequencies.dropOwnChange(key);
  return answer;
}

module.exports = { sendOwnChange };
