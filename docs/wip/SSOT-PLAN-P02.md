# SSOT phase 2: the SOT service and its Postgres

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the source-of-truth service (`sot/`) with its standalone Postgres, the rules of DES-SSOT §4, a
numbered change stream, an audit trail and a shared client package. It is deployed, but no app uses it yet; phase 3
(sim time) is the first user.

**Architecture:**
- **The service.** `sot/` is a TypeScript Node service with an Express 5 composition root `createApp({ env, db })`.
  - Everything runs through one change pipeline: authenticate the app key, check the app is a sender for the item,
    validate, then one database transaction that does the domain write, an audit row and a stream event.
  - Reads answer `Answer<T>` (`OK` with a value, or `NONE` with a reason).
  - Domains plug in through a registry. Phase 2 ships **no** domain; tests register a fake one.
- **The client.** `sot-client/` is a small CommonJS package with types. Apps depend on it as `file:../sot-client` and
  get it in their images through a named build context, the same pattern as `refdata/`. It gives `get`, `send`,
  `subscribe` and the last-answer memory of rule 3.
- **Tests and deploy.** Postgres runs in production. Every test runs on PGlite, an in-process Postgres, so no test
  needs a server.

**Tech Stack:** Node ≥ 22.18, running `.ts` directly by type stripping as perf does (no build step on the server).
TypeScript ~6 for `tsc --noEmit`, Express 5, `pg` 8, `@electric-sql/pglite` (dev only), ESLint and Prettier from
perf's configs, `postgres:17-alpine`.

**Spec:** `docs/wip/DES-SSOT.md` (approved 2026-11-28): §4 rules, §5 architecture, §8 phase 2. Read §4 and §5
before any task.

## Decisions this plan takes (DES-SSOT §9, "left to the builder")

| Question | Decision | Why |
|---|---|---|
| **Shared client** | One package, `sot-client/`, as a `file:` dependency. Images get it through a named build context `sotclient`. | It is the refdata pattern, which already works in CI and Docker, and it avoids a hand copy under a parity test. |
| **Stream transport** | Server-Sent Events, `GET /v1/stream?topics=a,b`. Reconnect with `Last-Event-ID`. | Changes only flow server → app, and SSE's resume header *is* catch-up. Writes stay plain HTTP. |
| **Topic layout** | One topic per domain item, named `<domain>.<item>` (e.g. `sim.time`, `flight-plans.dd1801`). | Apps subscribe to exactly what they read. |
| **Cursor** | The event id is `<epoch>~<topic>=<seq>,<topic>=<seq>`, the whole cursor. `epoch` is a random id made once when the database is created. | A rebuilt database gets a new epoch, so a client never mixes the sequences of two databases. |
| **Catch-up limit** | Each topic keeps its last 1000 events. A cursor older than that gets one `resync` event for the topic. | The client then re-reads the item with `get`, and memory stays bounded. |
| **App identity** | Every env var `SOT_KEY_<APP>` defines the app id `<app>`, lower-cased with `_` → `-` (e.g. `SOT_KEY_CRC_SYNC` → `crc-sync`). There is no built-in app list. | Works for N apps. An unset key means that app cannot authenticate, never a default. |
| **Actor** | Optional header `X-SOT-Actor: {"sub": "...", "name": "..."}`, recorded in the audit row. | The SOT trusts the app, not the user (DES-SSOT §4 rule 1). |
| **Database roles** | One role `sot`, owning database `sot`. Schemas: `sot_core` now, then `sot_<domain>` per phase. | The SOT is the only writer (rule 1), so per-app database users have nothing to protect. |
| **Refdata served by the SOT** | Not in phase 2. | Nothing reads it from the SOT yet. atobrief and crc-sync use their baked copies. |
| **Backup** | Not in phase 2. The database holds no domain data until phase 4, and **a backup must exist before phase 4 merges**. | The human parked backups (2026-11-28), and nothing needs one before phase 4. |

## Global Constraints

- **Branch and commits.** Branch `ssot-p02` in a worktree, never `main`. One commit per task, ending with the session's
  attribution line.
- **Tests.** Every test runs with `nice -n 19`, only the files the task names. Full suites run once, in Task 10.
- **TypeScript config.** `sot/tsconfig.json` copies `perf/tsconfig.json`'s compiler options, except `lib` is
  `["ES2023"]` (no DOM).
  - Code is erasable-syntax-only: no `enum`, no `namespace`, no parameter properties.
  - Imports carry their `.ts` extension.
- **Config.** All config comes from the injected `env`, read in `createApp` or later, never at import time (the
  crc-sync rule).
- **Errors.** A missing required env var (`SOT_DATABASE_URL`) is a start-up error naming the variable.
- **Answers.** The SOT never fills a gap. A read with nothing to give answers `{ state: 'NONE', reason }`, where
  `reason` is an UPPER_SNAKE code.
- **HTTP status.**
  - 401: missing or wrong key.
  - 403: the app is not a sender for the item.
  - 400: invalid body, as `{ error, detail }`.
  - 404: unknown item.
  - 503: database unreachable, as `{ state: 'NONE', reason: 'DB_UNAVAILABLE' }`.
  - Every response is JSON.
- **Exposure.** The SOT is on the compose `internal` and `web` networks and is never routed by nginx.
  `sot-postgres` is on `internal` only.
- **Memory on prod** (1 vCPU, 2 GB, swap in use):
  - `sot-postgres`: `mem_limit: 160m`, started with `-c shared_buffers=16MB -c max_connections=20 -c work_mem=2MB -c maintenance_work_mem=16MB`;
  - `sot`: `mem_limit: 128m`.
- **Deploy.** `sot` joins `deploy.yml`'s scoped `docker compose pull` and its `workflow_run.workflows` list.
  `postgres` is never added to the pull (CLAUDE.md, "found the hard way").
- **Secrets.** Never edit `infra/.env`. New variables go into `.env.example` with empty values; the human fills
  `infra/.env`.
- **No god files.** One job per file. Split any file before about 300 lines.

## Review Focus

1. **A send whose transaction fails halfway** (say the audit insert throws). Nothing may be written: no domain row,
   no event, and the app gets 503 or 400, never 200. Test in Task 4.
2. **Two sends to one topic at the same moment.** Their `seq` values must be distinct and gap-free in commit order,
   and a subscriber must see both. Test in Task 4 (sequence allocation inside the transaction, `SELECT … FOR UPDATE`
   on the topic's counter row).
3. **A client reconnecting with a cursor from a different epoch**, after the database was rebuilt. It must get a
   `resync` for every topic it asked for, never events with recycled numbers. Test in Task 5.
4. **A malformed `Last-Event-ID`** (garbage, an unknown topic, a negative seq). Garbage means "from now, with a
   resync per topic", not a 500 and not "replay everything". Test in Task 5.
5. **The SOT unreachable while an app has answers in memory.** `sot-client` must hand back the last `OK` answer
   marked `old: true` with its `asOf`. After a process restart it must answer `NONE` / `UNREACHABLE`. It never invents
   a value. Test in Task 6.

---

### Task 1: `sot/` scaffold, `Answer`, config, health

**Files:**
- Create: `sot/package.json`
  - `"type": "module"`, `engines.node ">=22.18"`;
  - scripts `start: node src/server.ts`, `typecheck: tsc --noEmit`, `lint: eslint .`,
    `format:check: prettier --check .`, `test: node --test 'tests/**/*.test.ts'`;
  - dependencies `express@^5`, `pg@^8`;
  - devDependencies: perf's `@eslint/js`, `eslint`, `prettier`, `typescript`, `typescript-eslint` and `@types/node`
    at the same versions, plus `@types/express`, `@types/pg` and `@electric-sql/pglite`.
- Create: `sot/tsconfig.json`, `sot/eslint.config.js`, `sot/.prettierrc.json` (copy perf's, without the browser
  parts), `sot/.gitignore` (`node_modules/`).
- Create: `sot/src/answer.ts`, `sot/src/config.ts`, `sot/src/app.ts`, `sot/src/server.ts`, `sot/src/routes/health.ts`
- Create: `sot/README.md`: what the SOT is (link DES-SSOT), how to run and test, the env vars.
- Test: `sot/tests/answer.test.ts`, `sot/tests/config.test.ts`, `sot/tests/health.test.ts`

**Interfaces:**
- **Produces** `answer.ts`:
  - `export type Answer<T> = { state: 'OK'; value: T; asOf: string } | { state: 'NONE'; reason: string };`
  - `export function ok<T>(value: T, asOf: Date): Answer<T>`, where `asOf` is an ISO string;
  - `export function none(reason: string): Answer<never>`, which throws `TypeError` unless `reason` matches
    `/^[A-Z][A-Z0-9_]*$/`.
- **Produces** `config.ts`:
  - `export type SotConfig = { port: number; databaseUrl: string; appKeys: ReadonlyMap<string, string> };`
  - `export function readConfig(env: Record<string, string | undefined>): SotConfig`.
  - `port` comes from `PORT`, default 3100.
  - `appKeys` maps app id to key from every non-empty `SOT_KEY_*`.
  - It throws `Error("SOT_DATABASE_URL is not set")`.
- **Produces** `app.ts`:
  - `export function createApp(deps: { env: Record<string, string | undefined>; db: Db; registry?: DomainRegistry }): express.Express`.
  - `Db` and `DomainRegistry` are defined in Tasks 2 and 4. Until then, type them as `unknown` and wire them later.
- **Produces** `GET /healthz`:
  - `200 { state: 'OK', value: { db: 'up' }, asOf }` when `select 1` succeeds;
  - `503 { state: 'NONE', reason: 'DB_UNAVAILABLE' }` when it fails.

- [ ] **Step 1: Write the failing tests.**
  - `ok(1, new Date(0))` deep-equals `{ state: 'OK', value: 1, asOf: '1970-01-01T00:00:00.000Z' }`.
  - `none('bad reason')` throws.
  - `readConfig({ SOT_DATABASE_URL: 'x', SOT_KEY_CRC_SYNC: 'k1', SOT_KEY_SOURCEDCS_WEB: 'k2', SOT_KEY_EMPTY: '' }).appKeys`
    has exactly `crc-sync → k1` and `sourcedcs-web → k2`.
  - `readConfig({})` throws `/SOT_DATABASE_URL/`.
  - Health, with a fake `db` whose `query` resolves: 200. With one that rejects: 503 with the body above. Use
    `app.listen(0)` and `fetch`.
- [ ] **Step 2: Run them.** `cd sot && nice -n 19 npm install && nice -n 19 npm test`. Expected: FAIL.
- [ ] **Step 3: Write the code.**
  - Implement the files.
  - `server.ts` builds the real `Db` (Task 2 replaces a placeholder), calls `createApp` and listens.
  - Until Task 2, `server.ts` may exit with "database layer not implemented".
- [ ] **Step 4: Run the checks.** `nice -n 19 npm test && npm run typecheck && npm run lint && npm run format:check`.
  Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(sot): scaffold, Answer, config, health`.

### Task 2: The database layer and the core migration

**Files:**
- Create: `sot/src/db/db.ts`, `sot/src/db/pg.ts`, `sot/src/db/pglite.ts`, `sot/src/db/migrate.ts`
- Create: `sot/migrations/core/0001_core.sql`
- Modify: `sot/src/server.ts`. It builds `createPgDb(config.databaseUrl)` and runs `migrate(db)` before listening.
  A failed migration exits 1 with the file name.
- Test: `sot/tests/db.test.ts`, `sot/tests/migrate.test.ts`

**Interfaces:**
- **Produces** `db.ts`:
  - `export interface Db { query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>; transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>; close(): Promise<void>; }`
- **Produces** `pg.ts`: `createPgDb(url: string): Db`, on a `pg.Pool` with `max: 5`. The transaction does
  `BEGIN` / `COMMIT`, or `ROLLBACK` and rethrow.
- **Produces** `pglite.ts`: `createPgliteDb(): Promise<Db>`, an in-memory database for tests, using PGlite's
  `transaction`.
- **Produces** `migrate.ts`: `migrate(db: Db, dir = <sot>/migrations): Promise<string[]>`.
  - It applies every `<schema>/<NNNN>_*.sql` not yet in `sot_core.migrations`, in path order, each in its own
    transaction, and returns the applied names.
  - The `sot_core` schema and that table are created first, by the runner itself.
- **Produces** `0001_core.sql`:
  - `sot_core.meta (key text primary key, value text not null)`, seeded with `('epoch', gen_random_uuid()::text)`;
  - `sot_core.topics (topic text primary key, seq bigint not null default 0)`;
  - `sot_core.events (topic text not null, seq bigint not null, at timestamptz not null default now(), payload jsonb not null, primary key (topic, seq))`;
  - `sot_core.audit (id bigserial primary key, at timestamptz not null default now(), app text not null, actor_sub text, actor_name text, item text not null, change jsonb not null)`.
  - Check that `gen_random_uuid()` works in PGlite. If it does not, generate the epoch in `migrate.ts` and insert it
    with a parameter.

- [ ] **Step 1: Write the failing tests.**
  - With `createPgliteDb()`: `migrate` returns `['core/0001_core.sql']`, and a second call returns `[]`.
  - `select value from sot_core.meta where key='epoch'` is a 36-character UUID.
  - A `transaction` whose callback inserts an audit row and then throws leaves `count(*)` of `sot_core.audit` at 0.
  - A migration file with a syntax error makes `migrate` reject with a message containing the file name, and
    `sot_core.migrations` does not contain it.
- [ ] **Step 2: Run them.** `cd sot && nice -n 19 node --test tests/db.test.ts tests/migrate.test.ts`. Expected:
  FAIL.
- [ ] **Step 3: Write the code** as listed above.
- [ ] **Step 4: Run the checks.** The Step 2 command, then `npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(sot): database layer (pg, PGlite) and the core schema`.

### Task 3: App keys, senders, actor

**Files:**
- Create: `sot/src/auth/app-keys.ts`, `sot/src/auth/senders.ts`, `sot/src/auth/actor.ts`
- Test: `sot/tests/auth.test.ts`

**Interfaces:**
- **Produces** `app-keys.ts`:
  - `export function requireApp(appKeys: ReadonlyMap<string, string>): express.RequestHandler`.
  - It reads `Authorization: Bearer <key>` and sets `res.locals.app` to the app id.
  - No match → 401 `{ error: 'Invalid or missing SOT app key' }`. No keys configured at all → 503
    `{ error: 'SOT app keys not configured' }`, as `service-token.js` does.
  - The comparison hashes both sides with SHA-256, then uses `crypto.timingSafeEqual`, against every key.
- **Produces** `senders.ts`:
  - `export type Senders = ReadonlyMap<string /* item */, ReadonlySet<string /* app id */>>;`
  - `export function canSend(senders: Senders, item: string, app: string): boolean`.
- **Produces** `actor.ts`:
  - `export type Actor = { sub: string | null; name: string | null };`
  - `export function readActor(header: string | undefined): Actor | { error: string }`.
  - Absent → `{ sub: null, name: null }`. Malformed JSON, or a non-string field → `{ error: 'X-SOT-Actor must be {"sub","name"} JSON' }`.

- [ ] **Step 1: Write the failing tests.**
  - With keys `crc-sync → k1`:
    - `Bearer k1` sets app `crc-sync`;
    - `Bearer k2` → 401;
    - no header → 401;
    - an empty key map → 503.
  - `canSend(new Map([['sim.time', new Set(['sot'])]]), 'sim.time', 'crc-sync') === false`, and the same with app
    `sot` is `true`.
  - `readActor('{"sub":"u1","name":"Nik"}')` deep-equals `{ sub: 'u1', name: 'Nik' }`.
  - `readActor('{')` has `error`.
- [ ] **Step 2: Run it.** `cd sot && nice -n 19 node --test tests/auth.test.ts`. Expected: FAIL.
- [ ] **Step 3: Write the code** as listed above.
- [ ] **Step 4: Run it.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(sot): app keys, sender table, actor header`.

### Task 4: The domain registry and the change pipeline

**Files:**
- Create: `sot/src/domains/registry.ts`, `sot/src/changes.ts`, `sot/src/routes/domains.ts`
- Modify: `sot/src/app.ts` mounts `/v1/<domain>` routes from the registry, behind `requireApp`.
- Test: `sot/tests/changes.test.ts`, `sot/tests/domain-routes.test.ts`, and the helper
  `sot/tests/helpers/fake-domain.ts`

**Interfaces:**
- **Produces** `registry.ts`:
  ```ts
  export type ItemDef = {
    senders: ReadonlySet<string>;                                  // app ids allowed to send changes
    validate(body: unknown): { ok: true; value: unknown } | { ok: false; detail: string };
    apply(tx: Db, value: unknown): Promise<unknown>;               // writes the domain row(s), returns the event payload
    read(db: Db): Promise<Answer<unknown>>;                         // the item's current answer
  };
  export type Domain = { name: string; items: Readonly<Record<string, ItemDef>> };
  export type DomainRegistry = { domains: readonly Domain[] };
  export function topicOf(domain: string, item: string): string;   // `${domain}.${item}`
  ```
- **Produces** `changes.ts`:
  - `export async function submitChange(db: Db, args: { domain: string; item: string; def: ItemDef; app: string; actor: Actor; body: unknown }): Promise<{ status: 200; seq: number } | { status: 400 | 403; error: string; detail?: string }>`.
  - Order:
    1. `canSend`, else 403;
    2. `validate`, else 400;
    3. one `db.transaction`:
       - upsert `sot_core.topics` and `SELECT seq … FOR UPDATE`;
       - `apply`;
       - insert the event at `seq+1`;
       - update the topic's seq;
       - insert the audit row (`change` = `{ body: value }`);
       - delete events of that topic with `seq <= newSeq - 1000`;
    4. return the new seq.
  - A database error propagates, and the route maps it to 503.
- **Produces** routes:
  - `GET /v1/:domain/:item` → `def.read(db)` as JSON (200 for `OK` and for `NONE`);
  - `POST /v1/:domain/:item` → `submitChange`;
  - unknown domain or item → 404 `{ error: 'unknown item' }`.
- **Produces** `fake-domain.ts`, a domain `test` whose item `note` lets app `writer` send `{ text: string }`, stored
  in a test table it creates. Its `read` answers `NONE NO_NOTE` until the first write.

- [ ] **Step 1: Write the failing tests.**
  - **Pipeline:**
    - app `reader` sending → 403, with nothing written;
    - an invalid body → 400, with nothing written;
    - a valid send → `{ status: 200, seq: 1 }`, then 2;
    - `sot_core.audit` has two rows with `app: 'writer'` and the actor;
    - `sot_core.events` for `test.note` has seqs `[1, 2]`.
  - **Failure halfway:** an `ItemDef` whose `apply` throws after inserting its row. The send rejects, and the domain
    table, `events`, `audit` and `topics.seq` are unchanged.
  - **Concurrent sends:** 20 parallel `submitChange` calls on one topic return the seqs `1..20` with none missing and
    none repeated (sorted).
  - **Retention:** after 1005 sends, `events` for the topic holds seqs `6..1005`.
  - **Routes** (over HTTP with `listen(0)` and keys `writer`, `reader`):
    - GET before any write → `{ state: 'NONE', reason: 'NO_NOTE' }`;
    - a POST by `writer` → 200, then GET → `OK` with the text;
    - a POST by `reader` → 403;
    - `GET /v1/nope/x` → 404.
- [ ] **Step 2: Run them.** `cd sot && nice -n 19 node --test tests/changes.test.ts tests/domain-routes.test.ts`.
  Expected: FAIL.
- [ ] **Step 3: Write the code** as listed above.
- [ ] **Step 4: Run them.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(sot): domain registry and the change pipeline (sender check, validate, one transaction)`.

### Task 5: The stream

**Files:**
- Create: `sot/src/stream/cursor.ts`, `sot/src/stream/hub.ts`, `sot/src/stream/sse-route.ts`
- Modify:
  - `sot/src/changes.ts`: after a successful commit, call `hub.publish(topic, seq, payload)`. The hub is injected into
    `submitChange`'s args. Publishing happens after commit, never inside the transaction.
  - `sot/src/app.ts`: mount `GET /v1/stream` behind `requireApp`.
- Test: `sot/tests/cursor.test.ts`, `sot/tests/stream.test.ts`

**Interfaces:**
- **Produces** `cursor.ts`:
  - `export type Cursor = { epoch: string; seqs: ReadonlyMap<string, number> };`
  - `parseCursor(id: string | undefined): Cursor | null` returns null for absent or malformed input.
  - `formatCursor(c: Cursor): string` gives `<epoch>~t1=3,t2=7`, with topics sorted.
- **Produces** `hub.ts`: `createHub(): { publish(topic: string, seq: number, payload: unknown): void; subscribe(topics: string[], fn: (e: { topic: string; seq: number; payload: unknown }) => void): () => void }`
- **Produces** the SSE route `GET /v1/stream?topics=t1,t2`:
  - It sends headers `content-type: text/event-stream`, `cache-control: no-cache`, `x-accel-buffering: no`.
  - It reads the epoch from `sot_core.meta`, and the cursor from `Last-Event-ID`, or from the query `cursor` for
    clients that cannot set headers.
  - Then, per requested topic:
    - **cursor null, or a different epoch:** send `event: resync` with data `{"topic":"t1"}`, then continue from the
      topic's current seq;
    - **cursor seq below the oldest kept event minus 1:** send `resync` for that topic;
    - **otherwise:** replay the kept events with seq greater than the cursor's, in order, then go live through the
      hub.
  - Every message's `id:` is the full updated cursor. Events are `event: change`, with data
    `{"topic","seq","payload"}`.
  - A comment line `: hb` goes out every 15 s. An unknown topic is answered with `resync` and later stays silent.
  - A disconnect unsubscribes from the hub.

- [ ] **Step 1: Write the failing tests.**
  - **Cursor:** round-trips `{ epoch: 'e', seqs: { b: 2, a: 1 } }` to `'e~a=1,b=2'`. `parseCursor('garbage')`,
    `parseCursor('e~a=-1')` and `parseCursor('e~a=x')` are all `null`.
  - **Stream:** over HTTP with the fake domain, read the SSE body with `fetch` and a small line parser in the test:
    - **fresh connect:** one `resync` per topic;
    - **live:** after a send, one `change` with seq 1 whose `id` contains `test.note=1`;
    - **reconnect** with that id, after two more sends made while disconnected: exactly the changes 2 and 3;
    - **after 1005 sends**, a reconnect with `…=1`: `resync`, not 1004 changes;
    - **a cursor with a different epoch:** `resync`;
    - **a garbage `Last-Event-ID`:** `resync`, then live;
    - **status codes:** a missing key gives 401 before any stream starts, and `topics=` empty gives 400.
- [ ] **Step 2: Run them.** `cd sot && nice -n 19 node --test tests/cursor.test.ts tests/stream.test.ts`. Expected:
  FAIL.
- [ ] **Step 3: Write the code** as listed above.
- [ ] **Step 4: Run them.** Same command, then all of `nice -n 19 npm test`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(sot): change stream (SSE, cursor with epoch, catch-up, resync)`.

### Task 6: `sot-client/`

**Files:**
- Create:
  - `sot-client/package.json`: name `@sourcedcs/sot-client`, private, CommonJS, `"main": "index.js"`,
    `"types": "index.d.ts"`, no dependencies, `"engines": { "node": ">=22" }`, script
    `"test": "node --test test/*.test.js"`;
  - `sot-client/index.js`, `sot-client/index.d.ts`, `sot-client/sse.js`, `sot-client/last-answers.js`,
    `sot-client/README.md`.
- Create: `sot-client/.dockerignore` (`test`, `node_modules`).
- Test: `sot-client/test/client.test.js`, against a small fake HTTP server in the test. Also
  `sot/tests/client-e2e.test.ts`, against the real `createApp` on PGlite.

**Interfaces:**
- **Produces:**
  ```js
  createSotClient({ baseUrl, appKey, fetchImpl = fetch, now = () => new Date() }) => ({
    get(domain, item) -> Promise<Known>,
    send(domain, item, body, actor?) -> Promise<{ ok: true, seq } | { ok: false, status, error }>,
    subscribe(topics, { onChange, onResync, onState }) -> { close() },
  })
  ```
- **`Known`** is `Answer & { old?: true }`.
- **`get`:**
  - On HTTP 200, it remembers an `OK` answer per `domain.item` in memory and returns it.
  - On a network error, a timeout (default 3 s, `AbortSignal.timeout`) or a 5xx, it returns the remembered answer
    with `old: true`, or `{ state: 'NONE', reason: 'UNREACHABLE' }` if there is none.
  - A remembered answer is never refreshed by itself, and never written to disk.
- **`subscribe`:**
  - It opens `GET /v1/stream` with `Authorization` and `Last-Event-ID`, parsing SSE from `res.body` with no
    EventSource dependency.
  - It reconnects with backoff 1 s, 2 s, 4 s … capped at 30 s, sending the last `id`.
  - It calls `onState('live' | 'reconnecting')`.
  - `onResync(topic)` is the app's cue to call `get` again.
- **`index.d.ts`** declares all of the above, plus `Answer` matching `sot/src/answer.ts`.

- [ ] **Step 1: Write the failing tests.**
  - **Client tests:**
    - `get` with the fake server returning `OK` returns it;
    - after the server stops, `get` returns the same value with `old: true` and the original `asOf`;
    - a fresh client against a stopped server returns `NONE` / `UNREACHABLE`;
    - `send` returns `{ ok: false, status: 403 }` on a 403;
    - `subscribe` reconnects after the fake server drops the connection, and sends the last `id` as `Last-Event-ID`.
  - **e2e test (`sot/tests/client-e2e.test.ts`),** requiring `../../sot-client/index.js` through `createRequire`:
    - a `writer` client sends;
    - a `reader` client subscribed to `test.note` gets `onResync` and then `onChange` with seq 1;
    - after the server is closed and restarted on the same PGlite database and port, the subscriber gets the changes
      sent in between, and no `resync`.
- [ ] **Step 2: Run them.** `cd sot-client && nice -n 19 npm test`, then
  `cd ../sot && nice -n 19 node --test tests/client-e2e.test.ts`. Expected: FAIL.
- [ ] **Step 3: Write the code** as listed above.
- [ ] **Step 4: Run them.** Same commands. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(sot-client): get with last-answer memory, send, subscribe with catch-up`.

### Task 7: The image and CI

**Files:**
- Create: `sot/Dockerfile`:
  - `FROM node:22-alpine`, `WORKDIR /app`;
  - copy `package*.json`, `npm ci --omit=dev`, `COPY . .`;
  - `USER node`, `EXPOSE 3100`, `CMD ["node", "src/server.ts"]`.
  - Assert Node ≥ 22.18 at build: `RUN node -e "const [a,b]=process.versions.node.split('.').map(Number); if (a<22||(a===22&&b<18)) process.exit(1)"`.
- Create: `sot/.dockerignore` (`node_modules`, `tests`).
- Create: `.github/workflows/sot-docker.yml`, named `Build and Push sot Docker Image`. Model it on
  `perf-docker.yml`:
  - `paths: ['sot/**', 'sot-client/**', '.github/workflows/sot-docker.yml']`;
  - job `test`: `npm ci` in `sot-client` and `sot`, then sot `lint`, `format:check`, `typecheck` and `test`, then
    `sot-client` `npm test`;
  - job `build-and-push` (needs test): only `main`, `dev` and `v*` tags, image
    `ghcr.io/${{ github.repository }}/sot`, with the same tag scheme as perf.
- Modify: `.github/workflows/deploy.yml`:
  - add `"Build and Push sot Docker Image"` to `workflow_run.workflows`;
  - add `sot` to both `docker compose pull` lines (106, 111).
- Modify: `CLAUDE.md`. In "How the docker-image services deploy", the service list and "four" become five, with
  `sot` added.

- [ ] **Step 1: Check the image.** `cd sot && nice -n 19 docker build -t sot-p02 .` succeeds. Then
  `docker run --rm sot-p02 node -e "require('node:fs').accessSync('src/server.ts')"` exits 0.
- [ ] **Step 2: Check the workflows.** `node -e` parse of both workflow files with the `yaml` package from
  `sot/node_modules`, or `python3 -c "import yaml,sys; yaml.safe_load(open(sys.argv[1]))"`, succeeds.
  `grep -c "sot" .github/workflows/deploy.yml` shows the three additions.
- [ ] **Step 3: Commit.** Message: `ci(sot): image, sot-docker workflow, deploy pulls sot`.

### Task 8: Compose, env, infra test

**Files:**
- Modify: `infra/docker-compose.yml`. Add two services and a volume `sot-pgdata`.
  - **`sot-postgres`:**
    - `image: postgres:17-alpine`, `container_name: sot-postgres`, `restart: unless-stopped`,
      `logging: *default-logging`;
    - environment `POSTGRES_DB=sot`, `POSTGRES_USER=sot`, `POSTGRES_PASSWORD=${SOT_DB_PASSWORD}`;
    - `command` with the Global Constraints flags, `mem_limit: 160m`;
    - volume `sot-pgdata:/var/lib/postgresql/data`;
    - network `internal` only;
    - healthcheck `pg_isready -U sot -d sot`.
  - **`sot`:**
    - `image: ${SOT_IMAGE:-ghcr.io/niknam3/sourcedcs/sot:${TAG:-latest}}`, `container_name: sot`,
      `restart: unless-stopped`, `logging: *default-logging`;
    - environment `PORT=3100`, `SOT_DATABASE_URL=postgres://sot:${SOT_DB_PASSWORD}@sot-postgres:5432/sot`, and every
      `SOT_KEY_*` the plan names: `SOT_KEY_CRC_SYNC=${SOT_KEY_CRC_SYNC:-}`,
      `SOT_KEY_SOURCEDCS_WEB=${SOT_KEY_SOURCEDCS_WEB:-}`;
    - `depends_on: { sot-postgres: { condition: service_healthy } }`;
    - networks `web` and `internal`, `mem_limit: 128m`.
  - A comment block in the style of the other services says what it is and links DES-SSOT, and says it is not
    routed by nginx.
- Modify: `.env.example`. Add `SOT_DB_PASSWORD=`, `SOT_KEY_CRC_SYNC=`, `SOT_KEY_SOURCEDCS_WEB=`, each with a one-line
  comment, in the file's existing section style.
- Create: `infra/tests/sot-compose.test.js`. It parses `infra/docker-compose.yml`, with `yaml` from
  `sot/node_modules` or the repo's existing dependency; check what `nginx-render.test.js` uses.
  - It asserts:
    - `sot-postgres.networks` is exactly `['internal']`, and the service has no `ports`;
    - `sot` has no `ports`;
    - `sot-postgres` has `mem_limit`, and so does `sot`;
    - `sot-pgdata` is declared.
  - It also asserts that `.github/workflows/deploy.yml` pulls `sot` and never `postgres` or `sot-postgres`.
  - It asserts that no file in `infra/nginx/templates/` contains `sot:3100`.
- Modify: `.github/workflows/infra-nginx-check.yml` only if its `paths` don't already cover
  `infra/docker-compose.yml` and `.github/workflows/deploy.yml`.

- [ ] **Step 1: Write the failing test** above.
- [ ] **Step 2: Run it.** `nice -n 19 node --test infra/tests/sot-compose.test.js`. Expected: FAIL, because the
  services are missing.
- [ ] **Step 3: Edit compose and `.env.example`.**
- [ ] **Step 4: Run the checks.**
  - The Step 2 command, then `nice -n 19 node --test infra/tests/*.test.js`. Expected: PASS.
  - Then
    `cd infra && SOT_DB_PASSWORD=x docker compose --env-file /dev/null -f docker-compose.yml config >/dev/null`.
    Expected: exit 0. Other required variables may need dummy values on that command line; pass them the same way,
    and never write a `.env`.
- [ ] **Step 5: Smoke-test the stack locally.**
  ```
  docker network create sotp2
  docker run -d --name sotp2-pg --network sotp2 -e POSTGRES_DB=sot -e POSTGRES_USER=sot -e POSTGRES_PASSWORD=x postgres:17-alpine
  ```
  - Wait for `pg_isready`. Then:
    `docker run -d --name sotp2 --network sotp2 -p 127.0.0.1:3199:3100 -e SOT_DATABASE_URL=postgres://sot:x@sotp2-pg:5432/sot -e SOT_KEY_TEST=k sot-p02`
  - `curl -sf localhost:3199/healthz` gives `"state":"OK"`.
  - Then remove both containers and the network.
- [ ] **Step 6: Commit.** Message: `infra(sot): sot and sot-postgres services, env keys, compose invariants test`.

### Task 9: ADR, docs

**Files:**
- Create: `docs/adr/0167-the-source-of-truth-service.md`, in the format of the newest ADRs (read 0162-0166 for it).
  - **Decision:** the SOT and the rules of DES-SSOT §4, verbatim in substance.
  - **The phase 2 decisions table** from this plan.
  - **Consequences:** apps never write each other's data; the deploy pulls `sot`; a backup is owed before phase 4.
- Modify: `CLAUDE.md`.
  - **Repository Overview:** a `sot` and a `sot-client` bullet.
  - **Commands:** `cd sot && npm ci && npm start` (needs `SOT_DATABASE_URL`), plus `npm test`, `typecheck` and `lint`;
    `cd sot-client && npm test`.
  - **Environment Variables table:** `SOT_DB_PASSWORD` and `SOT_KEY_<APP>`.
- Modify: `docs/wip/DES-SSOT.md`:
  - §8, phase 2 done, pointing to ADR 0167;
  - §9, the decided items struck through and pointing to the ADR;
  - the ADR-numbering line now says "from 0167".

- [ ] **Step 1: Write the ADR and the docs.**
- [ ] **Step 2: Check them.** `grep -n "0167" CLAUDE.md docs/wip/DES-SSOT.md` shows the references. Every path the
  ADR names exists (`ls`).
- [ ] **Step 3: Commit.** Message: `docs(sot): ADR 0167, CLAUDE.md, DES-SSOT phase 2`.

### Task 10: Verification and handoff

- [ ] **Step 1: Run the checks.**
  - `sot`: `npm test`, `typecheck`, `lint` and `format:check`.
  - `sot-client`: `npm test`.
  - `node --test infra/tests/*.test.js`.
  - All with `nice -n 19`. Expected: PASS.
  - No other service changed, so their suites are not re-run. Check this with
    `git diff --stat main..HEAD -- atobrief crc-sync crc-desktop sourcedcs-web perf tools refdata`, which must be
    empty.
- [ ] **Step 2: Repeat the Task 8 Step 5 smoke stack.** No domain ships in phase 2, so check that `POST /v1/x/y`
  gives 404 with key `k` and 401 without a key.
- [ ] **Step 3: Report the handoff.**
  - **Before this merges to `main`, the human sets in `infra/.env` on the server:**
    - `SOT_DB_PASSWORD`, a long random value;
    - `SOT_KEY_CRC_SYNC` and `SOT_KEY_SOURCEDCS_WEB`, long random values. They are unused until phases 3 and 4, but
      harmless.
  - **If they are unset when it deploys,** `sot-postgres` will not initialise (Postgres refuses an empty password),
    and `sot` keeps restarting. Nothing else is affected: no other service depends on them.
  - **Deploy:** the first deploy pulls `postgres:17-alpine` on `docker compose up -d`.
  - **Backup:** still owed before phase 4.
