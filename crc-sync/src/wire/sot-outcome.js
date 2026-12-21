'use strict';

// The outcome a SOT answer to one of crc-sync's sends gives a controller: shared by every op that changes the SOT (the
// frequencies, docs/adr/0171; the ATIS frequencies; OPS's stereo filing, docs/wip/DES-STEREO.md §5), so all map the SOT's
// answers to the same refusals (refusals.js).

const { refused } = require('./refusals');

/**
 * The outcome of the SOT's answer to a send (sot-client's `send`): 200 ok; 400 VALIDATION_ERROR with the SOT's detail;
 * 404 NOT_FOUND; 409 VALIDATION_ERROR (an `expect` precondition, a callsign an open plan holds); anything else, or no
 * answer, SOT_UNAVAILABLE (the SOT never took the change).
 */
function outcomeOf(answer) {
  if (answer && answer.ok === true) return { ok: true };
  const status = answer && answer.status;
  const error = (answer && answer.error) || 'no answer';
  if (status === 400) return refused('VALIDATION_ERROR', answer.detail || error);
  if (status === 404) return refused('NOT_FOUND', error);
  if (status === 409) return refused('VALIDATION_ERROR', error);
  return refused('SOT_UNAVAILABLE', status ? `the SOT did not take the change (HTTP ${status}: ${error})` : `the SOT did not answer (${error})`);
}

module.exports = { outcomeOf };
