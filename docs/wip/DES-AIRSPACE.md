# Airspace in CRC: design

Written 2026-12-16, branch `sm-s3`. **Approved by the human and built 2026-12-16** (ADR 0183). Plan: `AIRSPACE-PLAN.md`. State-model stage 4, first
group. Rulings H291 to H299 (`../parallel/decisions.md`). The mockup it names is deleted: the panel is the real thing.
The SOT half (definitions, bookings, website, import) is designed and built by the SOT session; §6 is what CRC needs of it.

## 1. Why

A controller must see which areas are hot, at which altitudes and until when, and record which flight may enter. Today
the branch answers those questions several times over:

| Question | Answered today by |
|---|---|
| Is it hot? | `efsp/airspace-store.js` (SCHEDULED, ACTIVE, RELEASED, RETURNED) · the place fact `suaStatus` · `efsp/airspace-calendar.js` (shown only) |
| May this flight enter? | the old store's transits · the relation `airspaceParticipation` (`PART`) · the lateral state `IN_AREA` (`IN`, also set by `PART` through effect row 18) · `vfrService` `CLASS_B` / `CLASS_C` (`CLB`, `CLC`) |
| What is this area? | the old store, definition and status in one record |

**Goal: one airspace system, with one owner per question** (the human asked for exactly this on 2026-12-16).

| Question | The one owner |
|---|---|
| What is this area? | its definition in the SOT |
| Is it hot? | a booking of it in the SOT is running now. No state, no state machine. A prohibited area is always hot, by its type |
| May this flight enter? | one permission per flight and airspace, on the flight's record in crc-sync |
| Is the flight inside? | its radar position against the area's shape (the geometry code there is) |

**Not in this step:** alerts (all of stage 4's come later, together), the openAIP import (right after this), drawing a
letter of agreement in any form, a word about airspace on the strip.

**It fails if** a controller has to keep two things in step by hand, if the screen asks for something two controllers
settle on the landline, or if an old way to say "hot" or "may enter" is still there next to the new one.

## 2. Approaches

**Where "hot" lives.**
- **A. The running booking is the hot state (chosen).** Nothing can disagree with the schedule. Cost: with the SOT down
  nobody can change hot or cold by hand; booked times still run.
- B. A hot/cold state in crc-sync, started by the booking. Works with the SOT down. But the website could then book a
  block that is already hot, or refuse one that was given back early: two truths, which is the fault being removed.

**Where a permission lives.**
- **A. On the flight, as a relation to the airspace (chosen).** History, undo, hand-over between controllers and the end of
  the flight come with the engine. It also covers Class B, a prohibited area and an IR route, which have no booking.
- B. In the booking's callsign list. Needs a second place for everything without a booking, and the SOT for every `ENT`.
- C. A new store of its own in crc-sync. A fifth mechanism beside the engine.

## 3. Behaviour

### 3.1 Hot and cold
- An area block is hot from its booking's start to its end, by itself. **Only the booked altitude block is hot.** Two
  blocks of one area may be hot at once when they do not overlap; a shared edge is an overlap.
- Bookings run on **real time**, as filed plans do; every time on the screen and every typed time is **mission time**
  (`plan-time.js` converts, and the shown time is worked out again when the two clocks move apart by a minute or more). While
  a mission is paused the bookings run on.
- Only restricted, warning, MOA and ATCAA areas have bookings and can go hot or cold. Prohibited is always hot and
  cannot be changed. Alert areas, controlled firing areas, national security areas, routes and classes have no hot or cold.
- A limit may be feet MSL, a flight level or, for an area only, feet above ground (AGL). Inside an AGL limit is judged with the
  ground under the aircraft from the DCS terrain grid; where that is unknown the ground is sea level (as ADR 0118).

### 3.2 Who changes an area
The **using** Position the area names (OPS at Incirlik today, any Position elsewhere, H306) and the **controlling** Position of that area, each also through whoever covers it. Both may
change everything: hot, cold, block, times, booked callsigns. Everyone else sees it. What the two agreed, and who
asked whom, is landline talk and appears nowhere. An area without a using Position is changed by its controlling one.

### 3.3 Permission: `ENT`
- `ENT <airspace>` records that this flight may enter. It does not say the flight is inside, changes no route and asks
  nobody. An altitude or block behind it (`ENT MOAE 050B100`) is also the flight's assigned altitude, the same entry
  typing the altitude alone makes. `X ENT <airspace>` takes it back; `X ENT` alone does when there is only one.
- `ENT` from the control holder lifts `ROS` (remain outside); from anyone else it does not.
- **Who** (H302): the area's own Positions, whoever controls the flight.
  - Restricted, warning, MOA, ATCAA: the **using** Position (14 CFR 73.13, 73.15 (c); 9-3-1 b) and the **controlling** one
    (14 CFR 73.13, 73.17; 7610.14A 9-1-3 b). Whether the letter lets it is the controllers' business.
  - Prohibited: the using Position alone (14 CFR 73.83).
  - Class B and IR routes are ATC clearances: the control holder of the flight (7-9-2, 9-2-6).
- An altitude behind `ENT` only from a Position that also controls the flight; from another, a block only names which one.
- A using Position that works no strips (OPS, H303) lets a flight in on the area's row. A prohibited area's row is always in
  its using Position's list (H307; change `entry`, `airspace/edits.js`), and a callsign there needs a strip.
- With two hot blocks the flight's altitude picks; when that fits neither, it is asked. A flight has one permission per
  area: `ENT` for the other block replaces it.

| Airspace | `ENT` |
|---|---|
| Restricted, warning, MOA, ATCAA | yes, for a hot block; refused while cold |
| Prohibited | yes |
| IR route | yes (9-2-6 "cleared into IR") |
| Class B | a VFR flight (7-9-2); `ENT B` when the map has one Class B, else asked. An IFR flight is refused: it is cleared already |
| Alert, CFA, NSA, VR and SR routes, Class A, C, D, E, G | refused, with the reason. For C and D the answered call is enough (`CI`) |

**It ends** when its booking stops running; for an airspace without bookings when the flight, having been inside, is
outside again; when the flight's record ends; or by `X ENT`.

### 3.4 Booked callsigns
A booking may list callsigns (a formation: the lead's). The list only **creates** permissions: each listed flight gets one
when the block goes hot, or when its record appears while the block is hot. From then on only the permission counts. Each
booking does this once per flight, so `X ENT` stays taken back, also after a restart.

In the panel, adding or removing a callsign on a cold row changes the booking. On a hot row it is `ENT` or `X ENT` for
that flight; a callsign with no flight record yet goes to the booking and waits there, shown dim.

### 3.5 Area commands
Area first, like `05 CLSD`. No selected strip needed.

| Typed | Does |
|---|---|
| `MOAE HOT` | the next booking starts now |
| `MOAE HOT 090B180` | hot now in that block: the next booking of that block, else a new booking of one hour |
| `MOAE HOT 090B180 COLD @2000` | the same, until 2000 |
| `MOAE COLD` | the running booking ends now |
| `MOAE COLD @2015` | its end moves to 2015, earlier or later |
| `MOAE 050B100` | changes its block |

`HOT` without a block and without a coming booking takes the whole area. An unbooked block given no end lasts one hour, or
until the next booking in its way starts, if that is sooner; an end that was typed is never shortened, it is refused. More than one block it could mean: asked.
Nothing is shown as done before the SOT answered. A clash is refused naming the other booking: block, times, callsigns.

### 3.6 Codes
Every airspace has a **one-word code**, which is its id: unique on its map, never changed, letters and then
hyphenated parts: `MOAE`, `W-12`, `R-101` (with the hyphen: `R101` is a heading). At least two characters: `B` is the class. Map and panel show the code, the full name is the tooltip. A code that equals a word of the
command grammar or a runway is not offered as an area, and start-up logs it.

### 3.7 AIRSPACE panel
As in the mockup. Hot rows first, then airspaces without bookings that a flight has `ENT` for (P-7, Class B, IR-107; no
times, no state), then the coming bookings by start. A row: code, block, times, HOT or COLD, callsigns (bright when that
flight is inside). A field is clicked and typed over; HOT/COLD is clicked. `+` lists the areas that can go hot. Who may
not change a row sees the same row without the fields.

### 3.8 Map
Hot: solid outline with block and end. Cold: dashed, with the next booking's start when there is one. Prohibited: solid.
Classes, alert areas and routes: thin grey outline with their limits. Grey only; colour waits for the alerts. The layer
menu keeps its kinds (ATCAA, alert, CFA, NSA added) and its per-area switches; its four states become HOT and COLD.

### 3.9 Strip
Nothing about airspace on the strip. Its `⋯` menu offers `ENT` / `X ENT` to whoever may say it (§3.3): the area's Positions for the
hot blocks, the control holder for a VFR flight's Class B.

## 4. When the SOT is away

| | |
|---|---|
| SOT stops answering | the last answer stays, booked times still run, the panel is marked OLD; hot, cold and booking changes are refused `SOT_UNAVAILABLE`; `ENT` for what is known still works |
| crc-sync starts without the SOT | no areas and no jurisdiction: the panel and the map say so. **Also:** no flight can be matched to the next Facility by airspace, so hand-offs between Facilities have no receiver until the SOT answers. No copy is kept on disk, as with the frequencies |
| after a restart | a stored permission is ended only on an OK answer in which its booking is over or missing (cancelled), never because nothing is known yet |
| a definition names a Position no facility file has | the area is shown, that Position is left out, and start-up and every answer log it; no area is guessed an owner |

## 5. Build

### 5.1 crc-sync, new folder `src/airspace/`, one job per file

| File | Job |
|---|---|
| `definitions.js` | follows the SOT's definitions, keeps the loaded theater's, checks their Positions |
| `bookings.js` | follows the SOT's bookings of the loaded theater |
| `hot.js` | pure: which blocks run at a moment, the next booking, do two blocks overlap |
| `airspaces.js` | the one reader everything else asks: by code or id, hot blocks, inside, jurisdiction at a point |
| `authority.js` | who may change an area (§3.2) |
| `words.js` | the area-first words (§3.5) into one change |
| `changes.js` | sends a change to the SOT and turns its answer into an ack |
| `grants.js` | pure: permissions due from booked callsigns, and permissions that are over; run by the 1 Hz flight tick |
| `wire.js` | the messages `airspace-change`, `airspace-ack`, `airspace-snapshot`, `airspace-delta` |
| `geometry/` | `containment.js`, `jurisdiction.js`, `route-geometry.js`, moved as they are |

In `src/flight/`: the relation `airspaceEntry` (`GRANTED`, `ENDED`; parties the flight and the airspace; values the booking
id or null, and who gave it), its grammar (`ENT`), and the writer rule `areaAgency` in place of `usingAgency`. The airspace
is named by id and asked of `airspaces.js`; it is **not** a place of the flight world, so nothing of it is stored there. Ended
ones stay with the flight, which is how §3.4 knows a booking has had its say. `lookups.js`, `track-geometry.js` and
`app/monitors.js` read jurisdiction from `airspaces.js`.

Rule 5-1-9 b 1 (effect row 25: radar service ends by itself when IFR is cancelled, not in Class B or C) asks the
airspace at the flight's position. No position: as today, it ends.

### 5.2 crc-desktop
New `panels/airspace/`: the store of what the server sent, the row, the field editing, the panel, the messages. The server sends
each row ready (hot or cold, mission times, callsigns, may this session change it), so the client holds no rule (ADR 0178).
The command line sends a line whose first word is an area's code as `airspace-change`, beside its runway lines.
`airspace-layer.js` and the layer menu read the new store.

### 5.3 What goes

**crc-sync:** `efsp/airspace-store.js`, `airspace-schema.js`, `airspace-calendar.js`, `airspace-log-tail.js`,
`facility-ranges.js` with the RANGES Facility and the role `RANGE`, `authority/airspace.js`, `wire/families/airspace.js`,
`airspace-service.js` (the website's way in), `config/efsp-airspaces.json` (imported into the SOT), the relation
`airspace-participation.js`, the place fact `sua-status.js` and the place kind `airspace`, `IN_AREA` with its transition, the
services `CLASS_B` and `CLASS_C`, effect rows 18 and 22, the words `IN`, `PART`, `CLB`, `CLC` and their `X` forms,
`AIRSPACE_SERVICE_TOKEN` and `CRCSYNC_SOURCEDCS_WEB_PUBLIC_URL`.
**crc-desktop:** `panels/efsp/airspace-*.js`, `jurisdiction-section.js`, `airspace-draw.js` and their tests, the marks and
notes for the dropped words.
**Stays:** `ROS`, `SVFR`, `FF`, `PO`, `CI`.

**Order of removal:** each old part goes in the same step that brings its replacement, never "later". A guard test,
`tests/one-airspace-system.test.mjs`, fails when one of the removed names is back in either app, when a file outside
`src/airspace/` reads the SOT's bookings or definitions, or when a flight fact or a store holds a hot or cold state.

No migration: none of the flight world has shipped. The old store's definitions in production go over with the SOT's import.
The wire changes; protocol 11 is unshipped and takes it.

## 6. What CRC needs from the SOT

Agreed with the SOT session; the human approved both designs on 2026-12-16. The exact record shapes: `DES-SSOT-P05-AIRSPACE.md` §5.

1. **Definitions: `airspaces.all`**, ops `put` and `delete` by key `<theater>/<airspaceId>`; the whole list as `{key, record, version}`;
   an event carries `{op, key}` and the reader reads again. Kinds AREA (with ATCAA, ALERT, CFA and NSA as new types), ROUTE,
   JURISDICTION. Fields: `airspaceId` (id and code in one), name, type, floor and ceiling, geometry, controlling and using
   Position (either may be empty), class, owner Positions, `excludes`, VFR service, `boundaryExempt`, where it came from and which values were set
   by hand (for openAIP). Not: `jointUse`, `controlFrequencyMhz`, Facility ids.
2. **A limit** is `{value, unit}` with the unit `MSL`, `FL` or, for an area only, `AGL`; or null: the surface or no upper limit for an
   area, the area's own limit for a booking.
3. **Bookings: `bookings.airspace`**, ops `book`, `change` and `cancel`. Record `{id, airspaceRef: {theater, airspaceId}, startUtc, endUtc,
   floor, ceiling, callsigns, bookedBy: {sub, name}, createdAt}`, times real UTC. `change` names only the fields that change and
   the merged booking is checked whole. Past bookings are in the list; a booking missing from an OK answer was cancelled.
4. **crc-sync may send all three ops**, on any booking, a running one too, whoever made it, with the controller's name. The SOT
   does not check who may: crc-sync does. It may end a booking in its first minute; a booking that is over is refused 409.
5. **Overlap** (same area, times and blocks both overlap; a shared altitude edge counts, a shared time edge does not) is refused
   409 with `conflict: {id, startUtc, endUtc, floor, ceiling, callsigns}`, which sot-client hands on. The block lies inside the area's
   limits. For comparing only, a flight level is hundreds of feet, an AGL floor the surface and an AGL ceiling unlimited.
6. **A definition change that would move a running booking's ground** is refused with the same `conflict`: while a booking runs, its
   area's type, limits and shape are fixed and it cannot be deleted. A limit change or deletion that breaks a coming booking
   is refused too. (So crc-sync never needs an old copy of a hot area; this replaces the earlier note that it keeps one.)
7. **No two fixed JURISDICTION areas share volume (H144)** is checked by the SOT, where they are written, with today's check
   (`airspace/jurisdiction.js` `findStaticOverlap`); `excludes` names existing JURISDICTION areas of the same theater. crc-sync keeps only
   the point query. An area with an AGL ceiling must be in the `excludes` of the area above it, and the point query cuts it out at
   its real height over the ground.

CRC can be built against a fake with this contract; the group's gate runs against the real SOT.

## 7. Tests and gate
- `hot.js`, `grants.js`, `words.js` and the overlap rule as tables. Every row of §3.3 and §3.5 is a test, and every example in
  `strip-commands.md` runs through the grammar as today.
- One scenario through the engine: booked with a callsign, goes hot, permission, `X ENT`, restart, still taken back, cold, over.
- The SOT away (§4), each row.
- Gate: the human in `npm run try-out`, with one area of each kind on the map.
- Docs in the same step: `strip-commands.md`, `efsp-usage-guide.md`, `glossary.md`, one ADR (it replaces 0098 and 0144 and
  amends 0177), `CLAUDE.md`.

## 8. Claude's calls, to check when approving
1. *Decided by the human (H300):* areas are edited on the website only, with typed coordinates; no map to draw on there, and the
   editor inside CRC goes.
2. `jointUse` goes: nothing reads it any more, it is a letter of agreement's business (it was part of H208).
3. *Decided by the human (H302):* the area's Positions alone say `ENT` for it.
4. A block that goes hot unbooked lasts one hour.
5. While a booking runs, its area's shape and limits cannot be edited.

Left to the builder: names inside the new files, how `ENT` reads the altitude behind it, message shapes.
