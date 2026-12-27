# 0197: Inside the map DCS flies the overflights

**Status.** Accepted (2026-12-22), amended by [0214](0214-every-transition-says-what-a-simulated-pilot-does.md). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-22-center-overflights-design.md` §6 and
`docs/superpowers/plans/2026-12-22-center-overflights-2-and-4.md`, "Step 2", with what the trial in the live mission settled
(`2026-12-22-center-overflights-2-dcs-brief.md`). Built on branch `dcs-aircraft`. Not flown in the live mission yet.
**Extends** [0194](0194-an-automatic-controller-types-on-strips-and-traffic-is-simulated-by-crc-sync.md) and
[0188](0188-the-missions-weather-lives-in-the-sot.md) (`aloft`).

## Context

The overflights are on the scope only. A player who looks up sees nothing. DCS can fly the aircraft inside its map; the Centers
reach far beyond it.

## Decision

1. **One track for the whole flight**, `sim:<id>`, marked `simulated`. The fleet writes it each second, from crc-sync's own
   flying or from DCS's report. Strips, codes, the automatic Center, radar and voices do not know which.
2. **DCS's reports of our groups never reach the track store.** `app/feed-handlers.js` offers every unit to the traffic first.
   Ours are known by name (`<dcsGroups>-<id>`), so also right after a restart, before anything else is known.
3. **An aircraft is DCS's as long as DCS reports it inside the map** (`dcs-pilot.js`). No swap state is stored: a restart, a
   lost link or an answer that never came all resolve by the next report.
   - In: 5 NM inside the edge, and only if the way stays inside for 10 minutes, so not for a corner or half a hold. crc-sync flies
     on until the first report.
   - Out: at the edge, from DCS's last report on; DCS's aircraft is removed.
   - What DCS reports under our name and no strip needs is removed.
   - No `terrainExtent`: always simulated.
4. **One idea of how an aircraft flies.** DCS gets points, and the points are `fly.js` run 20 minutes ahead (`look-ahead.js`):
   turn, climb, wind and holds included. They are sent anew when the strip's path, level or speed changes and 4 minutes before
   they run out. A hold is points too, not DCS's `Orbit`: the entry, the turning side and the leg are then the strip's.
5. **`fly.js` flies more like an airliner**, because DCS's aircraft do and a swap must not show:
   - the mission's wind: a heading is held by the nose and drifts, to a fix the nose is turned into the wind;
   - 25 degrees of bank (on instruments 30 at most, AIM 5-3-5; it was 35 until 2026-12-27), a point every 8 seconds or so of a turn, all alike, and no other within 8 seconds of it. Measured with an F-16 in turns of 8 to 170 degrees at 185 to 490 kt: 17 to 41 degrees of bank at most; with points closer, farther apart, or one leg shorter than the last, it snaps to 57 for some seconds; and at most 3 degrees a second; a climb by level, 2,500 ft/min low and 700 above FL360;
     1,800 ft/min down;
   - a speed on the strip is indicated, or a Mach number, and flown only as far as the aircraft can; a hold at 240 kt indicated;
   - a fix too close beside it is not circled: it flies on until the turn leads there.
6. **The winds aloft come from the SOT**: `sim.weather` has the mission's winds at 2,000 and 8,000 m (`aloft`), read in the
   Eval that is made anyway. crc-sync is no second reader of the mission. Between the heights the wind is interpolated, above
   8,000 m it is the highest one. Unknown: still air.
7. **Few Evals.** At most three open, none polls. One without an answer for 10 s is given up and nothing is asked for 30 s. A spawn
   that shows no aircraft in 20 s is taken back and tried again after 1, 2, 4 ... 15 minutes.
8. **Lost in DCS** (shot down, crashed): DCS says the unit is no more, and in 30 s neither the link broke nor a mission was
   loaded. The target goes at once, the strip stays for its controller, and no new aircraft flies it, also after a restart.
   - **A missing target does not say why it is missing**: a restart, a mission load, a lost link or an airspace not known yet
     look the same. So the fleet's aircraft says it, in one place: `lostS`, the seconds of mission time since it was certain, kept in
     `state/traffic-flights.json`. The wiring lets the automatic Center read it; neither requires the other.
   - **The automatic Center ends the strip after 5 minutes** (`center-duties.js`, duty 0), as a controller drops one, and does
     nothing else with the flight before that. Only the holder does it, so with a human there the strip stays theirs; when
     they sign off it goes. The time is `local`: 7110.65 10-3-1 waits 30 minutes for an unreported aircraft, but of this one
     it is certain.
   - The flight has no track, so its pilot is silent, and new flights are drawn as if it were not there, whoever holds the strip.
9. **Types that DCS has.** `config/traffic.json` holds the DCS name, fuel and paint by callsign letters beside the ICAO type; an
   airline is drawn only with a type that has a paint for it. Stops start-up when the two do not fit.
10. **`dcsGroups`** is the name of our groups, or null: simulated only, as shipped. It is a name and not a switch because two
    crc-syncs on one DCS would remove each other's aircraft.

## Does this duplicate anything? (searched in the code)

- The PAR's needed heading (`par/headings.js`) also corrects for wind, but from a measured ground track, with unknowns as null.
  `src/wind.js` starts from an airspeed. Kept apart.
- No projection from latitude and longitude onto the DCS map existed in run-time code; `src/transverse-mercator.js` is the one.
  For spawning, DCS's own `coord.LLtoLO` is used.
- The fake DCS of the tests is one file (`crc-sync/tests/helpers/fake-dcs-aircraft.js`), used by the Playwright fake too.

## Consequences

- A human who holds a flight that was shot down has to drop its strip.
- While the link to DCS is down crc-sync flies on; when it is back, the target goes to where DCS has the aircraft.
- crc-sync counts the link as up only once DCS reported a unit. In a mission without any unit, no aircraft is made.
- Two crc-syncs on one DCS with the same `dcsGroups` remove each other's aircraft.
