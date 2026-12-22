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
`SOT_TEST_PG_URL` (a throwaway Postgres whose user may create databases) adds `tests/pg-integration.test.ts`, the
concurrent cases PGlite cannot run.

`GET /healthz` answers `200 { state: 'OK', value: { db: 'up' }, asOf }` when the database answers `select 1`, and
`503 { state: 'NONE', reason: 'DB_UNAVAILABLE' }` when it fails or does not answer within 3 s.

## Environment

| Variable             | Meaning                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SOT_DATABASE_URL`   | **Required.** The Postgres connection string. Unset or empty stops start-up with an error naming it.                                                                                                                                                                                                                                                                                 |
| `PORT`               | The HTTP port, default `3100`.                                                                                                                                                                                                                                                                                                                                                       |
| `SOT_KEY_<APP>`      | The key app `<app>` authenticates with; the app id is `<APP>` lower-cased with `_` as `-` (`SOT_KEY_CRC_SYNC` is `crc-sync`). There is no built-in app list: an app with no key, or an empty one, cannot authenticate. The app id must be a name (below), or start-up stops naming the variable. `sot` is the SOT's own app id (its internal changes): `SOT_KEY_SOT` stops start-up. |
| `SOT_DCS_GRPC_HOST`  | **Required.** The DCS-gRPC server, `host:port`. Unset or empty stops start-up with an error naming it.                                                                                                                                                                                                                                                                               |
| `SOT_DCS_GRPC_TOKEN` | The DCS-gRPC login token, sent with every call as `X-API-Key`. Unset or empty sends none.                                                                                                                                                                                                                                                                                            |

App ids, domain names and item names are all **names**: `/^[a-z0-9]+(-[a-z0-9]+)*$/` (`src/names.ts`). A domain or
item that is not one stops start-up, since `~ , = .` would break the stream cursor or let two items share a topic.

Config is read from the env injected into `createApp`, never from `process.env` at import time; only `src/server.ts`
and `tools/harness-server.ts` read the process env. Both run `startSot` (`src/start.ts`): server.ts on Postgres,
harness-server.ts on an in-memory PGlite for crc-desktop's Playwright harness only (it needs the dev dependencies).
The hand tools (below) read it too; they are clients of the HTTP API, not the service.

## Domains

`src/domains/served.ts` lists what the running SOT serves, one topic per item (`docs/wip/DES-SSOT-P04.md` §5.1):

| Topic                 | Sent by         | Read answers                                                    |
| --------------------- | --------------- | --------------------------------------------------------------- |
| `sim.time`            | no app (DCS)    | in-game Zulu and local time from DCS                            |
| `sim.mission`         | no app (DCS)    | the mission and when it started                                 |
| `flight-plans.dd1801` | `sourcedcs-web` | every active DD1801 plan; `file` a second one per callsign: 409 |
| `bookings.airspace`   | `sourcedcs-web` | every airspace booking; one less than 999 ft from another: 409  |
| `theaters.all`        | `admin`         | each DCS theater's fixed facts, keyed by its GetTheatre name    |
| `airfields.all`       | `admin`         | each DCS airfield, keyed `<theater>/<dcsId>`                    |
| `weapons.all`         | `admin`         | each DCS weapon CLSID's display name                            |
| `weapons.codes`       | `admin`         | the squadron's loadout codes                                    |
| `weapons.dcs-names`   | `admin`         | each DCS weapon name's category and loadout code                |
| `units.all`           | `admin`         | each unit type, keyed `<kind>/<name>` (SAM systems so far)      |

A plan whose DOF is more than 2 days past expires: the SOT sends `{op: 'expire', ids}` on `flight-plans.dd1801`
itself (app `sot`), once after the migrations at start and then every hour (`expiry-schedule.ts`). Plans and
bookings run on the wall clock, never the sim clock.

The reference domains (`docs/wip/DES-SSOT-P05.md` §5.1) take `{op: 'put', key, record}` and `{op: 'delete', key}`;
a bad record is 400, deleting a missing key 404, a cross-record rule 409. The UTC offsets of `sim.time` come from
`theaters.all`, read again after each of its changes.

## Tools

App `admin` (`SOT_KEY_ADMIN`) is the human. Both tools read `SOT_URL` (default `http://127.0.0.1:3100`),
`SOT_KEY_ADMIN` and `SOT_ACTOR_NAME` (the audit row's name, default the OS user), and send through the HTTP API with a
plain `fetch`. On the server they run inside the sot container (`docker compose exec sot node tools/…`).

- `node tools/send.ts <domain> <item> '<json>'` sends one change and prints `seq <n>`, or the refusal and exits 1.
- `node tools/import-reference.ts <refdata-dir>` is the one-shot import of `refdata/` (`/refdata` in the image):
  it refuses (exit 2, nothing sent) when any reference item already holds a record, then puts theaters, airfields,
  weapons codes, dcs-names and names, and the SAM units, stops at the first refusal naming the key (exit 1), and
  prints each item's count.
