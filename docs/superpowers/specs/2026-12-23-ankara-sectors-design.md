# Ankara's real sectors, and combining them

**Status.** Design for approval, 2026-12-23. Nothing is built. Facts and sources: `docs/wip/RESEARCH-ANKARA-SECTORS.md`.
Mockup: `2026-12-23-ankara-sectors-mockup/index.html` (open in a browser). "**(human)**" was decided by the human,
"**(my call)**" is proposed here.

## 1. Intent

Ankara Center is one Position over all of Turkey's east and centre. With its full outline, 65 % of the overflight routes start in it,
so one controller signing on there stops most new flights. Real Ankara ACC has 21 sectors in height layers and combines
them by traffic. Build that **(human)**: one controller takes as much as they can work, the rest stays automatic.

**Goals**
1. The 21 sectors of AIP Türkiye ENR 2.1 with their layers, 48 Positions, in one Facility file **(human)**.
2. One controller holds any connected group of them; nothing is handed off inside it.
3. A split gives the other controller exactly the flights in the sectors given.
4. The same mechanism serves any other Center that gets sectors later.

**Non-goals**: the other countries' sectors; saved combinations; dividing levels that change by the hour (AIP note 7: they are data
here, changed by a new build of the areas); flights that start at the outer border of a staffed sector.

**Anti-goals**: a second handoff system; a stored "combined sector"; a list of 48 checkboxes.

## 2. Approaches

- **A (picked, human): a combination is one controller holding several Positions**, as LC and GC are held together today. Nothing new
  is stored. It ends when its controller signs off.
- B: a combined sector as an object of its own. Could be saved, but is a second system beside Position staffing, and each split
  would have to work out which flight belongs where.

## 3. Does this duplicate an existing or new system?

Searched in the code on 2026-12-23.

| Need | Exists | Use |
|---|---|---|
| Handoff between Positions of one Facility (GC to LC) | The file's `transfers`, then the one offer, accept, trigger and frequency path (`facts/control.js`, `route-pick.js`, `control-triggers.js`) | The same path, unchanged |
| Who receives, by airspace | `flight/receivers.js` (`nextOwners`), for Center to Center; it skips the sender's own Facility | Extended by one rule (§5). No second search |
| Listing each sector pair in `transfers` | Possible, but several hundred ordered pairs, and it would offer every neighbour instead of the one ahead | Not used. `transfers` stays for fixed chains (CD, GC, LC, AP); airspace decides between sectors |
| One controller at both ends | `engine/derive.js` `selfCoordinated`: granted at once, without waiting for the check-in | Reused as it is |
| Several Positions per controller | `positions/position-store.js` | Reused; it gets the neighbour rule |
| Frequencies of all Positions held | `frequenciesHeldBy`, the RADIO panel, several SRS connections (ADR 0195) | Reused; shown folded (§8) |
| Covering an empty Position | `consolidation` (ADR 0110, H282) | **Stays separate**: it says who answers for an empty Position without them choosing it. A sector is added on purpose; an empty one is the automatic Center's. The sectors' lists stay empty |
| Center over an empty approach | `approach-cover.js` (H284) | Unchanged. Measured: Incirlik's 50 NM circle lies wholly in Sector 15, so one Position covers it, S15L |
| Automatic controller | `src/automation/` | Reused, one worker per sector |
| A map with zoom, clicks and labels that give way | MapLibre, `airspace-shapes.js` `ringOf`, the mission's airports (`picture.js`) | Reused: the sign-on map is a second MapLibre instance with its own plain style. No map code of our own |
| Who may be added next to whom | New on the server (`connected.js`) | Asked of the server after each click, like the strips' words (H197). **No copy in the client** |
| One push-to-talk for all Positions | The automatic link group POSITIONS (`radio/link-groups.js`, ADR 0158) | Unchanged; only its rows are folded |
| Frequency and holder text of a Position | `combination-rules.js` | Reused in the column |
| Two people settling something | The strips' requests (`flight/requests.js`) | **Stays separate**: they are about one flight, stored with it and undoable; ASK is about who sits where, and gone when either leaves. The wire answer and replay code is shared |
| Asking for a Position somebody holds | Nothing (`releasePrimaryTo` is named in a comment and does not exist) | New (§7), for every Position, not only sectors |

## 4. The airspace

- `tools/fir_outlines/` builds the sectors as it builds the FIRs, from the AIP's coordinates, closed along the FIR boundary. They
  replace `LTAA-*` and `LTBB-*`. Measured: together they fill both FIRs, no gap or overlap over 50 km².
- **Position ids `S<number><layer>`**: `S15L`, `S15U`, and `S11L`, `S11M`, `S11U` where there are three layers. (Ids start with a letter.)
- Layers: LOWER to FL325, UPPER above; for 10, 11, 12, 13, 18, 19 LOWER to FL355, MIDDLE to FL375, UPPER above. Top FL660, as today.
- The class border (E below FL305, C above) stays, so each LOWER is two areas: 69 areas instead of 4. Class is an area's, owner is
  the Position's; no new field in the SOT.
- `S15L`'s areas leave out `ADANA-MTMA` and `INCIRLIK-CTR`, as `LTAA-E` does today.
- The Facility ISTANBUL goes: Ankara ACC works that FIR too. `efsp-facility-istanbul.json` is deleted, its radar site and
  frequency owner move to Ankara's file.
- `areaAt` walks every area for every question, some hundred times per route. With 69 more it gets a bounding-box check first; the
  time per tick is measured before and after.

## 5. Handoffs

- **The next receiver** is the owner of the first airspace ahead that is not worked by the sender's own controller, where today it is the first of another
  Facility. Within its own Facility an owner without an `inbound` half is skipped, so nothing changes at Incirlik, where
  only AP has one. The strips and the automatic Center (`way-ahead.js`) use the same search.
- **Layers need the climb.** Today the search looks ahead at the present altitude only, so a climb into the next layer would be seen
  when it has already happened. The points ahead follow the cleared altitude: at the present rate, or 1,500 ft a minute when
  the climb has not begun **(my call)**.
- **Inside a combination** a strip moves on by itself: once a flight is in another sector of the same controller, that sector is its one
  route, the server enters the handoff, and the existing self-coordination grants it in the same step. It stands in the history like any
  handoff, so H283 (a flight goes through each Position) holds. The frequency does not change then.
- **After a split** the flights in the given sectors are the other controller's, but still on the old frequency. One rule for every
  way a combination ends (given, dropped, signed off): a flight held by one sector and on the frequency of another that somebody else works now is sent to its
  holder's frequency by the server. Simulated pilots change and check in; a player is told by voice (7110.65 2-1-17). Measured: typed as
  `FC` by the controller it would count as checked in at once, so it is entered as a world change.
- **Corners.** Sectors that meet in a point are not neighbours. The traffic draws no route that cuts less than 10 NM of a
  sector **(my call)**; how many tries that costs is measured, because routes are drawn on a timer.

## 6. Combining

- **Only neighbours (human).** Two Positions touch when their sectors share 5 NM of border or more and their heights overlap, or when they are
  layers of one sector on top of each other. Everything one controller holds must be connected through that.
- The outline tool writes who touches whom into the Facility file (`combinesWith`). The server refuses a sign-on that is not connected
  (`NOT_ADJACENT`). It judges the set the controller asks for, also where they become Observer: else a reconnect after somebody took a middle
  sector would throw them out of all the others. A file without the key has no such rule. A test compares the list with the areas.
- An empty sector is automatic. So a controller of 14 and 15 hands to an automatic 16, and the top-down rule (H282) does not reach it.
- **A player's flight at an empty sector** waits for a human, as at any empty Center today. With sectors this is met more often:
  whoever works players across Turkey alone takes ALL.

## 7. Splitting

- Signing on to a held Position makes you an Observer, as today. New: ASK. The holder sees who asks for what, with GIVE and
  KEEP.
- If giving a sector would cut the holder's airspace in two, the smaller part goes along; the request shows it before GIVE **(my call)**.
  It always connects, because it touches the sector given.
- Works for every Position (GC, AP too). Two messages on the existing request/answer pattern, `efsp-position-ask` and
  `efsp-position-answer`. An open ask ends when either side leaves.
- A lost connection keeps today's 15 s grace, then the sectors become automatic.

## 8. What the controller sees

- **Sign-on: one map for every Facility** (asked by the human; mockup). It replaces the checkbox list of `radar-panel.js`; there are not two ways to
  sign on. Black, white and grey only **(human)**. The map shows places; the Positions stand in a column beside it, so the number of airports does
  not matter **(human: it has to work with many)**. The client names no Facility, everything follows from the data:
  - **Airspace** (a Center, a sector): a click takes it. In a Facility with `combinesWith` that is the whole sector; a click on a small box is one layer.
  - **Airport**: a mark with its ICAO code. A click opens its Positions in the column; an approach's airspace shows as a dashed line meanwhile. Labels that
    would overlap are left out until the map is zoomed; an airport where you work comes first.
  - **Column**, top to bottom: FIND (`LTAG LC`, `INC`, `15`), a request to you (§7), the Positions of what was clicked with their frequencies and who has them,
    YOURS, and SIGN ON. ALL SECTORS, LOWER and UPPER stand there only while a sector is selected.
  - A Facility with neither airspace nor airport, or no outlines yet (no mission, SOT away): FIND lists every Position, so signing on always works.
  - The neighbour rule holds among sectors only. Everything else is added freely, as today: Incirlik AP with S15 and NIC.
  - Held by someone else: hatched with the name; a click asks for it. Sectors that cannot be added are dark.
  - Nothing is sent before SIGN ON or CHANGE.
- **From start to work.** Today: log in, an empty scope (no Position, no radar), find PANELS, tick boxes. New:
  1. Log in, as today. 2. With no Position signed on, the sign-on map stands in the place of the scope, which would be empty anyway. 3. The last session's Positions
  are already picked, so SIGN ON is one click; one that somebody holds by now is shown as theirs and left out. 4. The scope takes its place, zoomed to the airspace signed on to.
  - A POSITIONS button in the top bar names what you hold and opens the map again; CLOSE or Escape goes back without a change. An incoming ask shows on that button, so it is
    seen while the map is closed.
  - A lost connection or a server restart does not open it: the Positions are declared again by themselves, as today.
  - Signing off everything brings the map back.
- **Scope**: `positionLetters` may be up to three characters, so a contact shows `15L`.
- **Radio**: the sector Positions fold into one row, which opens to the single ones. Tuning and transmitting stay as they are: all Positions are one group.
- **Strips**: one list for the combination, as for LC and GC together.

## 9. Frequencies

- Each Position gets its own VHF from its AIP group. The five groups 5-6, 10-11, 12-13, 14-15 and 16-17 have enough. **Nine
  Positions have none** (six in 1-4, 20, 21; one in 7-9; two in 18-19) and get made-up ones, marked `local` in the source text.
- `S15L` keeps today's pair, 119.425 and 380.25, so what Incirlik's pilots know stays right **(my call)**.
- UHF: the AIP's group frequency at every Position of the group; groups without one get none **(my call)**.

## 10. Traffic

Measured for 1,500 routes each:

| Staffed | Routes that can still start | Of these, through your sectors |
|---|---|---|
| 15 | 100 % | 8 % |
| 14 + 15 | 100 % | 23 % |
| 9, 14, 15, 16 | 100 % | 29 % |
| ALL | 18 % (still 1.4 a minute) | 100 % |

- So sectors reach the goal of keeping the traffic flowing, but alone would leave a controller of two sectors with a quarter of it. Therefore **the number counts where people work (my
  call)**: while somebody works a sector of `inside`, `flights` is the number in the staffed sectors, and a route has to lead through one. With nobody on, it is the
  whole Facility as today.
- A route needs two Positions, not two Facilities: with Istanbul part of Ankara, flights that stay over Turkey would otherwise be gone, and half of all traffic would start in Amman.
- With ALL taken, flights only come from the other countries, none from the north.

## 11. Modules

| File | Job |
|---|---|
| `tools/fir_outlines/sectors.py` (new) | The AIP's sectors to areas and `combinesWith` |
| `crc-sync/config/efsp-facility-ankara.json` | 48 Positions, written by the tool |
| `crc-sync/src/facility/schema-combines.js` (new) | Checks `combinesWith` |
| `crc-sync/src/positions/connected.js` (new, pure) | Is a set connected; what a given sector cuts off |
| `crc-sync/src/positions/position-ask.js` (new) | ASK, GIVE, KEEP |
| `crc-sync/src/flight/receivers.js`, `automation/way-ahead.js` | The rule of §5 |
| `crc-sync/src/flight/height-ahead.js` (new, pure) | The altitude along the way |
| `crc-sync/src/flight-runtime/own-sectors.js` (new) | Moves strips on inside a combination, once a second |
| `crc-sync/src/facility/checks.js`, `flight-runtime/plans/routing.js` | A plan's pickup goes to the sector over the field; a field with no known place goes to the one Position the file names (`planPickup`: `S15L`) |
| `crc-desktop/.../panels/sign-on/{model,map,column,ask,start}.js` (new) | What is picked, the MapLibre instance, the column, the request, when the map shows. The list in `radar-panel.js` and `acting-as-model.js` go |

## 12. Build order

1. The areas and the Facility file, checked on the map. No behaviour yet.
2. Receivers, height ahead, own-sector moves, with Incirlik's existing tests unchanged.
3. Traffic: 100 simulated minutes on the local stack, all automatic, then with two sectors staffed.
4. The neighbour rule and ASK.
5. CRC: the sign-on map, scope letters, radio row.
6. Two reviews, one after 3 and one at the end. ADR, RUNBOOK, glossary.

**Release**: the wire changes, so everyone needs a new CRC. Crc-sync first, then the areas; between the two nobody owns Turkey's
airspace, so it is done with nobody controlling. Strips held by `CTR` or `IST` must be ended before, since those Positions no longer
exist; tried first on a copy of the server's state.

## 13. Measured before the plan (2026-12-23)

- Whose airspace a point is in: 13 µs today, 20 µs with the sectors, 8 µs with the sectors and a box check first.
- Routes: 15 tries for one today. The 10 NM rule keeps 75 % of them, so about 20 tries, at 1 ms each. The spawner has 20 tries a minute: it gets 40.
- A route crosses 9 Positions in the middle, 16 at most: the simulated flights change frequency far more often than today.
