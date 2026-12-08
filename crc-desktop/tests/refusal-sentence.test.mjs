/* What a refusal says (panel/refusal.js), since the FLIGHT STRIPS panel went (state model stage 2, Task 17): the line
 * the AIRSPACE, FREQUENCIES and conflict-suppress answers fall back to. docs/ui-findings F-103: the reason in a sentence,
 * the machine code kept on the line's title and data-reason, never "[object Object]".
 */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

import { makeElement } from './helpers/dom-stub.js';
import { freshGraph } from './helpers/fresh-graph.mjs';

// Unref'd, so the 30 s auto-clear never holds the test process open.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => { const t = realSetTimeout(fn, ms, ...args); if (t && t.unref) t.unref(); return t; };

async function load() {
  const els = { 'efsp-mutation-error': makeElement('div'), 'efsp-mutation-warning': makeElement('div') };
  document.getElementById = (id) => els[id] || null;
  const refusal = await freshGraph().import('panels/efsp/panel/refusal.js');
  return { refusal, banner: els['efsp-mutation-error'], warning: els['efsp-mutation-warning'] };
}

test('every reason code a kept EFSP family can refuse with has a plain sentence, and an unknown one still renders', async () => {
  const { refusal, banner } = await load();
  const messages = refusal.MUTATION_ERROR_MESSAGES;
  // The server's list (crc-sync/src/efsp/refusal-codes.js). The flight refusals (REFUSAL_CODES minus KEPT_CODES) are
  // worded by stage 3's client, on the flight wire's `refusal.code`.
  const { KEPT_CODES } = createRequire(import.meta.url)('../../crc-sync/src/efsp/refusal-codes.js');
  const missing = KEPT_CODES.filter(code => !Object.prototype.hasOwnProperty.call(messages, code));
  assert.deepEqual(missing, [], 'add controller-facing wording for these to MUTATION_ERROR_MESSAGES (panel/refusal.js)');
  const extra = Object.keys(messages).filter(c => !KEPT_CODES.includes(c) && !['NOT_CONNECTED', 'CONNECTION_LOST'].includes(c));
  assert.deepEqual(extra, [], 'a code no kept family sends any more');
  // `null` means the server's detail is the whole message: only VALIDATION_ERROR.
  assert.deepEqual(Object.keys(messages).filter(c => messages[c] === null), ['VALIDATION_ERROR']);
  for (const code of ['NOT_CONNECTED', 'CONNECTION_LOST']) assert.ok(messages[code], code);
  refusal._showMutationError('SOMETHING_NEW', null, null);
  assert.match(banner.textContent, /SOMETHING_NEW/);
});

test("VALIDATION_ERROR's detail is the sentence; a canned one carries the detail after it; the code stays greppable", async () => {
  const { refusal, banner } = await load();
  refusal._showMutationError('VALIDATION_ERROR', 'altLowerFt must be below altUpperFt', { subject: 'BLUE RANGE' });
  assert.equal(banner.textContent, 'BLUE RANGE — altLowerFt must be below altUpperFt');
  assert.equal(banner.dataset.reason, 'VALIDATION_ERROR');
  assert.match(banner.title, /^VALIDATION_ERROR: altLowerFt/);
  assert.equal(refusal.refusalSentence('NOT_STAFFED', 'GC'), 'Nobody is Primary at that Position (GC)');
  assert.equal(refusal.refusalSentence('NOT_STAFFED'), 'Nobody is Primary at that Position');
  assert.equal(refusal.refusalSentence(undefined, undefined), 'Rejected');
});

test('the refusal on screen is { reason, detail, message, at }; a click or the timer clears it', async () => {
  const { refusal, banner } = await load();
  refusal._showMutationError('PERMISSION_DENIED', 'CTR may not release BLUE RANGE', { subject: 'BLUE RANGE' });
  const r = refusal.getCurrentEfspRefusal();
  assert.deepEqual(Object.keys(r).sort(), ['at', 'detail', 'message', 'reason']);
  assert.equal(r.message, banner.textContent);
  refusal.dismissEfspRefusal();
  assert.equal(refusal.getCurrentEfspRefusal(), null);
  assert.equal(banner.textContent, '');
  assert.ok(refusal.MUTATION_ERROR_VISIBLE_MS >= 20000, 'refusals outlive the 6 s F-103 measured');
});

test('a warning is amber text, each of a list shown', async () => {
  const { refusal, warning } = await load();
  refusal._showMutationWarning([{ code: 'A', detail: 'first' }, { code: 'B' }]);
  assert.equal(warning.textContent, 'first · B');
  refusal._showMutationWarning('Released with 2 flights still in the block');
  assert.equal(warning.textContent, 'Released with 2 flights still in the block');
});

test('no EFSP message handler ever calls _showMutationError with the whole ack message', () => {
  const src = ['app.js', 'panels/efsp/efsp-messages.js', 'panels/efsp/airspace-panel.js', 'panels/efsp/frequency-panel.js']
    .map(f => fs.readFileSync(path.join(import.meta.dirname, '../app/public/js', f), 'utf8')).join('\n');
  const calls = src.match(/_showMutationError\([^)]*\)/g) || [];
  assert.ok(calls.length > 0, 'the call sites moved — this guard needs updating');
  for (const call of calls) assert.doesNotMatch(call, /^_showMutationError\(\s*msg\s*\)$/, `still passes the whole message: ${call}`);
});
