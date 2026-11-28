'use strict';
// createSotClient: how an app reads, writes and follows the SOT. `get` answers what the SOT answers; while the SOT
// cannot be reached (network error, timeout, 5xx) it hands back the last OK answer it saw, marked `old: true`.
// A refusal (401, 403, 404) or a broken answer is never covered up by a remembered one.

const { createLastAnswers } = require('./last-answers.js');
const { subscribeStream } = require('./sse.js');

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

async function readJson(res) {
  try {
    return await res.json();
  } catch {
    return undefined;
  }
}

function createSotClient({ baseUrl, appKey, fetchImpl = fetch, now = () => new Date(), timeoutMs = TIMEOUT_MS }) {
  void now; // part of the interface; nothing here needs the clock yet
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
    if (res.status >= 500) {
      await res.body?.cancel().catch(() => undefined);
      return unreachable();
    }
    const refusal = REFUSALS.get(res.status);
    const body = await readJson(res);
    if (refusal !== undefined) return none(refusal);
    const answer = res.status === 200 ? asAnswer(body) : null;
    if (answer === null) return none('BAD_RESPONSE');
    if (answer.state === 'OK') last.remember(topic, answer);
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
    const answer = await readJson(res);
    if (res.status === 200) {
      return Number.isSafeInteger(answer?.seq)
        ? { ok: true, seq: answer.seq }
        : { ok: false, status: 200, error: 'bad response' };
    }
    const error = answer?.error ?? answer?.reason ?? `HTTP ${String(res.status)}`;
    return { ok: false, status: res.status, error: String(error) };
  }

  function subscribe(topics, handlers = {}) {
    return subscribeStream({ baseUrl: base, appKey, fetchImpl, topics, handlers });
  }

  return { get, send, subscribe };
}

module.exports = { createSotClient };
