'use strict';

// One change to the SOT's frequencies.all and the outcome its answer gives (docs/adr/0171, docs/wip/DES-SSOT-P05-FREQ.md
// §5.3). Shared by the frequency ops (wire/families/frequency.js) and the APRT panel's ATIS frequencies
// (atis-frequencies.js), so both map the SOT's answers to the same refusal reasons.

const log = require('../log').logger('efsp:frequency-send');

/**
 * The outcome of the SOT's answer to a send (sot-client's `send`): 200 ok; 400 VALIDATION_ERROR with the SOT's detail;
 * 404 NOT_FOUND; 409 VALIDATION_ERROR (an `expect` precondition); anything else, or no answer, SOT_UNAVAILABLE. That
 * last one is crc-sync's own refusal (the SOT never took the change, so its audit has nothing): it is marked
 * `unaudited`, so wire/refusal-audit.js writes it to the Mutation log (§5.3, docs/adr/0083).
 */
function outcomeOf(answer) {
  if (answer && answer.ok === true) return { ok: true };
  const status = answer && answer.status;
  const error = (answer && answer.error) || 'no answer';
  if (status === 400) return { ok: false, reason: 'VALIDATION_ERROR', detail: answer.detail || error };
  if (status === 404) return { ok: false, reason: 'NOT_FOUND', detail: error };
  if (status === 409) return { ok: false, reason: 'VALIDATION_ERROR', detail: error };
  return { ok: false, reason: 'SOT_UNAVAILABLE', detail: status ? `the SOT did not take the change (HTTP ${status}: ${error})` : `the SOT did not answer (${error})`, unaudited: true };
}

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

module.exports = { outcomeOf, sendOwnChange };
