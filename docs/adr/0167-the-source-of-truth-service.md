# 0167: The source-of-truth service

**Status.** Accepted (2026-11-29). [SOURCE-DEFINED]: `docs/wip/DES-SSOT.md`, approved by the human on 2026-11-28
(§4 the rules, §5 the architecture, §8 phase 2); the builder's calls are in `docs/wip/SSOT-PLAN-P02.md`, "Decisions
this plan takes", and were refined during the build (branch `ssot-p02`). Amended by [0168](0168-sim-time-and-mission-identity-come-from-the-sot.md) (§3: steps 3-4 are
`recordChange`; app id `sot` is reserved; §8: `sot`'s `mem_limit` is 160m) and by
[0169](0169-flight-plans-and-airspace-bookings-in-the-sot.md) (§3: a domain may refuse inside the transaction with
404 or 409, and a send returns a `result`; §2: the backup exists).

## Context

The apps in this monorepo keep their own copies of shared data, and the copies have drifted apart (`docs/wip/SSOT.md`,
D1-D16). Phase 1 moved the reference data into `refdata/`. What is left changes at run time (sim time, flight plans,
bookings, live frequencies, the live airspace registry) and today travels app to app: sourcedcs-web and crc-sync
call each other (`/api/fpl1801/*`, `/api/bookings/service/upcoming`, `/api/airspace-registry*`), and crc-sync's clock
invents a time when DCS gives none.

DES-SSOT puts all of it behind one service, the SOT, with its own Postgres. Phase 2 builds that service and deploys
it. It holds no domain yet; phase 3 (sim time) is its first user.

## Decision

### 1. The rules (DES-SSOT §4)

1. **The SOT is the only writer of what it holds.** Apps send change requests over HTTP with their own app key. For
   each item the SOT knows which apps may send changes, and it records the app and the acting user for every change.
   No app writes into the SOT's database, and no app writes another app's data.
2. **Every answer carries a state**: `OK` with the value and the time it was true (`asOf`), or `NONE` with an
   UPPER_SNAKE reason. The SOT never fills a gap with a guess.
3. **When the SOT cannot answer** (unreachable, or `NONE`), an app shows the error, keeps working without the datum
   as usefully as it can, or keeps showing the last answer the SOT gave it, **marked old**. That copy is never
   edited and never served onward as current.
4. **Never guess a value and never get it another way.** No direct app-to-app fallback, no hardcoded default.
5. **Reference data baked into an image is not a second source.** It is the SOT's own `refdata/` files at the same
   version, read locally, which is what lets crc-sync start while the SOT is down.

### 2. The phase 2 decisions (DES-SSOT §9, "left to the builder")

| Question | Decision | Why |
|---|---|---|
| **Shared client** | One package, `sot-client/`, as a `file:` dependency. App images get it through a named build context `sotclient`. | The refdata pattern, which already works in CI and Docker; no hand copy under a parity test. |
| **Stream transport** | Server-Sent Events, `GET /v1/stream?topics=a,b`. Reconnect with `Last-Event-ID`. | Changes only flow server to app, and SSE's resume header *is* catch-up. Writes stay plain HTTP. |
| **Topic layout** | One topic per domain item, `<domain>.<item>` (e.g. `sim.time`, `flight-plans.dd1801`). | Apps subscribe to exactly what they read. |
| **Cursor** | The event id is `<epoch>~<topic>=<seq>,<topic>=<seq>`, the whole cursor. `epoch` is a random id made once when the database is created. | A rebuilt database gets a new epoch, so a client never mixes the sequences of two databases. |
| **Catch-up limit** | Each topic keeps its last 1000 events. A cursor older than that gets one `resync` event for the topic. | The client re-reads the item with `get`, and memory stays bounded. |
| **App identity** | Every env var `SOT_KEY_<APP>` defines the app id `<app>`, lower-cased with `_` as `-` (`SOT_KEY_CRC_SYNC` is `crc-sync`). There is no built-in app list. | Works for N apps. An unset key means that app cannot authenticate, never a default. |
| **Actor** | Optional header `X-SOT-Actor: {"sub": "...", "name": "..."}`, recorded in the audit row. | The SOT trusts the app, not the user (rule 1). |
| **Database roles** | One role `sot`, owning database `sot`. Schemas: `sot_core` now, then `sot_<domain>` per phase. | The SOT is the only writer, so per-app database users have nothing to protect. |
| **Refdata served by the SOT** | Not in phase 2. | Nothing reads it from the SOT yet; atobrief and crc-sync use their baked copies. |
| **Backup** | Not in phase 2. The database holds no domain data until phase 4, and **a backup must exist before phase 4 merges**. | The human parked backups (2026-11-28); nothing needs one before phase 4. |

### 3. The change pipeline

`POST /v1/<domain>/<item>` runs `submitChange` (`sot/src/changes.ts`):

1. **Sender check**: an app that is not a sender of the item gets 403. Nothing is written.
2. **Validate**: the domain's `validate`; an invalid body gets 400 `{ error, detail }`. Nothing is written.
3. **One transaction**: lock the topic's row (`select … for update`, created on first use), apply the change through
   the domain's `apply`, insert the event at seq + 1, set the topic's seq, insert the audit row (app, actor `sub` and
   `name`, item, the validated body), and delete the topic's events older than the last 1000. Any failure rolls all of
   it back. The row lock serialises the sends to one topic, so their seqs are distinct and gap-free in commit order.
4. **Publish** the change to the stream hub only after the commit. A publish failure is logged and never fails a
   committed send: a stream that missed it sees the gap on its next change or reconnect and resyncs.

`GET /v1/<domain>/<item>` answers the item's `Answer` with 200, for `OK` and for `NONE`. An item no domain registers is
404. Domains plug in through a registry (`sot/src/domains/registry.ts`); phase 2 registers none (tests use a fake one).

### 4. The stream

`GET /v1/stream?topics=…` takes its cursor from `Last-Event-ID` (or a `cursor` query). Per topic: a missing or
malformed cursor, another epoch, a seq beyond the topic's, or a seq the kept events no longer reach gets one `resync`
and goes on from the topic's current seq; otherwise the kept events after the cursor are replayed in order. An unknown
topic gets one `resync` and nothing more. The stream subscribes to the hub before it reads the catch-up and buffers,
so no change is lost or sent twice across the switch, and a gap seen live is a `resync`, never a silent skip. A
`: hb` heartbeat goes out every 15 s.

### 5. Errors and status

Every response is JSON, never Express's HTML page and never a stack.

- 401 missing or wrong key; 503 `{ state: 'NONE', reason: 'NOT_CONFIGURED' }` when no key is set at all (the
  status as `service-token.js`; the reason tells a client it is not an outage). Keys are compared as SHA-256 hashes with `timingSafeEqual`, against every key.
- 403 not a sender; 400 invalid body, bad JSON or a malformed `X-SOT-Actor`; 404 unknown item or route. A change
  body is a JSON object or array: `express.json()` stays strict, so a bare primitive or `null` is 400 before the
  domain's `validate` sees it.
- **503 `{ state: 'NONE', reason: 'DB_UNAVAILABLE' }` only for a database that is unreachable or going away**:
  connection errors (`ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`, …, pg's and PGlite's connection-lost messages),
  SQLSTATE class `08` and `57P01`-`57P03` (`sot/src/db/database-error.ts`). `GET /healthz` answers the same 503
  when `select 1` fails or takes longer than 3 s.
- **Any other database error is 500 `{ error: 'internal error' }`**, logged with its SQLSTATE and the item, never
  with its message or body values (a message may quote the request). **Any other error is the same 500**, logged
  with its name, the item and its stack frames, never its message (a domain's `TypeError` may quote a body value). A
  failed stream subscriber or publish is logged the same way, name and stack frames only (`sot/src/error-log.ts`).

`X-SOT-Actor` is strict: a JSON object with only `sub` and `name`, each a string or null (absent counts as null).

### 6. Start-up, migrations, shutdown

- **Config is read from the injected env** in `createApp` (the crc-sync rule); only `sot/src/server.ts` reads
  `process.env`.
- **A start-up error prints one line and exits 1**: `SOT_DATABASE_URL` unset or empty, a `PORT` that is not a port
  number, a failed migration (the line names its file), a port in use.
- **App keys**: a bare `SOT_KEY_`, an app id that is not a name, two variables for one app id, or two apps with the
  same key value is a start-up error. The line names the variables, never a key.
- **Names**: app ids, domain names and item names all match `/^[a-z0-9]+(-[a-z0-9]+)*$/` (`sot/src/names.ts`). A
  registered domain or item that does not is a start-up error: a `~ , = .` in a name would break the cursor or let
  two items share a topic.
- **Migrations** (`sot/src/db/migrate.ts`): every `migrations/<schema>/<NNNN>_*.sql` not yet in
  `sot_core.migrations`, `core/` first, then the other schema directories in path order, each file in its own
  transaction. A `.sql` file in a schema directory that is not named `NNNN_<name>.sql` is a start-up error, never
  skipped.
- **SIGTERM and SIGINT shut down cleanly** (`sot/src/shutdown.ts`): stop accepting, end every open connection (open
  streams among them), close the database, exit 0. A second signal, a failing database close or a shutdown longer
  than 5 s exits 1.

### 7. The client, `sot-client/`

CommonJS, no dependencies, with types (`index.d.ts`).

- **`get(domain, item)`** remembers the last `OK` answer per item, in memory only. A network error, a timeout (3 s),
  a 5xx or a body that breaks off while it is read returns that answer with `old: true` and its original `asOf`, or
  `NONE UNREACHABLE` if there is none. A definite answer (a 200 `NONE`, a 401, 403 or 404) forgets it; 401, 403 and
  404 are `NONE UNAUTHORIZED`, `FORBIDDEN` and `UNKNOWN_ITEM`, a 503 `NONE NOT_CONFIGURED` is `NONE NOT_CONFIGURED`
  (and forgets it too), and a 200 that is not an Answer is `NONE BAD_RESPONSE`. A refusal is never covered by a
  remembered answer.
- **`send(domain, item, body, actor?)`** returns `{ ok: true, seq }` or `{ ok: false, status, error }`; status `0`,
  `unreachable` when no answer came. **A send that timed out may have landed**: a caller that retries must expect its
  change may already be in.
- **`subscribe(topics, handlers)`** follows the SSE stream with `Last-Event-ID` resume. On a drop, a failed request,
  a 5xx or 45 s without an event or heartbeat it reconnects after 1 s, 2 s, 4 s … at most 30 s, and the backoff
  starts again only after a healthy connection (one that got an event or stayed up 10 s). A 400, 401, 403 or 503
  `NOT_CONFIGURED` is `onState('refused', status)`, retried every 30 s. An empty topic list or a topic that is not
  `<domain>.<item>` of names throws at once. A handler that throws, or an event with malformed data, is
  reported through `onError` and skipped: it is never redelivered.

### 8. Deploy

- `sot` and `sot-postgres` (`postgres:17-alpine`) are services in `infra/docker-compose.yml`. The SOT listens on 3100
  on the `web` and `internal` networks, publishes no port and is never routed by nginx; `sot-postgres` is on
  `internal` only, with volume `sot-pgdata`. Memory: `sot-postgres` `mem_limit: 160m` with small buffers and 20
  connections, `sot` `mem_limit: 128m` with `NODE_OPTIONS=--max-old-space-size=64` (the whole V8 heap, young generation included, is then about 112 MB). `sot` has a healthcheck,
  busybox `wget -qO- http://127.0.0.1:3100/healthz` every 30 s (unhealthy also while the database is down).
- **`sot` waits for `sot-postgres` only to start, not to be healthy**, so a failing database never turns a deploy red
  under `deploy.yml`'s `set -e`. The SOT exits 1 while it cannot connect and `restart: unless-stopped` retries it.
  For the same reason no app may `depends_on: sot` with `condition: service_healthy`.
- `.github/workflows/sot-docker.yml` tests `sot` and `sot-client` (with a Postgres service for the integration test)
  and builds `ghcr.io/niknam3/sourcedcs/sot` on `main`, `dev` and `v*` tags. `deploy.yml` listens to it and its scoped
  `docker compose pull` gains `sot`, never `postgres`.
- `SOT_DB_PASSWORD`, `SOT_KEY_CRC_SYNC` and `SOT_KEY_SOURCEDCS_WEB` are in `.env.example` (empty); the human has set
  them in the server's `infra/.env`.

### 9. Module layout

| File | Job |
|---|---|
| `sot/src/server.ts` | start: database, app, migrations, listen, signals |
| `sot/src/app.ts` | `createApp({ env, db, registry })`, the composition root |
| `sot/src/config.ts` | `SOT_DATABASE_URL`, `PORT`, the app keys, from the injected env |
| `sot/src/names.ts` | the one name pattern for app ids, domains and items |
| `sot/src/error-log.ts` | how an unexpected error is logged: name and stack frames, never the message |
| `sot/src/answer.ts` | `Answer<T>`, `ok`, `none` |
| `sot/src/listen.ts`, `sot/src/shutdown.ts` | listening, clean shutdown |
| `sot/src/auth/app-keys.ts`, `senders.ts`, `actor.ts` | the key gate, who may send an item, `X-SOT-Actor` |
| `sot/src/changes.ts` | the change pipeline |
| `sot/src/domains/registry.ts` | the domain registry and topic names |
| `sot/src/routes/domains.ts`, `health.ts`, `errors.ts` | item routes, `/healthz`, the JSON error handlers |
| `sot/src/stream/cursor.ts`, `hub.ts`, `sse-route.ts` | the cursor, the in-process hub, `/v1/stream` |
| `sot/src/db/db.ts`, `pg.ts`, `pglite.ts`, `migrate.ts`, `database-error.ts` | the `Db` interface, Postgres, PGlite for tests, migrations, which errors mean unavailable |
| `sot/migrations/core/0001_core.sql` | `sot_core`: meta (epoch), topics, events, audit |
| `sot-client/index.js`, `last-answers.js`, `sse.js`, `stream-events.js`, `not-configured.js`, `topics.js` | `get`/`send`, the last-answer memory, the stream connection with its backoff, handing events to the handlers, the 503 `NOT_CONFIGURED` test, topic names |

## Consequences

- **Apps never write each other's data.** From phase 3 on, a shared datum is sent to the SOT and read from it; the
  app-to-app calls of DES-SSOT goal 3 go as their phases land.
- **The deploy pulls `sot`.** Every deploy now also pulls and recreates the SOT; Postgres stays out of the pull.
- **A backup is owed before phase 4**, the first phase that stores data. Until then `sot-pgdata` holds only the core
  tables, and losing it costs a new epoch (every client resyncs) and nothing else.
- The audit row records the validated body, not a before/after pair as DES-SSOT §5.1 sketched; a domain that needs the
  old value can put it in its event payload.
- The next ADR in the SSOT series (sim time, phase 3) is 0168.
