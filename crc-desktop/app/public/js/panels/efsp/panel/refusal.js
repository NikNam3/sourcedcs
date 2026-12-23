'use strict';

// The refusal and warning lines (#efsp-mutation-error, #efsp-mutation-warning, in the FREQUENCIES panel's markup): where a
// frequency or alert-suppress answer no form took is shown, so a refused request is never silent. Every refusal is worded
// by panels/flight/refusal-words.js; a flight or airspace refusal is shown where the controller typed.
//
// docs/ui-findings F-103: the line names what it was about and keeps the machine code and the server's whole detail on
// its `title` and `data-reason`, so it is still greppable against the server.

import { everyDocument } from '../../../windows.js';
import { refusalWords } from '../../flight/refusal-words.js';

// How long a refusal stays on screen (F-103 found 6 s gone before a controller who had looked away came back). The line
// is also click-to-dismiss.
export const MUTATION_ERROR_VISIBLE_MS = 30000;

// Looked up when shown, not cached: the panel's markup may be mounted after this module loads.
const _errorEl = () => everyDocument.getElementById('efsp-mutation-error');
const _warningEl = () => everyDocument.getElementById('efsp-mutation-warning');

// The refusal currently on screen, or null. Read by getCurrentEfspRefusal().
let _currentRefusal = null;
let _mutationErrorClearTimer = null;
let _mutationWarningClearTimer = null;
const _wired = new WeakSet();

/**
 * Shows a refusal, `{ code, detail? }` as the answer carries it. `context.subject` is an already-formatted name for what
 * it was about ('frequency'); null shows the words alone.
 */
export function _showMutationError(refusal, context) {
  const reason = (refusal && refusal.code) || null;
  const detail = (refusal && refusal.detail) || null;
  const label = (context && context.subject) || '';
  const sentence = refusalWords(refusal || { code: 'REFUSED' }, { whole: true });
  _currentRefusal = {
    reason,
    detail,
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
