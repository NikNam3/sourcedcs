/* What a refusal says. Every refusal crc-sync answers is worded by one table, panels/flight/refusal-words.js; the line
 * (panel/refusal.js) is where the FREQUENCIES and alert answers no form took are shown. docs/ui-findings F-103: the
 * machine code and the server's whole detail kept on the line's title and data-reason, never "[object Object]".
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
  const graph = freshGraph();
  const refusal = await graph.import('panels/efsp/panel/refusal.js');
  const { refusalWords } = await graph.import('panels/flight/refusal-words.js');
  return { refusal, refusalWords, banner: els['efsp-mutation-error'], warning: els['efsp-mutation-warning'] };
}

test('every code crc-sync can refuse with has its words, and an unknown one still renders', async () => {
  const { refusal, refusalWords, banner } = await load();
  // The server's whole list (crc-sync/src/efsp/refusals.js REFUSAL_CODES: the kept, the flight's and the airspace's).
  const { REFUSAL_CODES } = createRequire(import.meta.url)('../../crc-sync/src/efsp/refusals.js');
  const missing = REFUSAL_CODES.filter(code => refusalWords({ code }) === 'refused');
  assert.deepEqual(missing, [], 'add words for these to panels/flight/refusal-words.js');
  refusal._showMutationError({ code: 'SOMETHING_NEW' }, null);
  assert.equal(banner.textContent, 'refused');
  assert.equal(banner.dataset.reason, 'SOMETHING_NEW');
});

test("VALIDATION_ERROR's detail is the words; the code and the whole detail stay on the title", async () => {
  const { refusal, banner } = await load();
  refusal._showMutationError({ code: 'VALIDATION_ERROR', detail: 'altLowerFt must be below altUpperFt' }, { subject: 'BLUE RANGE' });
  assert.equal(banner.textContent, 'BLUE RANGE — altLowerFt must be below altUpperFt');
  assert.equal(banner.dataset.reason, 'VALIDATION_ERROR');
  assert.match(banner.title, /^VALIDATION_ERROR: altLowerFt/);
});

test('the refusal on screen is { reason, detail, message, at }; a click or the timer clears it', async () => {
  const { refusal, banner } = await load();
  refusal._showMutationError({ code: 'PERMISSION_DENIED', detail: 'CTR may not release BLUE RANGE' }, { subject: 'BLUE RANGE' });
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

test('every EFSP message handler passes the answer\'s refusal to _showMutationError, never the whole message', () => {
  const src = ['app.js', 'panels/efsp/efsp-messages.js', 'panels/efsp/frequency-panel.js']
    .map(f => fs.readFileSync(path.join(import.meta.dirname, '../app/public/js', f), 'utf8')).join('\n');
  const calls = src.match(/_showMutationError\([^)]*\)/g) || [];
  assert.ok(calls.length > 0, 'the call sites moved — this guard needs updating');
  for (const call of calls) assert.match(call, /^_showMutationError\(msg\.refusal\b/, `not the answer's refusal: ${call}`);
});
