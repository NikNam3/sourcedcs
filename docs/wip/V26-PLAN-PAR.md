# V26-PLAN-PAR: the precision approach radar on the state model (v2.6.0)

Written 2026-12-21 on `v26-par` (cut from `sm-s3` at `c4da3bc6`). Phase 1: the design and the build plan. Nothing here
is built; the human gives the go after reading it. The clickable mockup is `V26-PAR-mockup.html` beside this file.

Scope (the human, 2026-12-21): the PAR comes back for v2.6.0, reached by an ordinary transfer. **Out:** the single
frequency approach (ADR 0117's AP↔PAR SFA procedure), the carrier (H204), the METRICS panel, traffic counts, the alert
scramble, surveillance hints. Weather and the runway in use are the `v26-wx` branch's (`V26-PLAN-4A.md`): this plan
builds a seam for each and says where it is wired after that branch merges (§4.9).

ADR number: **0190**. Rulings and assumptions this plan makes are listed in §9 for the supervisor to number.

Sources read: ADRs 0112, 0116, 0117, 0123, 0130, 0139 (the old PAR), 0177, 0178, 0186; `DES-STATE-MODEL.md` §5.1,
§5.5–5.7, §5.10, §6.1–6.4b, §12; `docs/strip-commands.md`; `docs/glossary.md`; `decisions.md` H193–H310 (and H115, H116,
H134, H141, H153, H164 for the old behaviour); `docs/archive/efsp-usage-guide-old-model.md` §8L; the research files
`docs/parallel/research/live-test-faa.md` (Q1–Q3) and `release-and-par.md` (R6), `docs/wip/PANELS-DESIGN.md` §1;
the deleted code at `9f948698^` (server) and `e5271c7c^` (client).

---

## 1. What the PAR did for a controller (old model, behaviour only)

1. **Getting the flight.** AP handed an arrival to PAR by a drag or a "Hand off to PAR" button; the strip turned into
   PAR's FINAL strip "on final" in place. The final Bay held **one aircraft at a time**; a second handoff was refused.
   An unstaffed PAR was offered to AP as a hat (PAR → AP).
2. **The PAR panel** (PANELS → PAR), the PAR Position's own sensor: crc-sync measured the aircraft twice a second from
   DCS truth (not the 100 ft Mode C): range along the final approach course from the threshold, height above TDZE to the
   foot, elevation deviation (degrees and feet) and azimuth deviation (degrees) as the pilot sees them, ground speed,
   vertical speed, and the last 12 plots as a trail. Only the Position working the final was sent it.
3. **Two scopes** against range from touchdown (touchdown bottom-left, no pan): elevation (height in feet, the glidepath
   from TCH at the GPA, dashed lines +1° and −0.5°, the FAA lower safe limit, from DA outward) and azimuth (degrees only,
   course 0°, ±1° dashed, a fixed ±3° window, plots past the edge drawn on it). Wheel zooms range, Shift+wheel the height
   or the angle; autoscale follows the aircraft down to a 10 NM window; double-click resets.
4. **Colours, dark cockpit.** Grey while normal; the aircraft a magenta diamond with its trail; red outside the
   controller's tolerance above DA only (nothing coloured below DA); amber `NO PLOT` after 3 s with no new plot;
   orange-red scope with `NO ELEVATION DATA`/`NO AZIMUTH DATA` and the reason when a part had failed (no approach, no
   TDZE). Tolerances (above, below, azimuth) and autoscale were each controller's settings.
5. **The final heading.** `FIN HDG 049  HDG 054`: the heading that holds the course in the field wind at the aircraft's
   speed, and the aircraft's own, both magnetic, plus a small ±10° heading tick on the azimuth scope. No wind: `—`.
6. **Approach values** (H153: "there is not one number depending on the situation and weather the controller wants
   freedom here"): TDZE, TCH, DH and GPA per runway end, DA = TDZE + DH shown. Click, type, Enter; empty resets to the
   field's default; a set value underlined with the default in its tooltip, never amber. Held on the server, so every PAR
   scope and the measurement agree; only the PAR Position (or whoever held its hat) set them; kept across a mission load.
   With an empty final the header showed the approach the next aircraft would fly, so values could be set beforehand.
7. **Calls on the strip:** HDG and ALT fields (PAR amends AP's assignments); **Begin descent** (ends the assigned
   altitude, 5-12-3); **Cleared to land** (recorded that PAR relayed the tower's clearance); **Landed** (the strip went
   straight to GC, taxi-in, and freed the final); **Missed approach** (back to AP for another approach, climb-out
   heading and altitude first; or kept in PAR's missed-approach Bay).
8. **Alerts.** From the handoff on, no conformance alert on the flight (H164); after Begin descent, above DA, a
   `GLIDESLOPE` alert when more than 1° above or 0.5° below for 2 s: `GP ↓`/`GP ↑` on the strip, red text on the panel.
9. **Several finals.** With more than one aircraft on the controller's finals, their names above the header, click one to
   watch it; more than one airfield: a row to pick the approach.

## 2. What is left on `sm-s3`

| Where | What | State |
|---|---|---|
| `crc-sync/src/surveillance/par.js` (257 lines) | `measure`, `inCoverage`, `rangeAtDaNm`, `neededHeading`, `offsetPoint`, `trailEntry`, the wire key lists, `validateParApproaches` (old file format), `PAR_VALUE_LIMITS`/`validateParValue` (ADR 0130) | kept by H266, read only by `tests/par-geometry.test.mjs` |
| `crc-sync/src/surveillance/par-tuning.js`, `config/par.json` | sample 500 ms, trail 12, coverage 20 NM ±15° −1..+7°, apex 0.5 NM, `defaultGlideslopeDeg` 3.06 | read only by `tests/tuning-defaults.test.mjs` |
| `crc-sync/src/alerts/approach-path.js` (ADR 0186) | MSAW's approach path monitor: LA when more than `belowDeg` under the end's **ILS** glidepath (`ends[E].glidepath`, LTAG 05/23 3.00°, TCH 50) between the FAF and 1 NM; the threshold height from the terrain cache | live, runs for every flight on final, a PAR one too; not the PAR |
| `crc-sync/src/app/monitors.js`, `app/tickers.js` | comments only: "PAR … gone until stage 4" | `tests/flight-runtime-app.test.mjs` asserts no `par` ticker and that `surveillance/par-monitor.js` is not required |
| `crc-sync/src/efsp/authority/roles.js` | `ROLES.PAR` | live |
| `config/efsp-facility-incirlik.json` | Position `PAR`, role `PAR`, sections `PAR: ["inbound"]`, route `AP → PAR` (inbound, `controlAt: CHECK_IN`), consolidation `PAR: ["AP"]`, `positionRadars.PAR` (approach radar), `positionServices.PAR: ["LTAG/PAR"]`; ends 05/23 with threshold, `headingTrue` 52.7/232.7, ILS `glidepath` | no route **from** PAR, no PAR values |
| the flight model | lateral `approach` type `PA` (`PA 05`, strip-commands: "cleared precision approach (PAR)"), `word-notes.js` "precision approach", offered by `suggest/candidates.js` | live |
| crc-desktop | `settings.js` `migratePar` (the old `parTolEl` → `parTolElHigh`), comments in `settings-registry.js` and `dock.js` | no panel |
| git history | server: `par-monitor.js` (242), `efsp/par-final.js` (79) at `9f948698^`; client: `panels/efsp/par-panel.js` (674), `par-model.js` (375), `par-finals.js` (23), `par-samples.js` (56), `css/par-panel.css` (71) at `e5271c7c^`; mockup `docs/mockups/par-panel.html` rev 5 | restore and adapt, never rewrite from nothing |
| `STATE-MODEL-S4-HANDOFF.md` §3 | row "SFA and PAR: the pool and its frequency on a flight; the PAR scope" | this plan is its PAR half; SFA stays out |

## 3. The FAA procedure (JO 7110.65BB, the order wins over the old design)

Quoted from the repo's research (`live-test-faa.md`, `release-and-par.md`, `PANELS-DESIGN.md` §1.2), which read the
current edition (Basic 2-20-25 with Chg 1–3).

| Step | Paragraph | What it says |
|---|---|---|
| Vectors to the final | 5-9-1 c | intercept "at an altitude not above the glideslope/glidepath" |
| No approach clearance | 5-9-4 c | approach clearance "**except when conducting a radar approach**" |
| The approach is announced | 5-10-2 b 1 | "THIS WILL BE A P-A-R APPROACH TO RUNWAY (number)" |
| To the final controller | 5-4-5, 5-4-6; 5-9-4 d 3, 5-10-8 | an ordinary radar handoff; "CONTACT (name of facility) FINAL CONTROLLER ON (frequency)" |
| Control moves | 2-1-15 a 2 | when the handoff and the frequency change are completed |
| Separation on the final | 5-9-5 a | "Radar final controllers ensure that established separation is maintained between aircraft under their control and **other aircraft established on the same final approach course**" |
| First contact | 5-10-9, 5-10-10 | "HOW DO YOU HEAR ME?"; "DO NOT ACKNOWLEDGE FURTHER TRANSMISSIONS" |
| Missed approach given early | 5-10-11 | before final descent when any part of the final is IFR |
| Talk-down | 5-12-1, 5-12-3, 5-12-4, 5-12-5 | "APPROACHING GLIDEPATH"; "BEGIN DESCENT" (the reference is the glidepath from then on); "HEADING (heading). ON/SLIGHTLY/WELL ABOVE/BELOW GLIDEPATH. … LEFT/RIGHT OF COURSE" about every 5 s; range from touchdown at least once each mile |
| Decision altitude | 5-12-2, 5-12-6, 5-12-7 a NOTE | DA on request; "AT DECISION ALTITUDE"; below DA guidance is advisory only |
| Tower clearance | **5-10-13 a, b** | "**obtain** a clearance to land, touch-and-go, or make low approach. Issue the clearance and the surface wind"; if not obtained or cancelled, "TOWER CLEARANCE CANCELED/NOT RECEIVED (alternative instructions)" |
| Safety limits | 5-10-14 | missed approach when "safety limits are exceeded or radical target deviations are observed"; not after DA on a PAR |
| End of guidance | 5-12-8 a, d | over the threshold, pilot request, questionable, proceeding visually; "pilots must remain on final controller's frequency **until touchdown**" |
| Handing on | **5-12-9** | "CONTACT (terminal control function) (frequency, if required) AFTER LANDING", on the roll-out |
| Low approach, touch-and-go | 5-10-12 | climb-out "a specific heading and altitude except when the aircraft will maintain VFR and contact the tower" |
| Elevation failure | 5-12-10 | "NO GLIDEPATH INFORMATION AVAILABLE"; may continue on azimuth (a surveillance approach) |
| Runway separation | 3-10-5 g NOTE | "A clearance to land means that appropriate separation on the landing runway will be ensured" (the tower's) |
| The display | P/CG PRECISION APPROACH RADAR; Order 8200.1D ch 14 ¶13, ¶17 h/k | azimuth, elevation and range of aircraft on the final course; "A" cursor the commissioned glidepath, "B" cursor (lower safe limit) normally 0.5° below; a PAR shows the returns in its volume (primary radar) |

**Where the old design differs from the order, and what this plan does instead:**

1. `PA 05` was read as "cleared precision approach". 5-9-4 c: a radar approach has no approach clearance; `PA 05` is
   5-10-2 b 1's announcement. The lateral state keeps its name; the cite, the strip-commands line and one effect row
   change (an approach clearance cancels speeds, 5-7-1 d; a PAR announcement does not).
2. "Cleared to land" was PAR's own record of a relay. 5-10-13 a: the final controller **obtains** the clearance from the
   tower. Here (Q1): PAR obtains it by LOA and landline, and its `LD 05` records the result (writer rule
   `radarFinal`); "not received" (5-10-13 b) is PAR typing nothing and giving the alternative.
3. "Landed" moved the strip to GC at touchdown as a side effect. 5-12-9: PAR says "contact ground (or tower) after
   landing", an ordinary handoff along a route.
4. One aircraft on the final at a time, and only it on the scope. 5-9-5 a and the PAR display (P/CG, 8200.1D ¶13): the
   final controller sees and separates every aircraft on the same final. Here: any number of worked flights, and every
   other return in the PAR's volume drawn grey and unlabelled.
5. The `GLIDESLOPE` alert and its `GP ↓` strip chip were ours; the order has no automated PAR glidepath alert and
   ADR 0186 puts no safety alert on a strip. Here: the PAR scope's own cursors and its red readout (Q2).
6. The missed-approach Bay: gone with the Bays. PAR keeps a missed approach as long as it holds control.

## 4. The design on the new model

### 4.1 One walk, as the controllers type it

| # | Who | Typed | Facts | FAA |
|---|---|---|---|---|
| 1 | AP | `L020 030` | lateral VECTORED, vertical ASSIGNED 030 | 5-9-1 c |
| 2 | AP | `PA 05` | lateral APPROACH_CLEARED `{ type: PA, runwayEnd: LTAG/05 }` (announcement) | 5-10-2 b 1, 5-9-4 c |
| 3 | AP | `PAR` | the offer along `AP → PAR` (exists): an open control request to PAR | 5-4-5 |
| 4 | PAR | Space (accept) | control TRANSFER_AGREED (CHECK_IN), frequency SENT to PAR. **The PAR scope shows the flight from here.** AP says "contact Incirlik final controller …" | 5-4-6, 5-10-8 |
| 5 | PAR | Space (`CI`) | control HELD by PAR | 2-1-15 a 2, 5-10-9 |
| 6 | PAR | (talk-down by voice; a heading may be typed, `H048`, or not) | nothing new | 5-12-4 |
| 7 | PAR | `BD` | vertical GLIDEPATH (no assigned altitude; the strip reads `GP`) | 5-12-3 |
| 8 | PAR | (landline to LC, by LOA) | nothing in the system (Q1): PAR obtains the clearance from the tower by voice | 5-10-13 a |
| 9 | PAR | `LD 05` | surface CLEARED_TO_LAND, written by PAR (writer rule `radarFinal`) with the runway checks LC's own entry has; PAR issues "runway 05, wind …, cleared to land". LC now has the flight on its list (Q6). Not received: PAR types nothing and gives "tower clearance not received" and its alternative | 5-10-13 a, b |
| 10 | world | touchdown | surface LANDED (the world's `landed`). The flight leaves the PAR scope | 5-12-8 d |
| 11 | PAR | `GC` (or `LC`) | the offer along `PAR → GC` (new); GC accepts, the pilot calls, GC `CI`, GC holds | 5-12-9 |
| M | PAR | `MA 040 R230 AP` | lateral MISSED_APPROACH, vertical 040, heading, the offer along `PAR → AP` (new). PAR keeps the flight on its scope until control moves | 5-10-14, 5-10-11 |
| L | PAR | `LA 05` / `TG 05` then `LC` or `AP` | the same as step 9 (5-10-13 a names all three); then the tower or approach | 5-10-12 |

Nothing in this walk is a new kind of handoff: steps 3–5 and 11 are the existing route, request and check-in
machinery; steps 8–9 are a landline call and one entry (Q1: the UI holds no LOA rule).

### 4.2 Facts

- **`parApproach`, a new place fact on a `runwayEnd` place**, only on an end whose facility file entry has `par` (§4.4).
  States `DEFAULTS` (nothing set) and `SET`; values `{ tdzeFt, tchFt, dhFt, gpaDeg }`, each `null` (the file's default)
  or a number within the ADR 0130 limits (TDZE −1,500..15,000 ft, TCH 0..200, DH 100..1,000, GPA 2.50..3.50°, whole feet,
  hundredths of a degree; ours). Kinds `set { field, value }` and `reset { field }` (the last reset returns to
  `DEFAULTS`); writer rule `fieldRole { role: ROLES.PAR }`: the hat has that role **and** is one of the end's field's
  `positions` (N fields, N Facilities: a PAR elsewhere may not). Cites: 8200.1D ¶17 h (the cursors are set at the PAR),
  H153. Persist version 1. Versions, history, undo and the field description come with every place fact.
  - The limits move from `surveillance/par.js` to `flight/facts/place/par-values.js` (`src/flight/` is pure and may
    require nothing outside it); the sensor reads them from there.
  - Mission reset makes initial places (`store/reset.js`), so the values go back to the file's defaults at each mission
    load (Q4).
- **`vertical` gains `beginDescent` → state `GLIDEPATH`** (5-12-3: from "BEGIN DESCENT" the reference is the glidepath,
  not an altitude). From any state while lateral is APPROACH_CLEARED with type `PA`; values all null (no `alt`), so
  ERAM's field B mark (`altitude-mark.js`) stays quiet on the way down instead of reading `030-`. Any altitude
  assignment leaves it (the missed approach's `040`). Writer: the control holder. A new state keeps old stored data
  valid, so the persist version stays.
- **`surface.land` gains a second writer rule, `radarFinal`** (Q1): the control holder of a flight whose lateral is
  APPROACH_CLEARED with a radar approach (`PA`, `SA`) to a towered field, for `FULL_STOP`, `TOUCH_AND_GO` and
  `LOW_APPROACH` on the approach's own end. PAR writes `surface` directly: the clearance was obtained from the tower by
  LOA and landline (5-10-13 a), so there is no request, no grant and no effect row. `checkRunway` (LUAW, occupied runway,
  3-9-4/3-10-5) runs as for LC's own `LD`. An untowered field refuses. The runway owner's own `LD` is unchanged.
- **The lateral `approach` kind**: cite gains 5-10-2 b 1 and 5-9-4 c for `PA`/`SA`; **effect row 2** (5-7-1 d, an
  approach clearance cancels speeds) skips `PA` and `SA`.

### 4.3 Relations and visibility

No new relation. One visibility link (Q6): **the runway owner is a party of a flight that is CLEARED_TO_LAND, or LANDED,
on an end of its field** (3-10-5 g NOTE: the tower ensures separation on the landing runway). LC gave the clearance by
landline and must keep the arrival on its list until it is off the runway; today that holds only when LC also holds control.
`visibility.js` gains the reason `runway`; LC lists it in its inbound section.

### 4.4 Places and the facility file

- Each `fields[F].runways[].ends[E]` may carry **`par`**: `{ "tdzeFt": number|null, "tchFt": n, "dhFt": n,
  "angleDeg": n }`. Its presence says the end has a PAR approach. `tdzeFt: null` = the threshold's DCS elevation from
  the terrain cache (the APM's source). No default anywhere else: `par.json` loses `defaultGlideslopeDeg`. Start-up
  refuses a value out of the §4.2 limits or an unknown key (`schema-fields.js`).
  - LTAG 05 and 23: `{ tdzeFt: null, tchFt: 50, dhFt: 200, angleDeg: 3.00 }` (Q5 for the angle; the old file's values
    otherwise; thresholds and courses are already the ends').
- The PAR's own glidepath stays **separate from `ends[E].glidepath`** (the ILS, read by the APM): a PAR is commissioned
  on its own (8200.1D), its angle is the controller's to move (H153), and the APM's must not move with it (ADR 0186
  set it so a fighter aiming at the threshold passes).
- Routes added to Incirlik: `PAR → GC` (inbound, `controlAt: CHECK_IN`, `frequency: contact`), `PAR → LC` (inbound,
  `CHECK_IN`, `contact`), `PAR → AP` (inbound, `CHECK_IN`, `contact`). One route each, so no `when`. Which of GC or LC
  takes a landed aircraft is landline talk: both are offered, the controller types the one the LOA names.
- `directory.js` gains `parOf(end)` (the `par` object or null) and `parEndsOf(field)`.

### 4.5 The PAR sensor (server)

The old `ParMonitor`, rebuilt on records and split by job (`src/par/`, §6):

- **Approaches** (`approach.js`, pure): for each PAR end, the values in force (`parApproach` values over the file's
  `par`, a null TDZE from `terrainStore.elevationAt(threshold)`), DA, course true and magnetic (`theaterContext`), the
  geometry `{ refLat, refLon, courseTrueDeg, tdzeFt, tchFt, gpaDeg }` from `directory.endGeometry(end)`, the sensor
  state (`NO_TDZE`: elevation INOP, azimuth still OK, 5-12-10), and **the words** of each value (`TDZE`, `X TDZE`, …,
  read from the grammar module) so the client composes an entry without quoting the grammar.
- **Worked flights** (`finals.js`, pure): an ACTIVE flight whose lateral is APPROACH_CLEARED, MISSED_APPROACH or
  CLIMB_OUT with `approach.runwayEnd` a PAR end, airborne (surface not on the ground), and whose control is HELD by, or
  TRANSFER_AGREED from or to, a Position with `roleOf === ROLES.PAR` among the end's field's `positions`. Any approach
  type (PAR monitoring of another approach is the same picture); the words differ (`BD` is a PAR's).
- **Sampler** (`sampler.js`, the only state): per worked flight the last fix, plot, plot time and trail (ADR 0112's
  rules: a plot only when DCS moved the aircraft and it is inside the volume; `plotAgeMs` on the injected wall clock;
  trail of `trailPlots`); **other returns**: every airborne track in the volume of an approach that is not a worked
  flight of it, one plot each, no trail, no identity (ADR 0059: the PAR is primary radar). State of a flight that is no
  longer worked is dropped, so a flight that comes back starts a fresh trail.
- **Headings** (`headings.js`, pure): `neededHeading` (moved from `par.js`) over the course true, the aircraft's ground
  vector (DCS grid → true by `convergenceAt`) and the **field wind seam** `fieldWindOf(icao) → { fromTrueDeg, speedKt }
  | null`; results magnetic (`variationAt` at the threshold). No wind: `needed: null`.
- Geometry (`geometry.js`, the old `par.js` minus what moved): its great-circle `enuM` is rewritten over
  `flight-runtime/nav.js`'s `distanceM` and `bearingDeg` (the same formulas, once).

### 4.6 The wire

One server-to-client frame, **not** on the flight wire and not through `deliverEfsp` (ADR 0112 §7's reasons stand: a
sensor's output, no seq, nothing to resync or audit):

```
{ version: 1, type: 'par-picture', at,                       // at: the mission clock
  approaches: [ {
    id: 'LTAG/05', field: 'LTAG', inUse: true|false|null,      // inUse: the runway-in-use seam (§4.9), null until wired
    courseTrueDeg, courseMagneticDeg,
    values: [ { key: 'tdzeFt', word, clearWord, value, default, set }, … tchFt, dhFt, gpaDeg ], daFt,
    sensor: { elevation: 'OK'|'INOP', azimuth: 'OK'|'INOP', reason: null|'NO_TDZE' },
    flights: [ { flightId, positionId, plot, plotAgeMs, trail, headings: { needed, current, windFromMagnetic, windKt } } ],
    others: [ { rangeNm, heightFt, elevDevDeg, azDeg } ] } ] }
```

- **Who gets it** (`par/wire.js`, `frameFor(session)`, the airspace wire's pattern): a session holding a hat with role PAR
  gets the approaches of the fields that hat works (`fieldsOf`), every `sampleMs` (500 ms); a session that had approaches
  and has none now gets one empty frame. `flights` names only flights whose control that session's PAR hat holds or
  receives, so the read scope (H264) holds by construction; `others` carry no id. AP holding PAR's hat (consolidation)
  gets it, because it holds the PAR hat.
- Order: approaches with a worked flight first, then those in use (seam), then file order. The client shows the first
  unless the controller picked another; that is an order, not a default.
- The approach values travel here **and** as the place fact on the flight wire: the frame says what the sensor measured
  against (defaults and terrain TDZE resolved, which the client must not compute); the place fact is the stored truth,
  its field description says who may write it.
- Recorded with `npm run wire:record` (protocol 11, unshipped: no bump).

### 4.7 The client panel

`crc-desktop/app/public/js/panels/par/` (PANELS → PAR; dock component `par`), restored from the old modules minus the
Board. The mockup is the draft.

- **Header.** One row of approach chips (`05 LTAG`, `23 LTAG`; the shown one bright, the one in use marked once the seam
  is wired), the flight chips when more than one flight is worked, then the values row
  `TDZE 238 · TCH 50 · DH 200 · GPA 3.00 · DA 438 · CRS 049`. A value is grey; a set one dotted-underlined with its
  default in the tooltip (never amber). Click a value: a small field; Enter sends `flight-entry { hat, subjectId: 'LTAG/05',
  text: '<word> <typed>' }` (empty sends `clearWord`); Esc or an outside click cancels; a refusal stays under the field in
  grey. Editable only when the place's field description says the hat may (`writable`), else the reason as a tooltip.
- **Readout.** Callsign, type and beacon from the flight record; range big; GS, VS; `EL 0.2° ↑ 35 ft`, `AZ 0.4° L`;
  `FIN HDG 049  HDG 054` (`—` without wind). A click on the callsign selects the strip (`selection.js`); the PAR panel
  follows the selection when the selected flight is one of its worked flights. Calls are typed on the STRIPS command
  line: no call buttons (ADR 0178 §5: the client suggests no next action).
- **Scopes.** Elevation over azimuth, both against range from touchdown, touchdown left, mile marks. Elevation in feet:
  the glidepath ("A" cursor) from TCH at the threshold, dashed lines at +`tolElHigh` and −`tolElLow` from DA outward, a
  DA tick. Azimuth in degrees: the course 0°, ±`tolAz` dashed, a fixed ±3° window, plots past the edge drawn on it
  hollow, the heading tick at the top. The worked flight: magenta diamond and trail; another worked flight: a smaller
  grey diamond with its callsign; other returns: grey squares, no label. Red only above DA outside the controller's
  tolerance; amber `NO PLOT` at 3 s; an INOP scope orange-red with its reason word.
- **Settings → PAR** (per controller, client only, they colour the picture): Autoscale, Elevation tolerance above (1°),
  below (0.5°), Azimuth tolerance ± (1°). `migratePar` stays.
- The client holds no rule: it never decides who is on a final, which approach applies, a default or a limit. The guard
  `flight-client-no-rules.test.mjs` is widened to `panels/par/`.

### 4.8 Alerts

No new alert kind (Q2). Every final already has the FAA's own automation, unchanged: MSAW's APM (LA in line 0, against
the ILS glidepath), ARV, ATPA, CA/MCI. Conformance is not built on `sm-s3`, so ADR 0139's "no conformance on a PAR
final" needs nothing now; when conformance comes back, `GLIDEPATH` and a PAR holder are its inputs.

### 4.9 The seams for the weather branch

| Seam | Default now | Wired after `v26-wx` merges, in `crc-sync/src/app/par-wiring.js` |
|---|---|---|
| `fieldWindOf(icao) → { fromTrueDeg, speedKt } \| null` | `() => null` (`FIN HDG —`) | `fieldObservations.of(icao)?.wind` → `{ fromTrueDeg: wind.fromTrue, speedKt: wind.calm ? 0 : wind.speedKt }` |
| `inUseOf(end) → boolean \| null` | `() => null` | `world-reads.runwayUseOf(world, end)?.use` is `ARRIVALS` or `BOTH` |

Both are injected into `createParSampler` / `createParWire`; nothing in `src/par/` requires the weather modules.

## 5. Duplication check (searched on `sm-s3`)

| New piece | Exists | Decision |
|---|---|---|
| PAR glidepath per end (`ends[E].par`) | `ends[E].glidepath` (the ILS, ADR 0186), read by the APM | **separate**: separately commissioned, controller-set (H153), and the APM's reference must not move with typing (§4.4) |
| `parApproach` place fact | place facts `runwayStatus`, `releaseSwitch`; the weather branch's `runwayUse`, `atis` | **reuses** the place mechanism (`defineFact`, versions, undo, field descriptions, persistence, `mergePlaces`); a fact of its own because its writer (the PAR) and lifetime differ from `runwayUse` (the runway owner) |
| `fieldRole` writer rule | `role` (any field), `runwayOwner` (one Position per field) | **extends**: composes the two existing reads (`roleOf`, `fieldsOf`); no list of its own |
| Tower clearance by PAR (`radarFinal`) | the writer rules (`role`, `runwayOwner`, `controlHolder`); `checkRunway` | **extends**: one evaluator; no request, row or client piece (Q1: LOA and landline) |
| Routes from PAR | `transfers`, `route-pick.js`, the offer/accept/check-in path | **reuses**: three file entries, no code |
| "On a PAR final" (`finals.js`) | the old `final-position.js` (deleted); `control-triggers.js` `onFinalNm`; `track-geometry.js` `finalNm` (a 30° cone gate) | **separate**: those are gates on the track for triggers and alerts; this one is who the PAR works, from the facts. `finals.js` is the one place that answers it |
| Measurement (`geometry.js`) | `track-geometry.js` `finalNm`; `nav.js` great-circle helpers | the measurement stays (exact along-course and cross-track, not a gate); its great-circle maths **reuses** `nav.js` |
| Threshold elevation | the APM's `terrainStore.elevationAt(threshold)` | **reuses** the same source |
| Field wind, variation | the weather branch's `fieldObservations` (replaces the deleted `airport-weather.js`); `theaterContext.variationAt`, `convergenceAt` | **reuses** through the seam and the theater context |
| Approach values limits | `par.js` `PAR_VALUE_LIMITS` | **moved**, not copied; the client mirror (`par-model.js` limits) is dropped: the server refuses |
| `par-picture` delivery | the airspace wire's `frameFor` + hub method + ticker; `deliverEfsp` | **reuses** the airspace pattern; not `deliverEfsp` (§4.6) |
| PAR tuning | `par-tuning.js`, `par.json` | **reuses**, moved to `src/par/`, one key less |
| `BD` → GLIDEPATH | vertical states; `altitude-mark.js` | **extends** the vertical fact; the mark needs no change (no band) |
| Alerts on the final | `efsp-alerts` kinds and the client's alert maps (`alert-list.js`, `alerts-layer.js`, `track-label.js`) | **nothing new** (Q2 A) |
| The airport panel (weather branch) | shows the runway in use and the weather | **separate**: the PAR values are the PAR Position's, shown where it works |
| Client panel | old `par-panel.js`, `par-model.js` in git; `selection.js`; `strip-actions.enter`; `head-view.writersOf`; `settings-registry` | **restored and reused**; nothing on the strip side is duplicated |

## 6. Module layout

One job per file, every file under ~300 lines, no manager object.

**crc-sync**

```
src/par/                      the PAR as a sensor (new folder)
  geometry.js     moved from surveillance/par.js: measure, inCoverage, rangeAtDaNm, trailEntry, offsetPoint, key lists   ~170
  tuning.js       moved from surveillance/par-tuning.js; no defaultGlideslopeDeg                                         ~40
  approach.js     pure: the approaches in force per PAR end, their geometry, sensor state and words                      ~120
  finals.js       pure: the worked flights of each PAR end, and the PAR hats that hold or receive them                   ~70
  headings.js     pure: neededHeading (moved) and the magnetic needed/current headings                                   ~80
  sampler.js      the per-flight plot/trail state, others in the volume; tick() → the pictures                           ~170
  wire.js         frameFor(session): the session's approaches, the empty frame once                                      ~70
src/app/par-wiring.js       builds sampler and wire with their seams (fieldWindOf, inUseOf)                              ~60
src/flight/facts/place/par-approach.js   the place fact                                                                  ~90
src/flight/facts/place/par-values.js     PAR_VALUE_FIELDS, PAR_VALUE_LIMITS, validateParValue (moved)                    ~40
src/flight/grammar/par-approach.js       TDZE n, TCH n, DH n, GPA n.nn, X TDZE|TCH|DH|GPA; exports the words             ~40
```

Changed:

```
src/surveillance/par.js, par-tuning.js   deleted (moved)
config/par.json                          defaultGlideslopeDeg removed
config/efsp-facility-incirlik.json       ends 05/23 `par`; routes PAR→GC, PAR→LC, PAR→AP
src/facility/schema-fields.js            END_KEYS + par, checkPar                                    [shared with v26-wx]
src/facility/directory.js                parOf, parEndsOf                                             [shared with v26-wx]
src/flight/facts/index.js                PLACE_FACTS + parApproach                                    [shared with v26-wx]
src/flight/options-shape.js              parApproach: text                                            [shared with v26-wx]
src/flight/grammar/index.js              + par-approach.js                                            [shared with v26-wx]
src/flight/facts/vertical.js             beginDescent → GLIDEPATH
src/flight/grammar/vertical.js           BD
src/flight/facts/surface.js              land writers + radarFinal
src/flight/facts/lateral.js              cite 5-10-2 b 1, 5-9-4 c
src/flight/writer-rules.js               fieldRole, radarFinal
src/flight/effects/rows-path.js          row 2 skips PA, SA
src/flight/visibility.js                 the `runway` party reason (Q6)
src/flight/suggest/candidates.js         BD on a PA approach; the place words
src/flight-runtime/store/places.js       runwayEnd facts + parApproach where parOf(end)               [shared with v26-wx]
src/app.js                               build the PAR (par-wiring), hand parWire to the hub          [shared with v26-wx]
src/app/tickers.js                       ticker `par` (sampleMs): wsHub.sendPar()                     [shared with v26-wx]
src/ws-hub.js                            parWire in the constructor, sendPar() (sendAirspace's shape) [shared with v26-wx]
tools/wire-surface.js, tests/fixtures/wire-surface.json   par-picture                                 [shared with v26-wx]
```

**crc-desktop**

```
app/public/js/panels/par/
  par-store.js     leaf: the last par-picture, its receive time, the controller's approach and flight pick   ~60
  par-messages.js  registers par-picture, marks topic `par`                                                    ~20
  par-model.js     pure: autoscale, zoom, severity, no-plot, readout and header models (restored, trimmed)   ~280
  par-scope.js     one scope's SVG                                                                             ~220
  par-header.js    approach and flight chips, the value cells and their editor                                 ~170
  par-readout.js   the readout rows                                                                            ~90
  par-panel.js     mount, redraw on par/flights/selection, the Settings tab                                    ~150
app/public/css/par-panel.css                                                                                   ~90
```

Changed: `app/public/index.html` (container, css) [shared], `app/public/js/dock.js` (component `par`) [shared],
`panels/efsp/efsp-change-bus.js` (topic `par`) [shared], `app/public/js/main.js` (import `par-messages.js`) [shared],
`panels/flight/fact-text.js` (`GLIDEPATH` → `GP`), `panels/flight/word-notes.js` (`BD`, the value words) [shared],
`tests/fixtures/module-graph-exports.json` [shared], `tests/flight-client-no-rules.test.mjs` (scans `panels/par/`).

**Docs:** `docs/adr/0190-the-par-on-the-state-model.md` (new); `docs/strip-commands.md` (`PA 05` text, `BD`, the PAR
values); `docs/efsp-usage-guide.md` (the PAR section) [shared]; `docs/efsp-briefing.md`; `STATE-MODEL-S4-HANDOFF.md`
§3 row; `infra/RUNBOOK.md` (a `state/par.json` with `defaultGlideslopeDeg` stops start-up: check prod).

## 7. Tasks (one builder, in order)

Each task names the tests it adds or changes. Test runs follow the standing rule (relevant files only, `nice -n 19`);
both unit suites once at the end.

1. **Facility file: `par` on ends, routes from PAR.** Schema, directory reads, LTAG values, the three routes.
   Tests: `facility-schema.test.mjs` (a `par` with a bad value, an unknown key, a missing key; on an end of an untowered
   field allowed), `facility-directory.test.mjs` (`parOf`, `parEndsOf`), `facility-*` route checks pass.
2. **The `parApproach` place fact, its words and writer.** `par-values.js` (moved limits), the fact, the grammar,
   `fieldRole`, `places.js`, `options-shape.js`, suggestions on the place. Tests: new `flight-par-approach.test.mjs`
   (the transition table with the limits; `fieldRole`: PAR of LTAG may, a PAR of another Facility may not, AP holding
   PAR's hat may, LC may not); `flight-grammar.test.mjs` (the words, `X TDZE`); `flight-store-persist.test.mjs`
   (`mergePlaces` adds the fact; a stored fact on an end without `par` stops start-up); `strip-commands-doc.test.mjs`.
3. **The radar approach, FAA-correct.** `PA`/`SA` cites, row 2 skips them, `BD` → GLIDEPATH. Tests:
   `flight-vertical-speed.test.mjs` (5-12-3 table: from a PA approach yes, from an ILS no, an altitude leaves it),
   `flight-effects.test.mjs` (5-7-1 d: `S180 PA 05` keeps the speed, `S180 ILS 05` keeps it as restated, `ILS 05`
   alone cancels), `strip-commands-doc.test.mjs`; crc-desktop `flight-fact-text.test.mjs` (`GP`).
4. **The tower clearance (5-10-13, Q1).** `radarFinal`, the `runway` visibility reason (Q6). Tests: new
   `flight-tower-clearance.test.mjs` (PAR's `LD 05` writes CLEARED_TO_LAND; `checkRunway` refuses it over a LUAW;
   `TG`/`LA` the same; another end, a non-radar approach, a hat without control: NOT_WRITER; LC's own `LD` unchanged; an
   untowered field: refused); `flight-visibility.test.mjs` (LC sees a flight cleared to or landed on its runway, and not
   after it left).
5. **Walks.** `tests/flight-scenarios/par-full-stop.json` (§4.1 steps 1–11), `par-missed-approach.json` (M),
   `par-low-approach.json` (L). They run in `flight-scenarios.test.mjs`. `outside-lso.json` cites 4-8-1 for `PA 05`: its cite becomes 5-10-2 b 1.
6. **The PAR sensor.** Move `par.js`/`par-tuning.js` to `src/par/`, then `approach.js`, `finals.js`, `headings.js`,
   `sampler.js`. Tests: `par-geometry.test.mjs` (import moved; the `nav.js` maths gives the same numbers),
   `tuning-defaults.test.mjs`, new `par-approach.test.mjs` (values in force, terrain TDZE, `NO_TDZE`, words),
   `par-finals.test.mjs` (held, receiving, holder handing back, a PAR of another field, on the ground, ENDED),
   `par-headings.test.mjs` (the ADR 0139 cases, no wind), `par-sampler.test.mjs` (plot only on a move and in the volume,
   age on the wall clock, trail length, fresh trail on return, others: airborne only, no id, not the worked flight).
7. **Wire and hub.** `par/wire.js`, `app/par-wiring.js`, `app.js`, `tickers.js`, `ws-hub.js`, `wire:record`. Tests:
   new `par-wire.test.mjs` (only PAR hats of the field; flights only of that hat; the empty frame once; consolidation);
   `flight-runtime-app.test.mjs` (the `par` ticker is present, `src/par/` is required, `surveillance/par*.js` gone);
   `wire-protocol.test.mjs` (recorded).
8. **The client panel.** The `panels/par/` modules, css, dock, `index.html`, the change bus topic, the Settings tab, the
   guard widened. Tests: new `par-model.test.mjs` (restored cases: autoscale, zoom, severity above/below DA, no-plot,
   readout, heading tick), `par-header.test.mjs` (the entry text from `word`/`clearWord`, read-only without `writable`,
   the picks), `par-store.test.mjs` (frames, the empty frame, the pick kept while the flight is worked);
   `flight-client-no-rules.test.mjs`, `module-graph.test.mjs`, crc-sync's `no-position-ids.test.mjs` (scans `app/public/js/**`).
9. **Try-out gate.** In `npm run try-out`: AP hands a flight to PAR, PAR sees it, sets GPA, `BD`, `LD 05` (after the landline call),
   landing, `GC`; and a missed approach back to AP. A Playwright spec `e2e/par-walk.spec.js` for the first.
10. **Docs.** ADR 0190, strip-commands, the usage guide, the briefing, the handoff row, RUNBOOK.
11. **After `v26-wx` merges** (the supervisor's merge, or a follow-up): wire the two seams (§4.9) in `par-wiring.js`.
    Tests: `par-wiring.test.mjs` (the wind reaches `headings.needed`; `inUse` orders the approaches).

## 8. Open questions

Each ranked by merit (cost ignored), the recommendation first, the cost beside each.

**Q1. How PAR gets the tower's landing clearance (5-10-13).**
- **A. `LD 05` by PAR is a request to the runway owner; LC grants or says unable** (recommended). The order's own words
  ("obtain … issue"; "not received"), LC's runway checks run under LC's authority, one key for LC. Cost: one writer
  evaluator, one effect row, tests (task 4, about a day).
- B. PAR types `LD 05 CW LC`: the attestation that LC said yes on the landline. Cost: the attestation, today only for
  approvals, gains a second meaning (writing another owner's fact); no "not received" path. Half a day.
- C. LC types `LD 05` on the strip itself. Cost: LC is not a party of the flight, so it cannot find it (needs the Q6 link
  before the clearance); PAR has no record of having asked. Small, but the flow is backwards.

**Q2. A warning when the aircraft leaves the glidepath.**
- **A. The PAR scope's own cursors only**: red plot and red `EL` readout above DA outside the tolerance; MSAW's APM
  stays the automated low alert for everyone with track control (recommended). The FAA has no automated PAR glidepath
  alert; the order's "safety limits" are the cursors the final controller watches (5-10-14, 8200.1D). Cost: none beyond
  the panel.
- B. A `GLIDESLOPE` scope alert kind in `efsp-alerts` to the PAR Position (H164's warning, at the FAA's place for
  alerts). Cost: a kind, `alerting.json` limits, a parity with the panel's defaults, line 0 text; about a day. Ours.
- C. The old `GP ↓` chip on the strip. ADR 0186 puts no safety alert on a strip.

**Q3. Other aircraft on the PAR scope.**
- **A. Every airborne return in the PAR's volume, grey and unlabelled** (recommended). A PAR is a radar (P/CG, 8200.1D
  ¶13) and 5-9-5 a makes the final controller keep separation on the same final. Cost: one loop over the tracks per
  approach per tick (trivial at 2 Hz), about 60 lines and their tests.
- B. Only the flights the PAR works (the old panel). Cost: none.

**Q4. The approach values at a mission load.**
- **A. Back to the facility file's defaults** (recommended): H153's own reason is that the values follow situation and
  weather, which a new mission replaces; every place fact resets so, as the runway in use will. Cost: none.
- B. Kept, as ADR 0130 did. Cost: an exception in `store/reset.js` carrying one place fact across, and its test.

**Q5. LTAG's PAR glidepath angle in the file.**
- **A. 3.00°, the ILS's** (recommended): one glidepath at the field, so the PAR's A cursor and MSAW's APM agree; a
  controller still sets another (H153). Cost: none.
- B. 3.06°, H116's squadron default. Cost: none; the two references then differ by 0.06° (≈ 6 ft at 1 NM).

**Q6. The tower sees an arrival cleared onto its runway.**
- **A. The runway owner is a party of a flight CLEARED_TO_LAND or LANDED on its runway** (recommended, 3-10-5 g NOTE): LC
  keeps the PAR arrival on its inbound list until it is off the runway. Cost: one visibility reason and its tests
  (task 4).
- B. No: LC sees the flight only while the request is open. Cost: none; LC loses the arrival from its list the moment it
  grants.

## 9. Rulings and assumptions to number (for the supervisor)

- P1. The PAR is a field feature: a runway end's `par` in the facility file; the PAR Position is the Position with role
  PAR among the field's positions (H125 carried; N fields, N ends).
- P2. A PAR approach is announced, not cleared (5-10-2 b 1, 5-9-4 c): `PA 05` keeps its fact state, changes its cite and
  text, and cancels no assigned speed.
- P3. `BD` (5-12-3) puts vertical in GLIDEPATH: no assigned altitude until the next altitude.
- P4. The flight leaves PAR by ordinary handoffs: `GC`/`LC` after landing (5-12-9), `AP` after a missed approach or for
  resequencing; Incirlik ships all three routes. Replaces H134 LT-RQ6 b's automatic move to GC.
- P5. The PAR scope shows a flight from PAR's accept of the handoff while PAR holds or receives control; any number of
  flights; it ends when control leaves PAR, the approach is cancelled, or the flight is on the ground.
- P6. The `par-picture` frame carries the approach as measured (defaults resolved) and the words of its values; the
  place fact is the stored truth.
- P7. Per-controller tolerances and autoscale stay client settings (H116, H141); the A/B cursors, DA and the ±3° azimuth
  window stay as ADRs 0123 and 0139 had them.
- P8. No GLIDESLOPE alert (if Q2 A); conformance, when it returns, reads GLIDEPATH and the PAR holder.
- P9. `config/par.json` loses `defaultGlideslopeDeg`; a production `state/par.json` carrying it stops start-up (release
  check).
- Q1–Q6 answers as the human gives them.

## 10. Files shared with the weather plan (`v26-wx`)

crc-sync: `src/app.js`, `src/app/tickers.js`, `src/ws-hub.js`, `src/facility/schema-fields.js`,
`src/facility/directory.js`, `src/flight/facts/index.js`, `src/flight/options-shape.js`, `src/flight/grammar/index.js`,
`src/flight-runtime/store/places.js`, `tools/wire-surface.js`, `tests/fixtures/wire-surface.json`,
`tests/facility-schema.test.mjs`, `tests/facility-directory.test.mjs`, `tests/flight-grammar.test.mjs`,
`tests/flight-store-persist.test.mjs`, `tests/flight-runtime-app.test.mjs`.
crc-desktop: `app/public/index.html`, `app/public/js/dock.js`, `app/public/js/main.js`,
`panels/efsp/efsp-change-bus.js`, `panels/flight/word-notes.js`, `tests/fixtures/module-graph-exports.json`,
`tests/flight-fact-text.test.mjs`.
Docs: `docs/efsp-usage-guide.md`, `docs/efsp-briefing.md`, `STATE-MODEL-S4-HANDOFF.md`.
Every change in them is an added entry beside the weather branch's (a key in a list, a registry line, a constructor
parameter, a ticker), so the merges are additive.

## 11. The human's answers (2026-12-21)

- **Q1: neither A, B nor C.** PAR gets the landing clearance from the tower **by LOA and landline; no software flow**
  (no request, no grant, no effect row for it). PAR records the result: its `LD/TG/LA 05` writes `surface` directly
  (writer rule `radarFinal`, no row 36), and the runway checks run as for LC's own entry. The UI holds no LOA rule.
- **Q2: A** (the PAR scope's own cursors and readout; no alert).
- **Q3: A** (every return in the PAR volume, grey and unlabelled).
- **Q4: A** (the values reset to the file's defaults at a mission load).
- **Q5: A** (LTAG 3.00°).
- **Q6: "as the FAA research says"**: the runway owner is a party of a flight CLEARED_TO_LAND or LANDED on its runway
  (3-10-5 g NOTE). With Q1 there is no request, so LC first sees a PAR arrival when PAR records the clearance; before
  that it learns of it by landline. Check the FAA text once more while building; if it requires more for the tower
  (e.g. an arrival strip earlier), stop and report rather than build it.

## 12. Built (2026-12-21, `v26-par`): rulings and assumptions for H numbers

Tasks 1–10 built; task 11 (the seams' wiring) waits for `v26-wx` (below). Each line: the ruling, its reason, its cost.

- B1. Q6 checked against the current 3-10-5 g NOTE and 2-3-1: nothing requires the tower to see the arrival earlier in
  the system. Built as ruled.
- B2. `par-values.js` (the limits) came with task 1: the facility schema reads it. A file value must be on its step
  (whole feet, hundredths of a degree), so a typo like 238.5 stops start-up.
- B3. `X <word>` on a value that is not set is BAD_TRANSITION ("not set"): no no-op versions. The client's empty Enter on
  an unset value shows a grey refusal.
- B4. `set` with null is BAD_ARGS; `X <word>` is the way back.
- B5. `fieldRole` refuses NOT_WRITER and names the field's PAR Positions ("PAR works the field").
- B6. The speed-cancel paragraph is **5-7-1 d** in the current order (the plan said e); row 2 cites it.
- B7. `RADAR_APPROACHES = ['PA', 'SA']` is one list (`lateral-args.js`), read by row 2, `radarFinal` and `finals.js`.
- B8. `BD` is a PA approach's only (5-12-3 is in the PAR section); an SA flight is refused. Cost: one list entry if wanted.
- B9. GLIDEPATH clears `expectAlt`/`expectAt` too ("values all null"): an expected altitude typed before `BD` goes.
- B10. Q1 as ruled: no request, grant or row 36; `radarFinal` is a writer rule on `surface.land` beside `runwayOwner`.
- B11. `radarFinal` takes only 5-10-13 a's three (FULL_STOP, TOUCH_AND_GO, LOW_APPROACH); stop-and-go and the option stay
  the tower's.
- B12. `radarFinal` only on the approach's own end and only while lateral is APPROACH_CLEARED (a PAR does not circle).
  Cost: a runway change on final needs a new `PA <end>` first.
- B13. An untowered field refuses `radarFinal` (5-10-13 "served by a tower"; 5-10-2 c is information only).
- B14. The `runway` party reason ends when the surface leaves CLEARED_TO_LAND/LANDED (taxi-in, go-around).
- B15. The walks add PAR's routes through the scenario fixture's `extraRoutes`; the shared `INCIRLIK_ROUTES` stay DES
  §6.4 verbatim.
- B16. Walk M is `MA`, `040`, `AP` with no heading: a heading makes lateral VECTORED and the flight leaves the PAR scope
  before control moves. Cost: a heading on the missed approach does that in use too.
- B17. Finding: the hand-back after a missed approach needs the aircraft above 2,500 ft AGL, or the accept agrees
  control only (4-7-4, M15). The walk climbs it first.
- B18. The PAR course is the runway end's `headingTrue` (no offset course in the file). Cost: an offset PAR needs a key.
- B19. `finals.js` counts CLEARED_TO_LAND as airborne, so the PAR keeps the flight to touchdown (5-12-8).
- B20. "Airborne" for other returns is the flight runtime's track view (`trackView.viewOf(id).airborne`): reuse. A track
  the view has not seen yet is not drawn.
- B21. A calm field wind gives the course as the needed heading.
- B22. One sphere: `nav.js`'s 6,371,000 m (was 6,371,008.8 m); the measured numbers are unchanged to the foot.
- B23. The old cite "5-13-1" for PAR monitoring is CA/MCI in the current order; `finals.js`'s "any approach type" is
  [SOURCE-DEFINED].
- B24. The wire surface records the frame's keys and its approach and flight key lists (a `par` section). Protocol 11.
- B25. `inUse` on the wire is boolean or null.
- B26. The panel's header is left alone while a value is typed; everything else redraws on each frame and every 500 ms.
- B27. No "no aircraft" note: with no approach the panel is empty; with no flight it shows the header and empty scopes.
- B28. `flight-client-no-rules.test.mjs` scans `panels/par/` with its own allow list (SVG and data-attribute digits, the
  `VS` label), each with its reason.
- B29. The EL readout is `0.2° ↑ 35 ft` (angle and feet), as the mockup.
- B30. A value refusal shows the server's refusal words under the field, grey.
- B31. ADRs 0112 and 0130 are marked superseded by 0190, 0116 in part (its carrier half stands).
- B32. Prod's `state/` (read 2026-12-21) has no `par.json` and no facility copy: the release needs no state change for
  the PAR (`infra/RUNBOOK.md`).
- B33. The `e2e/par-walk.spec.js` is written, not run; the try-out gate (task 9) is a human's run of `npm run try-out`
  signed on as AP and PAR, nothing in the try-out tools changed.

**Not built: task 11.** `crc-sync/src/app/par-wiring.js` takes `fieldWindOf` and `inUseOf`, both `() => null` now (no
needed heading, no in-use mark, order without the in-use step). After `v26-wx` merges, pass the two functions as §4.9
says; `tests/par-headings.test.mjs` and `tests/par-wire.test.mjs` already cover both answers.

**Supervisor's review, 2026-12-21:** a heading typed during the talk-down (`H048`) makes lateral VECTORED and the flight
leaves the PAR scope while PAR still holds control; the same after `MA … R230`. **The human: B, leave it.** Talk-down
headings are spoken, not typed (5-12-4); documented as a known limit.
