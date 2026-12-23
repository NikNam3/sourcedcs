# Published points: AIRAC waypoints in the SOT

**Status.** Approved by the human, 2026-12-22, with the mockup. First piece of dynamic air traffic (`docs/wip/TRAFFIC-BRAINSTORM.md`):
Center overflights need real names to fly between. Useful without traffic. "**(human)**" marks what the human decided
on 2026-12-22, "**(my call)**" what this document proposes.

## 1. Intent

crc-sync knows only the points in the DCS mission file. A route that names any other point is refused, and the stereo
routes' fixes had no coordinates (H152). The published waypoints of the real AIRAC cycle go into the SOT **(human)**, so
controllers can use and see them, and so overflights can cross Ankara on real names.

**Goals**
1. The waypoints of AIP Türkiye (ENR 4.4), 620 today, as SOT records.
2. A new cycle is one command, which first shows what it would change.
3. Typed and filed routes may use the names.
4. A layer on the CRC map that shows them and can be switched on and off **(human, option A)**.
5. A name is drawn once, also when the mission has it too **(human)**.

**Non-goals**: airways, radio beacons (ENR 4.1; `MUT` is not in the ENR 4.4 list), SIDs and STARs, the neighbours' points, airspace,
fetching a cycle automatically, anything of the traffic itself.

**Anti-goals**
- Two positions for one name, one on the map and another in the route logic.
- A new cycle that changes the mission's identity, or drops a controller's work.
- Published data in the public repo. The AIP's terms for republishing are not checked. Tests use invented points.
- Data of unknown origin (torrents). Navigraph's licence is for one person, not a shared server.

## 2. Approaches

- **A (picked): crc-sync merges both lists into one, and everything uses it.** The map cannot disagree with the routes.
- **B: the client merges them.** Less on the wire, but the "once" rule would exist twice, here and in crc-sync.
- **C: put the points into the DCS mission.** No new code in crc-sync, but every mission needs them, each cycle.

## 3. The SOT

- New domain `points`, item `published`, built on `record-ops.ts` as `routes.stereo` is. Sender `admin` only.
- **Key**: the name, 2 to 5 capital letters or digits, a letter first.
- **Record**: `{ lat, lon, boundary, entry, exit, source, cycle }`
  - `boundary`: true for a point on an FIR boundary.
  - `entry`, `exit`: null when flights may not enter or leave Turkish free route airspace there, else `ODD`, `EVEN` or
    `ANY` flight levels (ENR 4.4's `FRA (E)`, `(X)`, `(EX)`). Overflights pick their route and level from these.
  - `source`: `AIP-TR`. `cycle`: the AIRAC date the point last changed, `YYYY-MM-DD`.
- A neighbour's list later is another `source`. The importer touches only the records of the source it imports.

## 4. The import

Run by hand, two steps:
1. **Read** (`tools/airac_points/`, Python): the PDF's tables, cell by cell, to a JSON file kept outside the repo. Not its
   text: there, a wrapped remark can end up beside the wrong name. It fails, naming the row, on a row it cannot read, a
   name twice, a coordinate outside the region or a level rule it does not know. It never guesses.
2. **Send** (`sot/tools/import-points.ts`): compares the file with the SOT and prints what is added, moved (with the
   distance), changed and removed. With `--go` it sends that. It stops at the first refusal; running it again finishes
   the rest. A point that differs only in its cycle is unchanged. A name another source holds stays with that source.
- It refuses to remove more than a fifth of a source's points without `--allow-removals`: that is a broken read, not a
  new cycle **(my call)**.

## 5. crc-sync

- A follower like `stereo-routes.js` reads `points.published`. With no answer there are none, and everything works as
  today. An `old` answer still serves.
- **One list, one rule**, in `airspace/geometry/point-index.js`: a name counts once, whatever its letter case. The
  mission's point wins over the published one, because it is what the pilots' jets have **(my call)**. The two
  coalitions' copies of one mission point count once as well. When a mission point is more than 1 NM from the published
  point of the same name, crc-sync logs it once per mission load.
- `fixAt` (routes, direct, holds, "passed the fix") reads that list. The order: mission, squadron route fixes,
  published. A published name that is also a squadron route fix takes the fix's place, on the map too.
- **The mission data stays untouched.** `missionFingerprint` is made from the mission's point names, so a merge there
  would look like a new mission at every cycle.
- **On the wire**: a frame `published-points` after `init` and whenever the list changes, with only the points that have
  no mission point of that name, so the client never has to compare. A wire change: `npm run wire:record`.

## 6. crc-desktop

- One switch **Points** in the map's layer menu, off by default, remembered per user **(my call)**.
- Same triangle and colour as the mission's points; a point looks the same wherever it comes from.
- Boundary points have their names at every zoom, the others from closer in. Names never overlap.
- Mission points stay visible as today, with the switch on or off.
- The selected strip's route line also finds published points, with the switch on or off.
- The existing navpoint declutter settings apply to mission points only.
- Mockup, with the real points, so not in the repo: `sourcedcs-files/traffic/points-mockup.html`.

## 7. Does this duplicate any existing or new system?

Searched 2026-12-22.

| Piece | Verdict |
|---|---|
| Mission nav points (`grpc-client.js`) | **Kept**, a second source for the same index. |
| `point-index.js`, `track-geometry.js` `fixAt` | **Extended**: the one place names become positions on the server. |
| Fixes inside squadron ROUTE airspaces | **Stay separate**: they belong to a route's shape, and are already in the index. |
| `routes.stereo` | **Stays**: it holds names only and gains positions through the index. |
| `airfields.all` | **Stays separate**: airports, not waypoints. |
| `record-ops.ts`, `sot-http.ts`, `collection-follower.js` | **Reused.** |
| `record-import.ts` | **Not enough**: it only fills an empty item. The compare step is new, and general enough for a later cycle of anything keyed by name. |
| `sot/tools/openaip`, `tools/fir_outlines` | **Stay separate**: airspace outlines from another source. |
| `route-line.js` (client) | **Extended** to look in the published points too. |

## 8. Tests

- SOT: the record check; a second cycle with a moved, a new and a removed point; the removal limit; two sources.
- Reader: invented rows in the AIP's layout, with wrapped remarks and each entry and exit form, and each refusal.
- crc-sync: a name in both lists comes out once with the mission's position; letter case; both coalitions; no SOT answer;
  the mission fingerprint unchanged by a new cycle.
- crc-desktop: the switch, the route line, and one MANAZ on the map when both lists have it.

## 9. Left to the builder

File layout inside these folders (one job per file, under about 300 lines), the zoom at which names appear, and the ADR.
