# Roles redo, slice 5: N carrier and N tactical Facilities

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** any number of carrier and tactical Facilities work, each added by files only (a facility file, and for a
carrier a hull in `efsp-carriers.json`): every hull names its carrier Facility, the carrier state, its wire family and
the client's carrier panels are per Facility, the ATO import lands on the importing TAC_C2 Position's own Facility, and
no code names `CARRIER`, `TACTICAL`, `CV_APP1` or `CV_APP2`.

**Architecture:** one branch `roles-s5` (worktree `../sourcedcs-roles-s5`), server tasks first, then client. The
`CarrierStore` stays keyed by hull (the persisted record and every golden keep `hullId`); a hull is bound to exactly
one carrier Facility and a carrier Facility to exactly one hull, so "per Facility" is "per hull" by configuration. A
hull-less call is answered only when the store has exactly one hull (unique by configuration, like `receiverFor`'s one
receiver), never by "the first"; every server path that knows its Facility names its hull.

**Tech Stack:** crc-sync CommonJS on Node, crc-desktop ES modules, `node --test`.

**Spec:** `docs/wip/DES-ROLES.md` §4.3, §4.3a (ruling 2a), §6 slice 5, §7; ADR 0172, ADR 0132; ADR 0064/0074 (carrier
model), 0109 (ATO launch binding), 0156/0157 (Case per flight). Previous slice: `docs/wip/ROLES-PLAN-S4.md`.

## Global Constraints

- **Branch** `roles-s5` from local `main` (with DES-RELEASE-2, ADR 0174, merged). Not pushed, not merged by the lane.
- **One commit per task**, attribution line at the end. Golden re-records are their own commit.
- **Tests:** a task runs the test files it writes or names (`nice -n 19`); at the end both unit suites, `freeze`, and
  the carrier e2e specs (sharded, at most 2 lanes). No full Playwright.
- **No silent pick:** several hulls, several carrier Facilities held, several TAC_C2 Positions held are a choice
  (server: a refusal naming them; client: a picker with nothing preselected). Never `[0]`, `find`, "first".
- **No literal Position or Facility id** in new `src/efsp/**` or `panels/efsp/**` code. `'INCIRLIK'`, `'CENTER'` and
  `RANGES` stay (slice 6).
- **Shipped behaviour unchanged** with the shipped files (one carrier, one tactical Facility), except where a task says.
- **Wire:** the carrier hull view gains `facilityId`, the `facilityTopology` entry gains `approachButtons`: record
  contents, not scanned, so `npm run wire:record -- --bump` once (S3). Protocol 10 has not shipped (crc-desktop-v2.4.0
  is 9), so it stays 10.

### The binding (one shape for server and client)

| where | key | shape | shipped |
|---|---|---|---|
| `efsp-carriers.json`, each hull | `facility` (required) | a facility file's `facility` | `"CARRIER"` |
| carrier facility file | `approachButtons` (optional) | `{ <CV_APP Position>: integer 1..99 }` | `{ "CV_APP1": 15, "CV_APP2": 17 }` |

Start-up refuses (strict, ADR 0095): a hull without `facility`; a `facility` no loaded file has; a Facility named by
two hulls; a hull's Facility that holds no `CV_MARSHAL`; a Facility holding any carrier role (`CV_MARSHAL`, `CV_PRIFLY`,
`CV_APP`, `CV_DEP`) with no hull; an `approachButtons` key that is not a `CV_APP` Position of its file, or a value that
is not an integer 1..99.

A **carrier Facility** is one a hull is bound to (server: `carrierStore.hullOfFacility(id) !== null`; client:
`isCarrierFacility(id)`, a carrier view with that `facilityId`). "Afloat" (§4.3a, PAR final) is that property.

## Review Focus

1. **Two carrier Facilities, a Marshal at each.** A carrier mutation from CV2_MARSHAL naming CVN-72 is
   `FACILITY_MISMATCH`; a Case set at one ship leaves the other's; a check-in at one stack is not in the other. (S6)
2. **A carrier mutation with no `hullId`** (an older client): the acting Position's Facility's hull. Never the first hull. (S3)
3. **A controller holding Marshal at two carriers opens the Marshal panel.** Nothing is preselected; the panel says
   "pick a carrier" and offers both; with one held, it is that carrier and no picker is shown. (C2)
4. **TAC_C2 at two tactical Facilities imports an ATO.** The import goes to the acting Position's Facility's tasked Bay;
   the client asks which TAC_C2 when the controller holds two. A launch at carrier 2 binds only to an ATO line that
   names carrier 2's hull (or no hull). (S4, C2)
5. **A carrier Strip's derived Blocks** (Case, angels, deck) read the Strip's own carrier, not the focused one. (C1)

---

## Server (crc-sync)

### Task S1: every hull names its carrier Facility

**Files:**
- Modify: `crc-sync/src/efsp/carrier/hull-config.js` (a factory `createHullConfig({ env })`; no module cache; the
  `facility` key in the shape and required; `getDefaultHull` goes)
- Create: `crc-sync/src/efsp/carrier/hull-binding.js` (`checkHullBinding(hulls, facilityConfig) -> string|null`,
  `hullOfFacility`/`facilityOfHull` maps)
- Modify: `crc-sync/config/efsp-carriers.json` (`"facility": "CARRIER"`, the comment loses "one hull in v1")
- Modify: `crc-sync/src/efsp/stores.js`, `crc-sync/src/efsp/index.js` (build the hull config from the injected env once,
  check the binding at start-up), `crc-sync/src/efsp/position-coverage.js` + its builders (`radarIsHull` takes the hull
  list), `crc-sync/src/efsp/wire/families/ato.js` (the hulls from the carrier store)
- Test: `crc-sync/tests/hull-config-strict.test.mjs` (factory), `crc-sync/tests/efsp-hull-binding.test.mjs`

- [ ] Failing tests: each refusal of "The binding" table through `createEfsp` over a fixture dir; the shipped files
  bind CVN-72 to CARRIER.
- [ ] Implement; run the two tests plus `efsp-carrier-*`, `efsp-position-coverage*`, `efsp-ato-*`.
- [ ] Commit `feat(efsp): every carrier hull names its Facility, checked at start-up (DES-ROLES §4.3a)`

### Task S2: the carrier state per Facility

**Files:**
- Modify: `crc-sync/src/efsp/carrier-store.js` (`hullOfFacility`, `facilityOfHull`; `lanes(hullId)`; `defaultHullId`
  and every default `hullId` go: a missing one is the only hull or nothing; `view()` carries `facilityId`)
- Modify: `crc-sync/src/efsp/stores.js` (lanes per hull: `feedOrder(facilityOfHull, ROLES.CV_APP)`; staffing by the
  Position's own Facility)
- Modify: `crc-sync/src/efsp/facility-rules.js` (the carrier rules answer for this Facility's hull, null elsewhere;
  new rule `isAfloat`), `crc-sync/src/efsp/required-rules.js`, `crc-sync/tests/helpers/full-rules.mjs`
- Modify: `crc-sync/src/efsp/par-final.js`, `crc-sync/src/efsp/board/ops/final-call.js` (afloat, not `CARRIER`),
  `crc-sync/src/efsp/block-map.js` (comment), `crc-sync/src/efsp/index.js` (`_reconcileRestored` over every hull),
  `crc-sync/src/app/monitors.js` (`caseOf` over every hull: `hullOfFlight`)
- Test: `crc-sync/tests/efsp-carrier-per-facility.test.mjs`

- [ ] Failing tests: a store with two hulls bound to two Facilities: `lanes` per hull from each file's `alternate`;
  `caseValue()` with no hull is null; `view(h).facilityId`; a store with one hull answers without one.
- [ ] Implement; run it plus `efsp-carrier-*`, `efsp-scenario-carrier-*`, `efsp-par-final*`, `mission-reset*`, `undo-*`.
- [ ] Commit `feat(efsp): carrier state per carrier Facility, no default hull (DES-ROLES §4.3a)`

### Task S3: the carrier wire family follows the acting Position

**Files:**
- Modify: `crc-sync/src/efsp/wire/families/carrier.js` (`facilityOf`: the named hull's Facility, else the acting
  Position's Facility's hull; another Facility's hull is `FACILITY_MISMATCH`; the ack's view is the resolved hull's)
- Modify: `crc-sync/tests/fixtures/wire-surface.json` (`npm run wire:record -- --bump`)
- Test: `crc-sync/tests/efsp-carrier-wire-facility.test.mjs`

- [ ] Failing tests through `handleMessage`: no `hullId` from CV_MARSHAL acts on CVN-72; a Position of a Facility with
  no hull and no `hullId` is `VALIDATION_ERROR`; an unknown hull is `VALIDATION_ERROR`; another carrier's Marshal
  naming CVN-72 is `FACILITY_MISMATCH` (S6, which has the second carrier).
- [ ] Implement; `wire:record -- --bump`; run it plus `wire-protocol*`, `efsp-ws-*carrier*`.
- [ ] Commit `feat(efsp): the carrier wire family acts for the acting Position's carrier (DES-ROLES §4.3a)`

### Task S4: the ATO import lands on the importing Position's Facility

**Files:**
- Modify: `crc-sync/src/efsp/ato/ato-board.js` (`ATO_IMPORT_ORIGIN` goes; `importOriginFor(facilityConfig, actingPositionId)`
  -> `{facilityId, positionId, bayId, rackId}` or a refusal: the acting Position has role TAC_C2, its one Bay implying
  `TASKED`, that Bay's one Rack; "a live MISSION" is on any Board)
- Modify: `crc-sync/src/efsp/wire/families/ato.js` (gate and import at that origin)
- Modify: `crc-sync/src/efsp/carrier/ato-bind.js` (every Board's MISSION lines; a line naming a hull binds only at that
  hull's Facility), `crc-sync/src/efsp/facility-rules.js` (rules `facilityIds`, `carrierHullId`)
- Modify: `crc-sync/src/ws-hub.js` (`tacticalSession`: holds a Position of a Facility with a TAC_C2 role)
- Test: extend `crc-sync/tests/efsp-ws-ato.test.mjs`; `crc-sync/tests/efsp-ato-origin.test.mjs`

- [ ] Failing tests: origin for TAC_C2 is TACTICAL/tac-c2-tasked/main; for AIC a refusal (`only a TAC_C2 Position imports`);
  a TAC_C2 fixture with two TASKED Bays refuses naming them.
- [ ] Implement; run it plus `efsp-ato-*`, `efsp-scenario-ato*`, `efsp-scenario-carrier-ato*`, `ws-hub*`.
- [ ] Commit `feat(efsp): the ATO import goes to the importing TAC_C2 Position's Facility (DES-ROLES §4.3a)`

### Task S5: the approach buttons are facility-file data

**Files:**
- Create: `crc-sync/src/efsp/facility-schema-carrier.js` (`checkApproachButtons(candidate) -> string|null`)
- Modify: `crc-sync/src/efsp/facility-schema.js` (call it), `crc-sync/src/efsp/topology.js` (`approachButtons` on the
  wire entry), `crc-sync/config/efsp-facility-carrier.json`
- Test: `crc-sync/tests/efsp-facility-carrier-schema.test.mjs`

- [ ] Failing tests: a key not a CV_APP Position, a value 0 or 1.5, refuse; the shipped file's wire entry carries them.
- [ ] Implement; run it plus `efsp-facility-schema*`, `efsp-topology*`. Commit.

### Task S6: proof, two carrier and two tactical Facilities by files only (§7)

**Files:**
- Modify: `crc-sync/tests/helpers/fixture-facilities.mjs` (`carrierFacility(prefix, facilityId, order, hull)`,
  `tacticalFacility(prefix, facilityId, order)`, `writeCarriers(dir, hulls)`)
- Test: `crc-sync/tests/efsp-two-carriers.test.mjs`

- [ ] Two Marshal stacks, two Cases, a check-in at each, an ATO import into each tactical Facility, the launch binding
  per hull, and no frame or op of one reaching the other (carrier mutation across is `FACILITY_MISMATCH`, the ack and
  delta views name their own `facilityId`).
- [ ] Commit `test(efsp): two carrier and two tactical Facilities added by files only (DES-ROLES §7)`

## Client (crc-desktop)

### Task C1: a carrier Strip reads its own carrier

**Files:**
- Modify: `crc-desktop/app/public/js/panels/efsp/carrier-state.js` (`getEfspCarrier(hullId)`: by id, or the only one;
  `carrierViews()`, `carrierForFacility(id)`, `isCarrierFacility(id)`, `carrierOfStrip(strip)`; the readers take a view)
- Modify: `strip-fields.js`, `label-assign-rules.js`, `strip-template.js`, `carrier-final-distance.js`, `bay-views.js`,
  `strip-menu.js`, `carrier-panel.js` (Strip-level readers)
- Test: `crc-desktop/tests/carrier-state-per-facility.test.mjs`

### Task C2: the carrier panels show which carrier, and offer the others held

**Files:**
- Create: `crc-desktop/app/public/js/panels/efsp/carrier-focus.js` (choices: the carriers whose Facility the controller
  acts at, else every carrier; the focus is the picked one in the choices, or the only choice, else null)
- Create: `crc-desktop/app/public/js/panels/efsp/carrier-picker.js` (a header select, shown only with two or more choices,
  nothing preselected; "pick a carrier" while none is)
- Modify: `carrier-send.js`, `carrier-checkin.js`, `label-menu.js`, `marshal-panel.js`, `carrier-panel.js`,
  `carrier-map-panel.js`, `carrier-management-panel.js`, `airspace-layer.js`, ATO import's acting TAC_C2 (a choice)
- Test: `crc-desktop/tests/carrier-focus.test.mjs`

### Task C3: the approach lanes come from the topology

**Files:**
- Modify: `crc-desktop/app/public/js/panels/efsp/facility-topology.js` (`feedOrder(facilityId, role)`, the server's rule;
  `approachButtonsOf(facilityId)`)
- Modify: `carrier-menu-rules.js` (lanes passed in; labels `APP <letter>`), `marshal-board-model.js` (buttons and lanes
  passed in), `marshal-picture.js` (lane letters A, B, ... by feed order), `marshal-panel.js`
- Test: extend the existing `carrier-menu-rules`, `marshal-board-model`, `marshal-picture` tests

### Task C4: the scan's pending list, docs

- `crc-sync/tests/no-position-ids.test.mjs`: every slice-5 entry leaves PENDING.
- `docs/wip/DES-ROLES.md` "Slice 5 is done"; `docs/efsp-briefing.md`; `infra/RUNBOOK.md` "Adding a carrier".

## At the end

Both unit suites, `npm run freeze` (re-record with `freeze:update` if the carrier view's `facilityId` moves a golden,
own commit), `soak:selfcheck` if `efsp-ws.js`/`wire/**` changed, the carrier e2e specs (`carrier-map`, `l17-carrier`,
`marshal-board`) sharded at most 2 lanes.
