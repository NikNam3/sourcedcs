# State model stage 4 (alerts, the FAA way) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task
> (the human ruled: no subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** crc-sync raises the alerts the FAA's own systems raise (STARS, ASDE-X, ERAM/EDST) and crc-desktop shows them
the way those systems show them. Nothing else alerts.

**Architecture:** Every alert is a pure function over the radar picture, the flights' facts and relations, and the
facility directory (DES §6.3). One server folder, `crc-sync/src/alerts/`, holds one file per alert kind, the shared
audience rule (who sees it) and the shared per-Position suppression, both lifted out of today's `conflict-alert.js`.
One frame, `efsp-alerts`, carries every scope alert as a list of `{ id, kind, ... }`. What belongs to flight data
(ERAM's altitude field, the received code, the airspace probe) rides on the flight wire's session view, never in the
alert frame. The client draws; it decides nothing (H197).

**Tech Stack:** crc-sync: Node CommonJS, `node --test`. crc-desktop: native ES modules, MapLibre, plain DOM, Playwright.

**Spec:** `docs/wip/STATE-MODEL-S4-ALERTS-RESEARCH.md` §5 (the ruling, 2026-12-18: "exactly like the FAA does it";
2026-12-19: "all as the FAA does it": no safety alert on a strip, the missing data is added the way the FAA has it).
The approved screen is the canvas "CRC alerts, stage 4 mockup", board "The FAA way" (read it for behaviour, never
import it). FAA text: JO 7110.65BB 2-1-6, 3-6-4, 5-2-3..5-2-15, 5-5-4, 5-13-1/2, 5-14-6..9, 9-3-2, 13-1-1/2; JO 7210.3
8-2-4/5, 10-3-8, 12-6-7/8/12; P/CG ATPA, SAFETY LOGIC SYSTEM ALERTS; JO 7360.1 Appendix A; TC-17-61 Appendix F.

## Global Constraints

- Branch `sm-s3`, worktree `/home/nklx/dev/personal/sourcedcs-sm3`. No subagents. No push without being asked.
- FAA text decides. Every alert file cites its paragraph; every number that is site adaptation in the FAA's systems is
  marked `SOURCE-DEFINED` in `config/alerting.json`'s `_comment` and in the code.
- An alert that cannot be computed (no terrain cache, no glidepath for the end, no CWT for the type) is not raised and
  never guessed. Where the FAA shows that a function is off, we show it (the list header's `LA OFF`).
- Sound comes later (human, 2026-12-15): acknowledge ends the flashing now and will silence the tone then. Each alert
  record carries `audible: true|false` so the sound work only reads it.
- Dark cockpit: nothing on screen for a normal flight. Red is a safety alert, yellow ATPA's caution and MF, white the
  code marks, amber only the strip's probe mark.
- No safety alert on a strip, no explanation text in the UI (tooltips allowed).
- One job per file, split before ~300 lines. N fields, runways, Facilities and hats: no default, no first match.
- No quoted Position id, role, Facility id or fact-state outside the display maps (`no-position-ids`,
  `flight-client-no-rules`).
- DOM with `createElement`/`textContent`; no cycle in the module graph; nothing on `window`.
- Wire protocol stays 11 (unshipped): `cd crc-sync && npm run wire:record` after each wire change.
- Tests: `nice -n 19`, only the named files per task; both unit suites, the freeze suite and Playwright (2 lanes) once,
  in the last task.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Duplication check (searched 2026-12-19)

| New piece | What exists | Decision |
|---|---|---|
| alert folder, per-kind files | `src/conflict-alert.js` (411 lines: prediction, roles, formation recognition, suppression, delivery) | split it into `alerts/`: prediction and roles stay CA's, suppression and audience become shared. No second monitor class |
| who sees an alert | `flight-runtime/adapters/track-control.js` `controlPositions` / `flightControlOf` (ADR 0147) | reused as is; `alerts/audience.js` adds only the tower LC for the runway kinds, read through `directory.runwayOwner` |
| per-Position suppress | `ConflictAlertMonitor.setSuppressed`, `ws-hub.js` `efsp-conflict-suppress`, client `conflict-suppress.js` | generalised to every kind by alert id (`efsp-alert-suppress`); the old message goes |
| acknowledge | client `atc-scope.js` `_atcAcked` (`ACK_CONFLICT`, `ACK_EMERGENCY`) | kept: acknowledge is per display in STARS. Extended to every red kind; the time-limited flash added |
| formation / MARSA inhibit | `conflict-alert.js` formation recognition by distance (H207 says it goes); `conflictAlertExemptions()` stubs | removed; `alerts/inhibits.js` reads the `formation` and `marsa` relations (`flight/relations/`) |
| runway occupancy | `track-geometry.js` `onRunway`, `finalNm`; `runway-checks.js` (the clearance-time checks); `world-reads.js` `runwayStatusOf` | reused. ASDE-X watches the picture, `runway-checks.js` refuses a clearance: different moments, both stay; both read the same geometry and status |
| glidepath geometry | `surveillance/par.js` (pure, only its test uses it while the PAR panel is gone) | the approach path monitor uses `track-geometry.js`'s along-final distance and one new `glidepathFt()` there; `par.js` moves onto it when the PAR panel returns (not in this plan) |
| terrain floor | `terrain.js` `elevationAt` (the DCS cache, ADR 0133) | reused; LA samples it, nothing new reads DCS |
| wake category | `efsp/aircraft-data.js` `WAKE_BY_TYPE` (ICAO L/M/H/J, Block 3) | ATPA needs the FAA's CWT (TBL 5-5-2): a sibling table `efsp/aircraft-cwt.js` keyed by the same designators; Block 3 keeps ICAO (H134) |
| special codes | `efsp/us-special-codes.js` (7400, 7777 listed); `surveillance/transponder.js` `EMERGENCIES` (7500/7600/7700 only) | `EMERGENCIES` gains 7400 (LL) and 7777 (MI); one table, no copy on the client |
| received code | `track-label.js` `receivedCodeText` (line 3 already) | reused; it flashes white now. Strip field E uses the same function |
| duplicate beacon | none (`world-reads.js` `codeHeldBy` is about assigned codes) | new `surveillance/duplicate-beacon.js` over the reported codes |
| strip marks | `panels/flight/strip-marks.js` (NOBODY, RADAR LOST, MIN FUEL…) | the probe mark is added there; the emergency marks stay (facts, not alerts) |
| airspace probe | `flight/airspace-reads.js` (`fits`, `entryProblem`), the `airspaceEntry` relation, `airspaces` reader | reused for "may it be there"; the probe adds only the prediction along the cleared path |
| scope lists | none (the client has no STARS list) | new `scope-lists/` folder; the ASDE-X box is a third list there |
| map drawing | `geojson.js` (863 lines) | not grown: octagons and ATPA cones go in a new `geojson-alerts.js` |
| `alerting.json` | sections `conformance`, `tofiRegime`, `airspaceEntry`, `handoff` unread since the rework | removed; new sections per kind |
| client SAA and conformance tags | `atc-scope.js` `env.airspace` (SAA), `env.conform` (ADR 0058), fed by nothing now | removed |

## Review Focus

1. A controller suppresses a CA at one Position while also holding a second hat where it shows: it is gone at the
   first only, back at neither while the pair alerts, and a new alert after the pair stopped alerting shows again.
2. Two DCS wingmen joined into one formation flight never alert against each other, before and after the join; after a
   split they do. MARSA participants likewise (Task 4).
3. An arrival on short final with a departure in LUAW on the same runway: the ASDE-X box shows at every LC Position of
   that field (a consolidated LC included) and nowhere else; the octagons sit on both targets (Task 12).
4. No terrain cache for the theater: no LA, `LA OFF` in the list header, no error per tick (Task 15).
5. ATPA with a type that has no CWT: that pair is not monitored and nothing is drawn; the others still are (Task 19).

## File structure

**crc-sync, new (`src/alerts/`):**

| file | job |
|---|---|
| `index.js` | `createAlerts(deps)`: runs each kind's `find` per tick, keeps the suppressions, composes `efsp-alerts` |
| `audience.js` | who an alert is shown to: track control (ADR 0147), plus the field's LC Positions for runway kinds |
| `suppression.js` | per alert id, per Position, mission-time stamped; lasts as long as the alert (from `conflict-alert.js`) |
| `inhibits.js` | pairs never compared: one flight's tracks, formation members, MARSA participants; per-target inhibits (ASDE-X, LA) |
| `conflict.js` | CA/MCI prediction and pair kind (from `conflict-alert.js`) |
| `conflict-roles.js` | TRACKED/UNTRACKED roles, the MCI floor and Class D inhibit (from `conflict-alert.js`, `app/monitors.js`) |
| `low-altitude.js` | LA, the general terrain monitor (MSAW) |
| `approach-path.js` | LA's approach path monitor on final |
| `runway-occupancy.js` | per runway: who is on it, arriving, departing, taxiing onto it (from the picture and `surface` facts) |
| `runway-safety.js` | the ASDE-X cases over the occupancy, one alert per case and runway |
| `runway-layout.js` | which runways converge or intersect, which taxiway a landing lines up with (from the directory) |
| `arrival-runway.js` | ARV: aligned with a runway other than its assigned one |
| `atpa.js` | leader/follower per final, predicted separation at the threshold, CAUTION and WARNING |
| `wake-minima.js` | TBL 5-5-2 by CWT, and the 5-5-4 radar minimum |
| `airspace-probe.js` | per flight: the first active airspace it may not enter that its cleared path reaches within the look-ahead |

**crc-sync, new elsewhere:** `src/efsp/aircraft-cwt.js` (CWT by designator, JO 7360.1 App. A),
`src/surveillance/duplicate-beacon.js`, `src/flight-runtime/wire/altitude-mark.js` (ERAM field B's character).

**crc-sync, changed:** `app/monitors.js` (calls `createAlerts`), `ws-hub.js` (the frame and `efsp-alert-suppress`),
`efsp/wire/kept-frames.js`, `flight-runtime/adapters/track-control.js` (stubs go), `flight-runtime/track-geometry.js`
(`glidepathFt`, `alongFinalNm` exported), `flight-runtime/wire/session-view.js` (mark, received code, probe),
`flight/effects/runway-checks.js` (LUAW while LC is combined), `facility/schema*.js` (runway width, glidepath,
taxiways), `surveillance/transponder.js`, `surveillance/presentation.js` (`ssr.duplicate`), `config/alerting.json`,
`config/efsp-facility-incirlik.json`. **Deleted:** `src/conflict-alert.js`.

**crc-desktop, new (`app/public/js/`):** `scope-lists/alert-list.js` (LA/CA/MCI), `scope-lists/coast-list.js`
(Coast/Suspend), `scope-lists/runway-box.js` (ASDE-X alert message box), `scope-lists/list-frame.js` (the shared
draggable list frame), `geojson-alerts.js` (octagons, ATPA cones), `panels/efsp/alert-suppress.js` (replaces
`conflict-suppress.js`).

**crc-desktop, changed:** `panels/efsp/alerts-state.js` (any kind), `atc-scope.js` (line 0, flash, acknowledge),
`track-label.js` (line 2 `DB`, line 3 ATPA distance, white flashing code), `panels/track-panel.js` (suppress, inhibit),
`panels/flight/fact-text.js` (field B, field E), `panels/flight/strip-marks.js` (probe), `strips-panel.css`.

**Docs:** ADR 0186 "Alerts as the FAA's systems raise them"; `docs/efsp-usage-guide.md` (the alerts section);
`docs/efsp-briefing.md` (state).

## Data (the FAA's own, added where we lack it)

| Data | FAA source | Where it goes | Filled for |
|---|---|---|---|
| CWT per aircraft type | JO 7360.1 Appendix A | `efsp/aircraft-cwt.js`, every designator `WAKE_BY_TYPE` knows (guard test) | all types |
| runway width | the airport's published runway data | facility file, `runways[].widthFt` (required) | LTAG, Konya fixture |
| glidepath per end | the published approach (GPA, TCH) | `ends[E].glidepath { angleDeg, tchFt }` (optional: none, no APM) | LTAG: 05 and 23 both 3.00° / TCH 50 ft (the ILS charts, answered 2026-12-21) |
| taxiway centrelines | the airport diagram | `fields[F].taxiways[] { id, widthFt, line }` (optional: none, no taxiway-landing alert) | LTAG: **open point B** |
| threshold elevation | DCS's terrain cache (ADR 0133), not a file | read through `terrain.elevationAt` | every end |
| final approach course | the end's `headingTrue` (exists) | unchanged | LTAG has it |

Other fields join by their facility files; nothing is shipped for a field without a tower.

## Task order

The agreed order: (1) STARS display and acknowledge/suppress, (2) ERAM strip fields and beacon marks, (3) ASDE-X, ARV
and the LUAW refusal, (4) LA with the approach path monitor, (5) the airspace probe, (6) ATPA. The shared server
skeleton comes first because every group stands on it.

### Part 0: the skeleton

**Task 1: split `conflict-alert.js` into `alerts/`, behaviour unchanged.**
- [ ] Move prediction to `conflict.js`, roles and the MCI floor/inhibit to `conflict-roles.js`, suppression to
  `suppression.js` (keyed by alert id), delivery to `audience.js`; `index.js` runs CA as its first kind.
- [ ] `app/monitors.js` builds `createAlerts`; the ticker calls `alerts.tick()`.
- [ ] Tests: the existing `conflict-alert*.test.mjs` move to `alerts-conflict*.test.mjs` unchanged in substance; green.
- [ ] Commit `refactor(crc-sync): conflict alert into alerts/, one kind of many`.

**Task 2: one alert list on the wire.**
- [ ] `efsp-alerts { alerts: [{ id, kind, tracks, flights, shownAt, suppressedAt?, audible, ...kind fields }] }`;
  `efsp-alert-suppress { alertId, suppress }` replaces `efsp-conflict-suppress` (refusal codes unchanged).
- [ ] Client `alerts-state.js` keyed by kind; `alert-suppress.js` replaces `conflict-suppress.js`; the track panel
  calls it.
- [ ] `npm run wire:record`. Tests: `ws-hub-alerts`, `alerts-state`, `alert-suppress`, `wire-protocol`.
- [ ] Commit.

**Task 3: `config/alerting.json` rewritten.** Drop `conformance`, `tofiRegime`, `airspaceEntry`, `handoff`. Sections
`display { flashSec }`, `conflictAlert` (unchanged values), `lowAltitude`, `approachPath`, `runwaySafety`,
`arrivalRunway`, `atpa`, `airspaceProbe`, each value with its source in `_comment`. `checkLayerKeys` refuses the old
keys in a `state/` layer; before v2.6.0 read prod's `state/alerting.json` (read only) and tell the human if it exists.
Tests: `tuning-defaults`, `alerting-config`.

**Task 4: relations inhibit, formation recognition goes (H207).** `inhibits.js`: tracks bound to one flight, the
tracks of a `formation`'s members (the member identities the relation stores; check at build that they name the
tracks, else bind them), the flights of a RECORDED `marsa`. Delete `formationMembers`, `formationLateralNm`/`VerticalFt`
and the `conflictAlertExemptions` stubs. Tests: `alerts-inhibits` (join, split, MARSA record and terminate).

### Part 1: the STARS display (group 1)

**Task 5: line 0 the STARS way.** In `atc-scope.js`: `CA`, `MCI`, `LA`, `RWY`, `EM`, `RF`, `HJ`, `LL`, `MI` red;
`MF` yellow. Each flashes for `display.flashSec` from when this display first saw it, or until acknowledged, then
steady. A suppressed alert is not drawn at that Position (no grey tag). EM comes from the squawk or the flight's
`emergency` fact (DISTRESS, URGENCY); MF from `MINIMUM_FUEL`. `transponder.js` `EMERGENCIES` gains 7400 `LOST_LINK`
and 7777 `INTERCEPT`; `track-label.js` maps them. SAA and conformance tags removed. Tests: `atc-scope`, `track-label`,
`transponder`.

**Task 6: acknowledge and suppress.** A click on a track acknowledges every unacknowledged red/yellow item of it
(existing `_atcAcked`, extended). Suppress is the track panel's command (5-14-6 c.1) and needs no acknowledge first; a
restore brings it back. Tests: `atc-scope-click`, `alert-suppress`. Playwright: `alerts-ca.spec` (flash, acknowledge,
suppress, a second hat).

**Task 7: the LA/CA/MCI list and the Coast/Suspend list.** `scope-lists/list-frame.js` (title, rows, position kept in
the layout), `alert-list.js` (one row per alert shown here: kind, callsigns; `LA OFF` in the title when the server
says LA is off), `coast-list.js` (own tracks coasting at least 30 s: callsign, time). Both open from the map's view
menu and are on by default. Tests: `scope-lists`. Commit group 1.

### Part 2: ERAM flight data and the code marks (group 2)

**Task 8: field B's character.** `altitude-mark.js`: from the assigned altitude (vertical fact), the session's
presented Mode C and its trend: `C` within the tolerance, `↑`/`↓` toward it, `+` climbed through, `-` descended
below, `T` interim, `XXXX` no Mode C, `VFR/` for VFR. Tolerance `SOURCE-DEFINED` (200 ft, the scope's arrow). The
session view sends the character only (it changes rarely); the client writes `<assigned><char><reported>` with the
reported hundreds of the data block. Tests: `altitude-mark` (every character, a block altitude, a limit), `fact-text`.

**Task 9: received code on strip and scope.** Strip field E shows the received code beside the assigned one while they
differ (`receivedCodeText`); the scope's line-3 code flashes white until acknowledged. Tests: `fact-text`,
`track-label`.

**Task 10: duplicate beacon.** `duplicate-beacon.js`: a discrete code reported by two or more tracks of the picture
(shared codes excluded, `isSharedCode`); `presentation.js` sets `ssr.duplicate` only where the session may see the
code. Line 2 shows white `DB`. Tests: `duplicate-beacon`, `presentation`, `track-label`. Commit group 2.

### Part 3: the runway (group 3)

**Task 11: data.** Schema: `runways[].widthFt` required, `ends[E].glidepath` and `fields[F].taxiways` optional, each
checked (a taxiway line of at least two points inside the field). Fill LTAG's width; glidepath 05 `{ angleDeg: 3.00, tchFt: 50 }`
and 23 `{ angleDeg: 3.00, tchFt: 50 }` (open point A); taxiways per open point B. Konya fixture gets two crossing runways. Tests: `facility-schema`.

**Task 12: ASDE-X safety logic.** `runway-occupancy.js` classifies each track per runway from the picture (on the
runway segment, arriving within `runwaySafety.arrivalSec` of the threshold aligned with the end, rolling) and the
surface fact (LUAW, cleared for takeoff, taxiing with a hold-short). `runway-layout.js` precomputes per field which
runways intersect or converge (extended centrelines meeting within the field) and the taxiway lines.
`runway-safety.js` raises: arrival to a closed runway (`runwayStatusOf`), arrival to an occupied runway, two arrivals
to converging runways, arrival converging with a departure, departure on a closed or occupied runway, taxiing onto a
runway with an arrival or departure, landing on a taxiway (only with taxiway data). Record: `{ kind: 'RUNWAY', runway,
callsigns, text }`, shown to the field's LC Positions (`audience.js`), audible. Inhibits: per target (tower command,
the square), formation members (the `MIL` scratchpad's job), arrival alerts off at a Position for 3 minutes. Tests:
`runway-occupancy`, `runway-layout`, `runway-safety` (one per case and each inhibit).

**Task 13: the tower's display.** `geojson-alerts.js` draws the red octagon around each target of a RUNWAY alert and
the square around an inhibited target; the targets get full data blocks; `runway-box.js` lists runway / callsigns /
text. Acknowledge is a key on the box (the "silence" key). Playwright: `alerts-runway.spec`.

**Task 14: ARV and the LUAW refusal.** `arrival-runway.js`: a flight whose approach or landing clearance names end E,
aligned (`finalNm`) with another end within `arrivalRunway.volumeNm`; `RWY` red in line 0, shown by track control and
the field's LC. `runway-checks.js`: `luaw` refused `LUAW_LC_COMBINED` while the controller Primary at the field's LC
also works a Position whose role is not `LC` or `LOCAL_ASSIST` (7210.3 10-3-8; `staffing.hatsOf`). New refusal code
joins `REFUSAL_CODES` and `refusal-words.js`. Tests: `arrival-runway`, `runway-checks`. Commit group 3.

### Part 4: low altitude (group 4)

**Task 15: the general terrain monitor.** `low-altitude.js`: a flight with track control and Mode C whose present or
predicted altitude (`lowAltitude.lookAheadSec`) is below the floor: the highest terrain within `lowAltitude.radiusNm`
plus `lowAltitude.marginFt` (`SOURCE-DEFINED`: we have no MVA charts or obstacles). Not near the runway end it is
cleared to (the approach path monitor takes over), not for a flight on the ground. No terrain cache: no LA and the
frame says `lowAltitude: 'OFF'`. STARS's per-track LA inhibit, by the controlling Position. Tests:
`low-altitude`.

**Task 16: the approach path monitor.** `approach-path.js`: a flight aligned with an end that has a glidepath, between
its FAF (`fafNm`, else `approachPath.fromNm`) and `approachPath.toNm`, below the glidepath by more than
`approachPath.belowDeg` (`glidepathFt` from the threshold's DCS elevation plus TCH). Same `LA` tag. The reference is
the ILS glidepath, never the VGSI's (LTAG's charts: "VGSI and descent angles not coincident", PAPI TCH 79/67 ft). Both
numbers are `SOURCE-DEFINED` and must let a jet aiming at the threshold pass: it flies ~50 ft under the glidepath, about
0.4° low at 1 NM and 0.7° at 0.5 NM, so `toNm` is at least 1 NM and `belowDeg` well beyond 0.4° (never PAR's 0.5°
lower safe limit, a different job). A test flies that jet down the final and expects no alert. Tests:
`approach-path`. Commit group 4.

### Part 5: the airspace probe (group 5)

**Task 17: the probe.** `airspace-probe.js`: along the cleared lateral path (route fixes, direct, heading as a
straight line; none: the track's course) at the assigned altitude, within `airspaceProbe.lookAheadMin`, the first
active airspace (hot block, prohibited) the flight has no `airspaceEntry` for and needs one (`entryProblem`), widened
by 9-3-2's minima (3 NM, 6 above FL600; 500 ft, 1,000 above FL290). The session view sends `{ airspace, minutes }`
to the strip's holder; `strip-marks.js` shows amber `R2501 4 MIN`. Tests: `airspace-probe`, `strip-marks`. Commit.

### Part 6: ATPA (group 6)

**Task 18: CWT.** `efsp/aircraft-cwt.js` from JO 7360.1 Appendix A, every designator of `WAKE_BY_TYPE`; a guard test
fails on one without a CWT. Tests: `aircraft-cwt`.

**Task 19: ATPA.** `wake-minima.js`: TBL 5-5-2 (directly behind, on approach) and the 5-5-4 radar minimum.
`atpa.js`: per end with a final course, the tracks aligned within `atpa.volumeNm`, ordered by distance; for each
follower the required minimum (the larger of wake and radar) and the predicted separation when the leader is over the
threshold; CAUTION 45 s and WARNING 24 s before the predicted loss (P/CG ATPA). Record `{ kind: 'ATPA', leader,
follower, distanceNm, level }`, shown by the follower's track control. No CWT for either: not monitored. Tests:
`wake-minima`, `atpa`.

**Task 20: ATPA's display.** `geojson-alerts.js` draws the cone from follower to leader, yellow or red;
`track-label.js` writes the distance in line 3 of the follower's block in the same colour. Playwright:
`alerts-atpa.spec`. Commit group 6.

### Part 7: close

**Task 21: docs and the full gates.** ADR 0186; the usage guide's alerts section; the briefing's state; the module
graph and guard tests. Both unit suites, `npm run freeze` (update only where the frame changed, separately
committed), `soak:selfcheck` (ws-hub changed), Playwright on 2 lanes. Then the human's walk-through together.

## Open points (answer with the go)

- **A. Glidepath for LTAG 05 and 23. ANSWERED 2026-12-21** from the ILS charts: ILS 05 GS 3.00° TCH 50 ft, ILS 23
  GS 3.00° TCH 50 ft. (The charts' VGSI values, 3.00°/TCH 79 ft on 05 and 3.00°/TCH 67 ft on 23, are the PAPI's and
  not used. `par.json`'s `defaultGlideslopeDeg` 3.06 is not LTAG's ILS angle.)
- **B. Taxiway lines for LTAG.** (a) I trace the centrelines from the DCS map's coordinates (F10 or the mission
  editor) with the human checking them (best: the alert works the FAA way; costs a session of tracing). (b) Leave them
  out: no taxiway-landing alert, every other ASDE-X case works (no cost). (c) OpenStreetMap's taxiways (fast, but the
  real airport, not DCS's, and an outside source). Recommendation: (a), after the rest of group 3 works.
