# 0193: Published points live in the SOT, and one index says what a name means

**Status.** Accepted (2026-12-22). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-22-published-points-design.md`,
approved by the human on 2026-12-22. Built on branch `traffic`. **Amends** [0128](0128-a-transit-through-active-sua-is-a-request-to-the-side-that-separates-its-users-restrictions-are-ordinary-strip-assignments.md) §5:
the point index has a fourth source.

## Context

crc-sync knew only the points of the DCS mission file, the airports and the fixes of the squadron routes. A route naming any
other point was refused, and the stereo routes' fixes had no place (H152). Dynamic air traffic needs real names to fly
between. The waypoints of AIP Türkiye (ENR 4.4, about 620) change with every AIRAC cycle.

## Decision

1. **The SOT holds them**: domain `points`, item `published`, a record item (`record-ops.ts`) keyed by the waypoint's name
   (2 to 5 capital letters or digits, a letter first), record `{ lat, lon, boundary, entry, exit, source, cycle }`. `entry`
   and `exit` are the flight levels at which free route traffic may enter or leave there: `ODD`, `EVEN`, `ANY`, or null for
   not at all. `cycle` is the AIRAC date the point last changed. Sender `admin` only.
2. **A cycle goes in by hand, in two steps.** `tools/airac_points/read.py` reads the PDF's tables, cell by cell, to a JSON
   file: in the PDF's text a wrapped remark ends up beside the wrong name. A row it cannot read stops it, naming the row.
   `sot/tools/import-points.ts` prints what the file adds, moves, changes and removes, and sends it with `--go`. It touches
   only the records of the file's `source`, so a neighbour's list can stand beside Türkiye's; a name another source holds
   stays with it. Removing more than a fifth of a source's points needs `--allow-removals`.
3. **One index decides what a name means** (`crc-sync/src/airspace/geometry/point-index.js`), whatever the letter case. The
   mission's point wins, because it is what the pilots' jets have; then a squadron route's fix; then the published point.
   A published name the mission has is left out of the index's `published`; one that is a route's fix takes the fix's place.
   Routes, directs, holds and the map all read this index, so they cannot disagree. A mission point more than 1 NM from the
   published point of its name is logged once per mission load.
4. **The points go on the wire in a frame of their own, `published-points`**, after every `init` and whenever the list or the
   places in it change. Not in `init`: that is the mission, and `missionFingerprint` is made from the mission's point names,
   so a merge there would look like a new mission at every cycle. The frame leaves out every name the mission has: the
   client compares nothing. It is protocol 12.
5. **The map has a Points switch** in the layer menu, off by default, stored per user with the menu. The same triangle, font and
   colour as the mission's points. Boundary points have their names at every zoom, the others from zoom 7; no name takes
   the place of a mission point's or an airspace's.
6. **No published data is in the repo.** The repo is public and the AIP's terms for republishing are not checked. The reader
   refuses an output path inside it, and the tests use invented points. Navigraph's licence is for one person, not a shared
   server, and data of unknown origin is not used.

## Consequences

- With no SOT answer there are no published points and everything works as before; the last answer serves through an outage.
- The two coalitions' copies of one mission point are drawn once; same-named mission points more than 1 NM apart are both
  drawn, and a route takes the first.
- Not in it: airways, radio beacons (ENR 4.1), SIDs and STARs, the neighbours' points, fetching a cycle automatically.
- A new cycle is `infra/RUNBOOK.md`, "The published points".
