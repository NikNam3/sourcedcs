# 0187: Stereo routes live in the SOT, and OPS files them from CRC

**Status.** Accepted (2026-12-21). [SOURCE-DEFINED]: `docs/wip/DES-STEREO.md`, approved by the human on 2026-12-21.
Built on branch `sm-s3-stereo` (cut from `sm-s3`); ships with v2.6.0. **Supersedes** [0050](0050-stereo-routes-expanded-server-side.md)'s
storage and filing (the table was crc-sync config, filed through the old Board's Block `9F`). **Amends**
[0169](0169-flight-plans-and-airspace-bookings-in-the-sot.md): `flight-plans.dd1801`'s `file` has a second sender.

## Context

A stereo route is the squadron's canned route, filed by its short name instead of a whole plan (locally defined routes
filed with base ops). The squadron flies four, the Incirlik departures KEMER1, MANAZ2, MANAZ3 and TARSU4. Stage 3 of
the state model removed the old Board, and with it the only way to file one; crc-sync still loaded its table, read by
nothing. The human (2026-12-21): the table goes into the SOT, so the website can edit it later; OPS files a stereo from
CRC; everything after that is an ordinary plan ("normal once the strip is at clearance").

## Decision

1. **The SOT holds the table**: domain `routes`, item `stereo`, a record item (`record-ops.ts`) keyed by the route's
   name (`^[A-Z][A-Z0-9]{0,11}$`), record `{ route, departure, destination, altitude: { unit: 'F'|'A', value },
   active, description? }` (`sot/src/domains/routes/`). Sender `admin` only; the website editor will add itself as a
   sender. An inactive route is kept and never offered. `description` is never shown or filed.
2. **crc-sync follows it** (`src/efsp/stereo-routes.js`, beside the frequencies' follower) and keeps nothing of its own:
   `config/efsp-stereo-routes.json`, `GET /api/stereo-routes` and `CRCSYNC_EFSP_STEREO_ROUTES_PATH` are gone, and a
   `state/efsp-stereo-routes.json` or that variable stops start-up (`src/facility/files.js`, `MOVED_TO_SOT`).
3. **Who may file is the facility file's `file` list**, a required key beside `create` (Incirlik: `["OPS"]`). Filing
   makes a plan, `create` makes a strip; OPS files and makes none. The topology carries `mayFile` per Position.
4. **The filing is one plan, never a strip**: the kept EFSP family `efsp-plan-file` (`src/efsp/wire/families/plan-file.js`;
   `{ actingPositionId, callsign, aircraft, stereo, at? }`, `aircraft` as Block 3 is typed, `at` a mission hhmm).
   crc-sync builds an ordinary DD1801 from the record (`flight-runtime/plans/file-stereo.js`: IFR, military, the
   record's route, level and aerodromes, never the stereo's name; the time real Zulu dated by `DOF/`; filed by the
   controller's own account) and sends `op: 'file'` to the SOT, which checks it as any plan. The ack waits for the SOT
   and carries the plan's id. The plan then posts to CD as every filed plan does.
5. **Refusals**: `NOT_HOLDING_POSITION` (a hat the session neither holds nor covers, as the strips read hats), `MAY_NOT_FILE`, `UNKNOWN_STEREO`, `STEREO_INACTIVE`, `SOT_UNAVAILABLE` (no
   answer for the routes, or no SOT) and the SOT's own (an open plan already holds the callsign, with its words).
6. **The client**: FILE beside `+` in the STRIPS head for a hat with `mayFile`; a popup with one line
   (`CALLSIGN TYPE [hhmm]`) and the offered routes as buttons, the route as the tooltip. The list rides the snapshot's
   `stereoRoutes` and `efsp-stereo-delta`.

## Consequences

- The SOT has two filers of plans: the website and crc-sync. Amend and delete stay the website's; the filing
  controller sees the plan in their own list there.
- After `C`, the strip's ROUTE block stays empty for these four routes: each names `ERGEP/D1+00` or `MUT/D1+00` and
  fixes the mission knows only when it has nav points by those names. A website plan with the same route does the same.
- The four records are put by hand once (`infra/RUNBOOK.md`, "Stereo routes"); there is no import tool.
