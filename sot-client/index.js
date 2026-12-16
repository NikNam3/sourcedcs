'use strict';
// createSotClient: how an app reads, writes and follows the SOT. `get` answers what the SOT answers; while the SOT
// cannot be reached (network error, timeout, 5xx) it hands back the last OK answer it saw, marked `old: true`.
// A refusal (401, 403, 404), a SOT with no app keys (503 NOT_CONFIGURED) or a broken answer is never covered up by a
// remembered one.

const { createLastAnswers } = require('./last-answers.js');
const { NOT_CONFIGURED, isNotConfigured } = require('./not-configured.js');
const { subscribeStream } = require('./sse.js');
const { checkTopics } = require('./topics.js');

const TIMEOUT_MS = 3000;
const REASON = /^[A-Z][A-Z0-9_]*$/;
const REFUSALS = new Map([
  [401, 'UNAUTHORIZED'],
  [403, 'FORBIDDEN'],
  [404, 'UNKNOWN_ITEM'],
]);

const none = (reason) => ({ state: 'NONE', reason });

// The body as an Answer, or null when it is not one.
function asAnswer(body) {
  if (typeof body !== 'object' || body === null) return null;
  if (body.state === 'OK' && 'value' in body && typeof body.asOf === 'string') {
    return { state: 'OK', value: body.value, asOf: body.asOf };
  }
  if (body.state === 'NONE' && typeof body.reason === 'string' && REASON.test(body.reason)) {
    return none(body.reason);
  }
  return null;
}

// The body as text, or undefined when it never arrived whole (a timeout or a reset while reading it).
async function readText(res) {
  try {
    return await res.text();
  } catch {
    return undefined;
  }
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function createSotClient({ baseUrl, appKey, fetchImpl = fetch, timeoutMs = TIMEOUT_MS, staleAfterMs }) {
  const base = baseUrl.replace(/\/+$/, '');
  const last = createLastAnswers();
  const itemUrl = (domain, item) => `${base}/v1/${encodeURIComponent(domain)}/${encodeURIComponent(item)}`;
  const auth = { authorization: `Bearer ${appKey}` };

  async function get(domain, item) {
    const topic = `${domain}.${item}`;
    const unreachable = () => last.recall(topic) ?? none('UNREACHABLE');
    let res;
    try {
      res = await fetchImpl(itemUrl(domain, item), { headers: auth, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      return unreachable();
    }
    if (await isNotConfigured(res)) {
      last.forget(topic);
      return none(NOT_CONFIGURED);
    }
    if (res.status >= 500) {
      await res.body?.cancel().catch(() => undefined);
      return unreachable();
    }
    const refusal = REFUSALS.get(res.status);
    if (refusal !== undefined) {
      await res.body?.cancel().catch(() => undefined);
      last.forget(topic);
      return none(refusal);
    }
    const text = await readText(res);
    if (text === undefined) return unreachable();
    const answer = res.status === 200 ? asAnswer(parseJson(text)) : null;
    if (answer === null) return none('BAD_RESPONSE');
    if (answer.state === 'OK') last.remember(topic, answer);
    else last.forget(topic);
    return answer;
  }

  async function send(domain, item, body, actor) {
    const headers = { ...auth, 'content-type': 'application/json' };
    if (actor !== undefined) headers['x-sot-actor'] = JSON.stringify({ sub: actor.sub, name: actor.name });
    let res;
    try {
      res = await fetchImpl(itemUrl(domain, item), {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { ok: false, status: 0, error: 'unreachable' };
    }
    const text = await readText(res);
    if (text === undefined) return { ok: false, status: 0, error: 'unreachable' };
    const answer = parseJson(text);
    if (res.status === 200) {
      if (!Number.isSafeInteger(answer?.seq)) return { ok: false, status: 200, error: 'bad response' };
      return 'result' in answer ? { ok: true, seq: answer.seq, result: answer.result } : { ok: true, seq: answer.seq };
    }
    const error = answer?.error ?? answer?.reason ?? `HTTP ${String(res.status)}`;
    const failed = { ok: false, status: res.status, error: String(error) };
    // The field message of a 400 ('invalid body'), when the SOT gave one.
    if (typeof answer?.detail === 'string') failed.detail = answer.detail;
    // The record in the way of a refused change, when the SOT named one.
    const conflict = answer?.conflict;
    if (typeof conflict === 'object' && conflict !== null && !Array.isArray(conflict)) failed.conflict = conflict;
    return failed;
  }

  function subscribe(topics, handlers = {}) {
    checkTopics(topics);
    return subscribeStream({ baseUrl: base, appKey, fetchImpl, topics, handlers, staleAfterMs });
  }

  return { get, send, subscribe };
}

module.exports = { createSotClient };
