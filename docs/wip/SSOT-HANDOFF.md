# SSOT handoff (2026-11-29, after phase 3)

Start here when you pick up the single-source-of-truth work. Read `docs/wip/DES-SSOT.md` (the approved design; §4
has the rules, §8 the phases), `docs/adr/0167-the-source-of-truth-service.md` (phase 2 as built) and
`docs/adr/0168-sim-time-and-mission-identity-come-from-the-sot.md` (phase 3 as built).

## State

- **Nothing of phases 0-3 is pushed.**
  - Phases 0, 1 and 2 are on local `main` (tip `4fb9c26b`), 42 commits ahead of `origin/main`.
    - Phases 0+1: `refdata/` replaces the hand-typed copies (plan `docs/wip/SSOT-PLAN-P01.md`).
    - Phase 2: `sot/`, `sot-client/` and the `sot` + `sot-postgres` compose services (plan
      `docs/wip/SSOT-PLAN-P02.md`, ADR 0167).
  - **Phase 3 is on branch `ssot-p03`** (worktree `../sourcedcs-ssot-p03`), **not merged into `main`** and not
    pushed. Plan `docs/wip/SSOT-PLAN-P03.md`, ADR 0168.
- **Phase 3 in short:**
  - the SOT reads DCS itself and answers `sim.time` and `sim.mission`;
  - crc-sync's clock and mission session only read those answers; with no SOT the clock is `WALL` with a reason;
  - the theater comes only from the SOT; `defaultTransitionAltFt` is gone (an unknown transition altitude is `null`);
  - the DCS protos moved to the top-level `dcs-grpc-protos/`;
  - the Playwright harness runs a PGlite SOT next to the fake DCS (`sot/tools/harness-server.ts`);
  - **wire protocol 9** (the last release, `crc-desktop-v2.3.2`, ships 8).
- **Tests on `ssot-p03`** (the controller's full run, Task 11): sot 143 passing plus 2 Postgres-only tests,
  sot-client 31/31, refdata 21/21, crc-sync 3082/3082, crc-desktop 1923 (its one failure, the entry block's FL text,
  was fixed in `513c200c`), atobrief 87/87, infra 42/42, `soak:selfcheck` PASS, freeze 59/59.
- **Playwright (full, 2 lanes):** 303/310 on `5059d374`. Three failures were load-sensitive and passed alone. Four
  were consistent and are fixed: three FL-text specs ran with no theater (they now start the fake DCS,
  `useFakeDcs`/`waitForTheater`, `06c8b428`), and carrier-map 04 had a spec stub that a carrier resync replaced
  (`d71bd121`; it failed on `main` too). The three affected spec files pass together, 22/22.
- **Prod rehearsal:** prod's `state/mission-session.json` (version 1, seq 155) with the new crc-sync, a harness
  SOT and the fake DCS (Syria): "session adopts the SOT mission seq=155", no reset, the file rewritten as version 2.
  It found fractional milliseconds in both clocks (fixed, `24b59130`).
- **After the final review** (fix wave `926d3e80`..`5788c177`): the DCS time poll keeps one ask per epoch, the sot
  `mem_limit` is 160m (idle RSS with the DCS link is 98 MB), ADR 0168 and the runbook say what crc-sync lacks with
  no SOT theater, the clock words cover the SOT's refusals, the airspace registry's theater is the mission
  picture's (in memory), and a mission reset re-derives the wind runway.
- **Prod `infra/.env`:** it already holds `SOT_DB_PASSWORD`, `SOT_KEY_CRC_SYNC` and `SOT_KEY_SOURCEDCS_WEB`. They
  are letters and digits, all different, and were checked 2026-11-28 without printing them. Phase 3 needs no new
  key: compose builds `CRCSYNC_SOT_URL` and `SOT_DCS_GRPC_HOST` itself.

## Push order (or every Deploy goes red)

1. **Push phases 0+1 alone and let them deploy:** `git push origin 69e151de:main`.
2. **Push phase 2** (local `main`, `4fb9c26b`). The first `sot-docker.yml` run pushes
   `ghcr.io/niknam3/sourcedcs/sot`. The Deploy after it will likely fail, because new GHCR packages are usually
   private and the server pulls anonymously. **Set the `sot` package public** (GitHub, the package, settings,
   visibility), then re-run Deploy. The steps are in `infra/RUNBOOK.md`, "sot: first deploy".
3. **After crc-sync deploys,** the human's crc-desktop window needs a reload: aircraft labels now come from crc-sync.
4. **Merge `ssot-p03` into `main` and push it.** The sot and crc-sync images build. The deploy gate then holds
   crc-sync, because the image speaks protocol 9 and the newest release speaks 8. Everything else deploys, the new
   sot included.
5. **Tag a `crc-desktop-v*` release from `main`.** Its release dispatches the crc-sync image, and the gate lets it
   through. See `infra/RUNBOOK.md`, "Sim time from the SOT (ADR 0168): before the deploy".

## Open items for the human

- **APRT and airfields with no ICAO.** The APRT panel now keys on the ICAO only, so an airfield with no ICAO in
  refdata is always read-only there (the list below). Prod's `state/apt-config.json` holds only LTAG, so nothing was
  orphaned.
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
- **A crc-sync timing test is flaky under load.** `tests/grpc-client-connect.test.mjs` ("an attempt that never
  reaches READY…") failed once in a full run and passed when run alone. Watch it in CI.

## Owed before phase 4 (the first phase that stores data)

- **A scheduled backup** of `sot-pgdata`. Until then, losing it costs a new epoch and one `FIRST` mission, which
  crc-sync adopts.
- **A restore must write a new epoch** into `sot_core.meta` (DES-SSOT §8, phase 4).
- **Per-record topics need a new design**: the cursor is O(topics) and the registry's `items` is fixed (DES-SSOT
  §8, phase 4).
- Phase 4 gets its own short design first (DES-SSOT §8). It is the next ADR, 0169.

## Constraints for phase 4+

- **No `service_healthy` wait on sot.** No app may `depends_on: sot` with `condition: service_healthy`: a failing
  sot would turn every Deploy red. Use plain start order (crc-sync does); the client already handles an unreachable
  SOT.
- **Request bodies** to `POST /v1/<domain>/<item>` must be a JSON object or array (strict `express.json`).
- **Names.** Domain, item and app names match `/^[a-z0-9]+(-[a-z0-9]+)*$/`. A topic is `<domain>.<item>`. App id
  `sot` is reserved for the SOT's own changes (`recordChange`).
- **Images.** Apps get `sot-client` as a `file:../sot-client` dependency, and their images get it through a named
  build context `sotclient`, the same way as `refdata` (crc-sync does since phase 3).
- **Every change to the wire** needs `npm run wire:record` and a crc-desktop release before crc-sync deploys.

## Deferred minor findings (none block anything)

**Phase 3:**
- **sot:**
  - a time ask DCS drops for good, while the channel stays up, stalls the poll until the next reconnect or
    mission_start (the ask has no deadline: a pause can last hours);
  - a comment in `config.ts` above `readAppKeys` is over 120 columns;
  - `loadUtcOffsets` has no test for a malformed shape.
- **crc-sync:**
  - a failed wind fetch after a mission reset leaves the runway underived, and a later reconnect derives it over a
    runway LC has chosen since (as after any roll);
  - `missionFingerprint` lives on in `mission-session.js` for the airspace parity copy only;
  - `tests/proto-root.test.mjs` fails when `DCS_GRPC_PROTO_PATH` is exported in the shell; `grpc-client.js` reads
    `PROTO_ROOT` from `process.env` at require time (older than phase 3);
  - `tests/airspace-service.test.mjs` spreads the whole `process.env` into its app env;
  - during the bare-load window (no SOT theater yet) the coverage selectors by ICAO find nothing; this fits rule 3
    but is untested.
- **e2e:** the shared harness SOT keeps the fake DCS's theater for up to 30 s after a spec stops it, so the next
  spec file can still see Syria; the 8 older fake-DCS specs could move to `useFakeDcs`.
- **crc-desktop:**
  - the topbar's APT label is not redrawn after an airport is found again by name;
  - that reselect runs on every mission data, not only when the key changed;
  - `aprt-panel.js` is 719 lines (older than phase 3);
  - the "no name key" APRT test is a weak regex.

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
  - a WeakMap side channel carries names in `grpc-client` (gone with phase 3's `grpc-client.js` changes);
  - the ETag compare is exact-string only;
  - `loadStaticData` is misnamed.
