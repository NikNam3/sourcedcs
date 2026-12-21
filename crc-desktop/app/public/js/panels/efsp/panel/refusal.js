'use strict';

// The refusal and warning lines (#efsp-mutation-error, #efsp-mutation-warning, in the FREQUENCIES panel's markup): where a
// frequency or alert-suppress answer no form took is shown (the FILE popup words its own refusals with refusalSentence), so a refused request is never silent. The flight and airspace
// refusals are worded by panels/flight/refusal-words.js and shown where the controller typed.
//
// docs/ui-findings F-103: the line says the reason in a sentence, names what it was about, and keeps the machine code
// on its `title` and `data-reason`, so it is still greppable against the server.

// How long a refusal stays on screen (F-103 found 6 s gone before a controller who had looked away came back). The line
// is also click-to-dismiss.
export const MUTATION_ERROR_VISIBLE_MS = 30000;

// Reason codes as something a controller can act on. One entry per code in crc-sync's KEPT_CODES
// (src/efsp/refusal-codes.js); tests/refusal-sentence.test.mjs fails when the server gains one this table lacks.
//
// `null` means "the server always writes the whole sentence into `detail` for this one" — VALIDATION_ERROR's detail IS
// the message, and a canned prefix would only talk over it.
export const MUTATION_ERROR_MESSAGES = {
  VALIDATION_ERROR: null,
  NOT_FOUND: 'That record no longer exists',
  NOT_HOLDING_POSITION: 'You are not Primary at that Position',
  PERMISSION_DENIED: 'Your Position is not allowed to do that',
  NOT_STAFFED: 'Nobody is Primary at that Position',
  ALREADY_PRIMARY: 'You are already Primary at that Position',
  NOT_OBSERVER: 'You are not an observer at that Position',
  FREQUENCY_IN_USE: 'A flight is on that frequency — hand it off or move it first',
  CODE_IN_USE: 'Another flight has that code', // V26-PLAN-1 Task 2b: the detail is that flight's callsign
  FACILITY_MISMATCH: 'That Position belongs to another Facility — act as one of this Facility\'s Positions',
  SOT_UNAVAILABLE: 'SOT unavailable: not sent.', // docs/wip/DES-SSOT-P05-FREQ.md §5.3: the SOT did not answer
  // crc-sync docs/wip/DES-STEREO.md §5: OPS's stereo filing; the detail is the Position or the route's name.
  MAY_NOT_FILE: 'Your Position does not file flight plans',
  UNKNOWN_STEREO: 'No stereo route by that name',
  STEREO_INACTIVE: 'That stereo route is not in use',
  INTERNAL_ERROR: 'crc-sync hit an internal error handling that — check it before trying again, and report it if it repeats',
  // Not server codes: the client's own answers when the request never got one (efsp-ws.js sendEfsp / orphanEfspAcks).
  NOT_CONNECTED: 'Not connected to crc-sync — nothing was sent',
  CONNECTION_LOST: 'The connection to crc-sync dropped before it answered — check whether that went through',
};

/** The sentence a refusal is shown with: the canned wording for its code, with the server's detail; a panel that shows
 * a refusal in place (the FREQUENCIES panel's row) uses it too. */
export function refusalSentence(reason, detail) {
  const canned = Object.prototype.hasOwnProperty.call(MUTATION_ERROR_MESSAGES, reason)
    ? MUTATION_ERROR_MESSAGES[reason]
    : undefined;
  if (canned && detail) return `${canned} (${detail})`;
  if (canned) return canned;
  return detail || reason || 'Rejected';
}

// Looked up when shown, not cached: the panel's markup may be mounted after this module loads.
const _errorEl = () => document.getElementById('efsp-mutation-error');
const _warningEl = () => document.getElementById('efsp-mutation-warning');

// The refusal currently on screen, or null. Read by getCurrentEfspRefusal().
let _currentRefusal = null;
let _mutationErrorClearTimer = null;
let _mutationWarningClearTimer = null;
const _wired = new WeakSet();

/**
 * Shows a refusal. `context.subject` is an already-formatted name for what it was about ('frequency'); null shows the sentence alone.
 */
export function _showMutationError(reason, detail, context) {
  const label = (context && context.subject) || '';
  const sentence = refusalSentence(reason, detail);
  _currentRefusal = {
    reason: reason || null,
    detail: detail || null,
    message: label ? `${label} — ${sentence}` : sentence,
    at: Date.now(),
  };
  // Scheduled before the element check: a refusal raised while the line is not in the page would otherwise stand forever.
  clearTimeout(_mutationErrorClearTimer);
  _mutationErrorClearTimer = setTimeout(dismissEfspRefusal, MUTATION_ERROR_VISIBLE_MS);
  const el = _errorEl();
  if (!el) return;
  if (!_wired.has(el)) { el.addEventListener('click', dismissEfspRefusal); _wired.add(el); }
  el.textContent = _currentRefusal.message;
  el.title = `${reason || 'Rejected'}${detail ? `: ${detail}` : ''} · click to dismiss`;
  el.dataset.reason = reason || '';
}

/** Clears the refusal — on the auto-clear timer, and on a click on the line. */
export function dismissEfspRefusal() {
  clearTimeout(_mutationErrorClearTimer);
  _mutationErrorClearTimer = null;
  _currentRefusal = null;
  const el = _errorEl();
  if (el) {
    el.textContent = '';
    el.title = '';
    el.dataset.reason = '';
  }
}

/**
 * The refusal currently on screen, or null: `{ reason, detail, message, at }`. `reason` is the raw server code (use it
 * for a class or a title, never as prose), `detail` the server's own sentence or null, `message` the exact text on the
 * line, `at` when it was raised.
 */
export function getCurrentEfspRefusal() { return _currentRefusal; }

// A warning is NOT a rejection — the request was accepted. Kept visually distinct from _showMutationError (amber, not
// red) so a controller never mistakes "accepted, but note this" for "refused".
export function _showMutationWarning(warning) {
  const el = _warningEl();
  if (!el) return;
  clearTimeout(_mutationWarningClearTimer);
  const text = (w) => (typeof w === 'string' ? w : (w.detail || w.code));
  el.textContent = Array.isArray(warning) ? warning.map(text).join(' · ') : text(warning);
  _mutationWarningClearTimer = setTimeout(() => { el.textContent = ''; }, 6000);
}

// ESM-1 (S-ESM1c): the unit tests set the refusal on screen directly; this is that seam.
export function _setCurrentRefusalForTest(r) { _currentRefusal = r; }
