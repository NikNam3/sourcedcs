'use strict';

// The outcome a SOT answer to one of crc-sync's sends gives a controller: shared by every op that changes the SOT (the
// frequencies, docs/adr/0171; the ATIS frequencies; OPS's stereo filing, docs/wip/DES-STEREO.md §5), so all map the SOT's
// answers to the same refusal reasons.

/**
 * The outcome of the SOT's answer to a send (sot-client's `send`): 200 ok; 400 VALIDATION_ERROR with the SOT's detail;
 * 404 NOT_FOUND; 409 VALIDATION_ERROR (an `expect` precondition, a callsign an open plan holds); anything else, or no answer, SOT_UNAVAILABLE. That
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

module.exports = { outcomeOf };
