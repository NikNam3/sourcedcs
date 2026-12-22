# Stereo routes on the new model (design)

Written 2026-12-21 on branch `sm-s3-stereo` (cut from `sm-s3`), worktree `../sourcedcs-stereo`. **Built** 2026-12-21:
ADR 0187 (0186 is the alerts', check the number at merge). §10 lists where the build differs from §5 and §6.

## 1. Intent

A stereo route is the squadron's canned route, filed by its short name instead of a whole flight plan (real practice:
locally defined routes filed by phone with base ops, `docs/archive/efsp-usage-guide-old-model.md` §4A). The squadron
has four, the Incirlik departures KEMER1, MANAZ2, MANAZ3, TARSU4. The human kept them "definitely" (H196); stage 3
cut them with the old Board, and today crc-sync still loads its table (`src/efsp/stereo-routes.js`,
`config/efsp-stereo-routes.json`, `GET /api/stereo-routes`) but nothing uses it.

The human, 2026-12-21:
1. The table lives in the **SOT**, so the website can edit it later.
2. **OPS files a stereo in CRC** (option A): OPS files the plans at Incirlik (H303), works no strips, and today has
   no way to file except the website's DD1801 form.
3. Everything after that is ordinary: the plan posts to CD as every filed plan does, CD clears it with `C` (as filed).

## 2. Goals, non-goals, anti-goals

Goals: the table as SOT records; OPS files a callsign on a stereo from CRC in one small popup; the result is an
ordinary DD1801 in the SOT that posts by itself.

Non-goals: editing the table on the website (later; the SOT shape allows it now). A stereo word on the command line
(`C VIA KEMER1`). A stereo picker on the website's DD1801 form (cheap to add later, it reads the same records).
The empty ROUTE block of these four routes after `C` (below, §8). Discord notice of a plan filed from CRC.

Anti-goals: a second path from a plan to a strip (OPS's filing must end in a plan, never a strip made at CD
directly); a stereo name inside a filed plan (local symbology stays local: the plan carries the expanded route, as the
old code did); any default route, default stereo or invented record.

## 3. Approaches (picked: A)

- **A. OPS files from CRC, crc-sync sends a DD1801 to the SOT** (picked). One path from plan to strip, OPS stays in
  CRC. Costs a second filer of plans in the SOT (ADR 0169 amended).
- B. A stereo picker on the website's plan form. Smallest, but OPS leaves CRC mid-session.
- Ruled out: a strip made at CD with the route stored on the flight. It would be a second source of a filed route
  beside the plan link.

## 4. The SOT: domain `routes`, item `stereo`

- A record item made with `record-ops.ts`'s `createRecordItem`, as `units` is: table `sot_routes_stereo`, one record
  per route, put and delete one at a time, read whole sorted by key. Sender `admin` only (the website editor later adds
  `sourcedcs-web` as a sender; nothing else changes).
- **Key** = the route's name, `^[A-Z][A-Z0-9]{0,11}$` (`KEMER1`). The old normaliser (`PACK 1` = `pack-1`) goes: a
  key is already the one form, and a sender upper-cases nothing for you.
- **Record**: `{ route, departure, destination, altitude, active, description? }`
  - `route`: the DD1801 field 15 text, non-empty, at most 1000 characters (the plan's own limit), upper case.
  - `departure`, `destination`: four-letter ICAO, required (a DD1801 needs both, fields 13 and 16).
  - `altitude`: the field 15 level as the plan holds it, `{ unit: 'F'|'A', value: '220' }`, required.
  - `active`: boolean, required. An inactive route is kept and listed to admin, never offered.
  - `description`: optional text, at most 2000, never shown or filed (H138 U4).
  - Any other key is refused by name (`remarks` included, as today).
- The four shipped records are put by hand once (`infra/RUNBOOK.md`, a new section "Stereo routes": four
  `tools/send.ts routes stereo` puts, the values from today's file). No import tool for four records.

## 5. crc-sync

- **Reading**: the item is followed like the DD1801 collection (`app/sot-collections.js`'s follow, an SSE topic,
  `routes.stereo`), kept in memory, `old` while the SOT is away. Without an answer there are no stereos: the popup lists
  none and a file is refused `SOT_UNAVAILABLE`. An `old` answer still files (the SOT checks the plan itself).
- **Gone**: `src/efsp/stereo-routes.js`, `config/efsp-stereo-routes.json`, `CRCSYNC_EFSP_STEREO_ROUTES_PATH`, and
  `GET /api/stereo-routes` with crc-desktop's proxy entry (the list rides the snapshot instead, below). A
  `state/efsp-stereo-routes.json` stops start-up naming the file ("now SOT records, delete it after the put"), as
  `state/efsp-frequencies.json` does (ADR 0171).
- **Who may file**: a new facility-file key `file`, the Positions that may file a plan, like `create` beside it
  (`facility/schema.js`; may be empty; each a Position of the file). Incirlik: `"file": ["OPS"]`. The topology
  snapshot carries `mayFile` per Position, as it carries `mayCreate`. No role or id in code.
- **The message** `plan-file` on `/feed`: `{ clientMutationId, hat, callsign, aircraft: { type, count? }, stereo, at? }`.
  Refusals (each in `refusal-codes.js`): `NOT_YOUR_POSITION` (hat not held), `MAY_NOT_FILE` (hat not in `file`),
  `UNKNOWN_STEREO` / `STEREO_INACTIVE` (named), `SOT_UNAVAILABLE`, and the SOT's 409 (an open plan holds the
  callsign) passed on with its text. Ack: `{ ok: true, planId }`.
- **The plan it sends** (`op: 'file'`, new file `flight-runtime/plans/file-stereo.js`): field 7 the callsign; 8 `I`
  and `M`; 9 the count (default 1) and the type, the wake category from `aircraft-data.js`; 13, 15, 16 from the record;
  `depTime` and `DOF/` from `at` (mission Zulu hhmm, the instant nearest now as the command line reads a time,
  `grammar/time.js` `hhmmToMs`; none = now), converted to real UTC with `plan-time.js`'s `toRealMs`; the DOF pins the
  day so `realDepartureMs` never guesses it; `submittedBy` the controller's account (`sub`, `name`) from the session.
  Everything else empty, as a pilot leaves it on the website.
- **The SOT**: `flight-plans.dd1801`'s `opSenders.file` gains `crc-sync` (ADR 0169 amended; amend and delete stay the
  website's). Nothing else in the domain changes.
- From there it is today's code: the plan arrives on the followed collection, `post.js` posts it to CD when its
  P-time is within 45 minutes (now, for a stereo filed for now), CD clears it with `C`.

## 6. crc-desktop

- The STRIPS panel head shows **FILE** beside `+` for a hat with `mayFile` (`head-view.js`). OPS, which has no
  sections, sees the head and nothing else.
- FILE opens a popup like `+` (`panels/flight/file-stereo.js`, built from `popup.js` and `popup-parts.js`): one line
  `VIPER11 F16` (or `2F16`), the stereo names as a segment row (active ones, in key order), an optional time `hhmm`.
  Enter files; a refusal shows in the popup's refusal line (`refusal-words.js`); success closes it. No explanation
  text; the route shows as the stereo button's tooltip.
- The stereo list comes in the snapshot (`stereoRoutes: [{ name, route, departure, destination, altitude }]`, active
  only) and a frame when it changes; a leaf module `panels/flight/stereo-routes.js` keeps it.

## 7. Duplication check (searched 2026-12-21)

| New piece | What exists | Decision |
|---|---|---|
| SOT record item | `record-ops.ts` `createRecordItem` (units, weapons, airspaces) | reused as is |
| record check | `stereo-routes.js` `validateStereoRoutes` | ported to the SOT's `validate.ts`, then the crc-sync file goes: one table, one check |
| crc-sync reading | `app/sot-collections.js` (DD1801, airspace follow); `reference-reader.js` (get at mission load) | the follow: a change lands at once, which the later website editor needs |
| filing a plan | sourcedcs-web `routes/fpl1801.js` POST builds the same body | the field rules stay the SOT's (`validate.ts`); crc-sync builds only the body. Separate because the web's route is an HTTP form handler |
| who may | facility `create` / `mayCreate` | a sibling key: filing makes a plan, `create` makes a strip; OPS files and creates none (H303) |
| real/mission time | `plan-time.js` `toRealMs`, `realDepartureMs`; `grammar/time.js` `hhmmToMs` | reused as is |
| popup | `new-strip.js`, `popup.js`, `popup-parts.js` | a sibling of `new-strip.js` on the same parts |
| stereo list on the client | `/api/stereo-routes` + proxy entry | removed; the snapshot carries it, like `facilityTopology` |

## 8. Known and left

- After `C`, the strip's ROUTE block stays empty for these four routes: `rows-clearance.js` row 13 drops a filed route
  with any name the map does not know, and each has `ERGEP/D1+00` (a delay) and fixes that exist only when the
  mission has nav points by those names (H152). A website plan with the same route does the same today. Not in scope
  (human, 2026-12-21: "normal once at clearance").
- The website shows the plan in the filing controller's own list; they may delete it there while it is submitted.

## 9. Module layout

SOT: `src/domains/routes/{domain,validate}.ts`, a migration, `tests/routes-stereo.test.ts`.
crc-sync: `flight-runtime/plans/file-stereo.js` (the body), `flight-runtime/wire/` (the message, its handler entry),
`app/sot-collections.js` (the follow), `facility/schema.js` (`file`), the topology snapshot, a `src/efsp/stores.js`-style start-up refusal of the old state file; deleted `efsp/stereo-routes.js`, its
config and route.
crc-desktop: `panels/flight/{file-stereo,stereo-routes}.js`, `head-view.js`, `facility-topology.js` (`mayFile`),
`proxy-routes.js` (entry removed).
Docs: ADR 0187, ADR 0169 note, `infra/RUNBOOK.md` "Stereo routes", `docs/efsp-usage-guide.md` ("New strips"),
`CLAUDE.md` (the SOT's domains, crc-sync's config list).

## 10. As built (2026-12-21)

- The message is the kept EFSP family **`efsp-plan-file`** (`src/efsp/wire/families/plan-file.js`, ack
  `efsp-plan-file-ack`), not `plan-file` on the flight wire: the flight wire answers synchronously and the filing waits
  for the SOT; the family skeleton gives the gate, replay, audit and the late ack, as the frequencies use it.
  `{ actingPositionId, callsign, aircraft, stereo, at? }`; `aircraft` is Block 3 as typed (`F16`, `2/F16`, read by
  `aircraft-data.js`'s `parseAircraftData`), not `2F16`. A Position not held is `NOT_HOLDING_POSITION` (the existing
  code), not `NOT_YOUR_POSITION`; a malformed callsign, type or time `VALIDATION_ERROR`.
- The follower is `src/efsp/stereo-routes.js`, built by `createEfsp` beside the frequencies'; a change sends
  `efsp-stereo-delta { stereoRoutes }` through the same sink (`createEfsp`'s `onFrames`). The SOT-answer mapping is
  `src/efsp/sot-outcome.js`, shared with the frequencies.
- The client's list is the leaf `panels/efsp/stereo-routes.js` (EFSP snapshot state, beside `frequency-state.js`); the
  popup words refusals with `panel/refusal.js`'s `refusalSentence` (kept codes), and the time is typed on the one line.
- `crc-sync/tests/file-stereo.test.mjs` runs the SOT's own plan check over the body built for each shipped route.

## 11. Left to the builder

The migration's shape (as `sot_units`); the SSE topic wiring; the exact frame name for a changed list; test names.
Wire protocol stays 11 (`npm run wire:record`).
