# 0194: An automatic controller types on strips, and the overflights are simulated by crc-sync

**Status.** Accepted (2026-12-22). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-22-center-overflights-design.md`, approved
by the human on 2026-12-22. This is its step 1 (simulated flights, no DCS aircraft, no voices), built on branch `traffic`.
**Extends** [0059](0059-sensors-decide-what-the-wire-says.md): the track store also holds aircraft DCS does not report.

## Context

The sky over the Syria map is empty but for the players, and a Center has little to do. The human wants airliners and military
transports that cross the Centers, talk to whoever works there and need a controller. The Centers are Facilities already
(ADR 0185), and a flight is a strip (ADR 0177). Nobody works most of the Centers most of the time.

## Decision

1. **Two hubs, and nothing between them.** The flight store holds what a flight is cleared to do, the track store where aircraft
   are. `src/traffic/` puts aircraft in the track store and flies them as their strips say; `src/automation/` reads strips and
   tracks and types on strips. Neither requires the other (`tests/traffic-wiring.test.mjs`). `src/app/traffic-wiring.js`
   builds both, on three tickers that never call each other.
2. **One way to type on a strip** (`src/flight-runtime/commands.js`). The client's messages, the automatic controller and the new
   flights use the same functions, so the grammar, `may()` and every refusal bind them alike. There is no second strip state.
3. **An automatic controller works a Center that nobody human works** (`src/flight-runtime/who-works.js`). A human who signs on,
   covers it or is in the grace of a lost connection has it at once, in the middle of anything. After a start it waits for the
   sign-on grace. It keeps no memory: each act is worked out from the strip, its history, the tracks and the clock
   (`src/automation/center-duties.js`), so a restart or a sign-off loses nothing. It works simulated flights only.
4. **It hands off as a controller does**: it offers, and a flight whose offer nobody takes holds at the last fix on this side,
   with an EFC that is given again. The offer is withdrawn before the path changes (5-4-5). An UNABLE is respected until the
   next EFC. A Center that took a flight early, still in its neighbour's airspace, looks for the next one from its own airspace on:
   otherwise the neighbour would be next, and the two would hand the flight back and forth.
5. **What a strip says is read in one place** (`src/flight/cleared-path.js`), by the simulated pilot, the automatic Center, the
   airspace probe and the try-out. Which fixes are still ahead no strip says and the place alone cannot tell, so each aircraft
   remembers what it has flown over since its lateral clearance (`flown`: that fact's version and the part of the route behind).
   It is held once, by the aircraft in `src/traffic/fleet.js` and its file, and shown on its track; the pilot, the automatic Center
   and the drawing of new flights read it through that one reader. A new clearance starts it anew.
6. **A simulated aircraft is marked** (`simulated` on the track) and squawks its strip's code, so it binds as a player's does and
   radar, codes and alerts work unchanged. No other AI unit changes.
7. **A flight ends at the outer edge** of the Centers' airspace: its strip ends `LEFT_AREA`, also under a human. A strip that ends
   for another reason takes its aircraft with it. The aircraft are kept in `state/traffic-flights.json` over a restart; a
   mission reset clears them.
8. **New flights are random**, drawn from the published points' entry and exit points and level rules (ADR 0193). The
   neighbours' points are not published to us, so `sot/tools/points/made-up.json` has invented ones, source `MADE-UP`, until a
   real list replaces them. `config/traffic.json` says how many and of what; it ships with none.
9. **The Centers have long-range radars**: `radarSites` in a facility file and the selector `{ "kind": "enroute" }`. The sites are
   approximate. Outside the terrain grid nothing masks them.

## Consequences

- Nothing happens until `flights` is set and the made-up points are in the SOT.
- A flight typed onto a heading and forgotten by a human leaves the airspace on that heading and ends there.
- A human who takes no handoff gets flights holding at the boundary, and no new ones on that way.
- The numbers are a mean: with `flights` 6 there are mostly 5 to 7 in the Center, 4 to 8 with humans about.
- Asking whose airspace a place is in is slow over the real outlines, so the drawing makes one try a second, not all at once.
- Not in it: DCS aircraft inside the map (since built, [0197](0197-inside-the-map-dcs-flies-the-overflights.md)), voices (since built, [0196](0196-the-simulated-pilots-talk-on-srs-from-what-their-strips-say.md)), arrivals and departures, real schedules, any role but the Center.

## A destination (2026-12-28)

An overflight has a destination on its strip: one of `destinations` in `config/traffic.json` that lies within 40 degrees of its last leg and 100 NM or more beyond it
(`traffic/draw-destination.js`). It is typed before the limit, as an arrival's field is, so the limit stays the last fix and the flight still leaves over it. A field of a
Facility is never one.
