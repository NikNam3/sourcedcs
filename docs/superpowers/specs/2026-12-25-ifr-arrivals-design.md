# IFR arrivals: DCS aircraft that fly the approach and land

**Status.** Found sensible by the human on 2026-12-25, who added the E-3 and asked for a comm flow chart; both are in. Approved on 2026-12-25, FAA correct all the way. Builds on the overflights (`2026-12-22-center-overflights-design.md`, ADR 0194,
0196, 0197) and on the trials in the live mission of 2026-12-24 and 25. "**(human)**" is what the human decided, "**(trial)**" what was
measured, "**(my call)**" what this document proposes.

## 1. Intent

Military transports and E-3s arrive at Incirlik: they come in from another Center, fly the TACAN arc or the ILS, land and taxi in. A human Approach
or Tower works them on strips like a player's flight. With nobody on, they come all the same, so the field looks alive.

**Goals**
1. crc-sync guides the aircraft along the whole procedure and lets go on final, where DCS lands it.
2. A controller can send it around, and it obeys.
3. Every number that depends on the aircraft is data, per type **(human)**. So are the fields and the procedures.

**Non-goals**: departures, VFR, touch-and-go, a taxi route by instruction (DCS taxis its own way), airliners at Incirlik, fighters at
player airfields (human, 2026-11-29), separation between arrivals and players while nobody is on.

**Anti-goals**: a second set of ATC rules; an aircraft that jumps or vanishes in sight of a player; an aircraft that lands on a player on
the runway; Incirlik, a runway or a type named in the code.

## 2. Approaches

- **A (picked, human): crc-sync flies it to about 5 NM, then DCS lands it.** Exact on the arc, and DCS does the flare, rollout and taxi.
- B: DCS gets the landing order early and finds its own way. It flies its own circuit, and no controller could work it.
- C: crc-sync flies it to the ground. DCS's aircraft cannot be placed that finely, and it would never taxi.

## 3. What the trials settled

| Question | Answer (trial) |
|---|---|
| How exactly it follows an arc | within 24 m of a 12 NM arc when the whole arc is sent once; no wobble when re-sent every 1 to 20 s |
| Where DCS takes over | 5 to 7 NM out, at up to 196 kt over the ground (201 and 205 kt were not landed); also 0.5 NM beside, 30 degrees across, 800 ft high |
| Where it is too late | 3 NM or closer: it goes around |
| Whose aircraft | the same side as the field: blue at blue, neutral at neutral, red at red (also human) |
| Which runway | the one DCS uses |
| How to send it around | "land at another airfield", 2 s later our own route. Our route alone is ignored from 3.6 NM in |
| How late | C-17: on the centreline from 1.5 NM; 240 m beside from 1 NM; 1,600 m from 0.2 NM, lowest 79 ft |
| A blocked runway | DCS stops for a truck and does **not** notice a parked aircraft |

| A blue aircraft sent around | the same as a neutral one, at 3 and 1.5 NM |
| Several in a row | the next is taken once the one ahead is down, also while that one taxis, and after one that went around; behind one still on final DCS flies it on a wide circle first |
| A landing it does not make | DCS says yes, then speeds up or leaves the course: another aircraft landing, the runway end it does not use, probably also a player's jet on the runway. It is taken back as a go-around ([ADR 0218](../../adr/0218-dcs-lands-an-arrival-and-its-pilot-goes-around.md)) |
| The other types | KC-135, C-130 and E-3A landed, and were sent around at 1.5 NM, one flight of each at Akrotiri or Konya |
| crc-sync's own arrival | flown at Konya with a made-up chart: released at 4.8 NM, down on the centreline, clear of the runway 80 s later; sent around at 2 NM and by itself at 1.3 NM with no landing clearance, both on the centreline |
| Konya on our map | its field lies 22 NM north of Syria's `terrainExtent` in the SOT, so an aircraft there stays simulated and is never given to DCS until that record is wider |
| A field without a parking place for the type | DCS removes the aircraft seconds after the landing |

One to three flights per case. The runway end is DCS's choice and follows no rule we found: Hatay lands towards 22 with 8 kt of tailwind and refuses 04,
Konya refused 11 kt of tailwind. So nothing is refused on the strip for it (§8): the pilot goes around, and says so.

## 4. One arrival, from start to end

1. **It appears** at the outer edge, as an overflight does, with a route to the procedure's first fix and the clearance limit `LTAG`. The
   strip rules then know it as inbound.
2. **It is worked down** by the Centers. Its DCS aircraft appears 5 NM inside the map, on the side of its destination.
3. **It is cleared for the approach** (`TAC 23`, `ILS 23`; a Center types `TAC LTAG/23`). From here crc-sync flies the procedure: the arc,
   the turn, the final, the step-down altitudes, at the type's speeds. On a heading it keeps the heading until it meets the final course.
4. **It is released** at the type's release distance, 5 NM, once it is on the final course and slow enough, and no other is on its landing there. Not fit yet: crc-sync flies on and asks again each second. Still not fit at 4 NM: it goes around **(my call)**.
5. **DCS lands it.** The world's `landed` goes onto the strip as for a player.
6. **It taxies in and shuts down** where DCS wants. It stays parked 10 minutes at least, and is removed only when no player is within
   3 NM **(my call)**. Three parked at a field: no new arrival is drawn for it **(my call)**.

A strip that ends in the air takes its aircraft with it, as today. After the landing it does not: the aircraft taxis in and parks first.

## 5. The go-around

It goes around when, after the release, **the strip no longer says approach**: `GA`, `MA`, `X ILS`, a heading, a hold. One rule, and any
new word on a strip works without extra code.

- **Two orders in one call to DCS**: land at another airfield of the same side, 2 s later the new route. crc-sync sends the route again
  every 5 s until the aircraft follows it, for at most a minute.
- **The new route** is what the strip says. With only `GA` or `MA` that is the published missed approach (4-8-9 a); it climbs on the
  final course and turns only after the missed approach point (4-8-9 note 1, AIM 5-5-5 a). What is typed with the go-around is flown
  instead: `GA RH 040`, `GA 030 L090` (3-8-1; pilots' design §4).
- After touchdown a go-around is refused on the strip.

**The pilot goes around by itself** at the type's decision distance, 1.5 NM for a C-17:
- without a landing clearance, when a human works the tower, on whichever frequency it is (corrected in the build: a forgotten handoff is no landing clearance);
- when an aircraft or vehicle is on the runway, whoever is on. DCS would not notice it.

On the strip that is the world's `missed`, which takes the landing clearance away (effect row 24). It is not `goAround`: that one is
refused a second time in a row. After the second one in a row with no human
controller, the flight leaves the way it came **(my call)**.

## 6. Who works it

Nothing new about who has which work: the ladder, and a Center covering an empty Approach (H282, H284), stay.

| On duty | Approach clearance | Landing clearance |
|---|---|---|
| Approach | Approach | Approach, up the ladder, unless a tower is on |
| Tower only | the Center covering Approach, human or automatic; it then hands the flight to the tower | Tower |
| Center only | Center | none: the field is uncontrolled |
| Nobody | the automatic Center | none: the field is uncontrolled |

**New duties of the automatic Center (my call)**, each typed as a controller would:
- descends the flight in time for the procedure's first altitude, 3 NM for each 1,000 ft;
- clears it for the approach in use on the runway in use, when no other flight is on an approach to that field; otherwise it holds at
  the first fix until the one before has landed or left;
- hands it to a human Approach or Tower as it does to a Center;
- clears it again after a missed approach, and ends the strip once it has landed.

There is no automatic tower.

## 7. The data

**Per aircraft type**, in the type's record of `config/traffic.json`. A type without `approach` never arrives; a new type is a new record
and one test flight.

| Value | C-17 to start with |
|---|---|
| speed on the arc, on final | 180, 150 kt |
| release distance, highest ground speed there | 5 NM, 195 kt (C-130 185 kt); a tailwind or a high field takes 150 kt indicated to 180 |
| last distance to release | 4 NM |
| decision distance | 1.5 NM |
| bank, climb, descent | today's: 35 degrees, by level, 1,800 ft/min |

Bank, climb and descent are one set for all in `fly.js` today. They move into the records with the same numbers, so the overflights do not
change.

**Per field**, in the same file: arrivals per hour (ships 0), the types and callsigns that go there. Incirlik: C-17, KC-135, C-130 and
E-3 **(human)**. The E-3A flies as `NATO`, paint `nato`, and is never drawn as an overflight (`arrivalTypes`).

**The procedure** is a record in the SOT, domain `approaches`, key `LTAG/23/TAC`, sender `admin`: entry fixes, arc (navaid, distance,
side), final course, altitudes along it, missed approach with its hold, source and cycle. The figures are published data and
do not go into the public repo (ADR 0193 §6).
- **Incirlik**: the human's USAF charts of TACAN and ILS 05 and 23. Read on 2026-12-25; every fix agrees with the coordinates of the
  squadron's in-flight guide to 0.1 NM. Each has a high start on an arc and a low start on the final course.
- C-17, KC-135 and E-3 head for the **low** start **(human, 2026-12-25)**: the high one is made for fighters. The type's record names it
  (`approach.start` in `config/traffic.json`). A controller sends one round the arc with `HI TAC 23` (ADR 0216).
- **Konya**: the guide's charts are from a personal Navigraph account, which ADR 0193 §6 does not allow on a shared server. Its arrivals
  need another source, the AIP.

**The side of a field** is read from DCS when the aircraft is made. If the field changes sides on the way, the flight goes around at the
release and leaves. Nothing captures an airfield.

## 8. What the pilot cannot do

Refused on the strip with a reason: a taxi route or hold-short,
`TG`, `SG`, `LA`, `OPT`, circling and side-step, `VA`, `PA` and the other radar approaches. The tower ends the strip with `PRK`.

## 8b. The radio

What the pilot says is not this document's: `2026-12-25-simulated-pilots-design.md` has one system for all AI traffic, and the arrivals add
its approach and tower words. The flow for each staffing is a page the human has (`arrival-trial/comm-flow/`, not in the repo: it shows
published figures). Only this is particular to an arrival:

- **With nobody on the tower it announces itself** on the tower frequency, at 10 NM, on final, clear of the runway and on a missed approach (AIM 4-1-9), so that
  a player on the field hears it **(my call)**. The overflights stay silent when nobody is on.

## 9. After a restart

What the aircraft does is worked out from the strip and DCS's reports, as today. **One new thing is kept** in
`state/traffic-flights.json`: that it was released, and to which runway end. Without it a restart would send the landing order again on short
final, and the aircraft would go around. An aircraft that DCS removes after its landing has arrived; it is not "lost".

## 10. Does this duplicate any existing or new system?

Searched in `origin/main`, 2026-12-25.

| Piece | Verdict |
|---|---|
| Approach, missed approach, landing, parked on the strip | **Exists** (`facts/lateral.js`, `surface.js`, `pattern.js`, effect rows 23, 24, 29). Nothing new |
| What a strip tells the aircraft | **Extends** `cleared-path.js`, which says nothing for an approach today. Still the one reader |
| Flying it, points for DCS | **Extends** `fly.js` and `look-ahead.js`; the arc needs closer points than a turn |
| Who flies it, orders to DCS | **Extends** `dcs-pilot.js` and `dcs-lua.js`. The landing gets a file of its own |
| New flights | **Extends** `spawner.js`: the strip, the clearance and the checks are shared, the choice of a flight to a field is new |
| Automatic Center | **Extends** `automation/`; arrival duties in a file of their own |
| Who works a Position | **Reuses** `who-works.js`, `approach-cover.js`. The latter's cover also counts for an automatic Center |
| Runway and approach in use | **Reuses** `runwayUse`, picked from the wind |
| Numbers per type | **Extends** `config/traffic.json`. `aircraft-types.json` names and classes types, for everybody; it holds no flying numbers |
| Procedures | **New SOT domain.** `points` are places, `charts` are only drawn, the facility file has only the approaches' names |
| Runway occupied | **Extends** `track-geometry.js`: its `onRunway` sees only what is lined up with the runway, and this must also see what stands across it |
| What the pilot says | **Extends** `src/voices/`, the one way from instruction to voice; no words in `traffic/` |
| Try-out's `pilot.js` | its approach **goes**: it then uses crc-sync's. Taxi and takeoff stay until departures |
| Try-out's `center.js` | **stays** for now: it plays a Center over the real wire, which the automatic one does not |

## 11. Files

One job each, under about 300 lines; no manager object.

- `crc-sync/src/flight/approach-path.js`: the procedure as a path, pure
- `crc-sync/src/traffic/phase.js`: the aircraft's steps and the order of each (pilots' design §5); pure
- `crc-sync/src/traffic/landing.js`: fit to release, decision distance, following again; pure
- `crc-sync/src/traffic/dcs-landing-lua.js`: the landing order and the two orders of a go-around
- `crc-sync/src/traffic/parked.js`: aircraft after the landing
- `crc-sync/src/traffic/draw-arrival.js`: which flight, to which field
- `crc-sync/src/automation/arrival-duties.js`: §6
- `sot/src/domains/approaches/`, `sot/tools/import-approaches.ts`

## 12. Build order

0. **A last trial** at Incirlik, blue: the charts' own arcs (the trials flew 12 NM), go-around at the decision distance with C-17, C-130, KC-135 and E-3; the other runway end; four
   arrivals, for the parking. It can change the numbers in §7, not the design.
1. **Flying it**: the data, the path, release, landing, parked. Tested with a flight made by hand.
2. **The go-around.** Before anything lands on its own at a field with players.
3. **Arrivals by themselves**: the drawing, the automatic Center.
4. **The radio**: the approach and tower words of the pilots' design. Its step 1 comes before all of this.

It ships with 0 arrivals an hour, and the human switches it on.

## 13. Tests

- **Path**: arc, turn, final and missed approach for both ends, in wind, from a heading, from a hold.
- **Release**: too fast, too high, beside, the wrong end, exactly at 4 NM.
- **Go-around**: every word that takes the approach away, at each distance; first route ignored; after touchdown; runway occupied.
- **Who works it**: each row of §6, and somebody signing on or off on final.
- **Restart** on the arc, after the release, in a go-around, while taxiing.
- **A day in fast motion** with arrivals and overflights: no flight stuck, no strip or aircraft left behind.
- **Live**, by the human: one arrival worked on strips, one sent around.
