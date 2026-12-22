# State model: handoff for stage 4 (alerts and add-ons)

Written 2026-12-15 at the end of stage 3 (`STATE-MODEL-PLAN-S3.md`). Self-contained: a fresh session starts here.
Supersedes `STATE-MODEL-S3-HANDOFF.md` and `STATE-MODEL-S3-FINISH-HANDOFF.md`; §3 of the first (the wire) is still the
description of every message and frame but `flight-suggest` / `flight-suggestions`, which came with stage 3.

Read first: ADR 0177 (the model), ADR 0178 (the client), `DES-STATE-MODEL.md` §5.5, §6.3, §6.4b and §12,
`../strip-commands.md` (the typed words), `../parallel/decisions.md` H193–H290 (every ruling, newest last).

**Done 2026-12-16: airspace** (ADR 0183, `DES-AIRSPACE.md`, `AIRSPACE-PLAN.md`; the SOT's half, ADR 0182, is merged into this branch).
The human's own try-out of it is still open.

**Try-out round 2, built 2026-12-16, NOT COMMITTED** (59 files and this one in this worktree; the human has not said to commit):
H301-H305 in `decisions.md`: `X E`, `ENT` only by the area's own Positions, OPS files plans and works no strips, bays in
flight order, the next Position in the `⋯` menu. Tests: crc-desktop 772 pass; crc-sync 1733 pass, 1 fail (the timing test
"an attempt that never reaches READY is abandoned", passes alone 3 of 3); Playwright `strips-walk strips-command-line
strips-popups airspace-walk smoke` 21 pass, with `--workers=1` (two workers on the one server fail). Not run: freeze,
soak, the other specs.

**2026-12-18:** the human's try-out of airspace and round 2 is OK. H306 (the using agency is the area's own, never OPS by
role: code already so, tests and docs added) and H307 (a prohibited area always has a row for its using Position, option A)
BUILT and committed; crc-sync 1739 and crc-desktop 773 pass, Playwright `airspace-walk` 5/5. Not pushed since the
backup at `0191e230`.

**2026-12-18, the openAIP round** (ADR 0185, H308-H310, `DES-OPENAIP.md`): a Center per FIR (ten Facilities, `CENTER`
renamed `ANKARA`), their areas built by `tools/fir_outlines/` and put by `sot/tools/import-outlines.ts`, H284 built.
Committed and pushed (`65f869bd`); the production import and the nine ACC frequencies are human-run runbook steps.

**2026-12-21, the alerts** (ADR 0186, `STATE-MODEL-PLAN-S4-ALERTS.md`, rulings in its ledger): CA/MCI, LA with the
approach path monitor, ASDE-X runway safety, ARV, ATPA, ERAM field B, the received code, the duplicate beacon, the
airspace probe, the scope lists. BUILT and committed on `sm-s3`, not pushed. Open: LTAG's taxiway lines (the human runs
`terrain:surface`), the human's walk-through.

**Next, as offered to the human 2026-12-18 (no answer yet; ask, recommend A):**
A. Their try-out of the openAIP round in CRC: a local stack with the outlines imported
(`/home/nklx/dev/personal/openaip-cache/fir-outlines-Syria.json`, `import-outlines.ts --replace` the hand Center); one
controller holding LTAG tower and ANKARA `CTR` (two Facilities, never clicked through); Incirlik departures toward Syria
go to `DAM`, toward Cyprus to `NIC`; approach empty, the release comes to the Center (H284).
B. Talk the alerts through (§3), then plan and build one group at a time.
C. v2.6.0: merge `sm-s3` to `main`, rehearse the state conversion, the airspace move and the outlines import on a copy of
production's state, release.

**Start here:** the rest of stage 4 has no plan yet, and none is to be written before **the human has talked the alerts and the add-ons
through with you** (their words, 2026-12-15). It is many small things, not one: agree what and in which order, then plan
and build them one group at a time (§3). A group that shows something new on a strip or the scope starts with a clickable
mockup or the try-out, not with a text.

## 1. Where it is

- Branch `sm-s3`, worktree `../sourcedcs-sm3`, cut from `sm-s2`. Pushed once as a backup (at `0191e230`), **not merged to `main`**, and `main` has
  moved on: both sides changed `CLAUDE.md`.
- Wire protocol 11, unshipped. Every change until v2.6.0 shares it (`npm run wire:record` says if a bump is needed).
- The human tried stage 3 on 2026-12-15 and said it looks good.
- The final review of stage 3 was a self-review (the human's rule: no subagents).

## 2. What stage 3 built

- **Server:** `src/flight/suggest/` (the words valid now, each dry-run on the engine), the five-rule grammar
  (`src/flight/grammar/`, H285, H286), a CHOOSE answered with whole entries, the runway refused while it is not open
  (3-3-2), the cleared route on the lateral fact (effect row 33), sections and create rights in the topology.
- **Client:** `app/public/js/panels/flight/` (ADR 0178 has the module list), the scope's relation to a contact
  (`atc-relation.js`), the route line of the selected strip.
- **The guard:** `crc-desktop/tests/flight-client-no-rules.test.mjs`: no fact state and no typed word outside the display
  maps. An alert's words go into a display map too; which alert stands is the server's.
- **The try-out:** `npm run try-out` in crc-desktop: its own servers, aircraft that do what their strip says, a played
  Center. Use it for every group's gate.

## 3. What stage 4 builds

Each alert is a pure function over facts, relations and the world, and lands on the field of the fact it checks (DES §6.3).
`src/flight/alerts/` does not exist yet. `alerting.json` still has the old sections (`conformance`, `airspaceEntry`,
`tofiRegime`, `handoff`), read by nothing.

| group | what | where it was cut |
|---|---|---|
| Separation | CA/MCI exemptions for MARSA, formation, visual separation, authorised participation | `flight-runtime/adapters/track-control.js` `EXEMPTIONS` answer none; an ATC session has no SUPPRESS for a conflict alert; its refusal shows only on the FREQUENCIES panel |
| Conformance | altitude and route against the track | `app/tickers.js`, the geojson tag |
| Airspace | the predictive airspace conflict, the no-permission alert (inside or about to be, without `airspaceEntry`) | ask `src/airspace/areas.js` what is hot and who is inside, `flight/airspace-reads.js` who may enter |
| Control and time | handoff not accepted near the boundary, not checked in, control uncovered, void time passed, EFC and clearance limit, time chains | DES §6.3 |
| Runway | who closed it and why, inspection, the active runway from the wind, the runway change; ATIS reads it | `app/sim-wiring.js`; the place's fact has only its state |
| SFA | the pool and its frequency on a flight (the PAR scope is back: ADR 0190, `src/par/`, v2.6.0) | `efsp/index.js`; FREQUENCIES offers ADD SFA only to a Facility that already has an SFA record, so a fresh SOT needs the snapshot to say who has a pool |
| Numbers | METRICS panel, traffic counts | `GET /api/server/resources` still answers |
| The rest | alert scramble, stereo routes as entries, surveillance hints | `stores.js`, `stereo-routes.js` |

The old guide, `../archive/efsp-usage-guide-old-model.md`, says what each of them did for a controller. It describes
the old Board: take the behaviour, not the design, and check the FAA text first.

Carrier, then tactical, come back later as their own machines (H204); nothing feeds the carrier logic left in
`surveillance/identity.js`.

## 4. Answered by the human at the end of stage 3 (2026-12-15), built

`TAC 05` for a TACAN approach (H287), `LD 05` for cleared to land (H288), no `CW` for a Position the same controller holds
(H289), several actions on one line (H290, `STRIP-LINE.md`). **`sm-s3` stays unmerged until v2.6.0**: production's state files need converting first.

## 5. Promised or noted, not started

- **Drag as a handoff**, "keep it as a note": a strip dropped on another own Position's section is that Position's word.
  Only offered targets light up, the strip lands where its facts put it, one with no target cannot be lifted.
- `E ILS` (expect an approach) needs a new kind in the engine.

## 6. Small things known and left

**Closed 2026-12-18** (the human: "small open items you can close now"), each with its tests, committed on `sm-s3`:
- `60` is refused naming the three digits it takes (`altitude in three digits: 060`); a shorter number is no altitude,
  since STARS and ERAM take three digits and a runway is two (`ILS 05`).
- APRT draws a facility file's runway end on its surveyed true heading (`/api/magnetic/to-true?runwayEnd=LTAG/05`).
- A late answer closes only the popup it was sent from (`closePopup(handle)`).
- A PTT key that types nothing (F-keys, ScrollLock, right Ctrl, …) keys the radio from the command line; a key that
  types (letters, digits, Space) is still the line's.
- `DCT LTAG`: a direct may go to an airport (`isAirport`, 4-4-6); it never trims the route.
- `C LTAG VIA KEMER` and `C KEMER VIA TARSU HFR` are one clearance (4-2-1 a, b); `C LTAG` on a flight with no clearance
  is the clearance to that limit, as filed; with one standing it amends the limit, as before.
- `AP` (an FC along a route) while 4-7-4 restricts the change is the offer alone, the frequency waiting for the accept
  (M15's rule from the sender's side, effect row 13); a send that stands is still refused.
- No approach clearance on the ground (4-8-1): `ILS 05` on a parked flight is BAD_TRANSITION.
- Two undos in a row over one fact: the second goes on when everything since was an undo or undone
  (`undo-pick.js undoneSince`); a real later entry still supersedes (H95), versions still only grow (H226).
- `VS`, `MARSA`, `FLW`, `FORM` are offered whole with the three nearest callsigns, besides the open word.
- `FC X` that changes only the frequency (no route, or Center before a radar target, H212) says so on the strip line:
  the ack's `note`, "frequency only, no handoff to X" (`flight-runtime/wire/entry-notes.js`).

**Still open:**
- `E ILS` (expect an approach, 4-7-10) needs a new value on the lateral fact and a head shared with `E <alt>`: a small
  design, not a fix.
- Drag as a handoff (§5), kept as a note by the human.
- Still open from stage 2: `STATE-MODEL-S3-HANDOFF.md` §4, "Deferred past stage 2", "Server gaps" and "Known limits"
  (without the clearance limit `<ICAO>`, built as `C <ICAO>`, and APRT's heading, fixed above).

## 7. After stage 4

Stage 5 is release readiness: the soak on the flight wire, the freeze goldens from the scenario format, the checks on a
copy of production's `state/`. Stage 6 is piece 1b (pickups) on the new model, then v2.6.0. The list of release checks is
`STATE-MODEL-S3-HANDOFF.md` §5, still valid; of its Playwright point, the whole suite ran at the end of stage 3.
