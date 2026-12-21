# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository Overview

SOURCE DCS is an open-source monorepo for a virtual aviation squadron. It contains these independent services:

- **atobrief** — Tactical briefing web app (ATO packages, airspace, SPINS, real-time presenter/presentee sync). Its SAM systems and weapon loadout codes come from the SOT (`units`, `weapons`, `docs/adr/0170`), read when the browser asks; it starts with the SOT down.
- **sourcedcs-web** — Squadron public website (roster via Discord, events, applications, media, and crc-desktop's download page)
- **crc-sync** — Central multiplayer sync backend for crc-desktop (DCS-gRPC + SRS client, Casdoor-authed WebSocket feed). Also owns the **radar picture**: radars, sweep, terrain line-of-sight and per-Position coverage all live here rather than in each client (`docs/adr/0042`), and the **flight records** of the state model (`docs/adr/0177`; the old EFSP Board is gone). Its time, theater and mission identity come from the SOT (`sim.time`, `sim.mission`, `docs/adr/0168`), never from its own DCS link; without the SOT its clock is `WALL` with a reason. Theater facts and airfield ICAO codes come from the SOT too (`theaters`, `airfields`, `docs/adr/0170`), read at start and at every mission load; without an answer they are unknown, never guessed. Replaces the retired `asacs_link`.
- **crc-desktop** — Electron desktop GCI/datalink client ("CRC") that connects to crc-sync. Bundles a local Node server, which is also its SRS client (`app/srs/`, the RADIO panel, ADRs 0158-0161).
- **refdata** — **kept until DES-SSOT-P05 §6 step 5, read by nothing** at run time but the SOT's one-shot import (`sot/tools/import-reference.ts`); tests and the Playwright harness's import read it too. Shared data lives only in the SOT (`docs/adr/0170`): it was `theaters.json`, `airfields/<Theater>.json`, `sam-systems.json` and `weapons/{clsid-names,short-codes}.json`, now the SOT's `theaters`, `airfields`, `units` and `weapons` domains; `aircraft-types.json` and `carrier-types.json` are now crc-sync's `config/aircraft-types.json` and `config/naval-types.json`. Its schemas and CI check (`refdata-check.yml`) still run. Each app's `no-refdata-read` guard test fails if its run-time code reads a `refdata` path. Never edit it to change a value: send the change to the SOT. Deleting it (when the human says so) takes the list in ADR 0170 §6 with it; miztoyaml, which still reads it, is ignored and breaks then.
- **sot** — the single source of truth (`docs/adr/0167`, `docs/wip/DES-SSOT.md`): one TypeScript service (Node type stripping, Express 5, port 3100) with its own Postgres (`sot-postgres`), the only writer of the shared run-time data. Apps send changes over HTTP with their `SOT_KEY_<APP>`, read `Answer`s (`OK` with `asOf`, or `NONE` with a reason, never a default) and follow a Server-Sent Events change stream per `<domain>.<item>` topic. On the compose `internal` and `web` networks only, never routed by nginx. Phase 3 added its first domain, `sim`: the SOT reads DCS-gRPC itself (`SOT_DCS_GRPC_HOST`) and answers `sim.time` and `sim.mission` (`docs/adr/0168`). Phase 4 added `flight-plans.dd1801` and `bookings.airspace` (`docs/adr/0169`): sourcedcs-web sends them, crc-sync follows them, and since state-model stage 2 crc-sync also sends a plan's `status` (`active`/`closed`/`cancelled`/`purged`; senders are per operation, `ItemDef.ops` + `opSenders`, checked at start-up; amend only while `submitted`, no delete while `active`, one open plan per callsign; ADR 0169 amendment 2026-12-08); one topic per collection, events carry `{op, id}` and readers re-read the whole item; a domain refuses inside the transaction with `DomainRefusal` (404/409) and a send returns a `result`; plans expire hourly (app `sot`). Phase 5 step 1 added `theaters.all`, `airfields.all`, `weapons.{all,codes,dcs-names}` and `units.all` (`docs/adr/0170`): records keyed by name (`<theater>/<dcsId>`, `<kind>/<name>`), put/delete one at a time by app `admin` (`SOT_KEY_ADMIN`), read whole sorted by key, each domain with its own rules (`src/domains/record-ops.ts`; a rule that reads another topic takes `FOR KEY SHARE` on the put side, `FOR UPDATE` on the delete side); the sim reloads its UTC offsets from `theaters` in-process. Nobody subscribes to them. A hand change is `docker compose exec -e SOT_ACTOR_NAME=<name> sot node tools/send.ts <domain> <item> '<json>'`; the one-shot import is `docker compose exec -e SOT_ACTOR_NAME=<name> sot node tools/import-reference.ts /refdata` (refuses when any item holds a record; `--resume` finishes a half-done import, refusing any stored record that differs from the files); `sot/.dockerignore` keeps `tools/` in the image (`infra/RUNBOOK.md`, "Shared data in the SOT"). Phase 5 step 2 added `frequencies.all` (`docs/adr/0171`): the station frequencies (airfields, ships, the Center, the SFA pool, `<ICAO>/ATIS` and `<ICAO>/ATIS-VHF`), keyed `<owner>/<service>` (`LTAG/TWR`), one value each, no default and no RESET; senders `crc-sync` (the controllers' edits, which it acks after the SOT answers; no answer is `SOT_UNAVAILABLE`) and `admin`. A sender sends `{ mhz }`, checked by the channel rule (`domains/frequencies/channel.ts`); the SOT stamps `setAt` (always wall time) and `setBy`. crc-sync follows it (`src/efsp/service-frequencies.js`) and keeps no frequency of its own; a facility file names only `frequencyOwners`, `positionServices` and the SFA pool's `servicePrefix`/`uses`. `record-ops.ts` items may name `senders` and a `stamp`, and a put may carry `expect: 'absent'|'present'` (409/404). Tactical frequencies are not in it (deferred). The one-shot move is `sot/tools/import-frequencies.ts --efsp <file> --apt <file> --facility <file> [--resume]` (`infra/RUNBOOK.md`, "Moving the frequencies"). Phase 5 step 3 added `airspaces.all` and reworked `bookings.airspace` (`docs/adr/0182`): an airspace definition (AREA, ROUTE or JURISDICTION) is one versioned record keyed `<theater>/<code>`, sent by `sourcedcs-web` and `admin`; a booking is a block `{floor, ceiling, callsigns}` sent by `sourcedcs-web` and `crc-sync` (`book`, `change`, `cancel`), and **an area is hot exactly while a booking of it runs**. A limit is `{value, unit: MSL|AGL|FL}` or null, compared only in `domains/limits.ts`. A running booking fixes its area's type, limits and outline; both sides lock the area's row. A 409 caused by a booking carries `conflict` (never a name). The one-shot move is `sot/tools/import-airspaces.ts --list|--codes <file> --board <file> [--resume]` (`infra/RUNBOOK.md`, "Moving the airspaces"). The Centers' airspace is one Facility per FIR on the map (ADR 0185): its areas are built by the hand-run Python `tools/fir_outlines/` (openAIP's outlines, the AIPs, Natural Earth's borders; through nix) and put by `sot/tools/import-outlines.ts` (dry run without `--go`, `--replace <old Center>`); `sot/tools/openaip/fetch.ts` is the only code that calls openAIP (credits are limited: it lists its requests and sends only with `--go --max-requests n`), its cache outside git. v2.6.0 added `sim.weather` and `weather.cloud-presets` (`docs/adr/0188`): the SOT reads `env.mission.weather` in the load Eval it already runs (`sim/load-lua.ts`) and answers the mission's briefing weather (true, SI, one for the map; `NONE` with `NO_MISSION`/`NO_WEATHER`/`WEATHER_UNREADABLE`), its sky resolved against the presets, a record per DCS cloud preset (sender `admin`, layers relative to the mission's cloud base); a preset with no record is a sky `UNKNOWN`, `NO_PRESET_RECORD`, never a guess (`infra/RUNBOOK.md`, "The mission's weather and the automatic ATIS"). `sot/src/start.ts` is the one start-up, for `server.ts` (Postgres) and the Playwright harness's `tools/harness-server.ts` (PGlite). The `sot-backup` service dumps the database nightly to `/opt/sourcedcs/backups/sot` (14 days, on the server only); `infra/scripts/sot-restore.sh` restores with a new epoch (`infra/RUNBOOK.md`, "sot: backup and restore").
- **sot-client** — the CommonJS package apps talk to the SOT with (`get` with the last OK answer kept in memory and marked `old` while the SOT is unreachable, `send`, `subscribe` with `Last-Event-ID` catch-up). A failed `send` is `{ok: false, status, error}`, with `detail` when the SOT's 400 had one. A `file:` dependency; crc-sync (`src/sot.js`), sourcedcs-web (`sot.js`) and atobrief (`sot.js`) use it, and their images get it through a named build context `sotclient`.
- **dcs-grpc-protos** — the DCS-gRPC `.proto` files, one copy for crc-sync and the SOT. Each reads `<service root>/../dcs-grpc-protos`, or `DCS_GRPC_PROTO_PATH`.
- **tools/miztoyaml** — Python CLI that converts DCS `.miz` mission files to ATO brief YAML
- **perf** — F-16 performance calculator, TOLD first (takeoff and landing data from the flight manual's charts, exact and conservative). Static TypeScript app, all calculation in the browser, public without login. Plan `docs/wip/TOLD.md`, ADRs 0148–0153; step 1 (TOLD, figure and Limitations pages) built, served at `https://perf.sourcedcs.page/f16/` as a static nginx image.

Infrastructure (Nginx, MariaDB, Casdoor OAuth, MediaWiki) lives in `infra/` as a Docker Compose stack.

> `asacs_link` no longer exists in this repo (retired, replaced by `crc-sync` + `crc-desktop`). If you see references to it in older docs, commit messages, or comments, they're stale.

## Commands

Each service is independent — there is no root-level build script.

### atobrief (Node.js, Express + Socket.IO, port 4000)
```bash
cd atobrief && npm install
PORT=4000 npm start
npm test   # node --test test/*.test.js
```

### sourcedcs-web (Node.js, Express, port 7000 via `PORT`)
```bash
cd sourcedcs-web && npm install
PORT=7000 npm start   # server.js itself defaults to 3000 when PORT is unset; the compose stack sets 7000
npm test   # node --test test/*.test.js
```

### crc-sync (Node.js, Express + ws, port 3000)
```bash
cd crc-sync && npm install
npm start
npm test   # node --test tests/*.test.mjs
npm run wire:record      # after any wire change (ADR 0103, "Wire protocol" below)
npm run terrain:build -- --theater Syria --extent xMin,xMax,zMin,zMax      # HUMAN-RUN ONLY: builds the DCS terrain cache, loads the DCS server (ADR 0133); --dry-run plans only, --max-chunks n probes
npm run terrain:validate -- --theater Syria --extent xMin,xMax,zMin,zMax   # HUMAN-RUN ONLY: grid LOS vs DCS land.isVisible, to pick the spacing
npm run terrain:surface -- --theater Syria --box latMin,lonMin,latMax,lonMax --out <file>   # HUMAN-RUN ONLY: DCS's land.getSurfaceType over one airfield (5 m), to trace its taxiways from
# --extent: the DCS map rectangle, worked out locally from pydcs; push the same values to the theater's SOT record with sot/tools/send.ts (infra/RUNBOOK.md)
```
**A lane runs both unit suites (crc-sync and crc-desktop), whichever side it edits**: the client and server parity tests read each other's files. Test processes (all three Node suites) get a private `TMPDIR` that is removed on exit; crc-sync's preload also warns when the checkout's real `state/` changed during a run (fails under `CI`). **No freeze goldens, soak or I11 walk exist now**: state-model stage 2 deleted them with the old model (`tests/freeze/`, `tools/soak/`, `crc-sync-soak.yml` and their scripts, H236); they are rebuilt on the flight wire before v2.6.0 (DES-STATE-MODEL §12 stage 5, the freeze from the scenario format of `src/flight/scenario/`). Until then the FAA walks are `tests/flight-scenarios/*.json`.

### crc-desktop (Electron)
```bash
cd crc-desktop && npm install
npm start           # runs the app locally via `electron .`
npm test             # node --test 'tests/*.test.{js,mjs}': the `*.test.js` files are CommonJS (packaging, launch-mode, patch-notes, proxy routes, sharded runner, glyph route, external link, no MapTiler key, the SRS client's `srs-*`), the rest ES modules
npm run pack:linux   # electron-builder AppImage, unpublished, into dist/
npm run pack:win     # electron-builder NSIS installer, unpublished, into dist/
```
`app/` is its own package (its `package.json` declares "crc-server", the bundled local server, plain Node `http`/`https`, no Express) with its own `node_modules` — after `npm install` at the crc-desktop root, also run `npm install` inside `crc-desktop/app` before packaging or the asar will be missing `app/node_modules/dotenv`. See "How to build and release crc-desktop" below before touching packaging config.

### perf (TypeScript, static, Node ≥ 22.18)
```bash
cd perf && npm ci
npm run build          # tsc -p tsconfig.build.json, src/ to web/js/ (gitignored)
npm run lint && npm run format:check && npm run typecheck   # typecheck covers src/, tests/, scripts/
npm test               # node --test on the .ts tests, 90 % line-coverage floor on src/core/
npm run data:check     # perf/data against the schema and the manifest hashes
npm run types:gen      # src/core/data/types.ts from perf/schema/charts.schema.json (json-schema-to-typescript); types:check fails on drift
nix develop .. -c python3 -I extraction/extract.py "$PERF_PDF" [id ...]   # in perf/; HUMAN-RUN ONLY (the PDF is on the maintainer's machine), no ids = every spec
```
Extraction: specs in `perf/extraction/specs/<id>.yaml`, data in `perf/data/f16c-f110-129/` (`<id>.json`, `pages/<id>.png`, `manifest.json`), overlays in `perf/extraction/out/` (gitignored), errata in `perf/extraction/manual-errata.yaml`. Commit order: extractor change, then re-run, then data (the manifest records the commit that last produced the data, `-dirty` if `perf/extraction/` had uncommitted changes; a re-run that changes no file keeps it, so it is not simply `git rev-parse HEAD`). CI never extracts, and the PDF is never committed. See `perf/README.md`.

### refdata (JSON, Node for the check; kept until it is deleted, ADR 0170 §6)
```bash
cd refdata && npm ci
npm test   # Ajv schema check + cross checks (node --test check/*.test.mjs); CI: .github/workflows/refdata-check.yml
```

### sot (TypeScript, Node ≥ 22.18, port 3100)
```bash
cd sot && npm ci
npm start      # needs SOT_DATABASE_URL; applies the migrations, then listens
npm test       # node --test on tests/**/*.test.ts, on in-process PGlite (SOT_TEST_PG_URL adds the Postgres integration test)
npm run typecheck && npm run lint && npm run format:check
cd ../sot-client && npm test
```

### miztoyaml (Python 3)
```bash
pip install pyyaml
python3 -m tools.miztoyaml mission.miz
python3 -m pytest tools/tests/ -v
```

### Full production stack
```bash
cp .env.example infra/.env   # fill in domains, tokens, secrets
cd infra && docker compose up -d
```

### Nix dev environment
```bash
nix develop          # enter dev shell with Node.js, Python 3, Docker
```
`flake.nix` provides the dev shell (`nix develop`); the per-service nix packages were removed (R3-67). It also holds the production server, `nixosConfigurations.sdcs-prod` (`infra/nixos/`, `docs/wip/DES-NIXOS.md`): a NixOS host on its own `nixpkgs-server` input (stable), whose VM checks are `checks.x86_64-linux.sdcs-prod-*` (`nix flake check`). The stack on it is still the Docker Compose stack below.

## Architecture

### atobrief

`server.js` is an Express server that also manages Socket.IO rooms for presenter/presentee session sync. The browser app is a vanilla-JS SPA (`public/index.html`).

Frontend structure under `public/js/`:
- `app.js` — core app logic, YAML package state
- `usmtf-ato.js` — exports the package as a USMTF ATO (`docs/adr/0078`), in the EXPORT dialog and at `GET /api/rooms/:id/ato.usmtf` / `POST /api/usmtf` (`usmtf-api.js`, service token `ATOBRIEF_USMTF_TOKEN` or a signed-in user's token). USMTF is the interface between systems; the YAML stays atobrief-internal
- `auth.js` — Casdoor OAuth flow
- `session.js` — Socket.IO session management (presenter broadcasts tab/scroll state to presentees)
- `editor/` — per-section YAML editors (ACO, COMMS, SPINS, etc.)
- `views/` — tab renderers (ATO, ACO, Weather, SPINS)
- `map/` — interactive SVG tactical map (routes, targets, airspace drawn from YAML data)
- `loadout.js` — decodes short loadout codes (`SAM_DB` / `WEAPON_DB` are built from `/refdata/v1/sam-systems.json` and `/refdata/v1/weapons/short-codes.json`). The paths keep their old names and file shapes, but the server answers them from the SOT (`reference-route.js`, `sot.js`; `ATOBRIEF_SOT_URL`, `SOT_KEY_ATOBRIEF`; `docs/adr/0170`): SAM units sorted by priority, 503 with no answer, `X-SOT-As-Of` on an old one. atobrief starts with the SOT down, and its image no longer copies `refdata/`

The presenter hashes their password with `crypto.scryptSync` + salt server-side; presentees join with a room code. Session state (current tab, scroll position) is broadcast to all presentees in real time.

YAML package schema is documented in `docs/atobrief/yaml-format.md` (seven sections: `header`, `registry`, `ato`, `aco`, `spins`, `comms`, `weather`).

### sourcedcs-web

`server.js` is a single Express server handling:
- Discord bot integration — syncs the guild's members and roles into `records/members.js`
- The stored records (events, applications, squadrons, members, training, flight plans, bookings, voice activity), through `records/`
- Multer file uploads (gallery images, and separately, crc-desktop release installers)
- Casdoor OAuth token exchange
- **crc-desktop release hosting** — `releases.js` (`parseReleaseManifest`; the token gate is `requireServiceToken` in `service-token.js`), `POST /api/releases/upload` (CI-only, bearer-token gated — see "How to build and release crc-desktop"), `GET /api/releases/latest`, static `/downloads`, and `public/download.html`. Installers land in `data/releases/`, same Docker volume as everything else.

- **Stored records are read and changed only through `records/<collection>.js`** (`docs/wip/DES-SSOT-P06.md` step 0; there is no `store.state` any more). Each module owns one JSON file (`records/json-store.js`) and answers asynchronously in the SOT's shapes: a read `{state: 'OK', value, asOf, old}` or `{state: 'NONE', reason}`, a change `{ok: true, result}` or `{ok: false, status, error}`; so phase 6 swaps a file for the SOT inside the module. A module hands out copies, and has no `await` between reading its file and its `put`. Rules over several collections are `records/{training-rules,pilot-removal,booking-rules}.js`; who may do it stays in the route, Discord messages too. Routes turn answers into HTTP with `http-answers.js` (`take`, `refuse`), and every async handler is wrapped in its `route()` (Express 4 ignores a rejected handler). `fp-shared.js`'s `isController` and `maySeeAll` are async: a caller without `await` lets everyone in (`test/fp-access.test.js`). `test/no-store-state.test.js` fails on a file outside `records/` that touches stored data.
- **Voice activity**: `discord-gateway.js` keeps the socket, `voice-calls.js` who is in a call since when, `records/voice-activity.js` the minutes; activity scores are in memory only (`activity-daily-job.js`).
- **Route tests** boot the real routers with `test/helpers/boot.js` on a private `DATA_DIR` (the environment variable that moves `data/`; unset it is `sourcedcs-web/data`).

`data/*.json` is gitignored runtime data (prod: the `sourcedcs-web-data` volume); first-boot defaults are in `data-seed/`, copied by `seed.js` only where absent.

- **DD1801 flight plans, airspaces and their bookings live in the SOT** (`docs/adr/0169`, `0182`), read and written through `sot.js` (`SOURCEDCS_SOT_URL`, `SOT_KEY_SOURCEDCS_WEB`; either unset means no client, and those routes answer 503). `routes/fpl1801.js` and `routes/bookings-airspace.js` send the SOT's ops (the plan page offers AMEND only on a `submitted` plan and no DELETE on an `active` one, and passes the SOT's 409 through); their GETs carry `state` (`OK`/`OLD` for plans, `OK`/`OLD`/`UNAVAILABLE` for airspace bookings) and `asOf`, and the pages mark an `OLD` list. Airspace booking ids are `A<n>` in the web's API (`booking-ids.js`); controller and legacy range bookings stay local in `bookings.json` (`records/controller-bookings.js`, `routes/bookings-local.js`; the ranges are read-only history). Owner, controller and admin rules stay in the web. There are **no service routes** for crc-sync any more (no `by-callsign`, `service/all` or `service/upcoming`). The airspace definitions are read and changed through `records/airspaces.js` (`/api/airspaces`, a change names the version it was made on), and **the web never calls crc-sync** (`test/no-crc-sync.test.js`). Who may change what stays in the web; every rule about an area or a block is the SOT's, and its refusal (with the booking in the way, `conflict`) is passed on as it is. The pages are `public/js/airspace-admin/{page,form-model,form-view,geometry-view}.js` and `public/js/bookings-airspace.js`; `airspace-limits.js` is the one place a limit becomes text. `data/fpl1801.json` is no longer read, and the `airspace` entries of `bookings.json` stay in the file but are never shown.

Client secret (`DISCORD_BOT_TOKEN`, `CASDOOR_CLIENT_SECRET`, `RELEASE_UPLOAD_TOKEN`) never reaches the browser. `express-rate-limit` protects auth, upload, and release-upload endpoints.

### crc-sync

Central backend crc-desktop instances connect to — replaces the old asacs_link server-side role, minus its browser-facing GCI dashboard (crc-sync has no public UI and no `public/` directory; `GET /js/config.js` is its only browser-facing leftover).

- `src/app.js` — `createApp({ env })`, the composition root (ADR 0095 §4; the injected `env` is the **whole** environment, and config is built by factories — `loadFacilities({ env })`, `createStereoRoutes`, `createAptConfig`, `state-paths` `dirs(env)` — never read at require time, which `tests/no-require-time-config.test.mjs` pins): the Express app, the `ws` hub, the flight runtime (`createFlightRuntime`), the kept EFSP stores (`createEfsp`) and the **named tickers** (`tickers`; `flight-recheck` and `flight-plans` at 1 Hz). Its pieces live in `src/app/` (HTTP routes, radar picture, monitors (the conflict alert only), tickers, feed handlers, archive (the mission reset of the flight store), weather, SOT collections); the two remaining hub↔producer cycles are explicit named links in `src/app/late-binding.js`, which throw if used before they are bound. It serves `GET /js/config.js`, the Casdoor OAuth code exchange (`POST /api/auth/token`) and single-use short-TTL WebSocket connect tickets (`POST /api/ws-ticket`, `src/auth.js`) so a long-lived bearer JWT never rides in a `/feed` WebSocket URL. `server.js` only builds the gRPC and SRS clients and listens. `src/server-resources.js` samples crc-sync's own CPU, memory, event-loop delay and per-ticker cost (`docs/adr/0141`; thresholds in the tuning file `config/server-resources.json`), read at `GET /api/server/resources` (the METRICS panel was cut in stage 2; stage 4 brings it back).
- `src/grpc-client.js` / `src/srs-client.js` — crc-sync's gRPC (DCS telemetry: units, weather, `Eval`) and SRS-transponder client on behalf of every connected crc-desktop instance. It never reads the scenario time or the theater (`tests/no-own-sim-time.test.mjs`): `src/sim/` reads them from the SOT, and the mission picture (`src/sim/mission-picture.js`) runs the theater-dependent parts once the SOT names the theater.
- `src/radio/` — **the linked-frequency relay** (`docs/adr/0160`): crc-sync is the one relay node on the SRS server (its own SRS clients, `CRC RELAY`, a pool of at most 11 channels each). Every session's link groups (`radio-link-groups` on `/feed`) merge by shared frequency into networks, and a packet heard on a network is re-sent once on the network's other frequencies (never a relayed packet, never its own, never intercom). Needs the SRS server's `RETRANSMISSION_NODE_LIMIT` ≥ 1 (`infra/RUNBOOK.md`). `src/radio/srs/` is a hand copy of crc-desktop's `app/srs/` protocol files under a parity test.
- `src/atis/`, `src/sim/{weather-follower,field-weather,field-observations}.js`, `src/flight-runtime/runway-from-wind.js` — **the ATIS is crc-sync's** (`docs/adr/0189`; the weather is ADR 0188): each field's observation from the SOT's `sim.weather` (FMH-1 rules, magnetic wind, null while the variation is unknown), the runway in use a `runwayUse` fact per runway end (`flight/facts/place/runway-use.js`; `USE`/`ARR`/`DEP`/`X USE`, runway owner; read through `world-reads.js` `runwayUseOf`/`endsInUse`; the wind picks it once a mission while every end is at version 0, JO 7110.65 ¶3-5-1), and the ATIS an `atis` fact on the field place (world writer; letter ¶2-9-1/2, text ¶2-9-3) that `atis/loop.js` broadcasts through DCS-gRPC SRS `Transmit` on the SOT's `<ICAO>/ATIS` records while the field's Facility is staffed; `atis/on-air.js` says why not. Clients get one `airport-state` frame (observations, off-air reasons, ATIS frequency records) and draw the airport panel (`crc-desktop/app/public/js/panels/airport/`); there is no client ATIS, no `/api/atis-transmit` and no `/api/apt-weather`. A facility file's field may name `calmWindEnd` and `atisObservationMin`.
- `src/terrain.js` — **terrain heights come from DCS itself** (`docs/adr/0133`): a per-theater cache `<Theater>-<spacing>m.terrain` in `CRCSYNC_TERRAIN_CACHE_DIR`, built only by the human-run `npm run terrain:build` (`tools/terrain/`, resumable, rate-limited; it takes the map extent as `--extent`, and the human pushes the same values to the theater's SOT record) and checked with `npm run terrain:validate`; a running crc-sync only reads it at mission load (the state directory first, else the gzipped copy shipped in `data/terrain/`, ADR 0048's read rule; `CRCSYNC_TERRAIN_SHIPPED_DIR` overrides, empty = none, which the e2e harness sets) and serves it at `GET /api/terrain/grid`. Nothing in `src/` may call DCS for terrain (`tests/terrain-no-dcs.test.mjs`). No cache for the theater: logged once, no masking.
- `src/tracks.js` / `src/collab-store.js` / `src/collab-wiring.js` — in-memory DCS ground truth + the collaborative overlay (manual IFF declarations, tags). Truth never reaches a client. The overlay persists to `state/collab-overlay.json`, tied to the mission session and each entry's unit identity (ADR 0094).
- `src/surveillance/` — **what a controller is told about a contact** (`docs/adr/0059`). `presentation.js`'s `presentTrack()` is the single choke point: a session gets a position, and a code/altitude/name only if one of *its own* sensors could know it (radar `caps.ssr`/`caps.height`, the transponder model in `transponder.js`, the datalink feed in `datalink.js`, identity in `identity.js`: the bound flight record's callsign (`src/flight-runtime/adapters/identity.js`) > datalink > tag > track number). Sent by `src/ws-hub.js` every 500ms. Client-side, `crc-desktop/app/public/js/track-label.js` is the only code that turns it into text. Change how a contact is named or shown in those two files, not in consumers. **IFF colour comes from interrogation, not from the DCS coalition** (`docs/adr/0066`, `0084`): `iff.js`'s `classifyIff()` picks it per session from a declaration, the datalink, a valid Mode 4 reply (`transponder.js`'s `mode4Of()`) or a Mode 3/C reply, and automatic IFF never gives bandit/hostile. Radars carry `caps.mode4`; tactical radars and the military field radars (airport, approach, carrier approach) interrogate Mode 4. Nothing on the ground is hidden. `CRCSYNC_COALITION` sets which DCS coalition is "own" (it models the Mode 4 crypto key); two coalitions controlled at once means two crc-sync servers, one each.
- `src/flight/`, `src/flight-runtime/`, `src/facility/` — **the state model** (`docs/adr/0177`, `docs/wip/DES-STATE-MODEL.md`; built in stages 1 to 3, the next stage starts from `docs/wip/STATE-MODEL-S4-HANDOFF.md`): one **flight record** per flight whose **facts** (`rules`, `plan`, `clearance`, `vertical`, `lateral`, `speed`, `surface`, `pattern`, `radarId`, `frequency`, `control`, `vfrService`, `emergency`; places carry `runwayStatus`, `releaseSwitch`) are small pure machines, each transition citing its 7110.65/AIM/P/CG paragraph or `local`; cross-fact rules live in one effects table; anything another party proposes is a **request** to one Position (grant, unable, stand by); point-out, MARSA, formation, visual separation, follow and airspace entry (`ENT`) are **relations**; authority is one `may()` over each fact's declared writer rule; every transfer is an offer the receiver accepts (H205). `src/flight/**` is **pure** (no `fs`, `Date`, timers, `process`; `tests/flight-purity.test.mjs`) and holds the machines, the engine (`engine/apply.js`, `undo.js`, `create.js`, `end.js`), the grammar (`grammar/`: typed FAA words route to one fact), visibility, sections, field descriptions (`options*.js`), the words valid now for a strip (`suggest/`, answered to `flight-suggest` by trying each on the engine) and the receivers between Facilities. The typed words follow five rules (H285); `docs/strip-commands.md` lists them and `tests/strip-commands-doc.test.mjs` runs every example, so a grammar change changes that file too. `src/flight-runtime/` is the impure rest: the one **flight store** (`store/flight-store.js`: apply, undo, recheck, bindings, view marks, mission reset, archive, the status outbox), the real `Lookups`, the 1 Hz **world feed** (track bindings by beacon code, world events from tracks, the recheck), the **plan link** (filed DD1801 plans post as flight records, ADR 0175; the plan status goes back to the SOT) and the **flight wire** (`wire/`: `flight-entry`, `flight-answer`, `flight-undo`, `flight-create`, `flight-end`, `flight-bind`, `flight-view`, `flight-resync` in; `flight-ack`, `flight-snapshot`, `flight-delta` out; the server decides, the client displays field descriptions, H197). Every flight time is mission time (`ctx.now`); a new refusal code goes into `src/flight/refusal.js` `REFUSALS`. `src/facility/` reads the facility files (format in ADR 0177 and `schema*.js`; RUNBOOK "Adding or removing a Facility"). **Facility files are discovered** (`docs/adr/0172`): every `efsp-facility-<name>.json` in `config/` and in `CRCSYNC_EFSP_FACILITY_DIR` (default `state/`) is one Facility, its id the `facility` key, its order `displayOrder`; an old-format file stops start-up. Inside a Facility its `transfers` name the routes; between Facilities no file names another: the receiver is the owner of the next jurisdiction area along the track (outside every area is Class G, nobody's; there is no fallback Facility). Carrier and tactical are off (H204). **Positions (`docs/adr/0132`):** a Position id is globally unique and rules name its *role* (`ROLES.X`, `src/efsp/authority/roles.js`), never a literal id; there is no default Facility, Position, field or runway, and no first match where a controller picks (CHOOSE) (`tests/no-default-facility.test.mjs`; a message's Facility is its acting Position's, a different named one is `FACILITY_MISMATCH`); `tests/no-position-ids.test.mjs` fails on a quoted Position id, role string or Facility id, or a Position-id key, anywhere in crc-sync's `src/**` and crc-desktop's `app/public/js/**` (a per-file list of scheme words, each with its reason).
- `src/airspace/` — **the one airspace system** (`docs/adr/0183`): the only reader of the SOT's `airspaces.all` and `bookings.airspace` (`tests/one-airspace-system.test.mjs` fails on a second one, on a removed name and on a stored hot or cold). An area is hot while a booking of it runs, in the booked block only; nothing stores it. The using and the controlling Position change it (`authority.js`), by area-first words (`words.js`: `MOAE HOT 090B180`) or the panel's row, each a change sent to the SOT and shown only after its answer (`changes.js`). A flight's permission is the relation `airspaceEntry` in `src/flight/` (`ENT MOAE`), given by booked callsigns and ended by `grants.js` on the 1 Hz tick. Bookings run on real time, shown and typed times are mission time (`times.js`). Frames: `airspace-change` in; `airspace-ack`, `airspace-snapshot`, `airspace-delta` out, rows ready to show (`view.js`). Definitions are edited on the website only. Booking ids are text here and whole numbers in the SOT.
- `src/efsp/` — what is **kept** of the old EFSP server (the rest was cut in stage 2, `docs/wip/state-model-s2/cut-list.md`): the beacon code allocator (`state/efsp-stores.json`, `stores.js`), sign-on and the position stores (`positions-wire.js`, `position-stores.js`; consolidation lists say who covers an unstaffed Position), the station frequencies, the conflict-alert suppress, `kept-facility.js` (the old getters over the new files) and `kept-wire.js` (the kept families through `wire/skeleton.js`, resync, the `efsp-snapshot` with `facilityTopology`). Kept frames are built in `wire/kept-frames.js` and the flight frames in `src/flight-runtime/wire/frames.js`; **both go through `WsHub#deliverEfsp`**, the one delivery path. `refusal-codes.js`'s `REFUSAL_CODES` is its `KEPT_CODES` plus every `REFUSALS` code. EFSP times come from the injected mission clock (in-game Zulu, `docs/adr/0079`), never `Date.now()`. `docs/efsp-briefing.md` and `docs/efsp-usage-guide.md` describe the old model (history now), and **`docs/glossary.md`** maps the pre-W7 words (seat, occupied, held, covering chain, FDR, Strip Role, field state, …) to the FAA-based ones — read it before any ADR or note older than the rename.

Deployed as a Docker image (`ghcr.io/niknam3/sourcedcs/crc-sync`) via `.github/workflows/crc-sync-docker.yml` — see "How the docker-image services deploy" below.

### crc-desktop

Electron app ("CRC") — the squadron's DCS multiplayer GCI/datalink client. See **`crc-desktop/README.md`** for the full picture (packaging gotchas, the radio, autoupdate wiring); summary:

- `main.js` — Electron main process. Spawns the bundled local server (`app/server.js`, a plain Node `http`/`https` server serving the renderer UI and proxying a few on-demand crc-sync RPCs), creates the `BrowserWindow`, and drives `electron-updater`.
- **The radio is crc-desktop's own SRS client** (`docs/adr/0158`-`0161`): `app/srs/` in the local server (the `/srs` WebSocket) and `app/public/js/radio/` (the RADIO panel, dock id `radio2`, kept for saved layouts). It runs on every platform; there is no `radioClient` switch, and a `radioClient` key left in a `config.json` is not read. The Python bridge (`python-pkg/`, `lxsrs-setup.js`, its venv, `/srs-api/`, `srs-radio.js`, the old RADIO panel) was removed (`docs/adr/0173`, H185).
- `app/` — the bundled local server + the renderer UI (`app/public/`), **its own npm package** (see Commands above — this is the single most common source of packaging bugs, detailed in crc-desktop/README.md). The renderer is native ES modules (ADR 0095 §6, `crc-desktop/README.md` "Client modules"): `index.html` loads `/js/config.js` as a classic script, then one `<script type="module" src="./js/main.js">` that imports the rest. **The import graph has no cycle** (`tests/module-graph.test.mjs`, bound 0: never raise it): shared state lives in leaf modules that import nothing (`settings.js`, `map-handle.js`, `picture.js`, `view-state.js`, `panels/efsp/{facility-topology,efsp-change-bus}.js`, …), `app.js` only owns the socket and writes them, and a handler marks a change-bus topic (`markEfspChanged`) instead of calling a renderer. **No `window.*` globals** (`tests/no-window-globals.test.mjs`); the Playwright specs reach modules through `window.crc.<module>`, which only the test helper `e2e/helpers/modules.js` sets, so a spec must follow a function that moves. Acks go through `efsp-ws.js`'s `sendEfsp(msg, {onAck})`. The Facility directory (Positions, roles) is the snapshot's `facilityTopology` (`panels/efsp/facility-topology.js`), with no static table; client code names no role and no Position. **The flight strips are `panels/flight/`** (`docs/adr/0178`, the STRIPS panel; state-model stage 3): the server decides, the client displays (H197). It holds no ATC rule: `tests/flight-client-no-rules.test.mjs` fails on a quoted fact state or typed word outside the display maps (`fact-text.js`, `strip-marks.js`, `word-notes.js`); ask the server (`options`, `flight-suggest`) instead. Nothing is shown before the server took it, and a popup or the command line never commits on blur. **The AIRSPACE panel is `panels/airspace/`** (`docs/adr/0183`): it shows the server's rows and sends what was typed, with no rule of its own. The carrier, PAR, runway-status and METRICS panels stay cut (`docs/wip/state-model-s2/client-cut.md`; a saved layout naming one keeps its other panels, `dock-layout-prune.js`). `npm run try-out` is a controller window on servers of its own with flying aircraft, no DCS and no login (`e2e/tools/try-out/`).
- **The map needs no MapTiler key to work.** Label glyphs are bundled (`app/public/fonts/`, served at `/fonts/` by `app/glyph-route.js`, a font stack answered merged); the basemap is MapTiler with the key from crc-sync and falls back by itself to keyless OpenFreeMap when MapTiler refuses or is down (`basemap-fallback.js`, a grey FALLBACK BASEMAP / NO BASEMAP note); contours and the debug LOS read crc-sync's DCS terrain grid (`terrain-grid.js`).

Released via `.github/workflows/crc-desktop-release.yml` — see "How to build and release crc-desktop" below.

### perf

F-16 TOLD calculator (`perf/README.md`). Data flows one way: manual PDF → `extraction/` (Python, run by hand, only its asserts, ADR 0153) → `data/f16c-f110-129/` (chart JSON, page images, manifest; written only by the extractor, never by hand) → `src/core/` → `src/web/` (step 1, the only code that fetches data).

- `schema/charts.schema.json` is the one contract between extraction and core; `src/core/data/types.ts` is generated from it and `data:check` (Ajv, plus the manifest's SHA-256 per file) is the only gate on the data. Python does not validate on write.
- `src/core/` has no DOM, no `fetch`, no `node:` imports, no I/O; chart data is passed in. `read/` building blocks never extrapolate (except `grid.ts`'s one gross weight step at a weight-limited end, ADR 0176) or throw outside a chart: they return `OutOfChart`. Every chart read goes through `ctx.read(id, value, step)`, which gives the exact and the conservative value (ADR 0149). Units in names (`lengthFt`, `windKt`); never test a number for truthiness (0 kt, 0 %, DI 0 are values).
- The manual's procedure is the spec (ADR 0148); misprints go into `extraction/manual-errata.yaml`, never patched silently. The chart spec format (one YAML per data file, a figure or a sheet: axes, panels, parameters, corrections, sample problems) is `docs/wip/TOLD.md` 0.2, with 0.5 as the worked example.
- The manual PDF is never committed (`perf/**/*.pdf` is gitignored). Its path is `PERF_PDF`; the extractor refuses any file whose SHA-256 is not `7954f2391a66bffc79d77027cdb5063a332ba31a693dba1e42f0a67b276c791b`.
- CI is `.github/workflows/perf-docker.yml` ("Build and Push perf Docker Image"): tests on every push touching `perf/`, the image (`perf/Dockerfile`: tsc, then `nginx:alpine` with `perf/nginx/default.conf`, `/f16/` from `web/`, `/f16/data/` from `data/`) built and pushed on `main`, `dev` and `v*` tags; `deploy.yml` listens to it. No state, no secrets, no volume.

### miztoyaml

A Python 3 package that unzips `.miz` files (ZIP archives containing Lua tables), parses the mission structure, and emits an ATO brief YAML package.

Key parsing challenge: DCS mission files are Lua tables, not JSON. `lua.py` provides brace-balanced extraction helpers; `parse.py` and `parse_flights.py` use regex + those helpers to walk the structure. Coordinate projection (DCS Cartesian → WGS84) is in `projection.py` using theater-specific Transverse Mercator constants.

Module responsibilities:
- `extract.py` — top-level orchestration and CLI
- `parse.py` / `parse_flights.py` — group, flight, carrier, waypoint, weather, drawing parsing
- `build_targets.py` — SAM sites, airspace, aim-points
- `build_missions.py` — airfield registry, mission list assembly
- `build_doc.py` — final YAML document assembly
- `weapons.py` — CLSID → weapon name lookup (tables from `refdata/` via `refdata.py`, which raises on a missing file). miztoyaml is ignored (human, ADR 0170): it breaks when `refdata/` is deleted
- `dtc.py` — DTC file and SPINS markdown parsing
- `sam.py` — SAM threat definitions and classification

## How the docker-image services deploy (atobrief, sourcedcs-web, crc-sync, perf, sot)

Each has its own `.github/workflows/<name>-docker.yml`: on push to `main`/`dev` (path-filtered to that service's directory) or a `v*` tag, it builds and pushes `ghcr.io/niknam3/sourcedcs/<name>:<tag>`.

`.github/workflows/deploy.yml` listens for any of those five workflows completing successfully on `main`/`dev`, then SSHes into the server and runs:
```bash
cd <PATH>            # repo checkout root on the server
git pull --ff-only    # picks up infra/docker-compose.yml, .env key names, etc.
cd infra
docker compose build mediawiki mediawiki-jobs   # the wiki's image is built here, never published; a failed build warns
docker compose pull main-website atobrief perf crc-sync sot   # only our own published images —
docker compose up -d                                      #   NOT mariadb/casdoor/certbot/nginx (see below)
```
A push to `main`/`dev` that changes `infra/mediawiki/**` also starts `deploy.yml` (no image workflow builds the wiki).
**Nothing reaches the server without the human's approval** (since 2026-12-05): the `production` environment has the human as required reviewer, so every `deploy.yml` run on `main` and every `infra-nixos.yml` switch waits ("Waiting") until approved in GitHub. A merge to `main` builds and tests, then stops; the human approves when production should move (`infra/RUNBOOK.md`, "Approving a deploy"). Never approve on the human's behalf.
On `main`, a "Wire protocol gate" step runs first (`.github/scripts/protocol-gate.sh`, tested by `infra/tests/protocol-gate.test.js`). It resolves the crc-sync image to a digest, reads the `org.sourcedcs.wire-protocol` label `crc-sync-docker.yml` stamped on it, compares that with the newest published crc-desktop release, and **fails closed**; the SSH step then exports `CRC_SYNC_IMAGE=<that digest>` so compose pulls exactly the image that was checked (unset, compose uses `crc-sync:${TAG:-latest}`). A hold leaves only crc-sync alone. Recreate crc-sync by re-running the Deploy workflow, never by a bare `docker compose up -d` (`infra/RUNBOOK.md`).

**The server is NixOS** (`infra/nixos/`, DES-NIXOS; a netcup VPS since 2026-12-05, `ssh sdcs-prod` as `deploy`, which replaced the Fedora droplet): users, SSH, firewall, Docker, swap, the weekly image prune and the backups are declared there, never set by hand on the server. `.github/workflows/infra-nixos.yml` builds it and runs its VM checks on every change to `infra/nixos/**`, `flake.nix` or `flake.lock`, and on `main` switches the server (`nixos-rebuild switch --target-host`, built on the runner) once its host key `infra/nixos/hosts/sdcs-prod/ssh_host_ed25519_key.pub` is committed. It shares `deploy.yml`'s concurrency group. A change to `infra/nixos/modules/docker.nix` restarts Docker and every container. No WireGuard value and no address of the maintainer's home network goes into the repo (it is public): they are files on the server (`/var/lib/sourcedcs-backup/`), like `infra/.env`.

**Two non-obvious things about this pipeline, both found the hard way:**
1. `docker compose pull` is deliberately scoped to just the five images we publish. Pulling every service (including third-party base images like `mariadb:11`) means one transient registry hiccup on an image that didn't even change aborts the *entire* deploy under `set -e` — this once blocked an unrelated nginx config fix for hours.
2. The `git pull` step is what actually gets a **non-image** config change (e.g. `infra/docker-compose.yml`, `nginx`'s embedded config, `.env.example`) onto the server. Before it existed, editing `docker-compose.yml` in the repo did nothing to the running stack until someone manually pulled on the server — `docker compose pull && up -d` alone only ever picks up new *images*.

The sot image copies `refdata/` to `/refdata` from a named build context `refdata` (`docker build --build-context refdata=../refdata`), for the one-shot import only. The crc-sync image still copies it, read by nothing, until `refdata/` is deleted; atobrief's no longer does (ADR 0170 §6 lists what goes then). The crc-sync and sot images copy `dcs-grpc-protos/` to `/dcs-grpc-protos` from a named build context `dcsprotos`, and the crc-sync, sourcedcs-web and atobrief images copy `sot-client/` to `/sot-client` from `sotclient` (their workflows also trigger on `sot-client/**`).

**`crc-sync` has three directories, and the distinction matters for deploys.** `config/` holds shipped
squadron defaults (facility, sensor specs, alerting thresholds) and `data/` holds shipped read-only
data (the WMM coefficients, the gzipped terrain caches) — both baked into the image. Theaters and airfields (the
ICAO per theater, exact match on the DCS name or one of its aliases in `src/airfields.js`) come from the SOT
(`src/reference-reader.js`, ADR 0170). Aircraft types (served to the client at `GET /api/refdata/v1/aircraft-types.json`)
and naval types are shipped `config/` (`aircraft-types.json`, `naval-types.json`). `state/` holds
everything the service writes, and is the `crc-sync-state:/app/state` volume. A read prefers `state/`
and falls back to the shipped default, so a new default added by an image update lands with no
migration (`crc-sync/src/state-paths.js`, `docs/adr/0048`). **`state/` is strict, not forgiving:** a `state/efsp-board.json` at all (the old model's Board: run `tools/split-board.js`, then delete it; RUNBOOK "State-model switch-over"), an unreadable, unknown-key or newer-version `flight-world.json` (records, relations, requests, places, views, kept items, the status outbox, the plan links) or `flight-history.jsonl`, a stored place no facility file names, an invalid `efsp-stores.json` (the code allocator), a missing/invalid or old-format facility file, an unknown key in a tuning layer, or an invalid stereo-route table (`efsp-stereo-routes.json`; an unknown key such as the old `remarks` included), invalid frequency keys in a facility file (`frequencyOwners`, `positionServices`, the SFA pool's `servicePrefix`/`uses`; a leftover `positionFrequencies`), or a `state/efsp-frequencies.json` at all (no longer read: the frequencies are the SOT's, ADR 0171; delete it after the import) stops start-up with the file and the reason (`docs/adr/0095`; `src/flight-runtime/old-state-guard.js`; `src/flight-runtime/store/persist.js` and `persist-shapes.js`; `src/efsp/stores.js` with `checkShape` from `src/persisted-shape.js`; `src/facility/load.js`; `checkLayerKeys` in `src/tuning-file.js`; `validateStereoRoutes` in `src/efsp/stereo-routes.js`; the frequency keys in `src/facility/schema-kept.js` and `checks.js`, the `efsp-frequencies.json` refusal in `src/facility/files.js`); an unparseable tuning layer is instead ignored with a warning (the shipped file applies), and a leftover `state/apt-config.json` is not read at all (one warning; the ATIS is crc-sync's, ADR 0189); there is no migration or merge, so the fix is to correct or delete the named file.

The SOT's `theaters` domain holds the per-theater facts, keyed by the name DCS-gRPC's `GetTheatre` returns
(ADR 0170): UTC offset, **transition altitude** (an integer of at least 1; Syria 10,000 ft, the rest 18,000 until
someone checks the AIP), the Transverse Mercator constants `tm` (grid convergence), an optional **magnetic variation
override** (`fixedDeg` or `offsetDeg`; none shipped, otherwise the World Magnetic Model at the mission date,
`docs/adr/0085`) and an optional `terrainExtent` (the DCS map rectangle in x/z metres; Syria and Caucasus). crc-sync
reads it at start and at every mission load (`src/theaters.js` builds the table from the answer); with no answer the
facts are unknown, never defaulted. A value is changed with a change request (`sot/tools/send.ts`), never a file:
a `state/theaters.json` is ignored. It replaced `theater-settings.json`, one of the seven lost-state items in the next paragraph.

Before that split, seven things were written into the image with no volume behind them and were
silently discarded by every `docker compose up -d` — the EFSP Board, the whole Mutation audit log, the
squadron squawk map, theater settings (the old `theater-settings.json`), per-airport ATIS config and the airspace definitions. Two of
them were also committed to git, so a recreated container restored an old snapshot rather than
starting empty. **Do not mount a volume over `/app/config` or `/app/data`**: an empty named volume shadows the shipped
files and presents as every one of them having reset.

`nginx`'s config is a mounted template, `infra/nginx/templates/` (plus `snippets/` and `entrypoint.d/30-reload-certs.sh`, the 12-hourly certificate reload); `.github/workflows/infra-nginx-check.yml` renders it and runs `nginx -t` on every change. `client_max_body_size` there is `350M` — needed for crc-desktop installer uploads; if you're debugging a `413` on any upload endpoint, check this first, and remember it only takes effect after the `git pull` + `docker compose up -d` sequence above actually runs on the server (not just after merging to `main`). The same config sends `X-Forwarded-For $proxy_add_x_forwarded_for` to the atobrief, sourcedcs-web and crc-sync upstreams, and all three apps set `trust proxy` to 1, so `express-rate-limit` keys on the real client address instead of the nginx container's (this too lands only after the `git pull` + `up -d`).

sourcedcs-web keeps the newest 3 versions of each crc-desktop installer type (`.exe`, `.AppImage`) in `data/releases/`: `pruneReleases` (`releases.js`) runs after every successful `POST /api/releases/upload`, deletes older installers and their `.blockmap`, and never deletes a manifest or the file the latest manifest names.

## How to build and release crc-desktop

Tag a commit `crc-desktop-vX.Y.Z` **on `main`** and push the tag — `.github/workflows/crc-desktop-release.yml` handles the rest (its `verify-main` job refuses a tag whose commit is not on `main`; the docker workflows do the same for `v*` tags):

1. Matrix build on `windows-latest` (NSIS `.exe`) and `ubuntu-latest` (`.AppImage`). Each leg: `npm ci` at the crc-desktop root, `npm ci` again inside `app/` (see "crc-desktop" architecture above for why), `npm test`, sets the version from the tag, runs `electron-builder --publish never`.
2. Uploads the installer + its `latest.yml`/`latest-linux.yml` manifest to `sourcedcs-web`'s `POST /api/releases/upload`, authenticated with the `RELEASE_UPLOAD_TOKEN` repo secret (must match the `RELEASE_UPLOAD_TOKEN` env var sourcedcs-web reads — set in `infra/.env` on the server, wired through `infra/docker-compose.yml`).
3. A final job triggers `crc-sync-docker.yml` (`workflow_dispatch`) **unconditionally** (`if: ${{ !cancelled() }}`, not `needs: build` alone) — a crc-desktop release always forces a crc-sync rebuild+redeploy, since many client-side changes are codependent on the server it talks to. This must stay unconditional: gating it on the build succeeding creates a deadlock if the actual failure is a stale server-side config the crc-sync redeploy itself would fix (this happened once with the nginx body-size limit above).

Installed crc-desktop instances autoupdate via `electron-updater` against `https://sourcedcs.page/downloads` (generic HTTP provider — `package.json`'s `build.publish`), polling `latest.yml`/`latest-linux.yml`. The public download page is `sourcedcs-web/public/download.html`, populated from `GET /api/releases/latest`.

**Wire protocol (`docs/adr/0103`).** `crc-sync/src/wire-protocol.js` and `crc-desktop/app/public/js/wire-protocol.js` each hold an integer `WIRE_PROTOCOL` (a parity test keeps them equal; the per-frame `version: 1` is a different thing and must stay 1). The client sends `protocol=<n>` on the `/feed` URL; a mismatch gets one `update-required` frame and close code 4426, and the client shows an "Update required" overlay instead of reconnecting. Any change to the wire: run `cd crc-sync && npm run wire:record` (`wire-protocol.test.mjs` fails until you do; it bumps both copies only if the last `crc-desktop-v*` tag already shipped the current number). The scan (`tools/wire-surface.js`) covers the kept families' message types and op kinds, the flight wire's message and frame types (`src/flight-runtime/wire/messages.js` `MESSAGE_TYPES`, `frames.js` `FRAME_TYPES`), the airspace messages, `sfaUses`, and the top-level keys of every hub frame and flight frame (protocol 11 is the pending, unshipped bump of state-model stage 2); record contents, ack payloads and the snapshot's fixed keys are not scanned, so a change there needs `npm run wire:record -- --bump`. Release in this order: merge to `main`, tag `crc-desktop-vX.Y.Z`. `crc-sync-docker.yml` runs both unit suites before it builds, and `deploy.yml`'s protocol gate holds back only crc-sync's recreate (everything else still deploys) when the image's protocol label differs from the newest published release's, or when that release cannot be read (fails closed); `skip_protocol_gate` is the human-only override. See `infra/RUNBOOK.md`, "Wire protocol and the deploy gate".

**Before changing crc-desktop's `package.json` `build` config**, read `crc-desktop/README.md` and run `npm test` (`crc-desktop/tests/packaging-config.test.js` statically checks the exact config shape that's broken packaging before — `directories.app`, the `files` array) — a wrong change there packages successfully but produces an app that crashes on first launch, which local testing might not catch if your dev machine happens to already have leftover state (`app/node_modules`) masking the bug.

## Authentication

All services use [Casdoor](https://casdoor.org/) for OAuth 2.0. Configuration is documented in `sourcedcs-web/CASDOOR_SETUP.md`. The OAuth code exchange happens server-side; client secrets are never sent to the browser. `crc-sync` additionally mints single-use, 30-second-TTL WebSocket connect tickets (`src/auth.js`) so the bearer JWT itself never appears in a `/feed` WebSocket URL (which would otherwise land in proxy/access logs).

## Environment Variables

See `.env.example` for all required variables. Key ones:

| Variable | Used by |
|---|---|
| `CASDOOR_ENDPOINT` | atobrief, sourcedcs-web, crc-sync |
| `ATOBRIEF_CLIENT_ID` / `ATOBRIEF_CLIENT_SECRET` | atobrief |
| `CRCSYNC_CLIENT_ID` / `CRCSYNC_CLIENT_SECRET` | crc-sync |
| `CRCSYNC_DCS_GRPC_HOST`, `CRCSYNC_SRS_HOST`, `CRCSYNC_SRS_PORT` | crc-sync (DCS server upstream). These are the root `.env` / compose names and compose passes them to the container unrenamed; the code reads them from the injected env and falls back to the bare `DCS_GRPC_HOST`, `SRS_HOST`, `SRS_PORT` (what `crc-sync/.env.example` and the e2e harness set), the `CRCSYNC_` name winning |
| `DISCORD_BOT_TOKEN` | sourcedcs-web |
| `PERF_DOMAIN` | nginx (the perf vhost's server name and certificate path). Must be set and its certificate must exist before the vhost reaches the server, or nginx refuses the whole config (`infra/RUNBOOK.md`, "perf: domain, certificate and first deploy") |
| `CRCSYNC_DOMAIN` | nginx (the crc-sync vhost's server name and certificate path; compose passes it to the nginx template). The retired `ASACS_DOMAIN` is no longer read |
| `CRCSYNC_URL` | sourcedcs-web (the crc-sync/CRC link on the public site, `store.CRCSYNC_URL`, exposed to pages as `var CRCSYNC_URL` in `/js/config.js`) and crc-desktop (the crc-sync WebSocket endpoint, default `wss://asacs.sourcedcs.page`; from the user's `config.json` key `crcSyncUrl`, which stays). **The name has two meanings**: an https page link on the web, a wss WebSocket endpoint in crc-desktop (they never share a value). The retired `ASACS_URL` and `CRC_SYNC_URL` are no longer read |
| `RELEASE_UPLOAD_TOKEN` | sourcedcs-web (accepts uploads) + the `crc-desktop-release.yml` repo secret (sends them) — must match. Every service token gate answers 503 "not configured" when its token is unset and 401 when wrong or missing (`service-token.js`, a hand copy per service under a parity test) |
| `CRCSYNC_EFSP_FACILITY_DIR` | crc-sync (optional: where `efsp-facility-*.json` copies are read first and written, default `state/`; a file only there adds a Facility, `docs/adr/0172`). The per-file `CRCSYNC_EFSP_FACILITY_CONFIG_PATH*` variables it replaced stop start-up when set |
| `CRCSYNC_FLIGHT_WORLD_PATH`, `CRCSYNC_FLIGHT_HISTORY_PATH`, `CRCSYNC_FLIGHT_ARCHIVE_DIR`, `CRCSYNC_EFSP_STORES_PATH` | crc-sync (optional, for tests and the e2e harness; leave unset in production): the flight store's files (default `state/flight-world.json`, `state/flight-history.jsonl`, `state/flight-archive/`; `flight-ended.jsonl`, the ENDED records that left the world, sits beside the world file) and the kept stores' file (`state/efsp-stores.json`), ADR 0177. The old `CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH` is read only by the old-Board guard: a file there stops start-up |
| `CRCSYNC_COALITION` | crc-sync (which DCS coalition is "own": `3` BLUE, the default, or `2` RED; it models the Mode 4 crypto key, and carrier hulls are matched against it). In `.env.example` and forwarded by compose |
| `SOURCEDCS_SOT_URL` | sourcedcs-web (where it reaches the SOT, with `SOT_KEY_SOURCEDCS_WEB`; compose sets `http://sot:3100`). Unset, or the key unset: DD1801, airspaces and airspace bookings answer 503, controller bookings still work |
| `CRCSYNC_MAPTILER_KEY` | crc-sync (**optional**: only the fallback for `CRCSYNC_MAPTILER_CLIENT_KEY`; no longer a terrain key, terrain is the DCS cache, ADR 0133) |
| `CRCSYNC_MAPTILER_CLIENT_KEY` | crc-sync (the MapTiler key crc-desktop draws its basemap with (contours come from the DCS grid; without a working key the basemap falls back to keyless OpenFreeMap), served after login by `GET /api/client-config`; **optional**, falls back to `CRCSYNC_MAPTILER_KEY`). crc-desktop's package holds no key; rotation: `infra/RUNBOOK.md` |
| `CRCSYNC_TERRAIN_CACHE_DIR` | crc-sync (the DCS terrain cache files `<Theater>-<spacing>m.terrain`, ADR 0133; the Docker stack points it at the `crc-sync-state` volume). The human-run terrain tools that write it take the map extent as the argument `--extent xMin,xMax,zMin,zMax`, not from the environment or a file, and exit 2 without it |
| `DCS_GRPC_POLL_RATE` / `DCS_GRPC_MAX_BACKOFF` | crc-sync (DCS-gRPC unit stream: seconds between polls, default 1, floor 1; longest re-poll wait for a unit that isn't changing, default 5). Leave unset |
| `CRCSYNC_DOWNLOAD_URL` | crc-sync (optional: the download page the `update-required` frame links an out-of-date crc-desktop to; compose defaults it to `https://sourcedcs.page/download.html`, unset means the frame carries no link) |
| `SOT_DB_PASSWORD` | sot-postgres (the `sot` role's password, read on the volume's first start only) and sot (inside its `SOT_DATABASE_URL`, which compose builds); letters and digits only |
| `SOT_KEY_<APP>` | sot (each defines app id `<app>`, lower-cased with `_` as `-`: `SOT_KEY_CRC_SYNC` is `crc-sync`; no built-in app list, an unset key means that app cannot authenticate) + that app (sends it). Shipped: `SOT_KEY_CRC_SYNC`, `SOT_KEY_SOURCEDCS_WEB`, `SOT_KEY_ATOBRIEF`, `SOT_KEY_ADMIN`. App id `sot` is reserved for the SOT's own changes: `SOT_KEY_SOT` is a start-up error |
| `SOT_KEY_ADMIN` | sot only (app id `admin`, the human: the only sender of `theaters`, `airfields`, `weapons`, `units`, ADR 0170, and `weather.cloud-presets`, ADR 0188, and a sender of `frequencies` beside crc-sync, ADR 0171, and of `airspaces` beside sourcedcs-web, ADR 0182) + the hand tools inside the sot container (`tools/send.ts`, `tools/import-reference.ts`, `tools/import-frequencies.ts`, `tools/import-airspaces.ts`, which also read `SOT_URL`, default `http://127.0.0.1:3100`, and `SOT_ACTOR_NAME`, the audit row's name, default the OS user). Unset, nobody can change those domains |
| `SOT_KEY_ATOBRIEF` | sot and atobrief (app id `atobrief`, a reader only). Unset on either side, atobrief starts and its `/refdata/v1` paths answer 503 |
| `ATOBRIEF_SOT_URL` | atobrief (where it reaches the SOT; compose sets `http://sot:3100`). Unset, or `SOT_KEY_ATOBRIEF` unset: no client, and `/refdata/v1` answers 503 |
| `CRCSYNC_SOT_URL` | crc-sync (where it reaches the SOT; compose sets `http://sot:3100`). Unset, or `SOT_KEY_CRC_SYNC` unset: crc-sync starts without the SOT and its clock is `WALL`, reason `NOT_CONFIGURED` |
| `SOT_DCS_GRPC_HOST` | sot (**required**, `host:port` of the DCS-gRPC server it reads the sim from). Compose fills it from the root `CRCSYNC_DCS_GRPC_HOST`, so both read one DCS |
| `DCS_GRPC_PROTO_PATH` | crc-sync and sot (optional: the DCS-gRPC protos directory; default `<service root>/../dcs-grpc-protos`, `/dcs-grpc-protos` in the images) |
| `OPENAIP_API_KEY` | `sot/tools/openaip/fetch.ts` only, run by hand with `node --env-file=<the repo's .env>` (header `x-openaip-api-key`). In the git-ignored root `.env`; never printed, logged or put in a URL. Credits are limited |
| `ATOBRIEF_USMTF_TOKEN` | atobrief (accepts USMTF ATO reads from a machine caller). **Nothing sends it yet**: crc-sync never reads it, and its ATO import (L14) is paste/drop of a USMTF file, not a fetch from atobrief. Only an external USMTF consumer needs it |
