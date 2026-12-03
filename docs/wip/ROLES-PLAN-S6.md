# Roles redo, slice 6: Facility kinds and the rest of H160

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** no Facility, Position or Bay id is written in `crc-sync/src/efsp/**` or `panels/efsp/**` (the scan's pending
list is empty and it also knows Bay ids), the jurisdiction fallback is configuration, a Bay's job is its `view`, not its
id, the button that hands a Strip on names the Position it resolves to, and no client code picks a Facility or a
Position silently.

**Architecture:** two lanes, file-disjoint, joined only by the interface table. **Lane S** (`roles-s6-server`,
worktree `../sourcedcs-roles-s6-server`): the fallback Facility in the airspace config; Bay ids unique and free of the
client's suffixes; the `filed-plans` and `coordination` views; `derived` on the topology; the would-be receiver on an
inhibited NLA. **Lane C** (`roles-s6-client`, `../sourcedcs-roles-s6-client`): reads all of that, names the receiver on
the buttons, and removes the last first picks.

**Tech Stack:** crc-sync CommonJS on Node, crc-desktop ES modules, `node --test`.

**Spec:** `docs/wip/DES-ROLES.md` §4.3, §4.7, §6 slice 6, §8b; ADR 0172 §5; ADR 0125; ADR 0132 walk row 3. Previous:
`docs/wip/ROLES-PLAN-S5.md`. Held questions: `docs/wip/ROLES-S6-S7-QUESTIONS.md`.

## Already done (do not redo)

- **Display order, RANGES last:** `topology.js` `wireTopology()`; client `facilityIds()` / `allFacilityIds()`.
- **Runway status** and **frequencies** list every Facility in its own section; **SFA** is a Bay of one Position;
  **carrier panels** have `carrier-focus.js`/`carrier-picker.js`. No `facility-focus.js` is made.
- **Labels:** Position ids are globally unique and every panel label is the id (tabs, pickers, radio, acting-as), so no
  Facility is added. Scope letters: known limit below.
- **Wire protocol** is 10 in both copies; crc-desktop-v2.4.0 shipped 9 (`git show crc-desktop-v2.4.0:…`). It stays 10.

## Known limits (held questions, defaults kept, no tasks)

- Scope letters repeat across Facilities (`P` PAR/CV_PRIFLY, `D` CD/CV_DEP): Q1, default (a) leave them.
- One global `fallbackFacility`, not per theater: Q2, default (a).
- The filed-plan queue is not filtered by Facility: Q5. Runway status and frequencies show every Facility: Q6.
- The client creates Strips in Rack `'main'` (deferred, RUNBOOK "Racks"): `sfa-state.js:98`, `carrier-checkin.js:60`,
  `panel/dot-commands.js:50,335`, `panel/create-strip.js:360,497,498,545`, `bay-view.js:86`, `bay/dispatch.js:134,182`.

## Global Constraints

- **Branches** from local `main` with this plan committed; merged by the supervisor, S first, `--no-ff`. Not pushed.
- **Lane S edits `crc-sync/**` and `infra/RUNBOOK.md`; Lane C edits `crc-desktop/**`.** `no-position-ids.test.mjs`
  is Lane C's, except the one line S5 removes (table). Docs in `docs/` are C's last task.
- **Every commit keeps `no-position-ids.test.mjs` and `airspace-validate-parity.test.mjs` green.**
- **One commit per task**, attribution line at the end. Goldens: the supervisor's, own commit.
- **Tests:** only the files a task writes or names, `nice -n 19`. No full suite, freeze or Playwright in a lane.
- **No silent pick:** several candidates are a choice or a refusal; never `[0]`, `find`, "first".
- **No growth of big files** (`facility-schema.js` 509, `index.js` 693, `stores.js` 436, `airspace-store.js` 1157,
  `tabs.js` 323, `dot-commands.js` 375, `par-panel.js` 667, `par-model.js` 375): new logic goes in the new files named
  per task (`airspace/fallback-facility.js`, `facility-schema-bays.js`, `bay-kinds.js` both sides, `acting-pick.js`,
  `par-finals.js`); a big file only gains the call.
- **Shipped behaviour unchanged**, except the fixes each task names.

## The interface table

| item | Lane S produces | Lane C reads |
|---|---|---|
| `efsp-airspaces.json` top level `fallbackFacility`: a Facility id or `null` (required) | S1a, S1b | — |
| the airspace snapshot carries `fallbackFacility` (id or null) | S1c | C5 (`jurisdiction-section.js:285`) |
| Bay descriptor `view: 'filed-plans'` (Incirlik `ops-filed`) | S2 | C2 |
| Bay descriptor `view: 'coordination'` (every `*-coordination` Bay) | S7 | C8 |
| `facilityTopology` entries carry `derived: true\|false` | S3 | C1 |
| an inhibited NLA status carries `transferTargets: [ids]` (whom it would go to) | S4 | C3 |
| Bay ids unique across files, none ends `-search` or `-with` (start-up) | S5 | — |
| `no-position-ids.test.mjs`: S5 drops only the `airspace/jurisdiction.js` PENDING line; C1 drops the two client lines | S5 | C1, C9 |
| wire: all above are record contents, `npm run wire:record -- --bump` once, in S8 | S8 | — |

## Review Focus

1. **A test or tool that writes an airspace file without `fallbackFacility`.** After S1a none exists; S1b's refusal
   then names the file. Prod has no `state/efsp-airspaces.json` copy (checked read only): the RUNBOOK note suffices.
2. **`fallbackFacility: null`**, a point outside every area: `jurisdictionAt` null, control waits at the boundary;
   the jurisdiction section says "nobody's". (S1b, C5)
3. **A Strip that lands in OPS's filed-plan Bay** through a placement fallback is invisible today (the Bay shows cards).
   After S2 no fallback or receipt picks a `filed-plans` Bay; every other answer for it is today's. (S2)
4. **DEPARTED inhibited (AP unstaffed):** the grey button reads "Hand Off to AP" from `transferTargets`; with two or
   none "Hand Off…". (S4, C3)
5. **A dot command, two Positions held, no tab clicked:** refused locally; the auto-selected first tab does not count. (C4a)

---

## Lane S (crc-sync)

### Task S1a: every airspace file written by a test or tool names its fallback

**Files:** create `crc-sync/tests/helpers/airspace-file.mjs` (`airspaceFile({ fallbackFacility, theaters })`, both
required, no default); sweep every writer (`grep -rln "airspaces" crc-sync/tests` finds ~99 files, among them
`helpers/control-release-fixture.mjs:21`, `helpers/airspace-registry.mjs`, the freeze tests, `efsp-scenario-*`,
`efsp-two-carriers.test.mjs:34`); `crc-sync/tools/soak/host-client.js:46` (writes its own list, not the shipped file).
Until S1b's loader skips the key it would be read as a theater, so S1a and S1b are one commit.

- [ ] Sweep, then run the swept files in batches; commit with S1b.

### Task S1b: the fallback is read and checked at start-up

**Files:** create `crc-sync/src/efsp/airspace/fallback-facility.js` (`readFallbackFacility(onDisk, file)`, throws on
missing or malformed; `checkFallbackFacility(id, facilityConfig, derivedIds) -> string|null`; `fallbackOwners(id,
facilityConfig)`); `airspace-schema.js` `loadStandingList` skips the key (still returns the theater map);
`index.js`: one call reads and checks it after `setRangePositionIds`; `stores.js`: passes `fallbackFacilityId` and
`fallbackOwners`; `airspace-store.js`: the constructor throws on `undefined` (null allowed), `jurisdictionAt` uses them;
`jurisdiction.js`: `FALLBACK_FACILITY_ID` goes; `config/efsp-airspaces.json`: `"fallbackFacility": "CENTER"`, `_comment`
updated; `infra/RUNBOOK.md`: the key, and that a `state/` copy needs it.

**Owners:** only the fallback Facility's Positions whose role can own en-route airspace. Today's answer is CENTER's
Positions, `[CTR]`: keep it with a role list in `authority/` (`FALLBACK_OWNER_ROLES = [ROLES.CTR]`), or an existing
class predicate if one gives the same answer (say which). A fallback Facility with no such role stops start-up.

- [ ] Failing tests in `crc-sync/tests/airspace-fallback-facility.test.mjs`: missing, `3`, `"NOPE"`, `"RANGES"`, a
  Facility with no CTR-role Position (TESTFIELD), each refused naming the file and the key; a Center-like fixture with
  two CTR sectors (`CTR_N`, `CTR_S`) owns the outside with both; `null` answers null; shipped answers CENTER/[CTR],
  `fallback: true`.
- [ ] Implement; run it plus `airspace-*`, `efsp-airspace*`, `control-release-*`, `efsp-release-*`, `freeze` tests
  touched by S1a (not the suite). Commit `feat(efsp): the airspace config names the jurisdiction fallback Facility
  (DES-ROLES §4.3, ADR 0172 §5)`

### Task S1c: the airspace snapshot names the fallback

- [ ] The airspace snapshot frame (where `airspaceStore.snapshot()` goes on the wire) gains `fallbackFacility`; test in
  `airspace-wire.test.mjs`. Commit.

### Task S2: the filed-plan Bay is a view; nothing lands in it by accident

**Files:** create `crc-sync/src/efsp/facility-schema-bays.js` (the Bay view rules; `facility-schema.js` only calls it):
`BAY_VIEWS` gains `'filed-plans'`, at most one per Position; `config/efsp-facility-incirlik.json` `ops-filed` gets it;
create `crc-sync/src/efsp/bay-kinds.js` (`isFiledPlans(bay)`, `isComponentView(bay)`: `final`, `sfa-freqs`).

Today's answers for `ops-filed`, kept: CreateStrip into it is ok (`efsp-cd-create-strip.test.mjs:82`); a VFR strip may be
moved there and `ChangeFlightRules` keeps a Strip there (`placement.js:267`, `change-flight-rules.js:93` test `bay.view`:
they now test `isComponentView`, so `filed-plans` changes neither). Fixed: `facility-bays.js:71` `bayForImpliedState`'s
fallback, `placement.js:396` `bayForNewOwner`'s fallback and `receipt-bay.js` `receiptBayFor` (so `receives`) skip a
`filed-plans` Bay. No new refusal: the schema does not refuse `impliesState`/`holdsStripType`/`capacity` on it (the
shipped one has none).

- [ ] Failing tests: the two fallbacks and receipt skip it; the three kept answers; two `filed-plans` Bays at one
  Position refuse; the snapshot's OPS descriptor carries the view. Run them plus `efsp-facility-*`,
  `efsp-cd-create-strip`, `efsp-placement*`, `efsp-receipt*`, `efsp-vfr*`. Commit `feat(efsp): the filed-plan Bay is a
  view, and no fallback files a Strip into it (DES-ROLES §4.3)`

### Task S3: the derived Facility is marked on the wire

- [ ] `topology.js` `wireTopology()` entries gain `derived` (RANGES true, files false); `airspace-store.js:94,98` use
  `DERIVED_FACILITY_IDS.has(…)`, detail strings unchanged. Test in `efsp-topology.test.mjs`. Commit.

### Task S4: an inhibited NLA names whom it would go to

- [ ] `authority/strip-types/nla-common.js` `_handTo` (~53): the inhibited result carries `transferTargets` (the one
  Position of the role, or the `receivers` list; `[]` when none), as `_handOnward` already carries `handoffTo`;
  `board/strip-ops.js` passes it on the status. Tests in `efsp-nla-receivers.test.mjs` (AP unstaffed: `['AP']`; TWOGC
  unstaffed: both). Commit `feat(efsp): an inhibited NLA status names its would-be receivers (DES-ROLES §4.7)`

### Task S5: Bay ids are unique and free of the client's suffixes

- [ ] `facility-files.js` `checkAcrossFiles` refuses a Bay id in two Facilities (naming both files); the schema refuses a
  file Bay id ending `-search` or `-with` (the client's pseudo-Bays, `efsp-state.js:362`). Tests in
  `efsp-facility-discovery.test.mjs`; RUNBOOK: a new file prefixes its Position, Bay and scope-letter choices. In the
  same commit drop `airspace/jurisdiction.js` from the scan's PENDING (S1b cleared it). Commit.

### Task S6: a Rack must be its Bay's

- [ ] Verify that a placement naming a Rack the Bay does not have is refused; if not, refuse it (`VALIDATION_ERROR`, in
  `board/placement.js`'s validation, a test in `efsp-placement*`). Commit.

### Task S7: the coordination Bay is a view (its own task, last)

- [ ] Every shipped `*-coordination` Bay gets `view: 'coordination'`; `facility-bays.js:88` `coordinationBayFor` finds it
  by view; `isComponentView` excludes it; the suffix stays a refused-nowhere convention. If this touches more than
  `facility-bays.js`, `bay-kinds.js`, the files and their tests, stop and report (it becomes slice 7's). Commit.

### Task S8: record the wire

- [ ] `npm run wire:record -- --bump` (record contents; protocol stays 10); `wire-protocol*` pass. Commit.

## Lane C (crc-desktop)

### Task C1: the derived Facility is a property

- [ ] `facility-topology.js` `isDerivedFacility(id)` reads `derived`; `airspace-validate.js:372,376` and
  `airspace-draft.js:220` use it with the server's detail strings unchanged (the id interpolated); the parity test's
  lookup gains `isDerivedFacility`; `tests/fixtures/module-graph-exports.json`. Drop the two client PENDING lines in this
  commit. Run `airspace-validate-parity`, `facility-topology-store`, `module-graph`, `no-position-ids`. Commit.

### Task C2: the filed-plan Bay by its view

- [ ] Create `panels/efsp/bay-kinds.js` (`isFiledPlansBay`, `isCoordinationBay`); `bay-view.js:65`, `panel/tabs.js:189,274`
  use it; `bay-views.js:45` `bayHasComponentView` excludes `filed-plans` and `coordination`; `panel/create-strip.js:524`
  `createStripFromFiledPlan` acts as the card's Bay's Position (no refusal for two OPS). Extend
  `tests/efsp-ops-filed-bay.test.mjs` (a `tf_ops-filed` Bay with the view gets the queue, no drop, no count; two OPS held:
  each card acts as its own). Commit.

### Task C3: the buttons name the receiver

- [ ] `efsp-nla.js`: DEPARTED and FINAL BOLTER_WAVEOFF read `strip.nla.transferTo`, else `transferTargets` when it has
  one (grey, inhibited), else "Hand Off…" / "Back…" (several, none, or no `nla`); role-word labels stay;
  `pattern-rules.js:33` title "then hand it off or drop it". Update the tests that pin today's text:
  `efsp-ui-reachability.test.mjs:865,2147`, `efsp-nla-client.test.mjs:37`, `efsp-no-ap-field.test.mjs`; e2e `l4-chain`
  (shipped text stays "Hand Off to AP"). Commit.

### Task C4a: acting pick, for dot commands, undo and frequency edits

- [ ] `panel/state.js` gains "the controller clicked this tab" (set on click only; `tabs.js:129`'s auto-select of the
  first does not set it). Create `acting-pick.js`: `prefer` when held; else the clicked tab when held at that Facility;
  else the only held Position there; else a refusal naming the choice. `panel/dot-commands.js:112`,
  `panel/undo-slot.js:154` (no `actingPositionId`: not undone), `frequency-panel.js:53` (a grey "as" select, shown only
  when two are held at that Facility). Tests `tests/acting-pick.test.mjs`, beside `tests/acting-position.test.mjs`;
  extend `efsp-dot-command`, `frequency-panel`. Commit.

### Task C4b: airspace create picks

- [ ] `airspace-editor.js:44` preselects only with exactly one choice; `airspace-capabilities.js:112,117,142`,
  `bay/popovers/airspace-entry.js:52`, `transit-rules.js:73,109,132`, `bay/dispatch.js:84`: each picks only with one
  candidate, else a choice or a refusal, or says in a comment why the pick cannot matter. Extend `airspace-editor`,
  `airspace-capabilities`, `transit-rules` tests. Commit.

### Task C4c: no Facility-optional tolerance

- [ ] After checking the snapshot's Bays and Strips always carry `facilityId`: drop `!facilityId || !b.facilityId` in
  `sfa-state.js:39,95`, `combination-rules.js:56`, `flight-following.js:20`, `bay/dispatch.js:132`; `combination-rules.js:118`
  `luawInUse(strips)` takes `o.facilityId`. Tests: `efsp-sfa-client`, the combination-rules, flight-following and
  dispatch tests (extend). Commit.

### Task C5: the jurisdiction section names the fallback

- [ ] `jurisdiction-section.js:285` reads `fallbackFacility` from the airspace state: "… it is <id>'s", or "nobody's"
  for null. Test in `jurisdiction-section` tests. Commit.

### Task C6: PAR picks no final

- [ ] Create `par-finals.js` (`finalChoice(finals, picked)`, `finalPickName(final, finals)`: adds the Facility when the
  finals span two); `par-panel.js:402,638` call it: one final is it, several and none picked show "pick a final", no
  values, no setter. Tests `par-finals.test.mjs`, `par-panel.test.mjs`. Commit.

### Task C8: the coordination Bay by its view (after S7; skip if S7 stopped)

- [ ] `bay/coordination-rules.js:15,31`, `bay/popovers/coordination.js:42` read the Bay's view through `bay-kinds.js`.
  Commit.

### Task C9: the scan, and docs (after S merged)

- [ ] `no-position-ids.test.mjs`: PENDING `{}` and a test that it stays empty; the names gain every shipped Bay id
  (quoted). `docs/wip/DES-ROLES.md` "Slice 6 is done"; ADR 0172 §5 (fallback, views, `derived`, `transferTargets`, Bay
  ids unique); `docs/efsp-briefing.md`; `CLAUDE.md` if it names the fallback. Commit.

## At the end (supervisor)

Merge S, then C. Run both lanes' named files, `npm run freeze` and `freeze:update` in its own commit (facility-file
hash, snapshot bays and topology), `soak:selfcheck` (S1a touched `tools/soak`), and the e2e specs `l4-chain`,
`l18-incirlik`, `l3-coordination`, `create-strip-plan`, `u-twr-pattern`, `l5-arrivals`, `jurisdiction`, `par-panel`,
`frequency-panel`, sharded at most 2 lanes.
