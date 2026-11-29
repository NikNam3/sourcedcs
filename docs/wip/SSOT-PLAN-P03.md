# SSOT phase 3: sim time and mission identity from the SOT

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The SOT reads DCS for scenario time, theater and mission identity and serves them as `sim.time` and
`sim.mission`. crc-sync stops reading any of the three from its own DCS connection, and follows the SOT's answers.
When the SOT is down or answers `NONE`, crc-sync uses labelled real time (`WALL`).

**Architecture:**
- **SOT side.** A new `sot/src/sim/` holds four parts:
  - a DCS-gRPC link: time poll, `GetTheatre`, `mission_start`, a fingerprint `Eval`;
  - a pure clock: crc-sync's hold-while-paused rules, moved here, with the UTC offset from `refdata/theaters.json`;
  - a pure mission tracker: crc-sync's mission-session rules, moved here, persisted in `sot_sim.mission`;
  - the `sim` domain, which has no senders.
- **How the two items reach crc-sync.**
  - `sim.time` is computed in memory on every `GET`. It is never stored or streamed.
  - `sim.mission` changes rarely. It goes through the change pipeline as an internal change by app `sot`, so it is
    numbered, audited and streamed.
- **crc-sync side.**
  - `mission-clock.js` becomes a reader of `sim.time`, polled every 5 s.
  - `mission-session.js` becomes a follower of `sim.mission`, through the stream and then `get`.
  - The theater comes only from the SOT's answer.
  - crc-sync's own DCS connection keeps units, weather, airports, navpoints, drawings, bullseye, `Eval` and SRS.

**Tech Stack:**
- sot: TypeScript on Node ≥ 22.18 (type stripping), Express 5, `pg`/PGlite. New: `@grpc/grpc-js` and
  `@grpc/proto-loader`, the versions crc-sync's `package.json` pins.
- crc-sync: CommonJS. New: `sot-client` as `file:../sot-client`.
- crc-desktop: renderer ES modules.

**Spec:** `docs/wip/DES-SSOT.md` §4 (rules), §6 (sim time), §8 phase 3, §8a (last answers in memory only);
`docs/adr/0167-the-source-of-truth-service.md` (the SOT as built); `docs/wip/SSOT-HANDOFF.md` ("Phase 3: decisions
already taken" and "Constraints for phase 3+"). Read all three before any task.

## Decisions this plan takes (DES-SSOT §9 and the gaps §6 leaves)

The human can overrule any of these. Rows marked ★ are the ones most worth checking before Task 1.

| Question | Decision | Why |
|---|---|---|
| **How `sim.time` is delivered** | Computed on each `GET /v1/sim/time` from the last DCS sample. Never written to Postgres or the stream. crc-sync polls it every 5 s, the cadence of today's `game-time` poll. | A pipeline write every 5 s would add about 17 000 audit rows a day for a value that is stale a second later. |
| **How `sim.mission` is delivered** | It is an internal change: `recordChange` (split out of `submitChange`) is called with app id `sot`. Only rolls and reset-state changes become events. The high-water mark `lastAtZuluMs` is a plain `UPDATE` with no event. | Rolls are rare and must be numbered and catch-up-able. The high-water mark changes every minute and nobody subscribes to it. |
| **App id `sot`** | Reserved. `SOT_KEY_SOT` is a start-up error. | Nothing else may claim the SOT's own writes in the audit. |
| ★ **The theater** | It is part of the SOT's sim answer (DES-SSOT §5.2) and crc-sync gets it from nowhere else. crc-sync's `fetchMissionData` stops calling `GetTheatre`. The ICAO fill, `TheaterContext`, terrain loading and the airspace registry's theater all use the SOT's theater. | Strict mode (handoff). Two theater sources is exactly the drift SSOT removes. The cost: with the SOT down at crc-sync start-up, there is no ICAO, no terrain masking and no theater-scoped airspace until the SOT answers. |
| **Ordering the SOT's mission roll against crc-sync's own mission-load** (§9) | They are independent. crc-sync's **mission picture** (`src/sim/mission-picture.js`) joins its last own mission-load with the SOT's theater, and runs the theater fan-out when both exist and again whenever either changes. The session roll (archive, Board reset, collab clear) follows `sim.mission` only. Wind-derived runways run on every picture and on every roll; the store's once-per-session skip makes a repeat harmless. | Either order then gives the same end state, and nothing waits on a timer. |
| **Mission fingerprint** | The SOT computes FNV-1a over the theater plus `env.mission.sortie`, `env.mission.date` and `env.mission.start_time`, read by one `Eval`. A failed `Eval` makes the fingerprint `null`. | Same meaning as today (same .miz, same fingerprint), with one small `Eval` instead of copying crc-sync's navpoint and drawing Lua into a second service. |
| **The `sim.mission` value** | `{ id, seq, reason, theater, fingerprint, startedZuluMs, reset }`. `id` is a random UUID per roll. `reset` is `YES`, `NO` or `PENDING`. A same-fingerprint `MISSION_START` is `PENDING`, and becomes `YES` when the clock confirms (ADR 0108) or `NO` when its window ends. | crc-sync can then act on one value, and a restart can tell "already reset" from "not yet". |
| **crc-sync's session after the change** | It keeps its own `seq`, which metrics, the collab overlay and the archiver key on. It also persists `sotMissionId` and `resetApplied`, in `state/mission-session.json` version 2. A version-1 file keeps its `seq`, and its first SOT answer is adopted without a roll. | Prod's metrics and archive keep their numbering across the upgrade. |
| **A `FIRST` answer with a new id** (the SOT's database was lost) | crc-sync adopts it with no roll if the fingerprint matches its session, or if it has no `sotMissionId` yet. Otherwise it rolls with no Board reset. | Errs toward never clearing a Board (the ADR 0108 stance). |
| **crc-sync with no SOT configured** (`CRCSYNC_SOT_URL` or `SOT_KEY_CRC_SYNC` unset) | It starts, logs one warning, and answers `WALL` with reason `NOT_CONFIGURED`. Its session never rolls. | crc-sync must start without the SOT (DES-SSOT §3). Unit tests and the soak run without one. |
| **An old answer** (`old: true` from `sot-client`) | The clock keeps advancing from the last fresh `OK` for up to 30 s after it arrived (today's `DEFAULT_STALE_MS`), then goes to `WALL`, reason `UNREACHABLE`. The session ignores old answers. | It computes from a value the SOT gave (DES-SSOT §6) and rides out a 5 s blip. |
| **The DCS protos** | Moved from `crc-sync/protos/` to a top-level `dcs-grpc-protos/`. Both services read it at `<service root>/../dcs-grpc-protos`, or `DCS_GRPC_PROTO_PATH`. Images get it through a named build context `dcsprotos`, like `refdata`. | One copy, not two. |
| ★ **Transition altitude with no theater known** | The fallback `defaultTransitionAltFt` is deleted from refdata and from crc-sync, and the client's 18000 literals go (D10). Unknown means `null`. Then: `indicatedAltFt` returns `null` (an unknown altitude, like no Mode C); altitude text is plain feet with no `FL`; the APRT panel's TA field shows `—`. | Rule 4: no hardcoded default. Plain feet asserts no pressure reference. |
| **`game-time` on the wire** | It gains `reason` (an UPPER_SNAKE string, or `null` unless the source is `WALL`). `source` loses `MISSION_NO_OFFSET`. `theater.transitionAltFt` may be `null`. | A wire change: `npm run wire:record`, then the release order of ADR 0103. |
| **The SOT's DCS host** | `SOT_DCS_GRPC_HOST`, required: unset is a start-up error. Compose fills it from the same root `CRCSYNC_DCS_GRPC_HOST` that crc-sync uses. | One DCS server, one root variable. |
| **Backup** | Still owed before phase 4. `sot_sim.mission` can be rebuilt: losing it costs one `FIRST`, which crc-sync handles (row above). | The phase-4 rule from ADR 0167 stands. |
| **ADR** | 0168, "Sim time and mission identity come from the SOT". It amends 0079, 0086, 0108 and 0129. | DES-SSOT §9. |

## Global Constraints

- **Branch and commits.**
  - Work on branch `ssot-p03` in a worktree, based on local `main`. Phases 0 to 2 are unpushed (see the handoff).
  - One commit per task, ending with the session's attribution line.
- **Tests.**
  - Every test runs with `nice -n 19`, only the files the task names.
  - The full suites, `soak:selfcheck` and the Playwright suite (sharded, at most 2 lanes) run once, in Task 11.
- **sot code.**
  - Follow ADR 0167 §6: config from the injected env, erasable syntax only, imports with their `.ts` extension, no
    file over about 300 lines.
- **crc-sync code.**
  - Config comes from the injected `env` only (`tests/no-require-time-config.test.mjs`).
  - EFSP times come from the mission clock, never `Date.now()`.
  - Nothing in `src/` calls `GetScenarioCurrentTime`, `GetTheatre` or reads `mission_start` after Task 8. A guard
    test pins this (Task 8).
- **Answers.**
  - `sim.time`: `OK { zuluMs, localMs, theater, state: 'RUNNING' | 'PAUSED' }`, or `NONE` with reason `NO_DCS`,
    `NO_SAMPLE` or `UNKNOWN_THEATER`.
  - `sim.mission`: `OK SimMission`, or `NONE NO_MISSION`.
  - local = Z + `utcOffsetHours` (refdata). The difference between in-game and real time is never stored or served.
- **Timing constants, ported unchanged:**
  - hold after 12 000 ms and stale after 30 000 ms (ADR 0129);
  - clock step back 5 min, roll adopt window 2 min (ADR 0086);
  - confirm step back 60 s within a 10 min window (ADR 0108).
- **Compose.**
  - No app may `depends_on: sot` with `condition: service_healthy`. Use plain start order.
  - `postgres` never joins `deploy.yml`'s pull.
- **Secrets.** Never edit `infra/.env`. New variables go into `.env.example`, empty.
- **Wire.** Run `cd crc-sync && npm run wire:record` in the task that changes a frame (Task 6). Both unit suites run
  whenever crc-sync or crc-desktop changes (CLAUDE.md).

## Review Focus

1. **Prod's version-1 `state/mission-session.json` on the first boot of the new crc-sync.** Expected: `seq` kept, no
   roll, no Board reset; the first SOT answer is adopted; the file is rewritten as version 2. Test in Task 7.
2. **The SOT restarts (a deploy) while the same mission runs.** Expected: same `sot_sim.mission` row, same `id`, no
   event; crc-sync does nothing. Test in Task 4.
3. **The SOT is down for minutes, and DCS restarts the mission meanwhile.** Expected: crc-sync stays in its session,
   and its clock goes to `WALL UNREACHABLE` after 30 s. When the SOT is back: exactly one roll, with a reset only if
   the value says `YES`. Test in Task 7.
4. **A DCS pause longer than 12 s, then an unpause.** Expected: SOT `PAUSED` with the held time; crc-sync
   `MISSION_HELD`, not advancing; after the unpause no `CLOCK_STEP_BACK` roll (the step back is at most 12 s, far
   inside 5 min). Test in Task 4.
5. **The SOT's database is lost mid-mission** (new epoch, empty `sot_sim.mission`). Expected: the SOT answers `FIRST`
   with a new id; crc-sync adopts it with no roll when the fingerprint matches. Test in Task 7.

---

### Task 1: The DCS protos move to `dcs-grpc-protos/`

**Files:**
- Move: `crc-sync/protos/` to `dcs-grpc-protos/` (`git mv`, contents unchanged).
- Modify:
  - `crc-sync/src/grpc-client.js` (`PROTO_ROOT`);
  - `crc-desktop/e2e/helpers/fake-dcs.js`;
  - every other file `grep -rn "protos" crc-sync crc-desktop --include=*.js --include=*.mjs` finds;
  - `crc-sync/Dockerfile`;
  - `.github/workflows/crc-sync-docker.yml` (`build-contexts` gains `dcsprotos=./dcs-grpc-protos`, and `paths` gains
    `dcs-grpc-protos/**`).
- Test: `crc-sync/tests/proto-root.test.mjs` (new)

**Interfaces:**
- Produces: `PROTO_ROOT = env.DCS_GRPC_PROTO_PATH || path.join(<crc-sync root>, '..', 'dcs-grpc-protos')`. The SOT
  uses the same rule in Task 5. The image copies the context to `/dcs-grpc-protos`.

- [ ] **Step 1: Write `proto-root.test.mjs`.** It asserts:
  - `crc-sync/protos` does not exist;
  - `PROTO_ROOT` from `grpc-client.js` ends in `/dcs-grpc-protos`;
  - `fs.existsSync(path.join(PROTO_ROOT, 'dcs/mission/v0/mission.proto'))`.
- [ ] **Step 2: Run it.** `cd crc-sync && nice -n 19 node --test tests/proto-root.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Make the move and update every reference.** In the Dockerfile, add
  `COPY --from=dcsprotos . /dcs-grpc-protos` next to the refdata copy.
- [ ] **Step 4: Run the tests again.** Run `proto-root.test.mjs`, `grpc-client-stream.test.mjs`,
  `grpc-client-connect.test.mjs` and `collab-persistence.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit.** `refactor(crc-sync): the DCS-gRPC protos move to dcs-grpc-protos/ for the SOT to share`

### Task 2: The SOT's internal changes, refdata offsets and DCS config

**Files:**
- Modify:
  - `sot/src/changes.ts` (split out `recordChange`);
  - `sot/src/config.ts` (reserved `sot`, `SOT_DCS_GRPC_HOST`).
- Create: `sot/src/refdata/theaters.ts`
- Test:
  - `sot/tests/changes.test.ts`;
  - `sot/tests/config.test.ts`;
  - `sot/tests/refdata-theaters.test.ts` (new).

**Interfaces:**
- Produces:
  - `recordChange(db: Db, args: { topic: string; app: string; actor: Actor; body: unknown; apply: (tx: Db) => Promise<unknown>; hub: Pick<Hub, 'publish'> }): Promise<{ seq: number }>`.
    This is steps 3 and 4 of ADR 0167 §3, unchanged. `submitChange` calls it after the sender check and `validate`.
  - `SOT_APP_ID = 'sot'`, exported from `config.ts`.
  - `readDcsHost(env): string`.
  - `loadUtcOffsets(env): ReadonlyMap<string, number>`. It reads `theaters.json` from `REFDATA_DIR`, else
    `<sot root>/../refdata`. A missing or unreadable file is a start-up error that names the path.

- [ ] **Step 1: Write the failing tests.**
  - `changes.test.ts` "recordChange numbers, audits and publishes an internal change": the audit row's `app` is
    `'sot'` and the event's seq is 1, then 2.
  - `config.test.ts`:
    - "SOT_KEY_SOT is a start-up error": throws `/SOT_KEY_SOT names the SOT itself/`;
    - "SOT_DCS_GRPC_HOST unset is a start-up error": throws `/SOT_DCS_GRPC_HOST is not set/`.
  - `refdata-theaters.test.ts`:
    - the real file gives `Syria` → 3 and `Normandy` → 0;
    - a `REFDATA_DIR` with no `theaters.json` throws a message containing that path.
- [ ] **Step 2: Run them.** `cd sot && nice -n 19 node --test tests/changes.test.ts tests/config.test.ts tests/refdata-theaters.test.ts`.
  Expected: FAIL.
- [ ] **Step 3: Implement.** `readConfig` also returns `dcsHost`. Existing tests that build an app add
  `SOT_DCS_GRPC_HOST` to their env, through `tests/helpers`.
- [ ] **Step 4: Run them again, plus `domain-routes.test.ts` and `stream.test.ts`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sot): internal changes by app sot; UTC offsets from refdata; SOT_DCS_GRPC_HOST`

### Task 3: The SOT's sim clock (pure)

**Files:**
- Create: `sot/src/sim/scenario-time.ts`, `sot/src/sim/clock.ts`
- Test: `sot/tests/sim-clock.test.ts`

**Interfaces:**
- Consumes: `loadUtcOffsets` (Task 2), `ok`/`none` (`answer.ts`).
- Produces:
  - `parseScenarioLocalMs(datetime: string): number | null`, ported from crc-sync's `mission-clock.js`
    (`ISO_RE`; the suffix is ignored, the value is theater local time).
  - `type SimTime = { zuluMs: number; localMs: number; theater: string; state: 'RUNNING' | 'PAUSED' }`.
  - `createSimClock({ offsets, monoNow, wallNow, holdAfterMs = 12_000, staleMs = 30_000 })`, returning
    `{ setLink(up: boolean): void; setTheater(name: string | null): void; sample(datetime: string): boolean; forget(): void; answer(): Answer<SimTime>; zuluNow(): number | null }`.
  - `zuluNow()` is the `OK` answer's `zuluMs`, or `null`. The mission tracker reads it.
- `answer()` rules, checked in this order:
  1. link down and (no sample, or the sample older than `staleMs`): `NONE NO_DCS`;
  2. no theater read yet, or no sample: `NONE NO_SAMPLE`;
  3. theater not in `offsets`: `NONE UNKNOWN_THEATER`;
  4. link up and the sample older than `holdAfterMs`: `PAUSED`, `zuluMs` = sample + `holdAfterMs` − offset;
  5. otherwise `RUNNING`, advanced by `monoNow()` elapsed.
- `localMs = zuluMs + offset × 3 600 000`. `asOf` is `wallNow()`. Coming up after being down calls `forget()`.

- [ ] **Step 1: Write `sim-clock.test.ts`.** One case per rule above. Also:
  - "a 20 s pause holds at sample + 12 s and never steps back across the unpause sample";
  - "Syria `2016-06-21T05:40:00` is 02:40Z" (offset 3).
- [ ] **Step 2: Run it.** `cd sot && nice -n 19 node --test tests/sim-clock.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `clock.ts` and `scenario-time.ts`.**
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(sot): the sim clock, holding while DCS is paused (ported from crc-sync, ADR 0129)`

### Task 4: The SOT's mission tracker and its table

**Files:**
- Create:
  - `sot/src/sim/fingerprint.ts`, `sot/src/sim/mission.ts`, `sot/src/sim/mission-store.ts`;
  - `sot/migrations/sim/0001_sim.sql`.
- Test: `sot/tests/sim-mission.test.ts`, `sot/tests/sim-mission-store.test.ts`

**Interfaces:**
- Consumes: `recordChange` (Task 2), `zuluNow()` (Task 3).
- Produces:
  - `FINGERPRINT_LUA`, a `string` constant: an `Eval` that returns `net.lua2json({ sortie = env.mission.sortie, date = env.mission.date, start_time = env.mission.start_time })`.
  - `missionFingerprint(theater: string, fields: { sortie?: unknown; date?: unknown; start_time?: unknown } | null): string | null`.
    It returns `null` for `fields === null`, else `` `${theater}:${fnv1aHex}` `` over the theater and the three
    fields as JSON.
  - `type SimMission = { id: string; seq: number; reason: 'FIRST' | 'MISSION_START' | 'MISSION_CHANGED' | 'CLOCK_STEP_BACK'; theater: string; fingerprint: string | null; startedZuluMs: number | null; reset: 'YES' | 'NO' | 'PENDING' }`.
  - `createMissionStore(db)`:
    `{ load(): Promise<{ mission: SimMission; lastAtZuluMs: number | null; startedWallAt: string } | null>; save(tx: Db, m: SimMission, startedWallAt: string): Promise<void>; saveLastAt(ms: number): Promise<void> }`.
  - `createMissionTracker({ store, commit, zuluNow, wallNow, newId })`, where
    `commit(m: SimMission): Promise<void>` wraps `recordChange` on topic `sim.mission`. It returns:
    `{ init(): Promise<void>; noteMissionStart(): void; noteLoad(theater: string, fingerprint: string | null): Promise<void>; observeClock(): Promise<void>; current(): SimMission | null }`.
- Migration: `sot_sim.mission`.
  - A single row: `one_row boolean primary key default true check (one_row)`.
  - Columns: `id`, `seq`, `reason`, `theater`, `fingerprint`, `started_zulu_ms`, `reset`, `last_at_zulu_ms`,
    `started_wall_at`.
- **Rules.** Port `crc-sync/src/mission-session.js` exactly, with these differences:
  - **The first load with no stored row** commits `FIRST`, reset `NO`. A stored row with the same fingerprint
    commits nothing.
  - **Roll resets:**
    - `MISSION_CHANGED` and `CLOCK_STEP_BACK`: reset `YES`;
    - `MISSION_START` with a different, known fingerprint: reset `YES`;
    - otherwise: `PENDING`.
  - **A `PENDING` reset:**
    - becomes `YES` when `observeClock` sees the clock more than 60 s behind the old session's high-water mark;
    - becomes `NO` when the 10 min window passes (checked on `observeClock`).
    - Either change is one more `commit` with the same `id`.
  - **The adopt rule.** A load within 2 min of a `CLOCK_STEP_BACK` roll, with a different fingerprint, commits the
    same `id` with the new fingerprint and theater.
  - **The high-water mark** goes through `saveLastAt`, at most once a minute, with no event.

- [ ] **Step 1: Write `sim-mission.test.ts`** (fake store, fake commit). Cases:
  - "first load commits FIRST, reset NO";
  - "a restart onto the same mission commits nothing" (Review Focus 2: `init()` loads a row, then the same
    fingerprint arrives);
  - "a different fingerprint rolls MISSION_CHANGED, reset YES";
  - "mission_start then the same fingerprint is PENDING, then YES on a 61 s step back";
  - "PENDING becomes NO after 10 min";
  - "a 12 s step back after a pause rolls nothing" (Review Focus 4);
  - "a 6 min step back rolls CLOCK_STEP_BACK";
  - "a load 1 min after a step-back roll adopts its id".
- [ ] **Step 2: Write `sim-mission-store.test.ts`** (PGlite, migrations applied). Cases: `save` then `load` round
  trip; a second `save` replaces the single row.
- [ ] **Step 3: Run them.** `cd sot && nice -n 19 node --test tests/sim-mission.test.ts tests/sim-mission-store.test.ts`.
  Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run them again, plus `migrate.test.ts`.** Expected: PASS.
- [ ] **Step 6: Commit.** `feat(sot): mission identity in sot_sim.mission (rules moved from crc-sync, ADR 0086/0108)`

### Task 5: The DCS link, the `sim` domain and the image

**Files:**
- Create:
  - `sot/src/sim/dcs-link.ts`;
  - `sot/src/sim/sim-domain.ts`;
  - `sot/src/sim/wire-sim.ts`;
  - `sot/tests/helpers/fake-dcs.ts`.
- Modify:
  - `sot/src/server.ts` (builds the link, clock and tracker, and registers the domain; shutdown stops the link);
  - `sot/src/shutdown.ts`;
  - `sot/package.json`;
  - `sot/Dockerfile` (`COPY --from=refdata . /refdata`, `COPY --from=dcsprotos . /dcs-grpc-protos`);
  - `.github/workflows/sot-docker.yml` (`build-contexts: refdata=./refdata` and `dcsprotos=./dcs-grpc-protos`;
    `paths` gains both).
- Test: `sot/tests/dcs-link.test.ts`, `sot/tests/sim-domain.test.ts`

**Interfaces:**
- Consumes: Tasks 2-4.
- Produces:
  - `createDcsLink({ host, protoRoot, pollMs = 5000 })`, returning
    `{ on(event: 'link', fn: (up: boolean) => void); on(event: 'time', fn: (datetime: string) => void); on(event: 'mission-start', fn: () => void); on(event: 'load', fn: (theater: string | null, fields: object | null) => void); start(): void; stop(): Promise<void> }`.
    - `'load'` fires after every connect and every `mission_start`, from `GetTheatre` plus `FINGERPRINT_LUA`.
    - A time answer to a request asked before the last `mission_start` or reconnect is dropped (the epoch rule in
      crc-sync's `_fetchGameTime`).
    - Reconnect uses the backoff crc-sync's client uses (1 s doubling, at most 30 s).
  - `wireSim({ link, clock, tracker })`. Order: `mission-start` calls `clock.forget()` then
    `tracker.noteMissionStart()`; `time` calls `clock.sample()` then `tracker.observeClock()`; `load` calls
    `clock.setTheater()` then `tracker.noteLoad(theater, missionFingerprint(theater, fields))`; `link` calls
    `clock.setLink()`. A `null` theater skips `noteLoad`.
  - `createSimDomain({ clock, tracker }): Domain`, named `sim`, with items `time` and `mission`, both with empty
    `senders`. `mission.read` answers `OK current()` with `asOf` = `startedWallAt`, or `NONE NO_MISSION`.

- [ ] **Step 1: Write `fake-dcs.ts`.** A grpc-js server on `127.0.0.1:0` that serves:
  - `GetTheatre`;
  - `GetScenarioCurrentTime` (settable, and can go silent to fake a pause);
  - `StreamEvents` (can push `mission_start`);
  - `CustomService.Eval` (answers the fingerprint fields).
- [ ] **Step 2: Write the failing tests.**
  - `dcs-link.test.ts`:
    - "emits link up, load and time against the fake";
    - "a mission_start emits mission-start then a fresh load";
    - "a time answer from before a mission_start is dropped".
  - `sim-domain.test.ts` (createApp, PGlite, the fake DCS):
    - `GET /v1/sim/time` answers `OK` RUNNING Syria;
    - `POST /v1/sim/time` is 403;
    - a `mission_start` with a new fingerprint shows on `/v1/stream?topics=sim.mission` as one change with reason
      `MISSION_START` and reset `YES`.
- [ ] **Step 3: Run them.** `cd sot && nice -n 19 node --test tests/dcs-link.test.ts tests/sim-domain.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement them, and wire `server.ts`.**
- [ ] **Step 5: Run them again, plus `shutdown.test.ts`, `client-e2e.test.ts`, `npm run typecheck`, `npm run lint`
  and `npm run format:check`.** Expected: PASS.
- [ ] **Step 6: Build the image.**
  `docker build --build-context refdata=../refdata --build-context dcsprotos=../dcs-grpc-protos -t sot:p03 sot`.
  Expected: it builds.
- [ ] **Step 7: Commit.** `feat(sot): the sim domain: DCS time, theater and mission identity (sim.time, sim.mission)`

### Task 6: crc-sync's clock reads `sim.time` (a wire change)

**Files:**
- Create:
  - `crc-sync/src/sot.js`;
  - `crc-sync/src/sim/sim-time-poll.js`.
- Rewrite: `crc-sync/src/mission-clock.js`
- Modify:
  - `crc-sync/package.json` (`"sot-client": "file:../sot-client"`);
  - `crc-sync/Dockerfile` (`COPY --from=sotclient . /sot-client` before `npm ci`);
  - `.github/workflows/crc-sync-docker.yml` (context `sotclient=./sot-client`; `paths` gains `sot-client/**`);
  - `crc-sync/src/app.js`;
  - `crc-sync/src/app/feed-handlers.js` (the `game-time` handlers go);
  - `crc-sync/src/ws-hub.js` (`_gameTimeMsg` adds `reason`);
  - `crc-desktop/app/public/js/mission-clock.js`;
  - `crc-desktop/app/public/js/panels/topbar.js`.
- Test:
  - `crc-sync/tests/mission-clock.test.mjs` (rewritten);
  - `crc-sync/tests/sim-time-poll.test.mjs` (new);
  - `crc-desktop/tests/mission-clock-client.test.mjs`;
  - `crc-sync/tests/wire-protocol.test.mjs`.

**Interfaces:**
- Produces:
  - `createSot(env, { createSotClient } = {}): SotClient | null`. It reads `CRCSYNC_SOT_URL` and
    `SOT_KEY_CRC_SYNC`. If either is missing it logs one warning and returns `null`.
  - `class MissionClock`, built with `{ monoNow = performance.now, wallNow = Date.now, staleMs = 30000 }`:
    - `apply(known: Known<SimTime> | null): void`;
    - `now(): number`;
    - `get source(): 'MISSION' | 'MISSION_HELD' | 'WALL'`;
    - `get reason(): string | null`;
    - `get theater(): string | null`.
  - What `apply` does with each input:
    - `null`: WALL, reason `NOT_CONFIGURED`;
    - `NONE`: WALL with the answer's reason;
    - `old: true` within `staleMs` of the last fresh answer: no change;
    - `old: true` past `staleMs`: WALL, reason `UNREACHABLE`;
    - `OK PAUSED`: MISSION_HELD, `now()` = `zuluMs`, not advancing;
    - `OK RUNNING`: MISSION, `now()` = `zuluMs` + `monoNow()` elapsed since `apply`.
  - `WALL_CLOCK` stays exported, unchanged.
  - `startSimTimePoll({ sot, clock, onApplied, intervalMs = 5000 }): () => void`. `onApplied` runs
    `wsHub.broadcastGameTime()` and the `theaterContext.noteClock()` rebroadcast that the `game-time` handler does
    today.
  - The frame: `{ version: 1, type: 'game-time', zuluMs, source, reason }`.
  - The topbar shows ` WALL` (title: "Not mission time — showing real UTC" plus the reason in words) or ` PAUSED`.
    The ` ?` case is deleted.

- [ ] **Step 1: Rewrite `mission-clock.test.mjs`.** One case per `apply` row above. Plus "RUNNING advances by
  monotonic time, not by asOf".
- [ ] **Step 2: Write `sim-time-poll.test.mjs`.** Using a fake `sot.get`: one `get('sim', 'time')` per interval, each
  result passed to `clock.apply` and then to `onApplied`. With `sot === null`, `apply(null)` is called once.
- [ ] **Step 3: Run them.** `cd crc-sync && nice -n 19 node --test tests/mission-clock.test.mjs tests/sim-time-poll.test.mjs`.
  Expected: FAIL.
- [ ] **Step 4: Implement.**
  - The `app.js` deps keep `clock` injectable for the soak.
  - The poll starts and stops with the other tickers (`src/app/tickers.js`).
  - The `game-time` handlers and the `mission-start` `forget()`, `setLink` and `setTheatre` calls in
    `feed-handlers.js` go. Task 8 removes the poll that fed them.
- [ ] **Step 5: Update the client.** Update `crc-desktop/tests/mission-clock-client.test.mjs`: `MISSION_NO_OFFSET`
  is gone and `reason` is kept. Run it, and `theater-context.test.mjs`.
- [ ] **Step 6: Record the wire change.** Run `cd crc-sync && npm run wire:record`, then `wire-protocol.test.mjs`.
  Expected: PASS, with `WIRE_PROTOCOL` bumped in both copies.
- [ ] **Step 7: Commit.** `feat(crc-sync, crc-desktop): the mission clock reads the SOT's sim.time; WALL carries its reason`

### Task 7: crc-sync's session follows `sim.mission`

**Files:**
- Create: `crc-sync/src/sim/mission-follower.js`
- Rewrite: `crc-sync/src/mission-session.js`
- Modify:
  - `crc-sync/src/collab-wiring.js` and `crc-sync/src/collab-store.js` (the restore gate);
  - `crc-sync/src/efsp/metrics.js` (its default in-memory session);
  - `crc-sync/src/app.js`;
  - `crc-sync/tools/soak/host-core.js`.
- Test:
  - `crc-sync/tests/mission-session.test.mjs` (rewritten);
  - `crc-sync/tests/mission-reset.test.mjs`;
  - `crc-sync/tests/collab-persistence.test.mjs`;
  - `crc-sync/tests/efsp-metrics.test.mjs`.

**Interfaces:**
- Consumes: `createSot` (Task 6), the `SimMission` shape (Task 4).
- Produces:
  - `class MissionSession`, built with `{ path, env, wallNow }`:
    - `apply(known: Known<SimMission>): void`;
    - `current()`, with the same fields as today: `{ seq, fingerprint, theatre, reason, startedAt, startedWallAt }`;
    - `currentSeq()`;
    - `onNewSession(fn)`;
    - `onMissionReset(fn)`;
    - `onSettled(fn)`: called after every fresh `OK` apply, rolled or not.
  - The state file: `{ version: 2, seq, sotMissionId, resetApplied, reason, theatre, fingerprint, startedAt, startedWallAt }`.
  - `followMission({ sot, session }): { stop(): void }`. It subscribes to `['sim.mission']`. On every `onChange`,
    on `onResync`, and on `onState('live')` it calls `session.apply(await sot.get('sim', 'mission'))`, one at a time.
    With `sot === null` it does nothing.
- What `apply` does:
  - old or `NONE`: nothing;
  - `id === sotMissionId`: if `reset` is `YES` and `!resetApplied`, it fires `onMissionReset` and persists;
  - no `sotMissionId`, or `reason === 'FIRST'` with an equal fingerprint: adopt (store the id, `resetApplied` true,
    no roll);
  - any other new id: roll (`seq + 1`, `onNewSession`), then `onMissionReset` if `reset === 'YES'`.
  - The reason, theater, fingerprint and `startedAt` come from the value.
- The collab gate opens on the first `onSettled`. `noteMissionLoad`, `noteClockSample` and the grace timer go.
  `collab-wiring.js` keeps only the `unit` and `gone` listeners on the gRPC client; the overlay clears on
  `onNewSession`, not on DCS's `mission-start`.
- `feed-handlers.js` stops calling `noteMissionStart`, `noteMissionLoad` and `observeClock`.

- [ ] **Step 1: Rewrite `mission-session.test.mjs`.** Cases:
  - "a version-1 file keeps its seq and adopts the first answer" (Review Focus 1);
  - "a new id rolls and resets when YES";
  - "PENDING then YES on the same id resets once, also across a restart";
  - "old answers and NONE change nothing" (Review Focus 3: a sequence of old answers, then one OK with a new id gives
    exactly one roll);
  - "FIRST with the same fingerprint adopts, FIRST with another rolls without a reset" (Review Focus 5).
- [ ] **Step 2: Update `mission-reset.test.mjs` and `collab-persistence.test.mjs`.** Drive them through `apply`
  instead of fake gRPC `mission-start` and `game-time` events.
- [ ] **Step 3: Run them.** `cd crc-sync && nice -n 19 node --test tests/mission-session.test.mjs tests/mission-reset.test.mjs tests/collab-persistence.test.mjs tests/efsp-metrics.test.mjs`.
  Expected: FAIL.
- [ ] **Step 4: Implement.**
  - `app.js` builds `followMission` from `createSot` and stops it in `stop()`.
  - The soak host applies one fixed `OK` mission and never rolls (as today).
- [ ] **Step 5: Run them again, plus `app-boot.test.mjs`.** Expected: PASS.
- [ ] **Step 6: Commit.** `feat(crc-sync): the mission session follows the SOT's sim.mission (ADR 0086/0108 rules now in the SOT)`

### Task 8: crc-sync stops reading time, theater and `mission_start` from DCS

**Files:**
- Create:
  - `crc-sync/src/sim/mission-picture.js`;
  - `crc-sync/tests/no-own-sim-time.test.mjs`.
- Modify:
  - `crc-sync/src/grpc-client.js`: remove `_startGameTimePoll`, `_fetchGameTime`, `_gameTimeEpoch`,
    `_getTheatre`, the `game-time` and `mission-start` emits, and the ICAO fill; replace the `DCS_NAMES` WeakMap
    with an `airport.dcsNames` array. Keep the `mission_start` event as a trigger to refetch mission data.
  - `crc-sync/src/app/feed-handlers.js`;
  - `crc-sync/src/app.js` (runways on every roll);
  - `crc-sync/src/app/active-runway.js` (comment only).
- Test:
  - `crc-sync/tests/mission-picture.test.mjs` (new);
  - `grpc-client-game-time.test.mjs` (delete);
  - `grpc-client-stream.test.mjs`;
  - `app-boot.test.mjs`.

**Interfaces:**
- Consumes: `MissionClock#theater` (Task 6), `MissionSession` (Task 7), `airfields.icaoFor(theater, ...names)`.
- Produces: `createMissionPicture({ airfields, onReady })`, returning
  `{ noteLoad(missionData): void; noteTheater(theater: string | null): void; last(): object | null }`.
  - `onReady(picture)` gets `{ ...missionData, theatre, airports: [...with icao] }`.
  - It runs when both inputs are known, and again when the load changes or the theater changes value.
- Wiring:
  - The theater-dependent half of today's `mission-load` handler moves to `onReady`: `wsHub.setMissionData`,
    `theaterContext.setMission`, `broadcastTheater`, `reportUnresolvedSelectors`, `terrainStore.loadTheater`,
    `airportWeather`, `deriveActiveRunwaysFromWind`.
  - The data half (`trackStore.clear`, `surveillance.clear`, `coverageEngine.reset`, `resetPicture`) stays on the
    load.
  - The poll's `onApplied` calls `picture.noteTheater(clock.theater)` when the answer is `OK`.
  - `missionSession.onNewSession` calls `deriveActiveRunwaysFromWind(picture.last())` when there is a picture.

- [ ] **Step 1: Write `no-own-sim-time.test.mjs`.** It fails if any file under `crc-sync/src/` contains
  `GetScenarioCurrentTime`, `GetTheatre` or `'mission-start'`.
- [ ] **Step 2: Write `mission-picture.test.mjs`.** Cases:
  - "load then theater: one onReady with ICAO filled";
  - "theater then load: the same";
  - "a theater change re-runs, the same theater does not";
  - "no theater: no onReady".
- [ ] **Step 3: Run them.** `cd crc-sync && nice -n 19 node --test tests/no-own-sim-time.test.mjs tests/mission-picture.test.mjs`.
  Expected: FAIL.
- [ ] **Step 4: Implement, and delete `grpc-client-game-time.test.mjs`.**
- [ ] **Step 5: Run them again, plus `grpc-client-stream.test.mjs`, `grpc-client-connect.test.mjs`,
  `app-boot.test.mjs`, `theater-context.test.mjs` and every `airspace*` test that reads the current theater.**
  Expected: PASS.
- [ ] **Step 6: Commit.** `refactor(crc-sync): no time, theater or mission_start from its own DCS link; the mission picture joins load and SOT theater`

### Task 9: No transition-altitude fallback (D10)

**Files:**
- Modify:
  - `refdata/theaters.json`, `refdata/schema/theaters.schema.json`: `defaultTransitionAltFt` and its `_comment`
    sentence go;
  - `crc-sync/src/theaters.js`: `defaultTransitionAltFt` goes;
  - `crc-sync/src/theater-context.js`;
  - `crc-sync/src/altimetry.js`;
  - `crc-sync/src/efsp/altitude-band.js`;
  - `crc-sync/src/efsp/flight-data-store.js`;
  - `crc-desktop/app/public/js/settings.js`, `airspace-layer.js`, `track-label.js`, `panels/aprt-panel.js`.
- Test:
  - `crc-sync/tests/theater-context.test.mjs`;
  - `crc-sync/tests/altimetry*.test.mjs`;
  - the altitude-band tests;
  - `crc-desktop/tests/airspace-layer*.test.mjs`;
  - `refdata` `npm test`.

**Interfaces:**
- Produces:
  - `theaterContext.transitionAltFt(): number | null`;
  - `indicatedAltFt(trueAltM, weather, null) → null`;
  - `formatAltitudeEnd(ft, null) → String(ft)`;
  - client `settings.transitionAltFt` starts `null`; `limitsText(lo, hi, null)` writes plain feet; the APRT TA
    field shows `—`.

- [ ] **Step 1: Write the failing tests.**
  - "no theater: transitionAltFt is null";
  - "indicatedAltFt with a null TA is null";
  - "formatAltitudeBlock FL220-FL240 band with a null TA is 22000-24000";
  - client "limitsText(22000, 24000, null) is 22000-24000".
  - Delete the refdata check's `defaultTransitionAltFt` expectations.
- [ ] **Step 2: Run them.** `nice -n 19` in each package, on the files named. Expected: FAIL.
- [ ] **Step 3: Implement.** Every caller that does arithmetic on an indicated altitude treats `null` as no
  altitude: conformance and the radar picture already handle a track with no Mode C. Check
  `grep -rn "indicatedAltFt\|transitionAltFt" crc-sync/src crc-desktop/app/public/js`.
- [ ] **Step 4: Run them again, plus `conformance*.test.mjs` and the `track-label` tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `fix(refdata, crc-sync, crc-desktop): no transition-altitude fallback; unknown is null (D10)`

### Task 10: Compose, env and the Playwright harness

**Files:**
- Modify:
  - `infra/docker-compose.yml`:
    - crc-sync gets `CRCSYNC_SOT_URL=http://sot:3100`, `SOT_KEY_CRC_SYNC=${SOT_KEY_CRC_SYNC:-}` and a plain
      `depends_on: [sot]`, on a network it shares with `sot`;
    - sot gets `SOT_DCS_GRPC_HOST=${CRCSYNC_DCS_GRPC_HOST:-server.sourcedcs.page:50051}`.
  - `.env.example`: `CRCSYNC_SOT_URL` documented.
  - `infra/tests/` compose test.
  - `crc-desktop/e2e/helpers/harness-env.js`, `sync-supervisor.js`, `fake-dcs.js`.
- Create: `sot/tools/harness-server.ts`. It runs the SOT on PGlite with migrations applied, for the harness only.
- Test: `infra` `npm test`; one Playwright spec, `airspace-server.spec.js`.

**Interfaces:**
- Produces:
  - The harness starts the SOT on `syncPort + 300`, with `SOT_DCS_GRPC_HOST` set to the fake DCS port and the same
    `SOT_KEY_CRC_SYNC` it gives crc-sync.
  - `fake-dcs.js` also serves `MissionService.GetScenarioCurrentTime`, `StreamEvents` (silent) and
    `CustomService.Eval` (the fingerprint fields).

- [ ] **Step 1: Write the infra compose test.** It asserts:
  - crc-sync's environment holds `CRCSYNC_SOT_URL` and `SOT_KEY_CRC_SYNC`;
  - crc-sync and sot share a network;
  - no service has `depends_on.sot.condition: service_healthy`.
- [ ] **Step 2: Run `cd infra && nice -n 19 npm test`.** Expected: FAIL, then implement the compose change, then
  PASS.
- [ ] **Step 3: Implement the harness change.** Run
  `cd crc-desktop && nice -n 19 npx playwright test e2e/airspace-server.spec.js`. Expected: PASS. It needs the theater
  from the SOT now.
- [ ] **Step 4: Commit.** `feat(infra, e2e): crc-sync talks to the SOT; the harness runs a PGlite SOT next to the fake DCS`

### Task 11: ADR 0168, docs, full runs and the prod rehearsal

**Files:**
- Create: `docs/adr/0168-sim-time-and-mission-identity-come-from-the-sot.md`. It covers:
  - the decision table above;
  - the two answers;
  - the crc-sync fallback;
  - the ordering rule;
  - which parts of ADRs 0079, 0086, 0108 and 0129 it amends.
- Modify:
  - `docs/wip/DES-SSOT.md`: the §8 status line, and §9's ordering item struck through;
  - `docs/wip/SSOT-HANDOFF.md`;
  - the headers of `docs/adr/0079`, `0086`, `0108` and `0129` ("Amended by 0168");
  - `CLAUDE.md`:
    - the sot and crc-sync bullets;
    - the env table: `SOT_DCS_GRPC_HOST`, `CRCSYNC_SOT_URL`, `DCS_GRPC_PROTO_PATH`;
    - the `refdata` bullet;
    - the image build contexts;
  - `infra/RUNBOOK.md`: the release order for this wire change.

- [ ] **Step 1: Write the docs.**
- [ ] **Step 2: Run the full suites, `nice -n 19`.** Run sot (`test`, `typecheck`, `lint`, `format:check`),
  sot-client, crc-sync `npm test`, crc-desktop `npm test`, refdata, infra and `soak:selfcheck`. Expected: all PASS.
  Report the counts against the handoff's baseline.
- [ ] **Step 3: Run the full Playwright suite** (sharded, at most 2 lanes). Expected: PASS.
- [ ] **Step 4: Rehearse against a copy of prod's state.** Copy `state/mission-session.json` from `sdcs-prod`
  (read-only, `/opt/sourcedcs`). Boot the new crc-sync on that copy next to a harness SOT and the fake DCS. Expected:
  the `seq` is unchanged, the log has no mission reset, and the file is rewritten as version 2.
- [ ] **Step 5: Commit.** `docs(ssot): ADR 0168 sim time and mission identity; phase 3 status`
- [ ] **Step 6: Hand off to the human.** Merge locally only. Pushing follows the handoff's push order (phases 0+1,
  then 2, then this). Then a `crc-desktop-v*` release: the deploy gate holds crc-sync until it is out.
