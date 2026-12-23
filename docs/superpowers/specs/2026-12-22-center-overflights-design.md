# Center IFR overflights: the first dynamic air traffic

**Status.** Approved by the human, 2026-12-22. Built on `docs/wip/TRAFFIC-BRAINSTORM.md` and the published points
(ADR 0193). "**(human)**" marks what the human decided on 2026-12-22, "**(my call)**" what this document proposes.

## 1. Intent

The sky feels empty when only players fly, and a Center controller has little to do. IFR flights cross the ten Centers'
airspace, with a controller online or not. Staffing is the one thing that changes how they are worked **(human)**. The
parts are made so that more Positions can be automated later **(human)**.

**Goals**
1. Flights cross at least two Centers on real point names, at all hours.
2. A human Center works them on strips exactly like a player's flight, and hears them on the radio.
3. With no human, an automatic Center works them with the same strips and rules.
4. Inside the DCS map they are real aircraft that players can see.

**Non-goals**: departures, arrivals, VFR, ground traffic, conflicts between flights while nobody is on, voice recognition,
real airline schedules (random for now **(human)**), carrier and tactical work.

**Anti-goals**
- A second set of ATC rules beside the strips'.
- An automatic controller that acts where a human works or covers.
- An aircraft that visibly jumps.
- A readback that says something other than the strip.

## 2. Approaches

**What a flight is over the DCS map**
- **A (picked, human): simulated by crc-sync, a DCS aircraft while inside the map.** Players see it. Most work.
- B: DCS only when a player is near. Lighter, but it swaps at moments nobody can predict.
- C: never in DCS. A controller would call out traffic that the pilot cannot see.

**Where the automatic controller runs**
- **A (picked): inside crc-sync, through the flight store**, with the same typed entries and the same `may()`.
- B: a scripted client over the wire, like the try-out's Center. Needs a login, a connection and a sign-on of its own, and
  "a human always wins" would have to be arranged between two programs.

## 3. Who works a Position

One answer per Position, worked out when asked and never stored. The first that fits:
1. a human signed on there;
2. a human covering it: the Facility's ladder, or a Center covering an empty Approach;
3. the automatic controller, if one exists for the Position's role;
4. nobody, as today.

- **Top down beats automatic (human).** There is no hand-over switch.
- 1 and 2 are today's `staffing.js` and `approach-cover.js`. Their meaning, "a human can answer", does not change; the new
  question sits beside them.
- **Sign-on**: the flights are the human's as they are; nothing on a strip changes. **Sign-off**: the automatic Center goes
  on with its normal duties, without a special procedure **(human)**. A flight with no way onward, for example on a
  heading, is cleared onward; assigned levels and speeds stay.
- A lost connection, or a crc-sync restart, counts as a sign-off after the existing 15 s grace.

## 4. The automatic controller

- One small set of duties per **role**, not per Center. Center overflights come first; Delivery, Ground, Tower and Approach can
  get theirs later in the same frame.
- It decides only from the world everyone sees: records, requests, tracks. **It keeps no memory of its own**, so a restart or a
  sign-off loses nothing. Positions deal with each other only through offers and requests.
- It names no Position and no Facility (`no-position-ids.test.mjs`).

**The Center's duties for an overflight**

| When | What it does |
|---|---|
| An offer arrives | accepts it |
| The flight calls | takes the check-in |
| The next Center is within 60 NM on its route, about 8 minutes | offers it to that Center |
| The offer is accepted | sends the flight to the next frequency |
| No answer 5 minutes before the last fix on its side **(my call)**, or UNABLE | withdraws the offer, clears the flight to hold at that fix with an EFC, offers again |
| A holding flight is accepted | clears it onward, then sends it to the frequency |
| The flight has no way onward | clears it onward |

- The offer is withdrawn *before* the hold: JO 7110.65 5-4-5 b allows no change of the flight path while a handoff is
  open, unless the receiver approves, and `writer-control.js` enforces that.
- 60 NM is how far ahead the strips look for the next Center (`flight/receivers.js`), so an offer cannot go out earlier.
- An acceptance with free-text restrictions is an acceptance: the flight goes to the receiver's frequency, and the receiver
  applies its restriction when it checks in. The automatic Center cannot read the text, and an acceptance cannot be taken back.
- After an UNABLE it offers again 5 minutes before the hold's EFC, not at once.
- It works the traffic's flights only. A player's flight offered to an empty Center waits, as today: nobody there can hear
  the player.
- While flights hold for a Center, no new flight starts whose way leads into it.

## 5. The flights

- **Made at random**: callsign, airliner or military transport type, level by direction, a route through at least two Centers
  over fixes the point index knows. Entry and exit levels follow the points' ODD, EVEN or ANY. About one in five is
  military **(my call)**.
- **Number**: about 6 inside Ankara at once, one setting **(my call)**. 0 switches the traffic off. That is how it ships until step 2
  is proven.
- **Life**: appears at cruise at the outer edge of the Centers' airspace, only in a Center with no human. That Center makes
  and clears the strip. At the outer edge on the far side the target and the
  strip end by themselves, whoever holds the flight.
- **Fixes in the neighbours' airspace**: a few invented ones, stored as `points.published` records with the source
  `MADE-UP`, until an official list is found.
- **The pilot** does what its strip says and never writes a fact. It squawks the code its clearance gave.
- What a pilot cannot fly is refused on the strip with a reason. The client needs no change.
- **A restart of crc-sync** continues the flights: each one's position is kept in `state/`. A mission reset clears them, and
  new ones start.

## 6. Simulated, then DCS, then simulated

- crc-sync flies every flight. Inside the map (`terrainExtent` in the SOT's `theaters`) DCS flies it.
- **In**: 5 NM inside the edge **(my call)** an aircraft is spawned at the simulated place, level, heading and speed. From its first
  report on, its position is the flight's.
- **Out**: at the edge crc-sync goes on from the aircraft's last position and then removes it. The 5 NM keep a flight along
  the edge from going in and out.
- **One target throughout**: the scope sees one track with one identity; the swap must not drop it, double it or change its code.
- Only one of the two may command a flight at any moment. A swap that fails leaves the flight simulated, logs it and tries again.
- DCS-gRPC's spawn call has no fields for aeroplanes, so spawning, heading, level, speed and holding go through `Eval`.
  Removing is `GroupService.Destroy`.
- The aircraft is on the neutral side. **To test in DCS**: whether AI air defence leaves it alone, how well it flies a hold, and
  whether a spawn at cruise speed is stable.
- Types come from the civil aircraft mod, which players must have (brainstorm §2). Which mod is still open; step 2 needs it.
- Shot down: the target disappears and the strip stays until its controller ends it, the automatic Center after 5 minutes.
- After a crc-sync restart, it finds its aircraft by the group's name.

## 7. Long-range radars for the Centers (human)

- A new radar kind with fixed sites, listed in each Center's facility file: name, place, height. Sites may lie outside the
  map. Range up to 250 NM **(my call)**, set in `sensor-specs.json` with the other radars.
- The scope's rule stays: a session sees what one of its radars sees.
- Outside the terrain grid the ground's height is unknown, and an unknown line of sight already counts as clear. So
  mountains hide nothing there.
- Site positions are approximate, one to three per Center, enough to cover its area at cruise levels.

## 8. The radio

**What is said (human: spoken on the Center's frequency)**
- Only while a human works the Position: the check-in, and a readback of each instruction a few seconds after it is typed.
  With an automatic Center, silence.
- Fixed FAA phrases filled from the strip. The pilot does not hear anyone; only the strip counts.
- Several instructions typed on one line are read back in one call.

**Which frequency (human)**: civil flights use the Position's VHF, military ones its UHF. A Position with a frequency on
one band only is called on that one **(my call)**. Center VHF frequencies are entered in the SOT before the voices go live.

**How it is made (human)**
- **Piper** runs on our server and turns the sentence into audio. A pilot keeps its voice for the whole flight.
- crc-sync's own SRS connections send it. They listen first and wait for a gap; calls queue per frequency. A call that is
  out of date by its turn is dropped, never spoken wrong.
- If Piper is down, the flights fly on silently, and crc-sync logs it.
- Samples are played to the human before the voices are chosen.

**A second SRS connection in CRC (human)**: SRS gives a connection 11 radios. With more distinct frequencies than that, CRC
opens a second one. The panel stays the same. A transmission over both must be heard once by everyone, and the
controller hears no echo of it.

## 9. Does this duplicate any existing or new system?

Searched 2026-12-22.

| Piece | Verdict |
|---|---|
| Who works a Position | **Extends** `staffing.js` and `approach-cover.js`; no second list of who is on |
| Automatic controller's rules | **Reuses** the flight store, the grammar, `may()` and the requests. It only chooses what to type |
| What a strip tells the aircraft (rest of the route, heading, level) | **One reader** for the pilot, the automatic Center, the airspace probe and the try-out. No new strip fact, state or machine |
| Typing on a strip | **One way in**, taken out of the flight wire's message handlers; the client, the automatic Center and the new flights use it |
| Try-out's `pilot.js` | **Move**: how an aircraft flies (heading, level, speed, route, hold) comes into crc-sync, and the try-out uses it from there. Its taxi, takeoff and approach stay |
| Try-out's `center.js` | **Stays** until arrivals are automated: it makes arrivals for Incirlik, which the automatic Center does not do yet |
| Simulated targets | **Reuse** the track store, so radar, codes and alerts work unchanged. They are marked as simulated and come through one new source |
| Made-up transponder codes for AI (`transponder.js`) | **Stays** for other AI units. A traffic flight answers with its strip's code instead |
| Fixes | **Reuse** `points.published` and the point index |
| Long-range radars | **Extend** `radars.js`, `sensor-specs.json` and `positionRadars` |
| Map edge | **Reuses** `terrainExtent` |
| DCS commands | **Reuse** `grpc-client.js`'s `Eval`; the traffic's Lua has a file of its own |
| Speech | **Separate from the ATIS** (`transmitter.js`): that repeats one text on a loop through the DCS machine. The ATIS could move to Piper later |
| Sending audio | **Extends** the relay's SRS client; no second SRS implementation |
| Second SRS connection | **Same idea** as `relay-pool.js`; the shared SRS files are already kept equal by a test |

## 10. Build order

Each step gets its own plan and is useful or testable alone.
1. **Simulated**: who works a Position, the automatic Center, the flights, the long-range radars. Silent, for testing only.
2. **DCS aircraft inside the map.** Starts with a short test in DCS of the points in §6. After it, the traffic can go live.
3. **The second SRS connection.** Independent of the others.
4. **Voices.** Needs 3.

## 11. Tests

- **Staffing**: every order of sign-on, cover, sign-off and lost connection gives one answer; the automatic Center never
  types on a Position a human works or covers.
- **Handoffs**, on a fake clock: accepted, unanswered, UNABLE, restricted, accepted while holding, a human who signs on or off in the
  middle of each.
- **A day in fast motion**: a simulated 24 h with random staffing. No flight stuck, no strip left behind, the number stays near
  its setting.
- **Restart** in the middle of a hold, an offer and a swap.
- **Swap**: one track across both edges, along the edge, a failed spawn, an aircraft shot down, a mission reset.
- **Radio**: the phrase for each instruction, the band, the queue, a gap, an outdated call, Piper down.

## 12. Left to the builder

File layout (one job per file, under about 300 lines), how a simulated track is marked, the radar site positions, the phrases'
wording from the FAA text, and the ADRs.
