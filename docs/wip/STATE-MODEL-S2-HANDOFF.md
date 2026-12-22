# Handoff: state model, stage 2 (start here in the next session)

> **Superseded (2026-12-08) by `STATE-MODEL-S3-HANDOFF.md`**: stage 2 is built; start there.

Written 2026-12-07 at the end of stage 1. The human relaunches to save cache; this file is all the next session
needs besides the files it names.

## Where stage 1 stands

- **Built** on branch `sm-s1` (worktree `/home/nklx/dev/personal/sourcedcs-sm1`, from `v26-p1` d1404dd0). Nothing
  pushed, nothing merged. `v26-p1` still holds piece 1 (plans post by adaptation, ADR 0175), not merged either.
- **What it is:** pure machines under `crc-sync/src/flight/`, wired to nothing. The layout, one line per file, is in
  ADR 0177 ("Module layout"). 13 flight facts, 3 place facts, `separation` computed, 6 relations, requests, `may`,
  the effects table (26 rows), the engine (`apply`, `undo`), the grammar router and the scenario runner.
- **Tests:** `cd crc-sync && nice -n 19 node --import ./tests/helpers/isolate-state.mjs --test tests/flight-*.test.mjs
  tests/no-position-ids.test.mjs tests/no-require-time-config.test.mjs tests/no-own-sim-time.test.mjs`: 232 pass
  (2026-12-07). Ten FAA walks in `tests/flight-scenarios/*.json`, none pending. No file in `src/flight/` is over 300
  lines (the largest, `fact-kit.js`, has 204).
- **Docs:** ADR 0177 (accepted; the old model runs until stage 5). `DES-STATE-MODEL.md` has the status "stage 1
  built", the build's rulings folded in and the corrected cites (§13). `docs/parallel/decisions.md` has **H214** (the
  human's) and **H215–H231** (the supervisor's rulings of the build and of its final review, each with its FAA cite).
- **Ledger** (not in git, `.superpowers/` is excluded): `sourcedcs-sm1/.superpowers/sdd/STATE-MODEL-PLAN-S1/`:
  `progress.md` (rulings M1–M19 and why), `questions.md` (Q1–Q31, all ruled), `carry.md`, `task-*-report.md`.
- **End review done** (2026-12-07, three reviewers): its fixes are on `sm-s1`; what it left for stage 2 is in the
  list below, marked "final review".
- **ADR numbers:** ours is **0177** (0175 is v26-p1's filed plans, 0176 is `perf-step2`'s perf tables). The pickups
  ADR that `V26-PLAN-1B.md` plans as 0176 takes **0178**.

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
| `towered(fieldId)` | `boolean \| null`: true / false, **null for a field it does not know** (effects rows 7 and 12 and the NOT_RELEASED check rely on it) | facility file (`towered`) |
| `departureField(flight)` | where the flight departs | plan, surface |
| `runwayOwner(field)`, `movementAreaOwner(field)` | who writes runway and taxi entries | facility file `surface` |
| `releaseOwner(end)` | the receiver of departures on that end's route | facility file `release` |
| `releaseSwitch(end)` | AUTO / REQUIRED | the `releaseSwitch` place fact |
| `planTarget(flight)` | the Position the plan routes to | plan posting (ADR 0175) |
| `luawRules(runwayEnd)` | `{ nightIntersections, notVisible }` for that end, or null | facility file |
| `daylight(field, now)` | DAY / NIGHT | `sun.js` with the field's position and the mission date |
| `track(flightId)` | the correlated track (position, altitude, final distance, turn) | the radar picture |
| `inAirspace(flightId, positionId)` | the flight is in the receiving Position's airspace (the IN_AIRSPACE trigger) | the airspace registry |

## First in stage 2: two findings parked at the end of stage 1

The final re-review (2026-12-07) left these open; stage 1 has no fix wave left, and the fixture has one field, so
neither bites yet. Fix them before facility files with two fields exist.

1. **Important — writer field for runway kinds** (`src/flight/writer-rules.js:70-73`, `facts/surface.js` `luaw`,
   `land`, `continue`). The flight's current runway decides the writing tower ahead of the typed one, and only
   `takeoff` refuses another field's runway. With two fields, LC (LTAG) can line up or land a flight on LTAN's runway and
   PAR (LTAN) is refused. Ruling (supervisor): the field of the runway the entry names decides the writer for every
   runway kind; `luaw` and `takeoff` on another field's runway than the one the flight is on are BAD_ARGS; `land` and
   `continue` may name another field's runway (a divert is cleared by that field's tower).
2. **Minor — the release backstop opens no request.** A CLEARED flight at a REQUIRED end is refused `NOT_RELEASED` at
   `CTO` (H231), but when it reached the queue before the switch was known no release request was opened, so the release
   owner must type `REL` unprompted. Stage 2's store opens the request when the switch becomes known (or the refusal
   names the release owner).

Build record of stage 1: `docs/wip/state-model-s1/` (the answered builder questions and the supervisor's ledger with
rulings M1–M19, F1–F4).

## Deferred and noted for stage 2 (from the ledger)

- **FAF for speed** (5-7-1: "inside the final approach fix on final or a point 5 miles from the runway, whichever is
  closer"): `SPEED_INSIDE_5NM` ignores the FAF; add a `fafNm` to the track lookup. 5-7-1 also bars a speed in a
  holding pattern and at or above FL390 without pilot consent: no refusal code yet (`facts/speed.js` head).
- **Aircraft category**: `FREQ_CHANGE_RESTRICTED` keys on `aircraft.military` only; 4-7-4 is for single-piloted
  turbojets and 3-9-3 b 2 excludes transport and cargo types. Narrow it when `aircraft` gains a category.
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
- **Picking the entry to undo** (final review 3 #5): DES §7 says the controller's own *last* entry on the flight;
  `engine/undo.js` undoes any item it is given and checks only supersession. The store picks the last one.
- **CHOOSE must be answerable** (final review 1 #5): with a hat working two fields and a flight with no
  `surface.runwayEnd`, `TX …`, `PRK`, `PAT …`, `GA` answer CHOOSE with the fields, and no word takes a field. Add a
  leading field word (`TX @LTAG A B`) or a CHOOSE answer path on the wire. The same holds for `FLW` and the pattern
  on a flight with no runway end: an arrival-field lookup would settle most of them.
- **`attest` is one Position** (final review 2 #7, 5-4-5 b, 5-4-7 a 2): when an agreed receiver and an APPROVED
  point-out must both approve, no single entry carries both, so the holder cannot change path or altitude. Make
  `attest` a list, or record approvals per request or relation.
- **IN_AIRSPACE to an outside agency** (final review 2 #10, H213): never met (no `receiving.position`), so control
  would be held for good. The facility check refuses `outside` routes with IN_AIRSPACE, or the trigger is defined
  over the agency's area.
- **Relation ends without a typed word** (final review 2 #12, DES §5.5): no grammar ends visualSep, follow or a
  participation (LEFT / RECALLED); an applied visual separation names its responsible Position for good. Add the
  words, or world ends when a flight lands or leaves.
- **A split copies the lead's `plan`** (final review 2 #15, Q10, H211): two ACTIVE records carry one plan. Decide
  whether a leaving element gets the plan or NONE before the SOT write-back exists.
- **A full-length departure point not visible from the tower** (final review 2 #16, 3-9-4): `luawRules` marks only
  intersections; add a per-end `departurePointVisible: false` to the facility format.
- **A missing place fact** (final review 1 #7): a place's facts are checked to fit its kind, but which places carry
  which facts (a runway end with no `releaseSwitch`) is the facility file's decision; its start-up check refuses a
  missing one.
- **Cites in test rows** (final review 1 #12, optional): the table helpers check a cite is non-empty, not that it
  names a paragraph, an H-ruling or `local`.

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
