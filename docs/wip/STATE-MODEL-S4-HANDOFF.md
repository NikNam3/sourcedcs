# State model: handoff for stage 4 (alerts and add-ons)

Written 2026-12-15 at the end of stage 3 (`STATE-MODEL-PLAN-S3.md`). Self-contained: a fresh session starts here.
Supersedes `STATE-MODEL-S3-HANDOFF.md` and `STATE-MODEL-S3-FINISH-HANDOFF.md`; §3 of the first (the wire) is still the
description of every message and frame but `flight-suggest` / `flight-suggestions`, which came with stage 3.

Read first: ADR 0177 (the model), ADR 0178 (the client), `DES-STATE-MODEL.md` §5.5, §6.3, §6.4b and §12,
`../strip-commands.md` (the typed words), `../parallel/decisions.md` H193–H286 (every ruling, newest last).

**Start here:** stage 4 has no plan yet. It is many small things, not one: agree the order with the human, then plan and
build them one group at a time (§3). A group that shows something new on a strip or the scope starts with a clickable
mockup or the try-out, not with a text.

## 1. Where it is

- Branch `sm-s3`, worktree `../sourcedcs-sm3`, cut from `sm-s2`. **Nothing is pushed or merged to `main`**, and `main` has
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
| Separation | CA/MCI exemptions for MARSA, formation, visual separation, authorised participation | `flight-runtime/adapters/track-control.js` `EXEMPTIONS` answer none; an ATC session has no SUPPRESS for a conflict alert; its refusal shows only on the AIRSPACE panel |
| Conformance | altitude and route against the track | `app/tickers.js`, the geojson tag |
| Airspace | the predictive airspace conflict, the no-permission alert, SUA places (cold / pend / hot, using and controlling agency, H208), PROHIBITED starts HOT | `store/places.js`, `facts/place/sua-status.js`; airspace cards list no flights inside or filing through |
| Control and time | handoff not accepted near the boundary, not checked in, control uncovered, void time passed, EFC and clearance limit, time chains | DES §6.3 |
| Runway | who closed it and why, inspection, the active runway from the wind, the runway change; ATIS reads it | `app/sim-wiring.js`; the place's fact has only its state |
| SFA and PAR | the pool and its frequency on a flight; the PAR scope | `efsp/index.js`; FREQUENCIES offers ADD SFA only to a Facility that already has an SFA record, so a fresh SOT needs the snapshot to say who has a pool |
| Numbers | METRICS panel, traffic counts | `GET /api/server/resources` still answers |
| The rest | alert scramble, stereo routes as entries, surveillance hints | `stores.js`, `stereo-routes.js` |

The old guide, `../archive/efsp-usage-guide-old-model.md`, says what each of them did for a controller. It describes
the old Board: take the behaviour, not the design, and check the FAA text first.

Carrier, then tactical, come back later as their own machines (H204); nothing feeds the carrier logic left in
`surveillance/identity.js`.

## 4. Asked of the human, not answered

1. `TA 05` (TACAN approach) looks like `T A 05` (taxi via A). Proposed: `TAC 05`.
2. `L 05` (cleared to land) looks like `L050` (turn left heading 050). Proposed: `LD 05`; else `TL050` / `TR050`.
3. After LC's handoff to AP is agreed, LC's altitude change needs `CW AP`, also when one controller holds both. Proposed:
   the server accepts it when the approval would come from the same session's other Position.

A changed word changes `src/flight/grammar/`, `suggest/candidates.js`, the client's `word-notes.js` and `fact-text.js`,
`../strip-commands.md` and `../efsp-usage-guide.md`; tests run the examples of the first and compare the maps.

## 5. Promised or noted, not started

- **Several actions on one line**, all or nothing: `V11 L090 060 S210`. Promised as the step after the new words.
- **Drag as a handoff**, "keep it as a note": a strip dropped on another own Position's section is that Position's word.
  Only offered targets light up, the strip lands where its facts put it, one with no target cannot be lifted.
- `E ILS` (expect an approach) needs a new kind in the engine.
- Center covers an empty approach's airspace only (H284): with the openAIP round.

## 6. Small things known and left

- `FC X` from Center before the flight has a radar target is a frequency change only (H212); nothing says that no
  handoff was made.
- `DCT LTAG` is refused when no navpoint has that name: an airfield is no fix.
- `C LTAG VIA KEMER` in one entry is refused: limit and route are two entries.
- `AP` right after takeoff or in a turn is refused for a military jet (4-7-4), though the chip is offered.
- An altitude needs three digits: `60` is "not an entry".
- The engine takes a word early that nobody would say yet (`ILS 05` for a parked flight). It is not offered, only typed.
- Words naming another flight (`VS`, `MARSA`, `FLW`, `FORM`) are offered open; the callsign is typed whole.
- While the line has the focus, a push-to-talk key inside the window is not heard; global push-to-talk is.
- A field popup closed while its entry is under way: the late answer closes whatever popup is open by then.
- APRT shows the true heading through the magnetic conversion.
- Still open from stage 2: `STATE-MODEL-S3-HANDOFF.md` §4, "Deferred past stage 2", "Server gaps" and "Known limits"
  (without the clearance limit `<ICAO>`, built as `C <ICAO>`).

## 7. After stage 4

Stage 5 is release readiness: the soak on the flight wire, the freeze goldens from the scenario format, the checks on a
copy of production's `state/`. Stage 6 is piece 1b (pickups) on the new model, then v2.6.0. The list of release checks is
`STATE-MODEL-S3-HANDOFF.md` §5, still valid; of its Playwright point, the whole suite ran at the end of stage 3.
