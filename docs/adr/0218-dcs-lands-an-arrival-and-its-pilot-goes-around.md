# 0218: DCS lands an arrival, and its pilot goes around when it must

**Status.** Accepted (2026-12-25). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-25-ifr-arrivals-design.md` §3 to §6 and
`2026-12-25-simulated-pilots-design.md` §3, both approved by the human. Built on branch `arrivals-path`. Not yet flown by crc-sync itself in DCS.

## Context

crc-sync can steer an aircraft in DCS down an approach ([0216](0216-approach-charts-in-the-sot-and-the-path-down-them.md)), but only DCS can put it on the runway, taxi and park it. Once DCS
lands an aircraft it ignores a new way. So it has to be said when an aircraft is DCS's, when it is ours again, and what its strip says meanwhile.

## Decision

1. **A flight is made for a field** (`field`, kept with the aircraft; `traffic/make-flight.js`), or for none. Only one with a field takes an
   approach, a landing clearance or a go-around; an overflight refuses them ([0214](0214-every-transition-says-what-a-simulated-pilot-does.md)). In DCS it belongs to the side of its field,
   read from DCS when it is made: DCS lands an aircraft only at its own side's fields.
2. **An aircraft has a step** (`traffic/phase.js`): `FLYING`, `RELEASED`, `BREAKING_OFF`, `ROLLING_OUT`, `PARKED`. An order goes to DCS when the
   step changes, never because the strip got a new version. The step is kept in `state/traffic-flights.json`: a restart on short final orders nothing twice.
3. **DCS gets it between 5 and 4 NM**, on the final course, near the glidepath and slow enough (`traffic/landing.js`). The numbers are the type's,
   in `config/traffic.json`; a type without them is never made for a field. Not fit at 4 NM: it goes around.
4. **It breaks off when its strip says anything but this approach.** One rule for `GA`, `MA`, a heading and every word to come.
   DCS lets go of a landing only for another landing: it is sent to another field of its side, and 2 s later our way, repeated until it climbs.
5. **Its pilot goes around unasked** between 1.5 and 1 NM without a landing clearance where a human works the tower (3-10-5), or with something on
   the runway, told by the tower's own safety logic (`alerts/runway-occupancy.js`). What moves counts only near 1 NM: it may be gone in time.
   On the strip it is the world's `missed`.
   The automatic Center brings it in again from its missed approach hold however far that lies from the start (Incirlik 05: about 30 NM), and has one that holds too low for its start climb there
   (or, with others above it, begin at the lowest start): until 2026-12-27 such an aircraft held for good, with everybody behind it.
6. **A landing DCS does not make is a go-around too.** DCS says yes and then flies a wide circle: it uses the other runway end, another aircraft is
   landing, or a player is in the way. It speeds up or leaves the course, and is taken back. The next arrival is given to DCS once the one ahead is down.
7. **While DCS has it, nobody else does.** No way is sent, crc-sync does not take it over when the link fails, and it has no target until DCS reports it.
8. **After the landing it no longer needs its strip.** It taxis in, stands, and is taken away after 10 minutes, unless a player is within 3 NM. One DCS
   removes after its landing has arrived; it is not lost.
9. **The pilot says so** (`src/voices/`): first call to an approach control with position, altitude, ATIS code and request, to a tower with position,
   approach and full stop; "Going around"; "Clear of runway two three" to whoever works the runway (human; the AIM asks for none, 4-3-21).

## What DCS did in the trials (2026-12-24 and -25)

| Seen | So |
|---|---|
| A new way is ignored after the release; a landing elsewhere is not | 4 |
| Go-around ordered at 3, 2 and 1.5 NM stays on the centreline; from 1 NM it swings 240 m aside, from 0.2 NM up to 1,600 m | 5 decides at 1.5 NM and never inside 1 NM |
| The next aircraft is taken while the one ahead taxis, and 100 s after one ahead went around; not while one is on final | 6 |
| At a field with two runways it chose the parallel one | an arrival there is not supported |
| At a field without a parking place for the type it vanishes right after the landing | 8; a field must have places for the types sent there |

## Its clearance limit

An arrival whose clearance ends at the last fix of its route holds there, on the course it came by, right turns, until it is cleared on
(AIM 5-3-8): its field is still ahead. Nobody else holds at a route's last fix: the overflights leave over theirs (ADR 0194). `clearance-limit.js`
`holdLimitOf`. Seen live on 2026-12-25: a forgotten arrival flew on for 80 NM.

## "Established"

Told to report it, a pilot says "established" once it is stable on the approach (P/CG; human, 2026-12-26): within half the needle's scale of the final course
(1.25 degrees on a localizer, 5 on a TACAN), its course within 10 degrees of it, for 4 seconds, and past the first fix of the final course on the
chart. The glideslope is not asked for: the chart has steps to fly before it. Before, one lined up 30 NM out said it. `approach-path.js` `isEstablishedOn`.

## The first call after landing

"(Name) GROUND, (callsign), CLEAR OF RUNWAY 05, TAXI TO PARKING" (AIM 4-2-3 a 1: who, where, what it wants), no altitude: the strip still holds the last one
assigned in the air. Only ground control is asked for the taxi.

## Left out

Low approaches, touch-and-go, circling, visual and radar approaches are refused.

## The end DCS does not land on

DCS lands its aircraft on one end of a runway at a time (seen at Incirlik, Hatay and Konya). It is not always the end into the wind (Hatay: 8 kt of tailwind), and no
script function we know tells which. So crc-sync remembers what it saw (`traffic/landing-ends.js`; human, 2026-12-26): an end DCS took a landing for and did not land on is
refused, and where it landed the other end is. The newest counts, so one end is always open. An end DCS has been
landing on is refused only after two landings in a row it does not make (2026-12-28: after ten landings on 05 one was broken off, and everybody was sent to 23 with the wind
behind them). Nothing is learned while a player or a moving aircraft is near the field,
with something on the runway, from an order DCS did not take, or from a go-around the strip or the pilot asked for.

An approach clearance to a refused end is `UNABLE_RUNWAY`: the strip does not take it, and the pilot says "unable runway two three, request I L S runway zero five
approach" to the Position that gave it (P/CG UNABLE). The first call asks for the open end too. One cleared before that still goes around. A mission load or a restart
of crc-sync forgets it, so the first arrival after one can be sent around. This replaces §3 of the design: nothing was refused on the strip.

## A speed until a mile of the final

`S180 @5` ends by itself 5 miles from the threshold on final (JO 7110.65 5-7-1, 5-7-2: "maintain one eight zero knots until five mile final"): the world's
`speed reached`, read from the track of any flight, a player's too. Not inside 5 miles (5-7-1 c 4). It is measured on final to the runway of the approach it is cleared
for, so without one it holds until told. The strip shows `S180 @5`.

## Arrivals by themselves (part 3, 2026-12-26)

`arrivals` in `config/traffic.json` lists the fields aircraft come to land at: how many an hour, how many at most, which types. No field is named in
the code. One takes part with a published approach in the SOT, a runway in use and its line in that list; a second field runs beside the first.

- **Made like an overflight** (`traffic/arrivals-spawner.js`, `draw-arrival.js`): in at a published entry point at least 100 NM out, by the first Center, which must be
  automatic, cleared over its fixes to the one the approach starts at. The approach is the one in use (`flight/approach-in-use.js`), never one to an end
  DCS refused. None while three stand on the field.
- **Top down, by whoever is there.** A human Center over the field is offered the flight and does everything else: descent, approach clearance, the tower's
  words. The automatic Center types nothing on it. With no human Center the automatic one does the same work (`automation/arrival-duties.js`, a list of duties in
  their order), also at an approach or tower nobody covers. A human approach is offered it before the approach clearance, a human tower alone on the approach within 15 NM.
- **One on the approach at a time.** The next ones wait 1,000 ft apart (4-5-1) and are held with an EFC (4-6-1) when they get to the start fix first.
- **Two go-arounds with nobody sending it, and it leaves** the way it came. Its field is closed for it: DCS is not landing anyone there.
- **Nobody at the tower:** it says on the tower's frequency what it does, 10 miles out, on five mile final, going around, clear of the runway (AIM 4-1-9).
- **The strip ends** two minutes after the landing where the automatic Center has it, otherwise with its aircraft at the latest.
- **With no speed assigned** it is at 250 knots below 10,000 ft (14 CFR 91.117 a).

Compared with what was there: the ways, types, callsigns and checks of a new aircraft are the overflights' own modules, extended; the duties before the field's
airspace are `center-duties.js`; the approach asked for by a pilot's first call and the one an arrival is made for come from one function. There is no second
spawner of aircraft, no second list of duties for handoffs and no second phraseology.

## What DCS did on the ground (trials 2026-12-26)

With scripts alone. What is built is [0221](0221-aircraft-are-moved-on-the-ground-on-our-word.md).

| Seen, with six types | So |
|---|---|
| No AI aircraft is landed while another has its engines running for a departure, even at its parking place; it circles for about 2.5 minutes and tries again. One with its engines off does not matter | with 0221's hook DCS's tower is told that it taxis in, and arrivals land |
| A departure waits at its place while an arrival taxis past | one direction at a time |
| A static soldier up to 110 m ahead stops a taxiing aircraft, and it goes on within 2 s of its removal; orders to its controller do nothing | taxi clearances and hold short can be flown; DCS chose the taxi route each time, another one needs 0221's hook |
| A new way 3 s after takeoff is taken | departures fly their strips as every other flight |
| Take-off is from the active end only: placed at the other one it circles low and crashes | as for landings |
| An F-16, and a pair of them, land straight in like the heavies | its type's numbers are enough |
| A helipad placed and removed by a script stays in DCS's list of airbases, and DCS-gRPC's `GetAirbases` fails until the mission restarts | never do that |

## Apart from each other (2026-12-26)

Seen in DCS and then measured in the simulator: the next one was sent down to the start's altitude as soon as the one before it was cleared, still in the same
holding pattern. Now (7110.65 4-5-1, 5-5-4; `arrival-picture.js`, `arrival-duties.js`):

- One on the approach counts as one before the next: who waits stays 1,000 ft above the start's altitude until it has landed, as it may come back up there.
- No arrival is given an altitude through anyone below it within 10 NM, or below it on the way to the same field within 40 NM of the start fix.
- Of those holding, the lowest lands first.

`tests/traffic-arrivals.test.mjs` flies two times twelve busy hours and lets no two come nearer than 5 NM with less than 1,000 ft between them, within 40 NM of the field.
Farther out nothing keeps two arrivals apart but the spawner's gap.

## Unable, for every instruction (2026-12-28)

What the strip refuses because the pilot cannot do it is said on the frequency too (P/CG UNABLE), to the Position that typed it: a runway end, a taxi route no line leads
over ("unable taxi via november, alfa"), a parking place it cannot have, or plainly "unable" (`voices/unable-calls.js`). A line the strip did not understand is not said.
