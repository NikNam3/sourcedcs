# Handoff: state model, stage 2 (start here in the next session)

Written 2026-12-07 at the end of stage 1. The human relaunches to save cache; this file is all the next session
needs besides the files it names.

## Where stage 1 stands

- **Built** on branch `sm-s1` (worktree `/home/nklx/dev/personal/sourcedcs-sm1`, from `v26-p1` d1404dd0). Nothing
  pushed, nothing merged. `v26-p1` still holds piece 1 (plans post by adaptation, ADR 0175), not merged either.
- **What it is:** pure machines under `crc-sync/src/flight/`, wired to nothing. The layout, one line per file, is in
  ADR 0176 ("Module layout"). 13 flight facts, 3 place facts, `separation` computed, 6 relations, requests, `may`,
  the effects table (26 rows), the engine (`apply`, `undo`), the grammar router and the scenario runner.
- **Tests:** `cd crc-sync && nice -n 19 node --import ./tests/helpers/isolate-state.mjs --test tests/flight-*.test.mjs
  tests/no-position-ids.test.mjs tests/no-require-time-config.test.mjs tests/no-own-sim-time.test.mjs`: 228 pass
  (2026-12-07). Ten FAA walks in `tests/flight-scenarios/*.json`, none pending. No file in `src/flight/` is over 300
  lines (the largest, `requests.js`, has 194).
- **Docs:** ADR 0176 (accepted; the old model runs until stage 5). `DES-STATE-MODEL.md` has the status "stage 1
  built", the build's rulings folded in and the corrected cites (§13). `docs/parallel/decisions.md` has **H214** (the
  human's) and **H215–H229** (the supervisor's rulings of the build, each with its FAA cite).
- **Ledger** (not in git, `.superpowers/` is excluded): `sourcedcs-sm1/.superpowers/sdd/STATE-MODEL-PLAN-S1/`:
  `progress.md` (rulings M1–M19 and why), `questions.md` (Q1–Q31, all ruled), `carry.md`, `task-*-report.md`.
- **Still owed for stage 1:** the end review (the human's rule: one review mid-way, one at the end). It gets the fix
  commits of the mid review (9de7abc1, 0fdbfac8, 10c79950, dbac83ba) and the deferred list below.
- **ADR number clash:** branch `perf-step2` also has a `docs/adr/0176-…` (perf tables). Whichever merges second
  renumbers.

## What stage 2 needs (DES §12 stage 2)

1. **Stores**: flight, relation and request stores that call `engine/apply.js` and `engine/undo.js`, persist with
   `record-io.js`, keep history (one item per entry with all its effects, H211) and issue ids. Start-up stays strict
   (ADR 0095): unknown data stops it with the file and the reason.
2. **The real `Lookups`** behind the interface the machines read (see below), from the new facility files, the
   airspace registry, the track picture and the place facts.
3. **Field descriptions** (DES §5.7) per flight and hat, recomputed on every change and a 1 Hz clock check
   (`engine/apply.js`'s recheck), sent as diffs. `grammar/index.js`'s `tokensFor(fact)` gives the tokens.
4. **The wire**: the new frames and deltas, one delivery path (as `WsHub#deliverEfsp` today).
5. **The facility file format** of DES §6.4 and the rewritten shipped files; its start-up checks (below).
6. **crc-sync as the second sender** of the SOT's `flight-plans.dd1801`, plan status only (H211, DES §5.9).

### The lookups stage 2 implements for real

Stage 1 fakes them in `crc-sync/tests/helpers/flight-lookups.mjs` (`fixtureLookups`, the Incirlik example). Each
answers null (or false, or `[]`) for what it does not know; a machine never guesses.

| Lookup | Answers | Source in stage 2 |
|---|---|---|
| `isPosition(id)`, `roleOf(id)`, `positionsWithRole(role)` | the Facility directory | facility files (`positionRoles`) |
| `staffed(id)` | someone holds or covers the Position | sessions, consolidation |
| `routes(from)` | the transfer routes from a Position | facility file `transfers` (and between Facilities, airspace owners, DES §6.4) |
| `isFix(name)` | a fix the reference data knows | reference data |
| `fieldOf(end)`, `runwayEnds(end)` | the field of a runway end; the ends of its runway | facility file fields, runway places |
| `fieldsOf(position)` | the fields a Position works | facility file |
| `towered(field)` | true / false, **null for a field it does not know** (effects row 7 relies on it) | facility file (`towered`) |
| `departureField(flight)` | where the flight departs | plan, surface |
| `runwayOwner(field)`, `movementAreaOwner(field)` | who writes runway and taxi entries | facility file `surface` |
| `releaseOwner(end)` | the receiver of departures on that end's route | facility file `release` |
| `releaseSwitch(end)` | AUTO / REQUIRED | the `releaseSwitch` place fact |
| `planTarget(flight)` | the Position the plan routes to | plan posting (ADR 0175) |
| `luawRules(field)` | night intersections allowed, points not visible | facility file |
| `daylight(field, now)` | DAY / NIGHT | `sun.js` with the field's position and the mission date |
| `track(flightId)` | the correlated track (position, altitude, final distance, turn) | the radar picture |
| `inAirspace(flightId, area)` | containment | the airspace registry |

## Deferred and noted for stage 2 (from the ledger)

- **FAF for speed** (5-7-1: "inside the final approach fix on final or a point 5 miles from the runway, whichever is
  closer"): `SPEED_INSIDE_5NM` ignores the FAF; add a `fafNm` to the track lookup. 5-7-1 also bars a speed in a
  holding pattern and at or above FL390 without pilot consent: no refusal code yet (`facts/speed.js` head).
- **Aircraft category**: `FREQ_CHANGE_RESTRICTED` keys on `aircraft.military` only; 4-7-4 is for single-piloted
  turbojets and 3-9-3 b 2 excludes transport and cargo types. Narrow it when `aircraft` gains a category.
- **GROUND list twice**: `facts/clearance.js` copies `facts/surface.js`'s GROUND (export it from surface).
- **A world `landed` with no landing clearance** has no landing type or runway end, so effects rows 4 and 6 (radar
  service, plan close; 5-1-9 b) do not fire. Give the event the end, and treat it as a full stop once the track stops
  on the runway.
- **Ids are drawn on refused entries too**: the store issues ids; replays must replay refusals.
- **CHOOSE must be resolvable**: the facility file check must refuse two routes between the same Positions that no
  typed word tells apart (`route-pick.js` head).
- **A PROHIBITED area** starts COLD in `suaStatus`; the store makes it HOT when it creates the place (73.13; sua-status
  head).
- **Participation `leftArea`** (ending a participation when the flight leaves the area) waits for the containment
  lookup (H216).
- **Clearance limit `A<ICAO>`** is a shape check only; the destination is filled from the plan; needs an airport
  lookup.
- **Q12 a converted entries skip `checkRunway`**: revisit if a runway-crossing request on `surface` arrives.
- **The receiver's own `FC Y` while the flight is SENT to it** does not count as its check-in (the replace path comes
  alone); the explicit `CI` works.
- **Not modelled or walked**: 3-9-6 same-runway separation (LUAW behind a landed flight still rolling out passes);
  3-9-4's not-visible and night-intersection refusals are unit-tested, not walked.
- **Scenario fixtures** must not name records like `nextId`'s output (`f3`).
- **For the human to check** (supervisor rulings with a cost): H218 (joint use needs the area released to the
  controlling agency; the mid review asked for the human here) and H229's contact-approach exemption.
- A stale header cite: `facts/emergency.js`'s head comment reads "7700, 7500: 10-2-5, 5-2-4"; its cites table is right
  (`10-2-5 e; 7700: 5-2-3; 7500: 5-2-5, 10-2-6`).

## Later stages (DES §12)

3 client (generic strip, command line, sections, request chip); 4 alerts and add-ons onto facts; 5 cut the old model
(full suites, freeze goldens re-recorded, soak, Playwright; one wire bump; fresh start, H201); 6 piece 1b (pickups),
then v2.6.0. The openAIP round delivers the jurisdiction areas cross-facility handoffs need (DES §6.5).

## The human's standing rules for this work (memory has the why)

- Every subagent on **Opus**; at most **4** at once; a **questioning agent** beside the lanes and this session as
  **supervisor**. Questions for the human go in plain chat text (lettered options, a recommendation), never the
  AskUserQuestion dialog.
- **Lanes run no gates**: a lane runs only the test file it is writing; the supervisor runs the wider tests and fixes
  failures itself. `nice -n 19` on every run.
- Small jobs: **one review mid-way and one at the end**, not per task.
- FAA text first (7110.65BB, AIM, P/CG, 7210.3), then the human's rulings; old ADRs do not bind. Argue back with the
  text when a ruling looks wrong. faa.gov answers plain `curl` (no browser user agent).
- Cleanest decision, not cheapest. No god files (split before ~300 lines). No literal Position ids, roles or Facility
  ids in `src/**`.
- Commit per task; **never push, never merge** (a push to `main` deploys; the human merges and approves deploys).
