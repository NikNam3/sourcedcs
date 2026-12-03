# Roles redo, slice 7: proof, then the full gates and the single push

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking. The release section is the supervisor's, not a lane's.

**Goal:** every §7 proof bullet of `docs/wip/DES-ROLES.md` has a test that fails when its rule breaks, at the scale
H156 asks for (50 facility files, any holding), and the redo ships in one push after the full gates.

**Architecture:** one lane `roles-s7-proof` (worktree `../sourcedcs-roles-s7-proof`), tests only, plus a small e2e
harness change. P1-P3 are crc-sync tests; the lane branches from `roles-s6-server` once S6's S1a/S1b commit is on it
and writes every airspace list through that commit's `helpers/airspace-file.mjs` (`airspaceFile({ fallbackFacility,
theaters })`), then runs beside the rest of slice 6. P4 (the scan
widened) and P5 (the two-tower spec) start after slice 6 is merged into this branch. A defect a proof test finds is not
fixed here: the test goes in with `{ todo: '<defect>, seed <n>' }` and the supervisor fixes it; **a `todo` left in a
proof file blocks the push** (R1).

**Spec:** `docs/wip/DES-ROLES.md` §7, §8; ADR 0132 "The holding walk"; H156 (`docs/parallel/decisions.md:483`, RP-Q1:
properties over generated holdings, 50+ files), H158 (what was cut, now restored); ADR 0172. Previous:
`docs/wip/ROLES-PLAN-S6.md`. Open questions: `docs/wip/ROLES-S6-S7-QUESTIONS.md`.

## The §7 bullets: what covers them today

| §7 bullet | covered by | missing |
|---|---|---|
| TESTFIELD by a file only, OPS → CD → GC → LC → CTR | `efsp-departure-handoff.test.mjs` ("TESTFIELD → CENTER …"), `efsp-nla-receivers.test.mjs` | nothing |
| two Positions of one role, `receivers`, the picker | `efsp-receivers.test.mjs`, `efsp-nla-receivers.test.mjs:130` (TWOGC: choices are the staffed receivers); client `efsp-transfer-choices.test.mjs`, `target-picker.test.mjs` | the picker in the running UI: P5 |
| N ≥ 10 generated files | `efsp-topology.test.mjs:153-162` (12, ordered by `displayOrder` against names), `efsp-departure-handoff.test.mjs:181` (walk on 10), `:138` (two Centers) | 50 files through `createEfsp`, seeded order: P1 |
| properties over generated holdings | none | P2 |
| two carrier and two tactical Facilities | `efsp-two-carriers.test.mjs` (ops, `:77-100`), client `carrier-per-facility-client.test.mjs` | delivery scope through the hub: P3b |
| HANDOFF outside the topology refused; the picker | `efsp-handoff-topology.test.mjs`; client `efsp-coordination-targets.test.mjs` ("Review Focus 2") | nothing |
| the ADR 0132 holding walk, a server test per row | parts: `efsp-handoff-topology.test.mjs`, `efsp-consol-cross-facility.test.mjs`, `efsp-permission.test.mjs` | one file, one test per row: P3 |
| the two-tower rows as a Playwright spec | none | P5 |
| the scans | `no-position-ids.test.mjs` (slice 6 C9: pending empty, Bay ids), `no-default-facility.test.mjs`; no singular lookup: `efsp-receivers.test.mjs:193`, `efsp-facility-directory.test.mjs` | the scan's roots are only `src/efsp` and `panels/efsp`: P4 |
| walk at depth 4 | `npm run walk` | R1 |

## Global Constraints

- **Branch** `roles-s7-proof` from local `main`. P1-P3 edit only new `crc-sync/tests/*` files, the helpers
  `crc-sync/tests/helpers/{fixture-facilities,holdings}.mjs`, and `crc-sync/package.json` + lock
  (fast-check). P4 edits `crc-sync/tests/no-position-ids.test.mjs` (after S6 merged in). P5 edits `crc-desktop/e2e/**`,
  `crc-desktop/tests/e2e-boot.test.mjs` and one new crc-sync test. Not pushed; merged by the supervisor.
- **One commit per task**, attribution line at the end. `nice -n 19` on every run.
- **No silent pick in a test:** a test asserts the refusal or the picker, never "the first".
- **Airspace lists** come from S6's `airspaceFile` with `fallbackFacility` named explicitly; no world writes `'{}'`.

## Review Focus

1. **A property that passes because the generator never makes the hard case.** Every case below is counted and the
   test asserts each count > 0. (P2)
2. **"KONYA_LC + LC": a KONYA Strip acted on as LC.** Each form is pinned to one code, and both Boards' seqs are
   asserted unchanged: `facilityId: 'KONYA'` with acting LC is `FACILITY_MISMATCH`; acting LC with no `facilityId` goes to
   INCIRLIK's Board, where the Strip is not (`NOT_FOUND`, verify and pin); acting KONYA_LC, not held, is
   `NOT_HOLDING_POSITION`. (P3)
3. **The e2e harness reading the developer's `crc-sync/state/`** (facility copies, `efsp-carriers.json`,
   `apt-config.json`, the collab overlay, tuning layers). It never does after P5. (P5)

---

### Task P1: fifty facility files, ordered by `displayOrder` only

**Files:** modify `helpers/fixture-facilities.mjs` (`generatedFacilities(n, { orders })`); move `walkToDeparted` and
`handOffAndDrop` out of `efsp-departure-handoff.test.mjs` into it (that file imports them); test
`crc-sync/tests/efsp-fifty-facilities.test.mjs`.

- [ ] Fifty files, `displayOrder` a seeded permutation of 10..59 (clear of shipped 1-4 and TESTFIELD 5), file names
  random hex, written in another seeded order: `createEfsp` starts; `facilityTopology` follows `displayOrder`, RANGES
  last; every Facility has its Board and Position store; departures on the first, middle and last walk to CTR.
- [ ] Commit `test(efsp): fifty facility files start up in displayOrder, whatever the names (DES-ROLES §7, H156)`

### Task P2: properties over generated holdings (H156), with fast-check

**Files:** `crc-sync/package.json` (`fast-check` devDependency); create `helpers/holdings.mjs` (arbitraries) and
`crc-sync/tests/efsp-holdings-property.test.mjs`.

**The world** (an arbitrary): the shipped files plus up to 50 fields, each with or without AP, one or two GC with
`receivers`, `departureHandoff` to CTR or its own AP, `consolidation` naming CTR or not; plus 1-3 extra carriers (hull
and `alternate` lanes) and 1-2 extra tactical Facilities. Strips are seeded per field by the `departureBays` walk at
CLEARED, DEPARTED, LANDED and INBOUND. **The holding:** 1-4 controllers, each Primary at 1-4 Positions of any
Facilities, some Observers (a second sign-on at a held Position, `efsp-ws.js:77`). **The ops**, each counted:
InvokeNla with and without `toPositionId`; Coordinate HANDOFF PROPOSE and ACCEPT; TransferStrip/Move; an op naming
another `facilityId`; a hat accept (sign-on at an offered Position); `efsp-set-positions`; a carrier op (Case, check-in);
a runway-status op.

**Properties** (over `handleMessage`, one `createEfsp` per world):
- [ ] **Board scope:** an op moves only the acting Position's Facility's Board, plus, for an accepted HANDOFF or a
  cross-Facility NLA handoff, the one target Facility, which is in `handoffTargetsFor(acting, direction)`. An op naming
  another Facility is `FACILITY_MISMATCH` and moves no Board.
- [ ] **NLA status without `handoffTo`:** `transferTo` has the role in the Strip's Facility; `transferChoices` equals that
  file's `receivers` list ∩ the present Positions; an op naming one outside it is refused.
- [ ] **NLA status with `handoffTo`** (a field with no receiver of the role, `nla-common.js` `_handOnward`): `handoffTo`
  ⊆ `handoffTargetsFor(owner, direction)`, the present ones; `transferChoices` their ids when more than one.
- [ ] **Topology only:** a HANDOFF to a target outside `handoffTargetsFor` is `NOT_IN_TOPOLOGY`, also when the same
  controller holds the target.
- [ ] **Holding:** an op from a Position the session is not Primary at (unheld or Observer) is `NOT_HOLDING_POSITION`.
- [ ] **Exhaustive pass** (H156 "any pair"): every role pair × {same Facility, other Facility} the world can hold, once.
- [ ] **Case counts > 0:** NLA with `transferChoices`; accepted in-topology HANDOFF; HANDOFF to a target the same
  controller holds; one role held at two Facilities; an Observer; two carriers held; two TAC_C2 held; a no-AP departure.
- [ ] **Failure and replay:** the message prints seed, path, world index, holding and the op JSON;
  `CRCSYNC_PROPERTY_SEED` / `CRCSYNC_PROPERTY_PATH` replay one case, `CRCSYNC_PROPERTY_RUNS` sets the runs (default
  kept under 60 s on one core, measured in CI's run time; 200 at release, R1).
- [ ] **Mutation check** before the commit: make `receiverFor` search every Facility, then drop the topology check in
  the HANDOFF path, run, and see each property fail; revert. The commit message says it was done.
- [ ] Commit `test(efsp): role rules as properties over generated holdings and fifty fields (DES-ROLES §7, H156)`

### Task P3: the ADR 0132 holding walk, one test per row; P3b: carrier delivery

**Files:** `helpers/fixture-facilities.mjs` (`airfieldFacility(prefix, facilityId, order, icao)`: `_copyOf` of Incirlik,
which renames only Position and Bay ids, so it also sets its own `frequencyOwners`/`positionServices` owner and its
ICAO in the airport keys; KONYA is `LTAN`, `departureHandoff: { KONYA_AP: 'CTR' }`, `consolidation` for KONYA_AP naming
CTR); test `crc-sync/tests/efsp-holding-walk.test.mjs`, `crc-sync/tests/efsp-two-carriers-delivery.test.mjs`.

- [ ] `LC + CTR`, TESTFIELD: TF_LC hands a departure to CTR in two presses (PROPOSE, ACCEPT) although one controller
  holds both; the MRU/non-ATC refusal (ADR 0025) is judged for the acting Position.
- [ ] `LC + CTR`, Incirlik, AP unstaffed: today's answer pinned (shipped AP has no `consolidation`, so LC's DEPARTED is
  inhibited; no hat goes to CTR).
- [ ] `LC + AP`: the hat inside Incirlik (one assertion; `efsp-consol-hat.test.mjs` holds the rest).
- [ ] `KONYA_LC + LC`: Review Focus 2; each Facility's runway-status record and PAR sample carry their own `facilityId`.
- [ ] `KONYA_LC + CTR`: a Konya departure goes to `departureHandoff`; KONYA_AP unstaffed, its hat is offered to CTR with
  `facilityId: 'KONYA'`; the Strips stay on KONYA's Board.
- [ ] `KONYA_LC + AP`: no Konya departure is offered to Incirlik's AP; a HANDOFF there is `NOT_IN_TOPOLOGY`.
- [ ] `TAC_C2 + LC`: the coordination refusal for TAC_C2 acting, none for LC acting.
- [ ] `CV_APP1 + CV_APP2`: an op on CV_APP1's Strip acting as CV_APP1 is acked ok; acting as CV_APP2 it gets the code
  the server gives for a non-owner (pin it): "the Strip's owner decides".
- [ ] P3b: through `WsHub#deliverEfsp`, CARRIER2's board deltas and directed frames reach no session holding only
  CARRIER Positions and the reverse; hull views go where `read-scope.js` says (pin it).
- [ ] Commit `test(efsp): the ADR 0132 holding walk, each row a server test; carrier delivery scope (DES-ROLES §7)`

### Task P4: the scan covers all of `src/` and `public/js/` (after slice 6 merged in)

- [ ] `no-position-ids.test.mjs`: roots `crc-sync/src` and `crc-desktop/app/public/js`; an allow-list of scheme words
  that collide with ids (`'TACTICAL'`/`'ATC'` in `radars.js`, `surveillance/presentation.js`, `atc-scope.js`,
  `geojson.js`; `'CARRIER'` in `dock-handle.js`, `radar-panel.js`; `'PAR'` in `dock-handle.js`), each with its reason.
  Commit `test(efsp): the id scan covers all of crc-sync/src and the client's js (DES-ROLES §7)`

### Task P5: the two-tower rows as a Playwright spec (after slice 6 merged in)

**Files:**
- `crc-desktop/e2e/helpers/harness-env.js`: `syncEnv` sets `CRCSYNC_STATE_DIR: stateDir` and
  `CRCSYNC_EFSP_FACILITY_DIR: stateFile('facilities')`; `seedState` and `wipeState` (which deletes `facilities/`) copy
  `E2E_FACILITY_FIXTURES`'s files into it each time.
- `crc-desktop/e2e/fixtures/facilities/efsp-facility-konya.json`: P3's KONYA written out (LTAN, own frequency owner,
  two GC `KONYA_GC1`/`KONYA_GC2` with `receivers`, `displayOrder` 100). The harness SOT imports Incirlik's frequencies
  only (`sync-supervisor.js:80-81`): the spec asserts KONYA's section has no rows and offers its add line.
- `crc-sync/tests/e2e-facility-fixtures.test.mjs`: loads that directory beside the shipped files (fast check).
- `crc-desktop/e2e/two-towers.spec.js`: **skips only when `E2E_FACILITY_FIXTURES` is unset; with it set and no KONYA in
  the snapshot it fails.** Rows `KONYA_LC + LC`, `+ CTR`, `+ AP`: two tower tabs; a Konya NLA acts as KONYA_LC; RUNWAY
  STATUS has both fields; KONYA_LC's DEPARTED reads "Hand Off to KONYA_AP"; KONYA_CD's CLEARED asks which GC, nothing
  preselected; CTR is offered KONYA_AP's hat.

- [ ] Run `nice -n 19 node --test tests/e2e-boot.test.mjs`; then `E2E_LANE=7 E2E_FACILITY_FIXTURES=e2e/fixtures/facilities
  nice -n 19 npx playwright test two-towers.spec.js` (passed, not skipped), and `l4-chain`, `smoke` without it. Commit
  `test(crc-desktop): the two-tower holding walk as a Playwright spec; the harness owns its whole state dir (DES-ROLES §7)`

### Task P6: docs

- `docs/wip/DES-ROLES.md` "Slice 7 proof is done" (this table, filled in); the e2e header: `E2E_FACILITY_FIXTURES`,
  `CRCSYNC_PROPERTY_*`; `CLAUDE.md` if it lists harness variables.

---

## Release (the supervisor's checklist; "local" = this machine, "server" = `ssh sdcs-prod`, `/opt/sourcedcs/infra`)

**R1. Gates, local, on `main`** (`nice -n 19`, Playwright at most 2 lanes):
- [ ] `grep -rn "todo:" crc-sync/tests/efsp-{fifty-facilities,holdings-property,holding-walk,two-carriers-delivery}.test.mjs
  crc-desktop/e2e/two-towers.spec.js` finds nothing (`node --test` counts a todo as a pass); a leftover goes to the human.
- [ ] `cd crc-sync && nice -n 19 npm test`; `cd crc-desktop && nice -n 19 npm test`
- [ ] `cd crc-sync && nice -n 19 npm run freeze`, `nice -n 19 npm run walk` (depth 4), `nice -n 19 npm run soak:selfcheck`
- [ ] `cd crc-sync && CRCSYNC_PROPERTY_RUNS=200 nice -n 19 node --test tests/efsp-holdings-property.test.mjs`
- [ ] `cd crc-sync && npm run wire:record` changes nothing; `WIRE_PROTOCOL` is 10 in both copies (v2.4.0 shipped 9)
- [ ] `cd crc-desktop && nice -n 19 npm run e2e:sharded -- --shards 2 --lanes 7,8 --rerun-failed` (its report lists
  `two-towers` as skipped: expected), then the P5 command, whose report must say passed.

**R2. Prod's `state/`, read only, server** (never print or edit `.env`):
- [ ] `docker compose exec -T crc-sync ls -la /app/state`
- [ ] Each `efsp-facility-*.json` copy: `positionRoles`, `displayOrder`; the topology keys (else the shipped topology is
  lost) whose names exist in a loaded file (`tofiPartners`, `arrivalFrom`, `departureHandoff`); `receivers` where a role
  has two Positions; an Incirlik copy's `ops-filed` with `view: 'filed-plans'`; no `standingReleases`, no Bay implying
  `HELD`/`PUSHBACK`; frequency keys only `frequencyOwners`/`positionServices`/the SFA pool's (no `positionFrequencies`).
  On 2026-12-02 prod had none.
- [ ] `efsp-carriers.json` copy: every hull has `facility`. `efsp-airspaces.json` copy (prod had none): would need `fallbackFacility`.
- [ ] `docker compose exec -T crc-sync sh -c 'env | grep -c ^CRCSYNC_EFSP_FACILITY_CONFIG_PATH'` prints 0 (a count, no
  values; compose lists crc-sync's env by name, so a leftover is in `docker-compose.yml` or `.env`).
- [ ] `efsp-board.json`: the RUNBOOK's counting script ("Departure releases: before the deploy"); the deploy deletes it
  (H189 1b). `efsp-mutations.jsonl` is kept by the RUNBOOK, though the shape error's text says to delete both
  (`stores.js:421`): R3 shows whether the new build starts with it; if not, the human decides.
- [ ] `efsp-frequencies.json` absent (ADR 0171). Anything found: the fix is agreed with the human first.

**R3. Boot the new crc-sync against prod's `state/`** (which option: the human's, `ROLES-S6-S7-QUESTIONS.md`). Both run
without the SOT, so the theater-dependent start (mission picture, terrain, theater facts) does not run; this checks the
strict files only. Isolation for both: `CRCSYNC_SOT_URL= CRCSYNC_DCS_GRPC_HOST=127.0.0.1:1 DCS_GRPC_HOST=127.0.0.1:1
CRCSYNC_SRS_HOST=127.0.0.1 SRS_HOST=127.0.0.1 CRCSYNC_SRS_PORT=1 SRS_PORT=1 CRCSYNC_MAPTILER_KEY=
CRCSYNC_MAPTILER_CLIENT_KEY= CRCSYNC_TERRAIN_SHIPPED_DIR=` (as `harness-env.js`; `server.js` loads `crc-sync/.env`
with dotenv, which never overrides a set key).
- [ ] (a) **Server, throwaway container of the real image:** after the image is built (R4's first two steps), copy the
  volume to a temp dir on the server, `docker run --rm -v <copy>:/app/state` with the isolation env and the new image's
  digest, read the log, delete the copy.
- [ ] (b) **Local:** copy `state/` (minus `terrain-cache/`) to `/home/nklx/dev/personal/prod-state-<date>/`, run
  `cd crc-sync && <isolation env> CRCSYNC_STATE_DIR=<copy> CRCSYNC_EFSP_FACILITY_DIR=<copy> PORT=3999 node server.js`,
  delete the copy.
- [ ] Either way: with the old Board expect its refusal; delete `efsp-board.json` from the copy, as the deploy will,
  boot again: it must listen with no start-up error.

**R4. Push and release** (each step only on the human's go):
- [ ] `git fetch origin && git log main..origin/main` is empty.
- [ ] `crc-desktop/build-assets/release-notes.md`: add the receiver pickers, the carrier picker, NLA button names, the
  filed-plan queue for any field (departure releases are in already).
- [ ] `git push origin main`. Wait for `crc-sync-docker.yml` green (its summary shows protocol label 10) and the Deploy
  run's gate step with `hold=true` and "crc-sync speaks protocol 10, the published CRC v2.4.0 speaks 9"; the rest deploys.
- [ ] Server: back up `efsp-board.json` off the volume (human approves where), then RUNBOOK "Departure releases" step 1
  (stop crc-sync, delete the Board, tell the controllers) and any agreed R2 fix. Tag `crc-desktop-v<version>` on `main`
  right after and push the tag; the release dispatches crc-sync's image and the gate passes.
- [ ] Rollback: RUNBOOK "Departure releases" step 3 (the release fails and the gate holds: `docker compose start
  crc-sync` brings the old one back on an empty Board; repeat step 1 before the next try). Once the release is published, fix forward only;
  `skip_protocol_gate` is the human's alone.
- [ ] After: `docker compose logs --tail 50 crc-sync` shows the Facilities loaded, no error; a new client connects, a
  2.4.0 client gets "Update required".
