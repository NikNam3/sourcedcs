# The aircraft lists of the Center and the approach

**Status.** Being built since the human's go of 2026-12-26, on `arrivals-path` and `ankara-sector-ids`; released with both. §1 to §11 are the design as
agreed; **§12 is what was built, where it differs, and the approach's two lists.**  Mockup: `docs/mockups/center-lists.html` (open in a browser; its traffic is
made up and runs six times too fast). "**(human)**" was decided by the human, "**(my call)**" is proposed here.

## 1. Intent

A controller who came from EuroScope misses its aircraft lists: tables on the radar screen, sorted by when each flight comes in or goes out.
Neither our strips nor our map says who needs attention next.

**Goals**
1. Two see-through lists on a Center map: **Sector Inbound** (comes into my airspace) and **Sector Exit** (mine, leaves it).
2. Each sorted by time, with a time that can be trusted.
3. The values are worked from the list as from the label.
4. EuroScope's table, in CRC's look **(human)**.

**Non-goals**: departure and arrival lists, lists on Approach, Ground or Tactical maps, EuroScope's column editor (`S`), planned entry and
exit levels (PEL, XFL: agreed on the landline, ADR 0203 "Left out"), RUNW, SID and STAR.

**Anti-goals**: a second place that holds a flight's data; a rule in the client; a second search for whose airspace comes next.

This is EuroScope's idea, not an FAA display we copied. No FAA source was checked for it.

## 2. What exists, found in the code on 2026-12-26 (`origin/main`, f05f1e81)

- `automation/way-ahead.js` `wayAhead()` walks a flight's cleared route, with its climb, to the next airspace that is not the holder's. It
  returns the distance, **`boundaryNm`**. `flight-runtime/ahead-view.js` calls it for every held flight, every 5 s, and passes on only the
  fix and the next Position. The distance is dropped.
- It treats all sectors one controller works as one airspace (`lookups.ownAreas`). So a flight from one of my sectors to another of mine is
  not leaving.
- It looks 60 NM ahead (`PROJECT_NM`), about 8 minutes at 450 kt. **Too short for a list.**
- A session is sent only the flights it is a party of (`flight/visibility.js`). A Center becomes one when the flight is offered, or when its
  filed plan is routed there. **So the flights still on their way to it are not in its data.** That is the new part.

## 3. Where the times come from

- **A (picked): one walk per flight on the server, whose result is the list of airspaces it will pass.** Each entry: the owners, the distance,
  the nearest fix. Inbound for a session is the first entry one of its Positions owns; exit is the first entry after that which is not its
  own. Every session reads the same result.
- B: call `wayAhead` a second time, from the view of each Center. No new function, but the work grows with flights times Centers.
- C: the client works it out. It has neither the other flights nor the owners' rules, and would hold a rule (anti-goal).

**The walk** (`flight/airspaces-ahead.js`, pure): the legs and heights `wayAhead` uses, asked every 5 NM and every 1 NM where the owner
changes. Reach: 20 minutes at the present ground speed, at most 200 NM (20 minutes: **human**; the cap: **my call**). Worked out with `ahead`, every 5 s and at each change.
`wayAhead` keeps its own reach: the automatic Center's offers must not change because of a list.

**The time** is now + distance / ground speed, sent as mission time to the minute. It is sent again only when it moved by 45 s or more
**(my call)**, else every list would flicker and every record be re-sent every few seconds.

**No time is better than a wrong one.** The cell is `--:--`, and the row stands last, when:

| Case | Why |
|---|---|
| Holding | it leaves at its EFC or when told, not at its speed |
| More than one owner at the boundary | never a first match (ADR 0132) |
| Ground speed under 50 kt, or no track | nothing to work from |
| No boundary within reach | "later than 20 minutes" |

On a heading the rest of the route is still used, as the label does today. The time is then a guess, and it corrects itself when the flight
is back on its route.

## 4. Who is in which list

**Sector Exit**: every flight one of my Center Positions holds. A flight offered or accepted onward stays until control has moved.

**Sector Inbound**: a flight with a strip, airborne, tracked, not held by me, that
- comes into my airspace within the reach, or
- is offered to me, or
- is in my airspace already and still not mine. No time; it stands first.

It leaves the list when I hold it or its way no longer leads to me.

**What is shown of a flight that is not mine yet**: callsign, type, wake, assigned code, departure, destination, rules, cleared level, entry
fix and time, and who has it. All from its strip and plan, which one Center gives the next in any case. **Its level and the code it squawks
come only from this client's own picture**, as in the label: a contact my radars do not see has empty cells. The server sends no position or
altitude with the list, so ADR 0059's one choke point stays the only one.

A flight without a strip is never in a list.

## 5. The wire

- `ahead` on a record gains `exit: { at, fix } | null`.
- The snapshot and delta gain one table, `coming`: a row per inbound flight with the fields of §4. A table diffs like the other four
  (`view-diff.js`).
- This is a new top-level key, so `npm run wire:record` raises `WIRE_PROTOCOL`: server and client are released together. If another change
  that raises it is waiting, ship both in one release.

## 6. The lists on the map

**Columns**, EuroScope's codes. On at first **(human)**, the others behind `F`:

| | On | Off |
|---|---|---|
| Inbound | C/S, ATYP, AFL, CFL, COPN, ETN, ADES, SI | PSSR, W, ETA, ADEP, FR, COPX, ETX, ASSR |
| Exit | C/S, ATYP, AFL, CFL, COPX, ETX, ADES, SI | PSSR, W, RFL, ETA, ADEP, FR, ASSR |

- COPN and COPX are the fix of the route nearest the boundary, within 30 NM; else empty **(my call)**. SI is who has the flight (inbound)
  or who gets it (exit).
- Inbound's COPX and ETX are shown only where the exit is within reach too.
- ETA is the distance left on the route at the present speed. It knows no approach, so it is early.

**Clicks**, all of them the map's own:

| Click | Does |
|---|---|
| Callsign | what a click on its target does: accepts an offer, else selects its strip |
| CFL, COPX, SI | the label's popup for level, next fix, next sector (`editContactValue`, which already takes a box to open at) |
| A header | sorts; again: the other way round |
| Title | drags; `▲` folds, `✕` closes, `0` limits the rows |

A value the server does not let me change is not a button (`mayEditContact`). In Inbound that is all of them until the flight is offered.
A row under the pointer lights its contact on the map, and the other way round.

**While the pointer is over a list its order holds**, as in the strips panel. Otherwise a new time could move a row away under a click.

**Look**: CRC's font, greys and the half-dark ground of the lists we have (`scope-lists.css`). The callsign has the flight's colour on the
map. No background setting: Half for everyone **(my call)**.

**Settings**: Display, Maps, group LISTS, column CENTER: `Sector inbound` and `Sector exit`, both on **(human)**. `✕` turns the same switch off.
Place, columns, sorting and length belong to the map and are saved with its panel, as a list's place is today.

**A narrow window** is the weak point: at 720 px the full table covers the traffic under it, and aircraft beneath a row cannot be clicked. Eight
columns are the answer, not more transparency.

## 7. Files

| File | Job |
|---|---|
| `crc-sync/src/flight/airspaces-ahead.js` (new) | the walk; pure |
| `crc-sync/src/flight-runtime/ahead-view.js` | keeps the walk's result beside `ahead`; answers `exit` |
| `crc-sync/src/flight-runtime/wire/coming.js` (new) | the inbound rows of a session |
| `crc-sync/src/flight-runtime/wire/{session-view,view-diff}.js` | the table `coming` |
| `crc-desktop/.../scope-lists/list-place.js` (new) | place and drag, taken out of `list-frame.js` |
| `crc-desktop/.../scope-lists/table-frame.js` (new) | title bar, header, rows, sorting, length |
| `crc-desktop/.../scope-lists/sector-columns.js` (new) | the columns as data; pure |
| `crc-desktop/.../scope-lists/{inbound,exit}-list.js` (new) | which flights, from the store |
| `crc-desktop/.../maps/contact-press.js` (new) | what a click on a contact does, taken out of `label-gestures.js` |
| `crc-desktop/.../maps/map-types.js` | the two switches |

## 8. Does this duplicate an existing or new system?

| Need | Exists | Use |
|---|---|---|
| The way ahead, with the climb | `way-ahead.js`, `along.js`, `height-ahead.js`, `fixesLeft` | Reused |
| Whose airspace is next | `nextOwners`, `wayAhead` (first one only, 60 NM) | **A new walk beside them**: they stop at the first airspace, and their reach decides offers. Same legs, heights and `areaAt` |
| Several sectors as one | `lookups.ownAreas` | Reused |
| Time over a fix | client `route-times.js` | **Stays separate**: it knows fixes, not airspace. Both use present ground speed, so they agree |
| "Who sees this flight" | `partiesOf` | **Not extended.** A party gets a strip; a Center must not have one for each flight 20 minutes out |
| A box on the map | `list-frame.js` | Its place and drag are shared. The frame stays: STARS's lists are lines of text, these are tables |
| Popups, handoff menu | `editContactValue`, `openHandoffMenu` | Reused as they are |
| On and off | `map-types.js` SWITCHES, group LISTS | Reused |
| The strips panel | sections `inbound`, `transit` | **Stays separate**: there "inbound" means landing at my field. The strip holds the flight, the list only shows it |

## 9. Order of work

1. **The walk and the exit time**, on the server, with no list. Measured on the simulated overflights: the time predicted 15, 10 and 5 minutes
   before against the moment the flight really crossed. **Good enough: within 2 minutes at 15 and 1 minute at 5, for nine flights in ten that
   were not turned or re-cleared (my call).** Also measured: the cost per tick with 60 flights. **If it fails, we stop here.**
2. **Sector Exit**, on the map. Useful alone, and needs no new data on other people's flights.
3. **Sector Inbound**: the `coming` table, then its list.

Branch `arrivals-path` changes `way-ahead.js` and `receivers.js` (an arrival's way ends at its field, `endAt`). **Start step 1 after it is
merged**: the walk must end there too, or an arrival gets an exit time behind its airport.

## 10. Checks

- The walk: a straight crossing, a corner cut twice, a climb from a lower into an upper sector, two of my sectors in a row, two owners at one
  boundary, a hold, a heading, an arrival, a flight over midnight.
- `coming`: a flight never shows a position or altitude; it goes when I take it; two sessions with different sectors get different rows.
- Lists: sorting with and without a time, order held under the pointer, a click on each value, the saved place, all four themes, a map in a
  window of its own.

## 11. Decided by the human, 2026-12-26

1. **`F` and `0` stay on the list's title bar.** An exception to "settings live only in the Settings panel" (2026-12-24): like sorting and
   dragging they arrange one list. On and off is still in Settings.
2. **Inbound shows a flight 20 minutes before it comes in.**
3. **Both lists are on at first**, with the eight columns of §6.

**Open, from the controller who asked**: which columns he would switch off, and what is missing. It changes only §6's table.

## 12. As built, and the approach's lists (2026-12-26)

**The times hold** (§9 step 1; `tests/lists-times.test.mjs`, simulated flights without wind): into and out of a Center nine in ten within 0.3 minutes, 15 and
5 minutes before; landing within 1.8 minutes 15 before and 0.6 five before. The walk for 60 flights over 60 areas of 300 corners takes 45 ms every 5 s.

**Different from §5: one small table, `ways`,** instead of `ahead.exit` and `coming`. One row per flight with `enters`, `exits`, `lands`, `departs`, and for a
flight the session has no strip of, `strip`: the few values a list shows, in a record's shape. A record is large and would be re-sent with every mile.

**Different from §3:** with more than one owner behind the boundary the time is shown and only the next controller is empty: the doubt is who, not when.
An arrival nobody has cleared down yet is taken to come down at three degrees, else it would never come into the approach's airspace.

**The approach** (mockup `docs/mockups/approach-lists.html`) gets, on its Approach map:

| List | Who is in it | Columns on at first | Off | Sorted by |
|---|---|---|---|---|
| **Arrival** | in the air, lands at a field of the map's Facility: mine, offered to me, or coming into my airspace within 20 minutes | C/S, ATYP, W, AFL, CFL, RWY, APP, NM, ETA, SI | ADEP, ASSR | ETA |
| **Departure** | from a field I release: from the taxi on, or asking for its release while parked; then in the air until somebody else has it | C/S, STS, ATYP, W, RWY, REL, AFL, CFL, COPX, ADES, SI | RFL, ASSR | STS |

- A flight that lands where it left is a departure only on the ground.
- A field without a tower has no release owner in its facility file, so its departures are not listed.
- `REL` shows `REQ` while a release waits for me; a click answers it with the request's own menu.
- ETA knows the distance left and slows down near the field; it knows no sequence and no vectors.

**The client** (`crc-desktop/app/public/js/scope-lists/`): `flight-rows.js` joins strip, times and contact into a row; `flight-lists.js` says who is in
which list, `flight-columns.js` what a column shows, `table-state.js` the order and what is kept, `flight-table.js` draws it. The lists are switches of the map
(group LISTS; `sectorIn`, `sectorOut`, `arrivals`, `departures`), `✕` turns the switch off. A value opens the popup the label has for it, and only where the
server lets me change it. A click on a callsign is a click on its contact (`maps/contact-press.js`). While the pointer is over a list its order holds.

**Does this duplicate anything?** (searched 2026-12-26) The strips' sections `inbound` and `outbound` show the flights I have a strip of; these lists add the
time and those I have none of yet, and hold no data of their own. The automatic Center's `arrival-picture.js` orders arrivals to clear them; it reads
what a human must not see (the simulated aircraft), so it stays apart. The release is the clearance fact's and its request's, no second switch.

## 13. Handoff (2026-12-26): what is left

**State.** Built, tested and pushed on `center-lists` (worktree `../sourcedcs-lists`), no PR. It holds all of `arrivals-path` (e1f63f70) and
`ankara-sector-ids` (83a995f9). Decided by the human: `arrivals-path` is released first, then the sector rename and the lists together.

**When `arrivals-path` has moved on or is merged:**

1. Merge it (or `origin/main`) into `center-lists`.
2. New code there still writes the old sector ids (`S15U`). Find them, templates such as `S${n}` too, and make them `LTAA15U` (in `LTAA/S15U`: `LTAA/15U`):
   `git grep -nP '(?<![/A-Za-z0-9])S(1?[0-9]|2[01])[LMU]\b|\bLTAA/S(1?[0-9]|2[01])[LMU]\b' -- ':!docs' ':!perf'`
   Leave those that name an old id on purpose: `infra/RUNBOOK.md` "Ankara's sector names", `sot/tools/rename-sectors.ts` and its test, the negative
   test in `crc-sync/tests/facility-schema.test.mjs`.
3. If it changed the way ahead (`crc-sync/src/automation/way-ahead.js`), run `crc-sync/tests/lists-times.test.mjs`: the lists are only as good as their times.
4. `cd crc-sync && npm run wire:record`: the wire has the new table `ways`, which must not reach a client of a released protocol without a bump.
5. In crc-desktop, `GOLDEN_RECORD=1 node --test tests/module-graph.test.mjs` if only the list of modules differs.
6. Both unit suites, then the full Playwright run, not done yet on this branch. `e2e/par-walk.spec.js:85` is flaky on main too.

**At the release** the human runs the runbook's "Ankara's sector names", right before a DCS restart.

**Open:** no try against the live DCS yet; which columns the controller who asked wants on at first (`off` in `flight-lists.js`); wide lists are cut off
at the right edge of a narrow map.
