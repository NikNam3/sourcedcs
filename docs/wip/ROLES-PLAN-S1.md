# Roles redo, slice 1: config and vocabulary

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** every facility file is discovered, gives every Position a role and the Facility a display order, and
crc-sync can answer `roleOf`, `facilityOf`, `positionsWithRole` and `hasRole`. No rule changes; shipped behaviour,
the wire and the freeze goldens stay as they are.

**Architecture:** three new small modules beside `facility-config.js` (already 475 lines, so no new code goes in it
beyond the calls): `facility-files.js` finds and reads the files, `facility-schema-roles.js` checks the two new keys,
`facility-directory.js` answers the cross-Facility lookups from the loaded Map. `authority/roles.js` holds the closed
role vocabulary. One env var, `CRCSYNC_EFSP_FACILITY_DIR`, replaces the four per-file ones.

**Tech Stack:** crc-sync CommonJS on Node, `node --test`.

**Spec:** `docs/wip/DES-ROLES.md` §4.1, §4.5, §4.8, §6 slice 1. Background: ADR 0132, ADR 0048 (state/ over config/),
ADR 0095 (strict start-up). Reference only, never merged or cherry-picked: `git show merge/U-ROLE-POSITIONS:<path>`
(`crc-sync/src/efsp/authority/roles.js`, the `positionRoles` part of `facility-schema.js`).

## Global Constraints

- **Branch:** `roles-s1` in worktree `../sourcedcs-roles-s1`, from local `main` (`a05be254` or later, with this plan
  committed). Merged into local `main` by the supervisor. **Nothing is pushed** (DES-ROLES §5 C, §8b).
- **One commit per task**, ending with the session's attribution line.
- **Tests:** lanes run only the file they write (lane rule 7); the supervisor runs the rest, `nice -n 19`.
- **Role vocabulary, exactly:** `OPS CD GC LC AP PAR CTR TAC_C2 AIC GCI JTAC CV_MARSHAL CV_PRIFLY CV_APP CV_DEP RANGE`.
  `RANGE` is derived (every RANGES Position) and never valid in a file.
- **Shipped roles:** Incirlik, Center and Tactical roles equal their ids; Carrier `CV_MARSHAL: CV_MARSHAL`,
  `CV_PRIFLY: CV_PRIFLY`, `CV_APP1: CV_APP`, `CV_APP2: CV_APP`, `CV_DEP: CV_DEP`.
- **Shipped `displayOrder`:** INCIRLIK 1, CENTER 2, TACTICAL 3, CARRIER 4. RANGES always last (it has no file).
  `getFacilityIds()` therefore keeps today's order and the goldens do not change. If `npm run freeze` fails, stop: the
  order or a snapshot key moved, and that is a bug in this slice, not a re-record.
- **No literal Position id in the new modules** (the roles file names roles, which is allowed).
- **No backward compatibility:** a facility file without `positionRoles` or `displayOrder` stops start-up (prod has no
  `state/efsp-facility-*.json`, checked read-only 2026-12-02).
- **Client `panels/efsp/roles.js` moves to slice 4** (DES-ROLES §6 lists it in slice 1): nothing on the client would
  import it before then, and `crc-desktop/tests/module-graph.test.mjs` refuses an unreachable file.

## Review Focus

1. **A Facility that exists only in the facility directory** (a Konya dropped into `state/` on the server, where
   `config/` is baked into the image). Expected: discovered and loaded like a shipped one. Test in Task 3.
2. **Two files claim the same `facility` id, or the same Position id.** Expected: start-up stops naming both files
   (and the Position). Tests in Task 3.
3. **An old `CRCSYNC_EFSP_FACILITY_CONFIG_PATH*` variable still set** (a stale `.env`). Expected: start-up stops naming
   the variable and `CRCSYNC_EFSP_FACILITY_DIR`, never silently ignored. Test in Task 3.
4. **Stray files in the directory** (`efsp-facility-incirlik.json.bak`, `efsp-facilities.json`, an editor swap file).
   Expected: only `efsp-facility-<lowercase letters, digits, dashes>.json` is read; the rest is ignored. Test in Task 3.
5. **A role asked of a Position nobody has** (`roleOf('NOPE')`, `positionsWithRole('NOPE', ROLES.LC)`). Expected:
   `null` and `[]`, never a throw and never a guess. Test in Task 4.

---

### Task 1: the role vocabulary

**Files:**
- Create: `crc-sync/src/efsp/authority/roles.js`
- Test: `crc-sync/tests/efsp-roles.test.mjs`

**Interfaces:**
- Produces: `ROLES` (frozen object, name → same string), `ROLE_NAMES` (frozen array, the order above),
  `FILE_ROLES` (frozen array, `ROLE_NAMES` without `RANGE`), `isRole(x) → boolean`, `isFileRole(x) → boolean`.

- [ ] **Step 1: Write the failing test** `efsp-roles.test.mjs`:
  `ROLE_NAMES` deep-equals the sixteen names of Global Constraints in that order; `ROLES[n] === n` for each;
  `isRole('RANGE') === true`, `isFileRole('RANGE') === false`, `isRole('lc') === false`, `isRole(undefined) === false`;
  `Object.isFrozen(ROLES)`.
- [ ] **Step 2: Run it**, `cd crc-sync && nice -n 19 node --test tests/efsp-roles.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Write `roles.js`.** Header comment: what a role is versus a class (ADR 0025) and an id (ADR 0132 §1),
  that this is the one place role names are written as strings, and that the client mirror comes in slice 4. Take the
  old lane's file as the base; drop its `AIRPORT_ROLES` (slice 6's business).
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(efsp): the closed Position role vocabulary (ADR 0132 §2)`.

### Task 2: `positionRoles` and `displayOrder` in every facility file

**Files:**
- Create: `crc-sync/src/efsp/facility-schema-roles.js`
- Modify: `crc-sync/src/efsp/facility-schema.js` (`REQUIRED_KEYS`, the per-key comment block, one call from
  `validateFacilityConfig`)
- Modify: the four `crc-sync/config/efsp-facility-*.json`
- Modify: test fixtures that hand-build a facility config and now fail validation (find them by running the suite;
  add the two keys, never relax the check)
- Test: `crc-sync/tests/efsp-facility-roles-schema.test.mjs`

**Interfaces:**
- Consumes: `isFileRole` (Task 1).
- Produces: `checkRolesAndOrder(candidate) → string | null` (null = fine, else the reason), called by
  `validateFacilityConfig` after the `positionClasses` check and turned into its usual `fail(...)`.

- [ ] **Step 1: Write the failing test.** Start from `getShippedConfig`-style copies of the shipped Incirlik file
  (read the JSON directly). Assertions:
  - the shipped file validates (`validateFacilityConfig(cfg, 'INCIRLIK').ok === true`);
  - `delete cfg.positionRoles` → `ok:false`, detail contains `missing required key positionRoles`;
  - `delete cfg.positionRoles.GC` → detail contains `positionRoles has no role for Position GC`;
  - `cfg.positionRoles.GC = 'RANGE'` and `= 'gc'` → detail contains `positionRoles.GC` and `not a role`;
  - `cfg.positionRoles.XX = 'GC'` → detail contains `positionRoles names unknown Position XX`;
  - `delete cfg.displayOrder` → `missing required key displayOrder`; `displayOrder` of `0`, `-1`, `1.5`, `'1'` →
    detail contains `displayOrder must be a positive integer`;
  - every shipped file carries the roles and orders of Global Constraints exactly (loop over the four files).
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.** `displayOrder` is type `number` in `REQUIRED_KEYS`; the integer ≥ 1 rule and the role
  rules live in `facility-schema-roles.js`. Uniqueness of `displayOrder` across files is Task 3's (it needs every
  file). Document both keys in `facility-schema.js`'s per-key comment block (what, why, source: ADR 0132 §2 /
  DES-ROLES §4.5). Add the keys to the four shipped files, `positionRoles` right after `positionClasses`,
  `displayOrder` right after `facility`.
- [ ] **Step 4: Run it**, then the supervisor runs the crc-sync suite to find hand-built fixtures; fix each by adding
  the keys.
- [ ] **Step 5: Commit** `feat(efsp): every Position has a role and every Facility a display order in its file`.

### Task 3: discovered facility files and `CRCSYNC_EFSP_FACILITY_DIR`

**Files:**
- Create: `crc-sync/src/efsp/facility-files.js`
- Modify: `crc-sync/src/efsp/facility-config.js` (drop `FACILITY_CONFIG_FILES`, `FACILITY_CONFIG_PATHS`,
  `SHIPPED_FACILITY_IDS`, `_readFrom`; `load`, `_loadOne`, `_persist`, `getShippedConfig` use `facility-files.js`;
  order by `displayOrder`, RANGES last; update the header comment)
- Modify: `crc-sync/tests/helpers/with-paths.mjs` (`FACILITIES = { CRCSYNC_EFSP_FACILITY_DIR: 'facilities' }`), every
  test naming an old variable (about 70 files: `grep -rl CRCSYNC_EFSP_FACILITY_CONFIG_PATH crc-sync/tests`), a test that
  wrote its own facility file now writes `<that dir>/efsp-facility-<id>.json`; `crc-sync/tests/state-paths.test.mjs`
  (its list keeps the four file names)
- Modify: `crc-sync/tools/soak/host-env.js` (one `CRCSYNC_EFSP_FACILITY_DIR`), `crc-sync/tools/soak/host-client.js`
  (copy every `config/efsp-facility-*.json`, not a fixed list), `crc-sync/.env.example` (lines 52–55 become the one var)
- Test: `crc-sync/tests/efsp-facility-discovery.test.mjs`

**Interfaces:**
- Produces (`facility-files.js`):
  - `FACILITY_FILE = /^efsp-facility-[a-z0-9-]+\.json$/`
  - `facilityDir(env) → string`: `env.CRCSYNC_EFSP_FACILITY_DIR || dirs(env).stateDir`
  - `discoverFacilityFiles(env) → Array<{ name, readPath, writePath }>`: the union of matching names in
    `dirs(env).configDir` and `facilityDir(env)` (a missing directory counts as empty), sorted by name; `readPath` is
    the facility-dir copy when it exists, else the config-dir one (a copy replaces the shipped file whole, ADR 0048);
    `writePath` is always `<facilityDir>/<name>`.
  - `checkNoOldFacilityEnv(env) → void`: throws when any variable starting `CRCSYNC_EFSP_FACILITY_CONFIG_PATH` is set,
    naming it and saying to use `CRCSYNC_EFSP_FACILITY_DIR`.
- Changes in `facility-config.js`: a Facility's id is its file's `facility` key (no `expectedFacilityId` from a
  name); `getFacilityIds()` is sorted by `displayOrder`, then `RANGES`; `setFacilityConfig(next, facilityId)` keeps
  its signature (defaults go in slice 3) and writes to that Facility's `writePath`; `getShippedConfig(facilityId)`
  reads the config-dir file whose `facility` key is `facilityId`.
- Start-up errors thrown by `load()` (each names both files):
  - no facility file found in either directory (`no facility files (efsp-facility-*.json) in <configDir> or <facilityDir>`);
  - two files with one `facility` id; a file with `facility: "RANGES"` (derived, never a file);
  - one Position id in two files (`Position <id> is in both <fileA> and <fileB>: Position ids are unique across Facilities (docs/adr/0132 §1)`);
  - two files with one `displayOrder`.

- [ ] **Step 1: Write the failing test** `efsp-facility-discovery.test.mjs`, each case on a temp config dir and facility
  dir via `withPaths(..., { CRCSYNC_CONFIG_DIR: 'config', CRCSYNC_EFSP_FACILITY_DIR: 'facilities' }, { shippedConfig })`
  (copy the shipped files into `config` yourself if `shippedConfig` names another dir):
  - shipped only → `getFacilityIds()` deep-equals `['INCIRLIK', 'CENTER', 'TACTICAL', 'CARRIER', 'RANGES']`;
  - a `TESTFIELD` file (`TF_OPS`, `TF_CD`, `TF_GC`, `TF_LC`, roles OPS/CD/GC/LC, `displayOrder: 5`) **only in the facility
    dir** → its id is between `CARRIER` and `RANGES`, `getPositionSet('TESTFIELD')` has the four;
  - the same file with `displayOrder: 0.5`→ refused by the schema; with `displayOrder: 1` → refused, the message names
    both files;
  - a facility-dir `efsp-facility-incirlik.json` with `positions` changed is read instead of the shipped one (whole);
  - a second file with `facility: "INCIRLIK"` → throws naming both files; `facility: "RANGES"` → throws;
  - a TESTFIELD whose `positions` include `GC` → throws naming `GC` and both files;
  - `efsp-facility-incirlik.json.bak`, `efsp-facilities.json` and `.efsp-facility-x.json.swp` in the facility dir → ignored;
  - empty config and facility dirs → throws `no facility files`;
  - `env.CRCSYNC_EFSP_FACILITY_CONFIG_PATH_CENTER = '/x'` → throws naming that variable and `CRCSYNC_EFSP_FACILITY_DIR`;
  - `setFacilityConfig(next, 'CENTER')` writes `<facility dir>/efsp-facility-center.json` and a fresh
    `createFacilityConfig` reads it back.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement `facility-files.js` and wire it into `facility-config.js`.** `checkNoOldFacilityEnv` runs
  first in `load()`, beside `frequencyConfig.checkNoStateFile`. The existing `blockVisibility` and frequency checks stay
  per file; `frequencyConfig.checkAcross` gets the discovered files' paths for its message.
- [ ] **Step 4: Sweep the old variables** out of tests, the soak host and `.env.example`.
  `grep -rn CRCSYNC_EFSP_FACILITY_CONFIG_PATH crc-sync crc-desktop infra .github` must print only
  `facility-files.js`'s check and the discovery test.
- [ ] **Step 5: Run the discovery test.** Expected: PASS. The supervisor then runs the crc-sync suite,
  `npm run soak:selfcheck` (the soak host env changed) and `npm run freeze` (must pass unchanged).
- [ ] **Step 6: Commit** `feat(efsp): facility files are discovered; CRCSYNC_EFSP_FACILITY_DIR replaces the per-file paths`.

### Task 4: the Position directory

**Files:**
- Create: `crc-sync/src/efsp/facility-directory.js`
- Modify: `crc-sync/src/efsp/facility-config.js` (build one directory after `load()` and after every
  `setFacilityConfig` and `setRangePositionIds`; expose its four functions on the returned object)
- Test: `crc-sync/tests/efsp-facility-directory.test.mjs`

**Interfaces:**
- Consumes: the loaded `Map<facilityId, config>`; `ROLES.RANGE` (Task 1).
- Produces: `createFacilityDirectory(configs: Map) → { roleOf, facilityOf, positionsWithRole, hasRole }`, and the same
  four on `facilityConfig`:
  - `roleOf(positionId) → string | null` (a RANGES Position → `ROLES.RANGE`);
  - `facilityOf(positionId) → string | null`;
  - `positionsWithRole(facilityId, role) → string[]`, in the file's `positions` order, `[]` for an unknown Facility;
  - `hasRole(facilityId, role) → boolean`.
  There is **no** singular `positionWithRole` (DES-ROLES §4.2, lesson 2); the test asserts it is absent.

- [ ] **Step 1: Write the failing test** on the shipped config (`createFacilityConfig({ env })` with a `withPaths` env):
  - `roleOf('CV_APP2') === 'CV_APP'`, `roleOf('LC') === 'LC'`, `roleOf('NOPE') === null`;
  - `facilityOf('CV_DEP') === 'CARRIER'`, `facilityOf('CTR') === 'CENTER'`, `facilityOf('NOPE') === null`;
  - `positionsWithRole('CARRIER', ROLES.CV_APP)` deep-equals `['CV_APP1', 'CV_APP2']`;
    `positionsWithRole('INCIRLIK', ROLES.CTR)` and `positionsWithRole('NOPE', ROLES.LC)` deep-equal `[]`;
  - `hasRole('CARRIER', ROLES.CV_MARSHAL) === true`, `hasRole('INCIRLIK', ROLES.CV_MARSHAL) === false`;
  - after `setRangePositionIds(['R1'])`: `roleOf('R1') === 'RANGE'`, `facilityOf('R1') === 'RANGES'`;
  - `'positionWithRole' in facilityConfig === false`;
  - a property case: for every Facility id and every Position of it, `facilityOf(p) === id` and
    `positionsWithRole(id, roleOf(p)).includes(p)`.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.** Build two `Map`s (Position → role, Position → Facility) once per rebuild; the Task 3
  uniqueness check guarantees one answer per id.
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(efsp): roleOf, facilityOf, positionsWithRole and hasRole over every Facility`.

### Task 5: ADR 0172 and the docs

**Files:**
- Create: `docs/adr/0172-roles-in-the-facility-files-receivers-and-topology-on-the-wire.md`
- Modify: `docs/adr/0132-…` (a "Status" pointer to 0172), `CLAUDE.md` (crc-sync EFSP paragraph: facility files are
  discovered, `CRCSYNC_EFSP_FACILITY_DIR`; the Environment Variables table gains that row), `docs/efsp-briefing.md`
  (one line under its config notes), `docs/wip/DES-ROLES.md` (slice 1 done, with the plan's two calls below)

- [ ] **Step 1: Write ADR 0172**, Status Accepted, amending 0132 with DES-ROLES §4.2 (receivers, no singular lookup,
  `tofiPartners`, topology on the wire), §4.3, §4.5 (`displayOrder`, discovery, the one env var, a facility-dir file
  may add a Facility) and §4.4's `set-positions` rule. Mark which sections are built in which slice.
- [ ] **Step 2: Update the docs** listed above. No code.
- [ ] **Step 3: Commit** `docs(efsp): ADR 0172 amends 0132; slice 1 of the roles redo`.

## After the tasks (supervisor)

Run, `nice -n 19`: the crc-sync unit suite, the crc-desktop unit suite (parity tests read crc-sync's config),
`soak:selfcheck`, `freeze`. Merge `roles-s1` into local `main` with `--no-ff`. Do not push. Then write the slice 2
plan.
