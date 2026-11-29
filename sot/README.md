# sot

The monorepo's single source of truth: one service, backed by one Postgres database, that every app reads and
writes shared data through. The design is [`docs/wip/DES-SSOT.md`](../docs/wip/DES-SSOT.md) (§4 the rules, §5 the
architecture).

Every read answers an `Answer`: `{ state: 'OK', value, asOf }`, or `{ state: 'NONE', reason }` with an UPPER_SNAKE
reason. The SOT never fills a gap with a default.

## Run and test

Node ≥ 22.18 runs the `.ts` files directly (type stripping); there is no build step.

```bash
cd sot && npm ci
npm start                  # node src/server.ts: applies the migrations, then listens
npm test                   # node --test on tests/**/*.test.ts
npm run typecheck && npm run lint && npm run format:check
```

On start the SOT applies every `migrations/<schema>/<NNNN>_*.sql` not yet recorded in `sot_core.migrations`, in path
order, each in its own transaction. A start-up error (config, database, a failed migration naming its file) prints
its message and exits 1. Tests run on an in-memory PGlite database (`src/db/pglite.ts`).

`GET /healthz` answers `200 { state: 'OK', value: { db: 'up' }, asOf }` when the database answers `select 1`, and
`503 { state: 'NONE', reason: 'DB_UNAVAILABLE' }` when it fails or does not answer within 3 s.

## Environment

| Variable            | Meaning                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SOT_DATABASE_URL`  | **Required.** The Postgres connection string. Unset or empty stops start-up with an error naming it.                                                                                                                                                                                                                                                                                 |
| `PORT`              | The HTTP port, default `3100`.                                                                                                                                                                                                                                                                                                                                                       |
| `SOT_KEY_<APP>`     | The key app `<app>` authenticates with; the app id is `<APP>` lower-cased with `_` as `-` (`SOT_KEY_CRC_SYNC` is `crc-sync`). There is no built-in app list: an app with no key, or an empty one, cannot authenticate. The app id must be a name (below), or start-up stops naming the variable. `sot` is the SOT's own app id (its internal changes): `SOT_KEY_SOT` stops start-up. |
| `SOT_DCS_GRPC_HOST` | **Required.** The DCS-gRPC server, `host:port`. Unset or empty stops start-up with an error naming it.                                                                                                                                                                                                                                                                               |
| `REFDATA_DIR`       | The shared reference data, default `<sot root>/../refdata`. Its `theaters.json` gives the UTC offsets; a missing or unreadable one is an error naming the path.                                                                                                                                                                                                                      |

App ids, domain names and item names are all **names**: `/^[a-z0-9]+(-[a-z0-9]+)*$/` (`src/names.ts`). A domain or
item that is not one stops start-up, since `~ , = .` would break the stream cursor or let two items share a topic.

Config is read from the env injected into `createApp`, never from `process.env` at import time; only `src/server.ts`
and `tools/harness-server.ts` read the process env. Both run `startSot` (`src/start.ts`): server.ts on Postgres,
harness-server.ts on an in-memory PGlite for crc-desktop's Playwright harness only (it needs the dev dependencies).
