'use strict';
// The change stream: GET /v1/stream as Server-Sent Events, parsed from the fetch body (no EventSource). It
// reconnects with backoff 1 s, 2 s, 4 s … capped at 30 s, sending the last event id as Last-Event-ID, so the SOT
// replays what was missed (or sends a resync for a topic it cannot replay).

const FIRST_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;
const STALE_AFTER_MS = 45_000; // three of the SOT's 15 s heartbeats
const REFUSED = new Set([400, 401, 403]); // the request itself is wrong: retrying soon will not help

// Feeds text in, calls onMessage({ id, event, data }) per complete message. Comment lines (`: hb`) are skipped.
function createSseParser(onMessage) {
  let text = '';
  let fields = { id: null, event: 'message', data: [] };
  const line = (raw) => {
    const l = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (l === '') {
      if (fields.data.length > 0) onMessage({ id: fields.id, event: fields.event, data: fields.data.join('\n') });
      fields = { id: null, event: 'message', data: [] };
      return;
    }
    if (l.startsWith(':')) return;
    const colon = l.indexOf(':');
    const name = colon < 0 ? l : l.slice(0, colon);
    const value = colon < 0 ? '' : l.slice(colon + 1).replace(/^ /, '');
    if (name === 'id') fields.id = value;
    else if (name === 'event') fields.event = value;
    else if (name === 'data') fields.data.push(value);
  };
  return {
    push(chunk) {
      text += chunk;
      let newline;
      while ((newline = text.indexOf('\n')) >= 0) {
        line(text.slice(0, newline));
        text = text.slice(newline + 1);
      }
    },
  };
}

// Opens the stream and keeps it open until close(). Handlers: onChange({ topic, seq, payload }), onResync(topic),
// onState(state, status?), each optional. onState is called only when the state changes: 'live'; 'reconnecting'
// after a drop, a network error, a 5xx or a silent stream (nothing, not even a heartbeat, for staleAfterMs);
// 'refused' with the HTTP status for a 400, 401 or 403, retried only every 30 s.
function subscribeStream({ baseUrl, appKey, fetchImpl, topics, handlers, staleAfterMs = STALE_AFTER_MS }) {
  const abort = new AbortController();
  let lastId = null;
  let state = null;
  let timer = null;
  const setState = (next, status) => {
    const key = status === undefined ? next : `${next} ${String(status)}`;
    if (key === state) return;
    state = key;
    if (status === undefined) handlers.onState?.(next);
    else handlers.onState?.(next, status);
  };
  const dispatch = ({ id, event, data }) => {
    if (id !== null && id !== '') lastId = id;
    let parsed;
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }
    if (event === 'change') handlers.onChange?.({ topic: parsed.topic, seq: parsed.seq, payload: parsed.payload });
    else if (event === 'resync') handlers.onResync?.(parsed.topic);
  };

  // One connection. 'live' if it went live (the backoff starts again from 1 s), 'refused' for a 400/401/403,
  // 'failed' otherwise.
  const connect = async () => {
    const headers = { authorization: `Bearer ${appKey}`, accept: 'text/event-stream' };
    if (lastId !== null) headers['last-event-id'] = lastId;
    const url = `${baseUrl}/v1/stream?topics=${encodeURIComponent(topics.join(','))}`;
    const connection = new AbortController();
    const signal = AbortSignal.any([abort.signal, connection.signal]);
    // The watchdog, from the request on: any bytes (an event or a `: hb` comment) prove the SOT is still there.
    let watchdog = setTimeout(() => connection.abort(), staleAfterMs);
    let res;
    try {
      res = await fetchImpl(url, { headers, signal });
    } catch {
      clearTimeout(watchdog);
      return { kind: 'failed' };
    }
    if (res.status !== 200 || res.body === null) {
      clearTimeout(watchdog);
      await res.body?.cancel().catch(() => undefined);
      return REFUSED.has(res.status) ? { kind: 'refused', status: res.status } : { kind: 'failed' };
    }
    setState('live');
    const parser = createSseParser(dispatch);
    const decoder = new TextDecoder();
    try {
      for await (const chunk of res.body) {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => connection.abort(), staleAfterMs);
        if (abort.signal.aborted) break;
        parser.push(decoder.decode(chunk, { stream: true }));
      }
    } catch {
      // the connection broke, went silent, or close() aborted it
    } finally {
      clearTimeout(watchdog);
    }
    return { kind: 'live' };
  };

  const run = async () => {
    let delay = FIRST_DELAY_MS;
    while (!abort.signal.aborted) {
      const result = await connect();
      if (abort.signal.aborted) return;
      let wait;
      if (result.kind === 'refused') {
        setState('refused', result.status);
        wait = MAX_DELAY_MS;
      } else {
        setState('reconnecting');
        if (result.kind === 'live') delay = FIRST_DELAY_MS;
        wait = delay;
        delay = Math.min(delay * 2, MAX_DELAY_MS);
      }
      await new Promise((resolve) => {
        timer = setTimeout(resolve, wait);
        abort.signal.addEventListener('abort', resolve, { once: true });
      });
      clearTimeout(timer);
    }
  };
  run();

  return {
    close() {
      abort.abort();
      clearTimeout(timer);
    },
  };
}

module.exports = { createSseParser, subscribeStream };
