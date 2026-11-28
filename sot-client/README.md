# @sourcedcs/sot-client

The client apps (crc-sync, sourcedcs-web) use to talk to the SOT service. CommonJS, no dependencies, Node 22.
Apps take it as a `file:` dependency; images get it through the named build context `sotclient`.

```js
const { createSotClient } = require('@sourcedcs/sot-client');
const sot = createSotClient({ baseUrl: 'http://sot:3000', appKey: process.env.SOT_KEY });
```

## `get(domain, item)`

Answers `{ state: 'OK', value, asOf }` or `{ state: 'NONE', reason }`, as the SOT does.

- An OK answer is remembered in memory per `domain.item`.
- A network error, a timeout (3 s, `timeoutMs`) or a 5xx returns the remembered answer with `old: true` and its
  original `asOf`, or NONE `UNREACHABLE` if there is none. The remembered answer is never refreshed by itself and
  never written to disk.
- 401, 403 and 404 are NONE `UNAUTHORIZED`, `FORBIDDEN` and `UNKNOWN_ITEM`, and a 200 that is not an Answer is NONE
  `BAD_RESPONSE`. These are never covered by a remembered answer: a refusal or a broken answer is not an outage.

## `send(domain, item, body, actor?)`

POSTs `body` as JSON, with `actor` (`{ sub, name }`) in `X-SOT-Actor`. Returns `{ ok: true, seq }`, or
`{ ok: false, status, error }`: the SOT's status and error, or status `0` and `unreachable` when the request never
got an answer.

## `subscribe(topics, { onChange, onResync, onState })`

Follows `GET /v1/stream` for topics named `<domain>.<item>`. `onChange({ topic, seq, payload })` per change;
`onResync(topic)` when the SOT cannot replay a topic, the cue to call `get` again; `onState(state, status?)` when the
connection's state changes:

- `'live'`: connected.
- `'reconnecting'`: the stream dropped, the request failed or got a 5xx, or the stream went silent (no event and no
  `: hb` heartbeat for `staleAfterMs`, default 45 s, a client option). It retries after 1 s, 2 s, 4 s … at most
  30 s, sending the last event id as `Last-Event-ID`, so changes made while it was away are replayed.
- `'refused'`, with the HTTP status: a 400, 401 or 403. It retries every 30 s.

Returns `{ close() }`.

Client options: `baseUrl`, `appKey`, `fetchImpl` (default `fetch`), `timeoutMs` (per `get` and `send`, default
3000), `staleAfterMs` (default 45000).

## Tests

`npm test` (against a fake server); `sot/tests/client-e2e.test.ts` runs it against the real SOT on PGlite.
