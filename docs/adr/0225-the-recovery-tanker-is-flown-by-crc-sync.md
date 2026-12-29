# ADR 0225: The recovery tanker is flown by crc-sync

Date: 2026-12-27 · Status: accepted (branch `carrier-facsfac`) · Design `docs/superpowers/specs/2026-12-26-recovery-tanker-design.md`; CV NATOPS 6.10; builds on ADR 0219 (ship aircraft), 0228 (the route), 0223 (what is measured) and 0224 (the queue, the steering)

## Decision

1. **A ship has tankers only if her facility file has `tanker`** (`crc-sync/src/facility/schema-ship-tanker.js`): type, side numbers, callsigns, frequencies, TACAN.
   DCS is told only with `"orders": true`. No shipped file has either. BRIDGE sets how many a recovery gets in the air plan (`TANKERS 0/1/2`), at most as many as the file names.
2. **The tanker is a ship aircraft and a flight like any other.** What is its own is one fact, `tanker` (package unchecked, sweet or sour, and its give), and one relation, `tanking`,
   between it and a jet (HAWKED, SENT, RECEIVING, ENDED). DEPARTURE has it; it sits in the ordinary records, strips, undo and history.
3. **Its pilot decides from the records and what is measured, each second, and keeps nothing on disk.** After a restart it finds its aircraft again by the group's name in DCS
   (`CRCTKR-<ship>-<side>`) and flies on. `src/ship/tanker/` is the pure flying (circle, racetrack, hawk, fuel), `src/flight-runtime/ships/tanker/` the pilot and the Lua.
4. **The patterns are laid on the course her route has at that moment**, not where she is now: a circle right of her, a racetrack ahead for a jet that is sent, and beside a jet as it passes the deck for a hawk.
5. **No order while a jet is on the hose.** A new route or speed throws it off. Contact and disconnect come from DCS's refuelling events; a disconnect that never comes is seen by the distance.
6. **It is up before its recovery**: launched in the last launch that ends its launching before it, on deck 30 minutes earlier with engines off, started when a catapult launches. No such launch: no tanker, and the board says why.
7. **Home** when its recovery runs, nobody waits or comes and at most 20 minutes are left, or at 4,000 lb whatever else is going on. The give is what is left above that until the recovery ends.
8. **Its orders go through the one queue** (`src/dcs-orders.js`), and it speaks on DEPARTURE's frequency through the pilots' voices that exist (`src/voices/tanker-calls.js`), only where a human works.

## Does this duplicate an existing system?

No (searched 2026-12-27): the traffic pilot flies civil jets from gate to gate on published routes; nothing of it follows a moving ship. What the two share is used, not copied: the queue, the route and course maths,
the records, the readbacks, the voices.

## Ours, without a source

- A usual height of 2,500 ft; an altitude on the strip wins. SWEET three minutes after take-off. Taken off the deck three minutes after landing, and not used twice.
- One that has flown for a recovery is not replaced for it, landed or lost. A place on deck that DCS refuses is asked for again, not another aircraft beside it.
- One tanker hawks one jet at a time. A jet whose time to the deck is not known cannot be hawked.
- A jet's own fuel is not read from DCS: controllers type what the pilot says.

## After the review

A fresh review of the step (2026-12-27) found these; each has a test (`tests/tanker-review*.test.mjs`, `tanker-rules.test.mjs`).

- One that had landed was followed by another in a window for both, which held the ship past its end. What has flown for a recovery now counts for it.
- A usual recovery is as long as the way home takes, so it went home as the recovery opened. With nobody waiting it now stays to 10 minutes before the end, and goes at 20 only when
  somebody has landed and none of the ship's jets is up.
- An order open when the link to DCS came back stayed open for good. One that dies on deck was put up again at once, for ever. One dropped by a controller stayed on deck and blocked it: on deck it is
  taken away after 20 seconds, in the air it goes home.
- On its way home nobody can be sent to it (`TANKER_GOING_HOME`), and those sent are free. A jet that is gone or diverts frees the tanker that was to be beside it.
- He read back headings and speeds he does not fly: they are refused (`PILOT_UNABLE`); an altitude is his.
- No order while anybody is within 0.15 NM and 150 m of it: after a restart nothing else says that a jet without a flight is on its hose.
- A tanker's callsign is one ship's only, over all facility files.

## Not done

Tested against a DCS that is made up (`tests/helpers/fake-dcs-tanker.js`), and the Lua run once in a plain Lua 5.1 with stand-ins, not in DCS. Not known: whether DCS's S-3B holds a circle of 2.5 NM, and how a player sees the hawk.
Two crc-sync servers with `orders` for the same ship on one DCS would fight over one aircraft.
The mission's own script (MOOSE, "INITIATE RECOVERY TANKER") must go before this is switched on.

## Amended 2026-12-29: it lands light

Tried on the live ship by day, clear, one tanker, nobody on. Told to land, DCS flies Case I by itself: overhead at 3,000 ft if it has to wait, 3 NM astern at 800 ft, the break
past the bow, abeam at 600 ft and 0.7 NM, final; six minutes from the clearance to the deck. A jet told to land from 6 NM astern with a ready deck flies straight into the break.

- **With 9,400 lb the S-3B floated over the wires ten times**; test ones took a wire with 4,400 lb and missed with 6,600. So it goes home with at most `trapLb` (4,400 lb).
  DCS lets no aircraft dump fuel: as it is sent home it is made again in the air, with the same name, place, speed and heading and less fuel. crc-sync goes on with the same
  unit and record. It then trapped, 3 wire.
- **A parked jet that waits for a departure keeps it from being cleared**: ADR 0229, 7.
- **DCS chooses the Case**, by its own weather, and works it out anew each time: no value of the tower holds it, so it cannot be set. Seen: I by day under a cloud base of 2,100 ft,
  where the ship flies Case II; never II; III by night and in fog in which one sees less than about 7.8 km (6 km when its top is 100 m). It counts all the way down: a jet
  cleared in fog that was gone ten seconds later sank to the 800 ft of the initial.
- **In Case I DCS's S-3B took a wire in 2 of some 20 passes** (4,400 lb and less): it comes out of the last turn at 0.8 NM, still 20 to 50 m beside the
  middle and banked, and is waved off as not set up at the start (`WO NSU X`), waves itself off, or floats over the wires. The wind over the deck changes that little: seen with
  2, 8, 24 to 30 kt, straight ahead and down the angled deck, from the ship's speed and from the wind; with 8 kt or less it broke off sooner. With the LSO switched to hand
  (`setLSOManualControlOverride`) nobody waves it off, and it floated all the same. It goes round by itself, three and a half minutes each time. In Case III six of the
  first seven took a wire, and by day in thin fog (below) 4 of 10 passes, always within three metres of the middle. What decides is DCS's own speed on the final: 82 to 86 kt took a
  wire, 87 to 89 kt floated or bounced over them, with the same weight, start and pilot (`Excellent`). Nothing we can set was found for it.
- **In clear weather by day, with fog of 6 km and a top of 100 m** (330 ft) DCS flies Case III. Told to land at 4.9 NM, slowed to 155 kt, its place in the marshal set at 4 NM, it
  was on deck 5 min 15 s later. The fog has to stay until it is down. Everybody on the server has that weather, so crc-sync does not do this; it would be the maintainer's to decide.
- **The ship sails as crc-sync says and nobody else**: its order goes out every ten seconds. While jets are on their way down it holds her where she is.
- While she turns DCS recovers nobody.
- **Case III works by itself too** (fog of 4 km, ship steady): marshal, commence at 21 NM astern, 1,200 ft by 10 NM, gear down at 6 NM, down the slope from 3 NM. A Hornet took
  the 1 wire 16 minutes after its order, an S-3B with 4,400 lb the 2 wire after 15; from the commence to the deck it is six to eight minutes.
- **A clearance set by hand does not land anybody**: told so before the marshal, two S-3Bs broke off at 4 to 5 NM and one climbed to 15,000 ft. The tower's own order is waiting (17),
  cleared (19), final (20), aboard (21). What does it is the place in the marshal the tower keeps for each jet, next section.
- In fog, with the ship turning, a Hornet flew into the sea.

## Amended 2026-12-29: crc-sync brings it to the final, DCS lands it

In Case III DCS alone took 15 to 18 minutes from the order to the wire. Its tower gives each jet a place in a marshal, 22 miles astern at 7,000 ft for the first, a mile and a thousand
feet more for each after it, and never gives a place back. So crc-sync flies the way itself and DCS only lands the jet:

1. **Downwind, a left turn and onto the final, level at 1,200 ft** (`ship/tanker/home.js`; CV NATOPS 5.10.4), whenever the ship flies Case II or III, or DCS does.
2. **At 9 NM on the final it is told to land** (`flight-runtime/ships/tanker/homing.js`), light enough for the wires.
3. **Where DCS has Case II or III its place in the marshal is set at once**: now, 1,200 ft, 6 NM (`setApproach` of `src/ground/hook.js`, `deckApproach` of the hook in DCS). It is
   then cleared the next second and never sees a marshal. The jet has to be outside that place and inbound: ordered abeam or outbound it flew out past it first, to 24 NM.
   Where DCS has Case I it goes on by itself to the initial at 800 ft, the break and the downwind at 600 ft, which is how Case II ends.

A hook that does not know this, or no hook: DCS brings it home its own way, as before.

4. **The last mile the hook holds it on the line to the wires** (`tools/dcs-ground/final.lua`, `holdFinal` of `src/ground/hook.js`), in every Case and on every pass. DCS flies on:
   attitude, engines, flaps and hook are its own. Each frame the hook moves the jet by the few centimetres that bring it onto the middle of the landing area and onto the path of
   those that took a wire (3.6 degrees over the sea, down 43 m behind the landing area's middle). In the last 47 m it is pressed onto the deck: DCS's pilot flares half a metre
   above it, adds power and floats over the wires.
   - What does it is the place its flight model starts the next step from (`aircraftNudge`, `native/aircraft.c`). A speed written there is thrown away, or read by its autopilot as
     its own and flown against. The height is kept only when it is written as double and as float.
   - The line and the deck's height are the facility file's (`shape`, `landingAreaDeg`), so any ship has it.
   - Counted on 2026-12-29, Case III by night on a carrier of our own in open sea: 9 of 9 took a wire (1 to 3), at 80 to 95 kt true at the ramp, with 28 and with 14 kt of wind over
     the deck. One of them flew the whole way home by crc-sync, from overhead over the hand-over at 9 NM. Case I and II with it are not flown yet.

5. **PRIFLY sees which recovery Case AI aircraft fly**, where it is not the one that is set (`ships/dcs-case.js`, `aiCase` of the ship picture): a dot on that key. No key is shut: pilots who are
   people fly the Case they are told, Case III by day too. Where DCS has Case I and II or III is set, crc-sync brings them in as in Case III and DCS flies the pattern: that is Case II.
   `tanker/homing.js` asks the hook the same question by itself, at the moment it needs the answer and for the ship its tanker is told to land on; this one asks once a minute, for show.

**Does this duplicate any system?** The way onto a place that sails on is the pattern's (`pattern.js` `meeting`), whether it still holds is `flown/keep-way.js`, the order is
`flown/orders.js`, the road into DCS is the ground hook's. The final of the arrivals (`traffic/`) is a runway's, which does not move; the two do not know each other.
