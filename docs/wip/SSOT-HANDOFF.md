# SSOT handoff (2026-11-29)

Start here when you pick up the single-source-of-truth work. Read `docs/wip/DES-SSOT.md` (the approved design; §4
has the rules, §8 the phases) and `docs/adr/0167-the-source-of-truth-service.md` (phase 2 as built).

## State

- **Phases 0, 1 and 2 are on local `main`, which is 42 commits ahead of `origin/main` and NOT pushed.**
  - Phases 0+1: `refdata/` replaces the hand-typed copies (plan `docs/wip/SSOT-PLAN-P01.md`).
  - Phase 2: `sot/`, `sot-client/` and the `sot` + `sot-postgres` compose services (plan
    `docs/wip/SSOT-PLAN-P02.md`, ADR 0167).
- **Tests on the merged `main`:** sot 96 passing plus 2 Postgres tests that only run with `SOT_TEST_PG_URL` set
  (they passed 2/2 against a real Postgres), sot-client 31/31, infra 38/38, refdata 21/21, crc-sync 3076/3076,
  crc-desktop 1913/1913, atobrief 87/87, miztoyaml 381.
- **Prod `infra/.env`:** it already holds `SOT_DB_PASSWORD`, `SOT_KEY_CRC_SYNC` and `SOT_KEY_SOURCEDCS_WEB`. They
  are letters and digits, all different, and were checked 2026-11-28 without printing them.

## Push order (or every Deploy goes red)

1. **Push phases 0+1 alone and let them deploy:** `git push origin 69e151de:main`.
2. **Push the rest.** The first `sot-docker.yml` run pushes `ghcr.io/niknam3/sourcedcs/sot`. The Deploy after it
   will likely fail, because new GHCR packages are usually private and the server pulls anonymously.
3. **Set the `sot` package public** (GitHub → package → settings → visibility), then re-run Deploy. The steps are in
   `infra/RUNBOOK.md`, "sot: first deploy".
4. **After crc-sync deploys,** the human's crc-desktop window needs a reload: aircraft labels now come from crc-sync.

## Open items for the human

- **Unconfirmed Caucasus ICAO codes.** These keep their old values and are marked unconfirmed in their `source`:
  Mozdok XRMM (Wikipedia says URMF), Gudauta UGKG (UGSG), Senaki-Kolkhi UGKS and Novorossiysk URKN.
- **Airfields with no code:**
  - TheChannel's "Saint Omer Longuenesse", because LFQN is tied to Normandy's "Saint-Omer Wizernes";
  - SinaiMap's Damascus Intl, Rafic Hariri Intl, Khalkhalah Air Base and Ben-Gurion.
- **Possible live bug in crc-sync, out of SSOT scope.** `crc-sync/config/sensor-specs.json` `carrierRadar` uses the
  type names `Kuznetsov` and `CV_59`, but the DCS types are `KUZNECOW`/`CV_1143_5` and `Forrestal`. Carrier radars
  on those ships may never match.
- **Not yet checked live:** whether Persian Gulf DCS display names match `refdata/airfields/PersianGulf.json`. It
  needs a `GetAirbases` dump from a live Persian Gulf mission.
- **Not yet checked visually:** atobrief with `Flashbang 1.6.yaml`, to confirm threat rings and loadouts still draw.
  No browser was available.
- **A committed symlink, unrelated to SSOT.** `crc-desktop/app/node_modules` is in git as a symlink to
  `../../../sourcedcs/crc-desktop/app/node_modules`. A lane (U-SCOPE-GESTURES) committed it. In the main checkout it
  points at itself, so `npm ci` there replaces it with a folder. Remove it from git and ignore `node_modules`.
- **A crc-sync timing test is flaky under load.** `tests/grpc-client-connect.test.mjs` ("an attempt that never
  reaches READY…") failed once in a full run and passed when run alone. Phase 1 changed `grpc-client.js`, so watch it
  in CI.

## Phase 3 (sim time): decisions already taken by the human

- **Only in-game Z and L exist as data.** The difference between in-game and real time is never stored or served.
- **The SOT reads DCS itself** (scenario time, theatre, mission start) and answers `NONE` (NO_DCS, NO_SAMPLE,
  UNKNOWN_THEATER) rather than guessing.
- **crc-sync is strict.** It never reads the time or the mission identity from its own DCS connection, even while
  that connection is up.
  - With the SOT down or answering `NONE`, crc-sync uses the server's own real time, labelled `WALL`.
  - A mission change is noticed only when the SOT is back.
  - `mission-clock.js` and `mission-session.js` become readers of the SOT's answer.
  - `MISSION_NO_OFFSET` and the `defaultTransitionAltFt` fallback go.
- **This is a wire change:** run `npm run wire:record`, and release the client in the ADR 0103 order.

## Constraints for phase 3+ found during phase 2 review

- **No `service_healthy` wait on sot.** No app may `depends_on: sot` with `condition: service_healthy`: a failing
  sot would turn every Deploy red. Use plain start order; the client already handles an unreachable SOT.
- **Request bodies** to `POST /v1/<domain>/<item>` must be a JSON object or array (strict `express.json`).
- **Names.** Domain, item and app names match `/^[a-z0-9]+(-[a-z0-9]+)*$/`. A topic is `<domain>.<item>`.
- **Images.** Apps get `sot-client` as a `file:../sot-client` dependency, and their images get it through a named
  build context `sotclient`, the same way as `refdata`.
- **Owed before phase 4** (the first phase that stores data):
  - a scheduled backup;
  - a restore must write a new epoch into `sot_core.meta`;
  - per-record topics need a new design, because the cursor is O(topics) and the registry's `items` is fixed.

## Deferred minor findings (none block anything)

**Phase 1:**
- **Tests:** the empty-theater airfield test asserts nothing; the `'../package.json'` case in
  `refdata-route.test` is meaningless; the guard test skips every `test/`, `tests/` and `e2e/` directory.
- **Tools and data:** `import-pydcs.mjs` writes a different `source`/`_comment` than the committed files; the
  `short-codes` schema pattern has no cited source.
- **miztoyaml:** a frozenset is rebuilt on every call; cached returns are mutable.
- **atobrief:** the editor's from-scratch path is not gated on `_refdataReady`; two failure toasts overlap.
- **crc-sync:**
  - a legacy `tmCentralMeridianDeg` is dropped silently;
  - the airfields name map is a plain `{}`;
  - a WeakMap side channel carries names in `grpc-client`;
  - the ETag compare is exact-string only;
  - `loadStaticData` is misnamed.

**Phase 2:**
- **Lint:** the eslint `process.env` ban misses destructuring.
- **Database:** `ECONNREFUSED` has no `database:` prefix; `pglite.ts` is a test-only module in `src/`; pool
  exhaustion shows as 503; the `isUnavailable` cause loop has no depth limit.
- **Parsing:** a malformed actor is a shared frozen object; JSON is parsed before the item lookup.
- **Stream:**
  - the shutdown timer is unref'd;
  - replay ignores `res.write` backpressure;
  - the topics list is uncapped.
- **Logging:** `describeError` would pass a multi-line message whose lines look like stack frames.
- **Runbook:** changing the database password puts it in the shell history; use `\password` instead.
- **Tests:** the compose test for "nobody waits for sot to be healthy" is weak.
