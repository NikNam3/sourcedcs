# @sourcedcs/sot-client

The client apps (crc-sync, sourcedcs-web) use to talk to the SOT service. CommonJS, no dependencies, Node 22.
Apps take it as a `file:` dependency; images get it through the named build context `sotclient`.

```js
const { createSotClient } = require('@sourcedcs/sot-client');
const sot = createSotClient({ baseUrl: 'http://sot:3100', appKey: process.env.SOT_KEY });
```

## `get(domain, item)`

Answers `{ state: 'OK', value, asOf }` or `{ state: 'NONE', reason }`, as the SOT does.

- An OK answer is remembered in memory per `domain.item`. A definite answer (a 200 NONE, a 401, 403 or 404)
  forgets it.
- A network error, a timeout (3 s, `timeoutMs`), a body that breaks off while it is read, or a 5xx returns the remembered answer with `old: true` and its
  original `asOf`, or NONE `UNREACHABLE` if there is none. The remembered answer is never refreshed by itself and
  never written to disk.
- 401, 403 and 404 are NONE `UNAUTHORIZED`, `FORBIDDEN` and `UNKNOWN_ITEM`, a 503 NONE `NOT_CONFIGURED` (the SOT
  runs with no app keys set) is NONE `NOT_CONFIGURED`, and a 200 that is not an Answer is NONE `BAD_RESPONSE` (a
  body that arrived whole but is not an Answer). These are never covered by a remembered answer, and each forgets
  it: a refusal, an unconfigured SOT or a broken answer is not an outage.

## `send(domain, item, body, actor?)`

`body` must be a JSON object or array: the SOT parses strictly, so a bare primitive or `null` is a 400 before the
domain ever validates it.

POSTs `body` as JSON, with `actor` (`{ sub, name }`) in `X-SOT-Actor`. Returns `{ ok: true, seq }`, or
`{ ok: false, status, error }`: the SOT's status and error (plus `detail`, the field message of a 400, and
`conflict`, the record in the way of the change, each when the SOT gave one), or status `0` and `unreachable` when the request never got an answer. **`unreachable` means unknown, not "not applied"**: a request that timed out or lost its connection
may still have reached the SOT and been applied. A caller that retries must expect its change may already be in.

## `subscribe(topics, { onChange, onResync, onState })`

Follows `GET /v1/stream` for topics named `<domain>.<item>`, each part a name (`/^[a-z0-9]+(-[a-z0-9]+)*$/`). An
empty list or any other topic throws a `TypeError` at once, instead of a stream the SOT refuses forever. `onChange({ topic, seq, payload })` per change;
`onResync(topic)` when the SOT cannot replay a topic, the cue to call `get` again; `onError(error, context)` when
a handler throws or an event's data is malformed (default: `console.error` with the event, topic and seq, never
payload values). The stream moves past such an event and goes on; it is never redelivered. `onState(state,
status?)` when the connection's state changes:

- `'live'`: connected.
- `'reconnecting'`: the stream dropped, the request failed or got a 5xx, or the stream went silent (no event and no
  `: hb` heartbeat for `staleAfterMs`, default 45 s, a client option). It retries after 1 s, 2 s, 4 s … at most
  30 s, sending the last event id as `Last-Event-ID`, so changes made while it was away are replayed. The backoff
  starts again from 1 s only after a connection that got an event or stayed up 10 s, so a SOT that accepts and
  drops at once is backed off.
- `'refused'`, with the HTTP status: a 400, 401 or 403, or 503 for a SOT with no app keys (NONE `NOT_CONFIGURED`).
  It retries every 30 s.

Returns `{ close() }`.

Client options: `baseUrl`, `appKey`, `fetchImpl` (default `fetch`), `timeoutMs` (per `get` and `send`, default
3000), `staleAfterMs` (default 45000).

## Tests

`npm test` (against a fake server, `test/helpers.js`); `sot/tests/client-e2e.test.ts` runs it against the real SOT on PGlite.
