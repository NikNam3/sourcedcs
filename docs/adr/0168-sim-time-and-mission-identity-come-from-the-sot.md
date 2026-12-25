# 0168: Sim time and mission identity come from the SOT

**Status.** Accepted (2026-11-29). [SOURCE-DEFINED]: `docs/wip/DES-SSOT.md` §6 (sim time, the human's calls), approved
on 2026-11-28; the builder's calls are in `docs/wip/SSOT-PLAN-P03.md`, "Decisions this plan takes", approved by the
human on 2026-11-29 with its two ★ rows, and were refined during the build (branch `ssot-p03`). Amends
[0079](0079-in-game-zulu-is-the-efsp-clock.md), [0086](0086-mission-session.md),
[0108](0108-a-new-mission-clears-the-board.md), [0129](0129-the-mission-clock-holds-while-dcs-is-paused-and-forgets-the-old-mission-on-a-restart.md),
[0085](0085-magnetic-means-the-world-magnetic-model-at-the-mission-date.md) and
[0167](0167-the-source-of-truth-service.md) §3 (section 8 below).

## Context

crc-sync read the DCS scenario time, the theater and `mission_start` from its own DCS-gRPC link and decided from them
what time it was (ADR 0079, 0129) and which mission was running (ADR 0086, 0108). It also guessed where it had no
answer: a theater missing from the table was read as Zulu with offset 0 (`MISSION_NO_OFFSET`), and an unknown theater
got an 18,000 ft transition altitude (`defaultTransitionAltFt`).

DES-SSOT §6 moves both to the SOT (ADR 0167). Phase 3 is the SOT's first domain, `sim`.

## Decision

### 1. The two answers

The SOT reads DCS itself (`sot/src/sim/`) and answers two items. No app sends either: a POST is 403.

- **`sim.time`**: `OK { zuluMs, localMs, theater, state: 'RUNNING' | 'PAUSED' }`, or `NONE` with reason `NO_DCS`,
  `NO_SAMPLE` or `UNKNOWN_THEATER`.
  - local = Z + `utcOffsetHours` from `refdata/theaters.json`. The difference between in-game and real time is never
    stored or served.
  - Computed on each `GET /v1/sim/time` from the last DCS sample. Never written to Postgres or the stream.
  - The clock rules of ADR 0129 are ported unchanged: hold after 12 s with the link up (`PAUSED`), stale after 30 s
    with the link down (`NO_DCS`), and a mission start or a reconnect forgets the sample.
  - A theater missing from refdata is `NONE UNKNOWN_THEATER`, never Zulu with offset 0.
- **`sim.mission`**: `OK { id, seq, reason, theater, fingerprint, startedZuluMs, reset }`, or `NONE NO_MISSION`.
  - `id` is a random UUID per roll. `reason` is `FIRST`, `MISSION_START`, `MISSION_CHANGED` or `CLOCK_STEP_BACK`.
  - `reset` is `YES`, `NO` or `PENDING`. `FIRST` is `NO`. A same-fingerprint `MISSION_START` is `PENDING` and becomes
    `YES` when the clock confirms (more than 60 s behind the old high-water mark) or `NO` after 10 min (ADR 0108).
  - The ADR 0086 constants are ported unchanged: clock step back 5 min, roll adopt window 2 min.
  - The answer's `asOf` is when the mission started (wall time).

### 2. How they are stored and delivered

| Question | Decision |
|---|---|
| **`sim.mission` storage** | One row in `sot_sim.mission`, replaced on every change. A change goes through `recordChange` with app id `sot`, so it is a numbered, catch-up-able event on topic `sim.mission`. Only rolls and reset changes are events. |
| **The high-water mark** | `last_at_zulu_ms`, a plain `UPDATE` at most once a sim minute, with no event. |
| **The mission fingerprint** | FNV-1a over the theater plus `env.mission.sortie`, `date` and `start_time`, read by one `Eval`. A failed `Eval` gives `null`. |
| **The tracker before `init()`** | It does nothing until `init()` (loading the stored row) succeeds. The DCS link starts only after `init`, and a failed `init` is a start-up error. |
| **An SOT restart** | Same mission, same row, same `id`, no event. A `PENDING` reset no longer knows the old high-water mark, so it can only become `NO`. |
| **The DCS host** | `SOT_DCS_GRPC_HOST`, required. Compose fills it from the root `CRCSYNC_DCS_GRPC_HOST`, so both services read one DCS server. |
| **The DCS protos** | Moved from `crc-sync/protos/` to the top-level `dcs-grpc-protos/`. Both services read `<service root>/../dcs-grpc-protos`, or `DCS_GRPC_PROTO_PATH`. Images get it through a named build context `dcsprotos`. |
| **The time poll** | Every 5 s, but never while an ask from the same epoch is still pending. DCS holds time asks through a pause, and an idle server can sit paused for hours, so a poll per tick would pile up thousands of held calls. A connect or a `mission_start` bumps the epoch, so its ask goes out at once. The hold is judged on the sample's age, so the guard does not change it. |
| **The DCS link's backoff** | 1 s doubling to a cap, jittered. The optional `backoffCapMs` is 30 s in production and 2 s in the Playwright harness. |
| **The sot container's memory** | `mem_limit: 160m` (it was 128m, ADR 0167 §8), `NODE_OPTIONS=--max-old-space-size=64` kept. The DCS link brings grpc-js and protobufjs (about 45 MB), and idle RSS with Postgres and the link was measured at 98 MB. |
| **One start-up** | `sot/src/start.ts` `startSot` is shared by `server.ts` (Postgres) and `tools/harness-server.ts` (PGlite, for the Playwright harness only). |

### 3. crc-sync follows the SOT

crc-sync never reads the scenario time, the theater or the mission identity from its own DCS link, even while that
link is up. `grpc-client.js` no longer polls `GetScenarioCurrentTime` or calls `GetTheatre`, and a guard test
(`tests/no-own-sim-time.test.mjs`) pins it. crc-sync keeps its link for what only it uses: units, weather, `Eval`
and SRS.

- **The clock** (`mission-clock.js`, fed by `sim/sim-time-poll.js` every 5 s) is a reader of `sim.time`.
  - `MISSION` for a fresh `OK RUNNING`, advancing on the monotonic clock; `MISSION_HELD` for `OK PAUSED`.
  - An `old` answer (sot-client's last `OK`) keeps the clock running for up to 30 s after the last fresh one.
- **The session** (`mission-session.js`, fed by `sim/mission-follower.js` on every `sim.mission` change, resync and
  reconnect) follows `sim.mission`.
  - It keeps its own `seq`, which metrics, the collab overlay and the archiver key on.
  - It persists `sotMissionId` and `resetApplied` in `state/mission-session.json` version 2.
  - A version-1 file keeps its `seq`, and its first SOT answer is adopted without a roll.
  - An old or `NONE` answer changes nothing: the SOT being away is no mission change.
  - The Board reset, the archive and the collab clear follow `sim.mission` only.
- **A `FIRST` answer with a new id** (the SOT lost its database): adopted with no roll when the fingerprint matches
  the session's, or when the session has no `sotMissionId` yet. Otherwise a roll with no Board reset.

### 4. The crc-sync fallback

The fallback is crc-sync's own: the server's real time, labelled `WALL` with a reason. It never asks DCS.

- `CRCSYNC_SOT_URL` or `SOT_KEY_CRC_SYNC` unset: crc-sync starts, logs one warning, and the clock is `WALL` with
  reason `NOT_CONFIGURED`. The session never rolls. Unit tests and the soak run this way.
- The SOT answers `NONE`: `WALL` with the SOT's reason (`NO_DCS`, `NO_SAMPLE`, `UNKNOWN_THEATER`).
- The SOT unreachable for more than 30 s: `WALL`, reason `UNREACHABLE`.
- A mission change is noticed only once the SOT is back. Then exactly one roll, with a reset only if the value says
  `YES`.

### 5. The ordering rule (DES-SSOT §9)

The SOT's mission roll and crc-sync's own mission load are independent. Either order gives the same end state, and
nothing waits on a timer.

- **The mission picture** (`crc-sync/src/sim/mission-picture.js`) joins crc-sync's last own mission load with the
  theater of the SOT's `sim.time`. It runs when both exist, and again whenever either changes.
- **Mission data before the theater** (DES-SSOT rule 3: work on without the datum). crc-sync's own mission data
  (airports, navpoints, drawings, bullseye) goes to the clients on every own load, with `theatre` and every `icao`
  `null` while the SOT has named no theater.
- **What waits for the picture**: the ICAO fill, `TheaterContext` and the `theater` message, the terrain cache, the
  coverage selector report, airport weather and the wind-derived runways. When the picture is ready, the mission
  data is sent again with the ICAO filled in.
- **Runways** are derived from the wind on every picture, on every session roll and on every mission reset. The store's
  once-per-session skip makes a repeat harmless. The reset forgets that the session's wind was applied: a `PENDING`
  reset that becomes `YES` comes in a session whose wind was already read.
- **A wind answer for a session that has since rolled is dropped.** Recording it would mark the old session as
  derived, and the new session's next picture would then overwrite the end LC chose.
- **A theater switch** can run the picture once with the old theater, for up to 5 s (one `sim.time` poll), before
  the SOT's new theater arrives. This is accepted: the next poll runs it again with the new one.

### 6. The theater and the transition altitude

- **The theater comes only from the SOT.** The ICAO fill, `TheaterContext`, terrain loading and the airspace
  registry's theater all use it. With the SOT down at crc-sync start-up there is no ICAO, no terrain masking and no
  theater-scoped airspace until it answers.
- **`defaultTransitionAltFt` is deleted** from refdata and crc-sync, and the client's 18000 literals go (D10). An
  unknown transition altitude is `null`:
  - `indicatedAltFt` returns `null`, an unknown altitude like no Mode C;
  - altitude text is plain feet with no `FL`;
  - the APRT panel's TA field shows `—`.
- **The APRT panel keys its saved fields on the ICAO only.** While the ICAO is `null` the airport is read-only and
  nothing is saved; the next mission data finds it again by name with its ICAO. An airfield with no ICAO in refdata
  is therefore always read-only in APRT. Prod's `state/apt-config.json` holds only LTAG, so nothing was orphaned.

### 7. The wire

- `game-time` gains `reason` (UPPER_SNAKE, or `null` unless `source` is `WALL`). `source` loses `MISSION_NO_OFFSET`.
- `theater.transitionAltFt` may be `null`.
- `WIRE_PROTOCOL` went from 8 to 9. Release in the ADR 0103 order (`infra/RUNBOOK.md`).

### 8. What it amends

| ADR | What changes |
|---|---|
| **0079** | The clock is no longer fed by crc-sync's own `game-time` poll or `GetTheatre`: it reads `sim.time`. `MISSION_NO_OFFSET` is gone (`NONE UNKNOWN_THEATER`, so `WALL`). `WALL` carries a reason. The offsets are read by the SOT from `refdata/theaters.json`. |
| **0086** | The session rules (`MISSION_START`, `MISSION_CHANGED`, `CLOCK_STEP_BACK`, the 2 min adopt window, the high-water mark) run in the SOT (`sot/src/sim/mission.ts`). crc-sync's `MissionSession` follows `sim.mission` and keeps its own `seq`. The mission fingerprint is now the SOT's (theater plus three `env.mission` fields); crc-sync's own `missionFingerprint` no longer decides a roll; it stays as the source of crc-desktop's parity copy, which the airspace editor's drawing references carry. The clock-step wind case is replaced by "runways on every roll". |
| **0108** | The guard (when a roll clears the Board) is decided in the SOT as `reset`. crc-sync clears the Board once, when the value it follows says `YES`. A `PENDING` reset survives a crc-sync restart (`resetApplied`), but an SOT restart can only turn it `NO`. |
| **0129** | The hold, the stale rule and "forget on a restart or a reconnect" run in the SOT's clock. crc-sync's `MISSION_HELD` now means "the SOT said `PAUSED`". The game-time epoch rule is the SOT DCS link's (`sot/src/sim/dcs-link.ts`). |
| **0085** | An unknown theater no longer gets 18,000 ft: its transition altitude is `null`. |
| **0167 §8** | `sot`'s `mem_limit` is 160m, not 128m (section 2, "The sot container's memory"). |
| **0167 §3** | Steps 3-4 of the pipeline are `recordChange`, which `submitChange` calls after its sender check and validation. The SOT's own changes call it directly, with app id `sot`. App id `sot` is reserved: `SOT_KEY_SOT` is a start-up error. |

### 9. Module layout

| File | Job |
|---|---|
| `sot/src/start.ts` | `startSot`: the one start-up for `server.ts` and `tools/harness-server.ts` |
| `sot/src/sim/dcs-link.ts` | the SOT's DCS-gRPC link: time poll, `mission_start` stream, load (`GetTheatre` plus the fingerprint `Eval`), the epoch rule |
| `sot/src/sim/dcs-protos.ts` | its pure helpers: the proto root, loading a service client, the backoff, parsing the `Eval` answer |
| `sot/src/sim/clock.ts`, `scenario-time.ts` | the sim clock (`sim.time`), the mission's start plus the time it has run |
| `sot/src/sim/mission.ts`, `mission-store.ts`, `fingerprint.ts` | the mission tracker, its row in `sot_sim.mission`, the fingerprint |
| `sot/src/sim/sim-domain.ts`, `wire-sim.ts` | the `sim` domain's two items; building the sim and feeding it from the link |
| `sot/src/refdata/theaters.ts` | the UTC offsets from refdata |
| `sot/migrations/sim/0001_sim.sql` | `sot_sim.mission` |
| `crc-sync/src/sot.js` | crc-sync's sot-client, or `null` without URL or key |
| `crc-sync/src/sim/sim-time-poll.js`, `mission-follower.js`, `mission-picture.js` | the `sim.time` poll, the `sim.mission` follower, the mission picture |
| `crc-sync/src/app/sim-wiring.js` | ties them to the clock, the session, the hub and the picture's consumers |
| `crc-sync/src/mission-clock.js`, `mission-session.js` | readers of the two answers |

## Consequences

- **The SOT is now in the time path.** With it down, crc-sync's clock is `WALL` after 30 s and mission changes wait
  for it. crc-sync still starts and keeps working.
- **crc-sync started while the SOT is down, or before its first `OK`, has no theater.** There is no fallback (DES-SSOT
  rule 4), so until the SOT answers:
  - the transition altitude is `null`, so no contact has an indicated altitude (`presentTrack` sends none) and
    altitude text is plain feet;
  - `locateTrack` and the airspace entry monitor's `locate` find no contact, so airspace entry alerts stay quiet and
    the EFSP's TOFI regime (ADR 0102) sees every flight unlocated;
  - every `icao` is `null`, so a coverage selector that names its airfield by ICAO (the LTAG field and approach radars)
    matches no radar, and those Positions have no field-radar coverage;
  - no terrain cache is loaded (no masking), there is no theater-scoped airspace and no wind-derived runway, and the
    APRT panel is read-only.

  Once a theater is known, an SOT outage keeps it, in memory only. The mission picture keeps its theater and its last
  picture (`noteTheater` ignores no theater), `TheaterContext` keeps that picture (ICAO, transition altitude, the
  loaded terrain), and the clock keeps the last `OK` answer's theater. The clock itself turns `WALL` after 30 s, so the
  magnetic variation is then read at the server's date, not the mission's. A crc-sync mission load during the outage
  is joined with the kept theater. A crc-sync restart during the outage loses all of it and starts with no theater.
- **The deploy needs a client release.** Protocol 9 holds crc-sync at the deploy gate until a `crc-desktop-v*`
  release ships it.
- **Prod's metrics and archive keep their numbering**: the version-1 session file keeps its `seq`.
- **Backup** is still owed before phase 4. `sot_sim.mission` can be rebuilt: losing it costs one `FIRST`, which
  crc-sync adopts.
- The next ADR in the SSOT series (phase 4) is 0169.

## Amendment, 2026-12-25: the time goes on over midnight

DCS's time of day (`timer.getAbsTime`, and with it `GetScenarioCurrentTime`) starts again at local midnight while the
mission's date stays its first one. The sim clock fell back a day there, and the mission tracker took that for a reload
(`CLOCK_STEP_BACK`, reset `YES`). The link now asks the TimerService for when the mission started (`GetTimeZero`) and how
long it has run (`GetTime`), and adds them; that holds over any number of midnights and over a restart of the SOT.
