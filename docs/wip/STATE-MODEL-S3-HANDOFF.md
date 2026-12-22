# State model: handoff for stage 3 (the client)

> **Superseded (2026-12-15) by `STATE-MODEL-S4-HANDOFF.md`**: stage 3 is built; start there. Its §3 (the wire), §4 (what is still open from stage 2) and §5 (the release checks) are still read from there.

Written 2026-12-08 at the end of stage 2 (`docs/wip/STATE-MODEL-PLAN-S2.md`, Task 18). Self-contained: a fresh
session starts here. Supersedes `STATE-MODEL-S2-HANDOFF.md` and `STATE-MODEL-S2-MID-HANDOFF.md`.

Read first: ADR 0177 (the model; "Stage 2 as built" has the module layout, the wire and the state files),
`docs/wip/DES-STATE-MODEL.md` (the design; §12 the stages), `docs/parallel/decisions.md` H193–H270 (every ruling;
stage 2's are H232–H270), ADR 0169's amendment of 2026-12-08 (the plan status).

**Start here:** stage 3 has no plan yet. Branch `sm-s3` from `sm-s2` in its own worktree, design the client (strip,
command line, sections, request chip) with clickable mockups before any plan (memory: mockups, not ASCII; the design
rules for every UI), then write `docs/wip/STATE-MODEL-PLAN-S3.md` on §3's wire and §4's list.

## 1. Where it is

- **Branch `sm-s2`**, worktree `/home/nklx/dev/personal/sourcedcs-sm2`, finished 2026-12-09 after the end review's fix
  wave (H271–H278); `main` is merged into it locally.
  The lane worktrees `../sourcedcs-sm2-{a,b,c,d}` (branches `sm-s2-{a..d}`) are spent. **Nothing is pushed or merged
  to `main`.** `v26-p1` (filed-plan piece 1) is also unmerged; stage 2 rebuilt plan posting on records (H263), so
  piece 1's Board code is not needed.
- The build ledger is `sourcedcs-sm2/.superpowers/sdd/STATE-MODEL-PLAN-S2/` (progress.md, task-N-report.md,
  questions.md, mid-review-rulings.md): history, not needed to start.
- Suites at the end (2026-12-09): crc-sync 1715/1715, crc-desktop 869/869, sot 281 (8 skipped, the Postgres
  integration test), sot-client 34/34, sourcedcs-web 172/172, atobrief 95 (1 skipped). Playwright: only
  `airspace-panel.spec.js` (14/14) and `u-panels-ghost.spec.js` (7/7) have run; the other kept specs are checked
  statically only.
- **Wire protocol 11** is recorded and unshipped. Every stage-2 wire change shares it until the next crc-desktop
  release; v2.6.0 is one client release (§5).

## 2. What stage 2 built

- **crc-sync runs the model.** `src/flight/` (pure: the stage-1 machines plus visibility, sections, field descriptions,
  receivers between Facilities, world reads, create/end/callsigns, the release-switch and runway-status grammar).
  `src/flight-runtime/` (the store and its persistence, history, archive and retention; the real Lookups and the Track
  view; the 1 Hz world feed binding tracks by beacon code; the plan link posting filed DD1801 plans and sending the
  status back; the flight wire; the surveillance identity and conflict-alert adapters; staffing). `src/facility/` (the
  new facility files, discovered as before).
- **The SOT** has per-operation senders; crc-sync sends `flight-plans.dd1801` `status`; one open plan per callsign
  (ADR 0169 amendment). sourcedcs-web follows the guards.
- **The cut** (H232, H234–H236): the Board, Strips, Bays, NLA, the old hub frames, the carrier and tactical runtimes
  (H204), metrics, traffic counts, conformance, the airspace-entry alert, SFA, PAR, the soak and freeze harnesses, and
  crc-desktop's FLIGHT STRIPS, carrier, PAR, runway-status, METRICS panels and the label menu. Lists:
  `docs/wip/state-model-s2/cut-list.md`, `client-cut.md`. Kept: airspaces, codes, sign-on/positions, frequencies,
  bookings, conflict-alert suppress, the radar picture.
- **Facility files** in the new format (ADR 0177; RUNBOOK "Adding or removing a Facility"): Incirlik (LTAG) and the
  Center shipped; Konya (two fields, LTAZ invented, H267) as a test and e2e fixture. Outside every jurisdiction area is
  Class G; the Center owns the drawn area SYRIA-CENTER (H266).
- **State files:** `state/flight-world.json`, `flight-history.jsonl`, `flight-ended.jsonl` (ENDED records leave the
  world once their end cannot be undone: the ending item left the kept items, or 15 wall minutes passed),
  `flight-archive/`, `efsp-stores.json`; an `efsp-board.json` stops start-up until `tools/split-board.js` has split it
  (RUNBOOK "State-model switch-over"). A mission reset ends every ACTIVE flight `MISSION_RESET` (its plan closes) before
  it archives.

## 3. The wire family (what the client is built on)

All messages carry `version: 1`; an unknown key is refused. Every message except `flight-resync` names a `hat`, a
Position the session holds (else `UNKNOWN_POSITION`), and a `clientMutationId`.

**Client → server** (`crc-sync/src/flight-runtime/wire/messages.js`):

| type | fields | what |
|---|---|---|
| `flight-entry` | `subjectId, text, basedOn` (changed by H290, `STRIP-LINE.md`; before: `fact?, basedOnVersion?`) | one typed line; the grammar routes `text` to a fact; a trailing `CW <POS>…` attests coordination; `subjectId` may be a place (`LTAG`, `LTAG/05-23`, `LTAG/05`); `basedOn` makes it STALE_FACT-safe |
| `flight-answer` | `requestId, answer, args?` | grant, unable, stand by on a request to this hat; CHOOSE answers pick a candidate |
| `flight-undo` | `subjectId` | undo the hat's last item on the subject (S7) |
| `flight-create` | `callsign, rules, airborne, aircraft?` | a flight by hand (`create` positions only); IFR gets a code; `planRef` is stripped |
| `flight-end` | `subjectId` | end the record (reason by hand) |
| `flight-bind` | `subjectId, trackId \| null` | bind or unbind a track by hand (persists `byHand`) |
| `flight-view` | `subjectId, order?, colour?, remarks?, dismissed?` | the hat's own view marks; at least one |
| `flight-resync` | — | ask for a fresh snapshot |

**Server → client** (`frames.js`, `session-view.js`, `view-diff.js`):

- `flight-ack { clientMutationId, ok, refusal?: { code, detail?, by?, candidates?, heldBy? }, itemId? }`, always
  **before** the change's delta. `code` is from `src/flight/refusal.js` `REFUSALS` (the client words them; the kept
  families' words are in `panels/efsp/panel/refusal.js`). `candidates` lists CHOOSE options (`@LTAG`, `LTAG/05`, Position
  ids); `heldBy` names who holds a callsign. A refusal never names a flight the session does not see (`heldBy`, `by`
  and `candidates` dropped; a CODE_IN_USE detail is "code <code> in use by <callsign>" only when the holder is seen,
  `wire/refusal-scope.js`). A throw in any handler answers `INTERNAL_ERROR` ("internal error: the message was not
  applied") and is logged; the process stays up. `flight-view` answers `UNKNOWN_SUBJECT` unless a hat of the session
  sees the flight.
- `flight-snapshot { flightSeq, flightEpoch, missionId, hats, records, relations, requests, places, views, sections,
  options, items }`: replaces everything. Records carry `filed` and `planNote`; `items` are the last 50 per visible
  subject. Sent at connect, on `flight-resync`, when the session's hats change, and on a new epoch.
- `flight-delta { flightSeq, flightEpoch, records, relations, requests, places, views, sections, options, items }`: a
  **state diff against the session's last base**, not an event list. `records`/`relations`/`requests`/`places` are
  `{ updated, removed }`; `views` and `sections` are two-level maps (`null` = gone); `options` is `diffOptions`. Every
  session gets one per change (empty if nothing of it is theirs).
- The heartbeat `efsp-heartbeat` carries `{ stores, flightSeq, flightEpoch }`. A client two beats behind sends
  `flight-resync`.

**Field descriptions** (`src/flight/options*.js`; the client renders, it decides nothing, H197):

```
Options     { [fact]: Description, requests: RequestCue[] }      per subject per hat
Description { fact, writable, shape: 'none'|'choice'|'range'|'text', range?, choices?, tokens, reason?, version }
RequestCue  { requestId, fact, kind, from, shape: 'none' }
Section     { section: 'outbound'|'inbound'|'transit', group, sortKey, dimmed }
```

`tokens` are the words the command line offers; `reason` is why a fact is not writable (a refusal code);
`version` is what `basedOnVersion` echoes.

**Client rules:** apply frames in order; ignore a `flightSeq` below the last applied; a new `flightEpoch` or a
snapshot replaces all state; never derive a rule from data the server did not send. Read scope: a session sees only
its hats' party flights, their places, relations, requests and items (`item-scope.js`); truth never reaches it. The
replay cache is keyed by controller + `clientMutationId` (5000 entries, 10 min), so a resend after a reconnect gets the
first answer again; resend with the same id. The words added in stage 2 are DES §11b (`CW`, `@<ICAO>`, `XVS`, `XFLW`,
`XPART`, `RQD`, `AUTO`, `OPEN`, `CLSD`, `WORKS`, `INSP`).

**Kept frames still on `/feed`:** `efsp-snapshot` (airspaces, frequencies, `facilityTopology` from the new
directory, of which the client reads only the Positions and their roles), the airspace/frequency/sign-on families,
`efsp-positions` (one per Facility, the sign-ons; `hatOffers` is cut), `efsp-alerts` (`conflictAlert` only). The
surveillance identity still uses the old key names (`flightDataId`, `flightDataCallsign`, …) in `presentation.js`;
stage 3 renames them with the wire.

## 4. What stage 3 builds, and what the server still lacks

**Stage 3 (client):** a generic strip from `Options` and `Section`, the command line (typed FAA words, the `tokens`),
sections and their order, the request chip, the per-hat view marks, the refusal wording for the flight codes, and the
flight bindings into `atc-scope.js` (it answers `NO_RECORDS` until fed). Kept for it: geojson's
`buildFiledRoute`/`parseFiledRouteWaypoints` and the filed-route layer (unused). `efsp-change-bus.js`: only
`ORDER.VIEW` (the default) is used since stage 2; `RESOLVE`, `PANEL` and `BAYS` wait for the strip views. The
FREQUENCIES panel offers ADD SFA only to a Facility that already has an SFA record (`frequency-panel.js`
`_freqHasSfa`); a Facility with an SFA pool in its file but no record yet (a fresh SOT before the import) needs the
snapshot to say which Facilities have a pool, a wire change (end review R4 M6). `ws-message-contract` lists the flight frames and the 8 messages as stage 3's.

**Client losses since Task 17** (accepted, H235; bring back or rule):
- ATC sessions lost the label menu's SUPPRESS (Track Info stays for tactical only).
- ~~A saved layout that names a removed panel falls back to the default.~~ Fixed (R4 M8): the removed panels are
  pruned and the rest of the layout restores (`dock-layout-prune.js`).
- No METRICS UI (`GET /api/server/resources` still answers).
- Airspace cards list no flights inside or filing through, and no route count.
- The sign-on reconnect notice is only logged.
- The conflict-suppress refusal shows only on the AIRSPACE panel.
- APRT shows the true heading through the magnetic conversion.
- `docs/efsp-usage-guide.md` and `docs/efsp-briefing.md` describe the cut UI (marked as history).

**Deferred past stage 2** (from the stage-1 ledger):
- The aircraft category for `FREQ_CHANGE_RESTRICTED` (4-7-4, 3-9-3 b 2): no category data.
- Speed at or above FL390 without pilot consent (5-7-1 c 1): no consent word. A high-altitude approach (c 2).
- `track.highAltApproach`, `track.belowMissedAlt`: no approach data; the lookups answer null.
- Participation `leftArea` (H216) and SUA places (stage 4's SUA work).
- The clearance limit `A<ICAO>`: needs an airport lookup.
- Q12 a (converted entries skip `checkRunway`), the receiver's own `FC Y` while SENT, 3-9-6 same-runway separation.
- The SRS check-in cue (frequency `confirm` offered when SRS hears the aircraft); the confirm entry works by hand.

**Server gaps found in stage 2:**
- One release owner per runway owner (Q19); per-end release owners are not built.
- Plan adoption at a VFR→IFR conversion (row 10, Q38): with piece 1b.
- No PROHIBITED-HOT rule on places (P2; `places.js` says stage 4).
- A fix in a facility file is checked for shape only (H267); a fix check against mission data at load is not built.
- The filed cache is memory-only: after a restart nothing posts or purges until the SOT answers, and
  `groundFieldOf` loses a parked flight's departure field until then.
- Every delivered frame recomputes each session's view (`partiesOf`, `optionsFor` per subject per hat); memoise per
  frame per hat set if the soak shows the cost.
- Consolidation: `staffing.hatsOf` covers unstaffed Positions by the lists, but the `hatOffers` frame is cut, so a
  controller is not told.
- No tool removes a place from `state/flight-world.json` when a field leaves the facility files (RUNBOOK says by hand).
- Size: `store/flight-store.js` is at 274 lines (add new files, not to it); `src/ws-hub.js` is 837 lines.

**Known limits after the end fix** (accepted, H271–H277):
- A runway status carried by `split-board` keeps only its state (OPEN, CLOSED, works, inspection): who closed it and
  why, the last inspection, a pending request to tower, the active runway, a runway change and the PAR values are lost
  (the runway place's fact carries no values; the extras come back with stage 4's runway-status work).
- The carrier-flight logic stays in surveillance (`surveillance/identity.js` `carrierFlightIds`/`carrierFlight`, the
  carrier rule in `presentation.js`, ADR 0156) for stage 4's carrier; nothing feeds it (`isCarrierFlight` is false).
- An end's 15-minute undo window lives in memory: after a crash or restart every ENDED record in the world counts 15
  minutes again from the start (an end stays undoable as long as the rule says or longer, never shorter).
- The world recheck (and the mission reset's ends) run flights in id order (`store/reset.js` `activeIds`): where two
  flights' world events compete, the lower id goes first; no phase or priority order.
- A world end (NO_PARTY, PLAN_GONE, …) cannot be undone by any controller but still waits its 15 minutes before it
  leaves the world.
- A `flight-entry`, `bind`, `end` or `undo` on a flight the session does not see still answers its own code (e.g. a bare
  `NOT_WRITER`), so the code alone shows that the id exists.
- `efsp-alerts`' empty old slices were dropped inside protocol 11; `alerting.json` keeps its unread sections
  (`conformance`, `airspaceEntry`, `tofiRegime`, `handoff`) for stage 4.

**Stage 4 (alerts and add-ons, on facts):** conformance, the airspace-entry alert, CA/MCI exemptions over relations,
SFA, PAR, metrics and the METRICS UI, traffic counts, the alert scramble, time chains, the runway-status extras, stereo
routes, SUA places, ATIS's active runway. Carrier, then tactical, come back as their own machines (H204).

## 5. Release checks before v2.6.0

Stage 5 is release readiness, stage 6 piece 1b; v2.6.0 ships after both. Before the tag:

- **Prod `state/`** (the human runs every command on `sdcs-prod`; my read-only check was refused by the classifier).
  Boot the new crc-sync on a copy of prod's `state/` first (memory: check prod state before release). Steps: RUNBOOK
  "State-model switch-over". Check each:
  - `state/efsp-board.json` → `tools/split-board.js` with crc-sync stopped, right before the Deploy approval. Read its
    output: the runway statuses carried, the areas dropped (expect `CVN-72-CCA (Syria, CARRIER)`), the old audit log
    copied to `flight-archive/efsp-mutations-pre-0177/`. A runway or release mode it cannot place refuses the run.
  - `state/efsp-airspaces.json` with `fallbackFacility` stops start-up; a copy without SYRIA-CENTER starts, but
    everything outside the Incirlik areas is then Class G, nobody's.
  - A registry JURISDICTION area overlapping SYRIA-CENTER stops start-up (the import refuses).
  - An area in `efsp-stores.json` of a Facility no facility file names stops start-up (split-board drops them; only a
    stores file made another way has one).
  - An old-format facility copy, or a carrier or tactical copy, stops start-up, and `split-board` refuses on it first.
  - `alerting.json` overrides: its unread sections stay valid keys.
  - After a rollback, delete `flight-archive/efsp-mutations-pre-0177/` before splitting again.
- **Rebuild the release gates** (H236, 3A): the soak on the flight wire, the freeze goldens from the scenario format,
  Playwright (crc-desktop's `e2e/helpers/harness-env.js` still sets `CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH`; point it at a
  missing file or drop it), then every suite. Of Playwright only `airspace-panel.spec.js` has run since the cut (14/14,
  its two old TAC_C2 tests rewritten on OPS and the route-count assertion dropped, R4 I1) and `u-panels-ghost.spec.js`
  (7/7, its pruned-layout row pins AIRPORT, which the harness has no airport radar to keep open).
- Konya LTAZ coordinates are invented (H267): a fixture only, never shipped.
- sourcedcs-web's test fakes (`test/fpl1801-amend.test.js`, `fpl1801-sot.test.js`) still echo the old SOT text "An
  active flight plan already exists"; harmless (they pass the text through) but stale.
- The wire gate holds crc-sync until the protocol-11 client is published: release in the RUNBOOK's order.

## 6. Open questions for the human

None. H218, H229 and H255 were confirmed as built on 2026-12-15 (H279).

## 7. Found by the mockup (2026-12-15), for PLAN-S3

The mockup is `docs/wip/state-model-s3/mockup/` (throwaway; `node build.mjs <out.html>`), on the real flight store.

1. `LUAW` and `CTO` are accepted on a runway that is CLOSED or SUSPENDED_*. 7110.65 3-3-2: "a clearance cannot be issued". Refuse them, and the landing clearances.
2. `CLR <route>` and `RTE <route>` refuse `DCT` and airports (UNKNOWN_FIX), so a filed route cannot be edited and sent back.
3. `tokens` in `options` are patterns, not words. The client needs the words valid now for the selected strip: a dry run on the server, on demand (the mock's `entriesFor`, 5 to 30 ms per Position).
4. The engine accepts senseless entries by phase (`ILS 05`, `RC`, `RH` on a parked flight). Tighten them.
5. A flight whose section its control holder does not list is invisible to the holder (H281, LC and transit). Start-up should refuse a Facility file where a Position that can hold control lacks a section a flight can land in.
6. `PAT <leg>` does not move an unplanned VFR flight out of transit; it is at the field, so inbound.
7. Client: refused text is dropped when the selection changes (else it can go to another aircraft); Esc closes a popup wherever the focus is.
