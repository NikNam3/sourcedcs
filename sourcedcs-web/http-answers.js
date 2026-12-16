'use strict';
/* A data module's answer (records/answers.js) as an HTTP reply. */
const log = require('./logger');

/* An async handler whose failure reaches the error handler: express 4 ignores a
   rejected promise, and an unhandled rejection ends the process. */
function route(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

/* The value of a read, or undefined after a 503 when there is none. An old value
   is marked with its time, and is no base for a change (`fresh`). */
function take(res, answer, what, { fresh = false } = {}) {
  if (answer.state !== 'OK' || (fresh && answer.old)) {
    log.warn('[' + what + '] no ' + (fresh ? 'fresh ' : '') + 'answer' + (answer.reason ? ': ' + answer.reason : ''));
    res.status(503).json({ error: what + ' unavailable' });
    return undefined;
  }
  if (answer.old) res.set('X-SOT-As-Of', answer.asOf);
  return answer.value;
}

const PASSED = new Set([400, 404, 409, 500]);

/* A refused change: its text, and the record in its way when the answer names
   one (`conflict`, a booking). A status the user can do nothing with (unreachable, our app key) is 503. */
function refuse(res, sent, what) {
  if (PASSED.has(sent.status)) return res.status(sent.status).json({ error: sent.detail ?? sent.error, conflict: sent.conflict });
  log.warn('[' + what + '] change failed: ' + sent.status + ' ' + sent.error);
  return res.status(503).json({ error: what + ' unavailable' });
}

module.exports = { route, take, refuse };
