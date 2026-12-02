# Dynamic air traffic: brainstorm notes

Written down 2026-12-02 from a brainstorm with Claude on 2026-11-29 (18:27 to 20:05), plus the human's ruling of
2026-12-02. Not a design. It records what the human said and decided, and, kept apart, what Claude proposed that
the human did not confirm. The design comes later (see "Open questions"); it waits for the roles redo
(`docs/wip/DES-ROLES.md`).

## 1. Why

The DCS server can now run longer than 6 hours, so there is only one restart a day. That makes traffic that lives
for hours possible. The human's words:

- Goal 1, **immersion**: "dcs feels like a nomansland if only players are flying because the sky feels so empty."
- Goal 2, **work for controllers**: "give controllers a bit more to do. some version of a limited atc simulator."

## 2. What the human said or decided

Quotes are the human's own words.

**Interface and where it runs**
- No voice recognition first: "i dont have good experiences with it beeing accurate and the flight strip system
  already should have everything needed."
- "the interface for the controlelr and ai sould just be the flight stirp pannel. so we need to also analye which
  functionaliyies the strip panel provides should be grayed out for ai aircraft."
- "everything must be running on the crc-server so there is also ai traffic when no conroller is onlein".
- DCS AI is limited: identify "where it can act well and is easily controlled via the protos and where its
  diffuclt or impossible. this should be analyzed per atc station."

**Scope**
- "id ignore carrier and tactical work and focus on atc for now." (OPS, CD, GC, LC, AP, CTR.)
- Ground ops matters: "it gives a lot if its good but costs a lot frustration if its bad."
- "seeing aircraft move arond on the ground and takeoff, maybe even land is what gives immersion and makes an
  airfield feel alive."

**Ground tricks**
- A blocker: "spawning a small ground unit in front of it that is hard to spot or invisible to players but makes
  the ai think it cant taxi. we still cant contorl the taxi route but we could do some cheaky things."
- Last-chance parking spots can be spawn points, but "nobody likes to see a aircraft ot teleport form the hold
  short line to the last chance and then onto the runway."
- **Nothing visibly jumps; object permanence is secondary**: "whats important is that a player doesnt see an
  aircraft visibly jump ... object permanence is a secondary goal the main one is that nothing teleports or jumps
  around."
- The hardest case: "a player sitting in the last chance preparing for takeoff any ai that then goes to the runway
  could be behaving wierdly".

**Traffic kinds: VFR, VFR with flight following, IFR**
- The answer to "what does a player hear at an unstaffed station" follows from these three kinds.
- "vfr ai aircraft dont talk much and if they talk its mostly with tower."
- No VFR arrivals at Incirlik: they would have to fly an overhead break, "thats not happening with the dcs ai."
- "dpenendin on the weather and staffing we should inteeligently decide how much vfr vfr on FF and ifr traffic we
  get."
- "vfr traffic just behaves by FAA rules on untored firleds if nothings staffed."
- "ifr traffic also doesnt need to talk much if nobodys on (were not gonna worry about maintiang seperation if
  notings staffed)".

**Aircraft types**
- Civil traffic: "were most likely going ot use civial aircraft mods". The mod is mandatory: "players will need to
  have it installed to join the server, no worries there."
- Military: "slow jets are easyer to make realistic since hte ai isnt as stupid. ie C-130s, KC-135s, E-3As."

**Player airfields vs others**
- Player airfields: "either we do this as a fixed list or just check if a player is on them"; "if fixes list then
  our list is INcirlik, Konya and Akrotiri".
- "for player airfields i dont want any ai fighters to arrive because they just mess everyting up. for other
  airfields id ont care what aircraft arrive there."
- "for center traffic mainly civil but also some fighter traffic would be realistic".

**Who makes the Strips**
- Not the system, not the traffic: "no not the system makesthe stripo one of the controlellers beforehand (in this
  case who ever gave the ifr clearance to that ai traffic) did".

**Order and prerequisite**
- First proof of concept: "we should build the ctr overlfights first since its the simplest proof of concept."
- Roles first: the human picked option A (redo role-based Positions, ADR 0132, before any traffic), then "lets
  forget the traffic for now and work on role positions." That work is now `docs/wip/DES-ROLES.md`.

**Ruling of 2026-12-02 (decision H187)**
- **Option C:** real DCS AI aircraft near the field (crc-sync spawns them through DCS-gRPC, and they follow
  controller instructions), plus **synthetic scope-only tracks** for the off-map Facilities.
- **The scope-only part is designed first.**

## 3. What Claude laid out (not confirmed unless section 2 says so)

**Making AI fly.** DCS-gRPC's spawn request has an empty aircraft template and no tasking calls (its controller
service has only alarm state and detected targets). Spawning planes, routes, holds (orbit), altitude and speed,
landing and "Start" for a parked aircraft would go through Lua `Eval`, as a small Lua library loaded once per
mission. Limits of DCS AI: it taxis by its own logic (no taxi route, no hold short), lands the way DCS's tower tells
it, holds only roughly, and every unit costs DCS server CPU. Airborne is the realistic part.

**Making it talk.** ATIS already speaks through DCS-gRPC `SrsService.Transmit`; a readback is the same call. Better
later: a local voice model (Piper) through our own SRS client.

**Making it listen.** Without voice: the controller acts on the Strip and the AI reads back. With voice: Whisper and
a phraseology parser (as SkyEye does). Prior art: SkyEye, DCS Olympus, MOOSE FLIGHTCONTROL and RAT, OverlordBot,
VAICOM.

**Per station.** CTR easy and best value (spawn in the air at the boundary, remove at exit). AP good (altitude and
speed direct, heading/direct by new route, hold by orbit; no real instrument approach). OPS and CD easy (all on our
side, aircraft stays parked). LC partly (we control when, DCS controls how; no touch-and-go or pattern work). GC
hard (one "Start" runs engine start, taxi and takeoff). Carrier partly or not at all; tactical left out (the human
then took both out of scope).

**Ground ops ideas.**
- Spawn "uncontrolled" at parking (a clean hold for CLEARED and HELD); the taxi state sends Start.
- Visibility check at every spawn, removal or swap ("can a player see this spot now?"): distance and terrain line
  of sight; gaps are the F10 map, free camera and spectators (server settings unknown).
- Hardened shelters, or remote ramps at civil fields, as unseen doorways.
- Freeze a finished arrival into a static of the same type and heading, thaw it into a live aircraft for a
  departure; statics cannot be moved in DCS, only removed and re-added.
- The blocker gives hold short and hold position, but only while no player taxis nearby.
- Parking chosen by active runway and aircraft size; a jam watchdog removes and respawns a stuck AI only when
  unseen.
- Player in the last chance: no new AI departure starts toward that runway end (its Strip shows HELD with the
  reason), arrivals keep landing, an AI already taxiing keeps going.
- A throwaway test on the DCS server at Incirlik first: Start times per type, whether AI waits for a player on the
  runway, AI-on-AI taxiway jams, CPU per taxiing aircraft, the blocker trick, the static swap flicker, what a player
  without the civil mod sees.

**Strip actions on an AI Strip (first pass).** Drive the AI: clearance, HELD, the taxi state, altitude, speed,
heading and direct, handoff and transfer, Convert to Arrival, Divert, Assign Code. Observed: RUNWAY_QUEUE, DEPARTED,
FINAL, LANDED, TAXI_IN. No effect: bay order, flags, coordination. Grey out (and refuse on the server): LUAW,
pattern, touch-and-go and low approach, Split/Join, the VFR actions, airspace entry approval. To look at: Undo after
Start, TOFI, Drop Strip on an airborne AI.

**Traffic mix.** IFR in any weather; VFR with flight following only when AP or CTR is staffed and the weather is
VFR; VFR only at or above 14 CFR 91.155 minima. A base load always on, more per staffed station, a hand-set cap for
the DCS server. Fighters only transiting Center and at non-player fields. A fixed player-airfield list rather than
detection, because an arrival is planned 30 minutes ahead.

**Radio at an unstaffed field.** Per AIM 4-1-9 an unstaffed tower is an uncontrolled field, so AI pilots
self-announce on the CTAF (the tower frequency): "Incirlik traffic, Reach 21 departing runway 05". Only AI pilots
speak, never an automatic controller. IFR at an unstaffed field would need a release from Center; with CTR also
unstaffed, it just goes.

**Where the logic lives (2026-11-29).** A: inside crc-sync (`src/traffic/`). B: a separate `traffic` service
(Claude's pick then) that plays pilots and airlines: files plans, flies and talks, reports its transponder, never
touches Strips; crc-sync stays the facility (Strips, codes, correlation, labels, authority, the automatic station).
C: mission Lua (MOOSE), dropped. The human did not choose then; the 2026-12-02 ruling (section 2) puts the spawning
in crc-sync.

**Off-map neighbouring Facilities.** Following the human's Strip rule, an overflight from off the map is cleared by
an upstream controller: one or more Facilities for the airspace bordering ours, staffed only by an automatic
station. It creates the Strip and code, the AI squawks that code, the neighbour hands off to CTR with the existing
cross-Facility HANDOFF, and at exit CTR hands off to the neighbour on the other side, which drops it. The label then
comes from code correlation (ADR 0142), as for a player. A departure from Incirlik is cleared by CD (or the
automatic station when unstaffed). This replaces ADR 0014's stopgap of CTR originating OVERFLIGHT Strips itself.
VFR flight following: the AI calls by voice, the panel shows a pending request, the controller accepts it with
Start Flight Following or ignores it.

**Automatic station.** An automatic controller in crc-sync holds unstaffed stations (as the last entry on each
consolidation list), and a human signing on takes over through the existing hat offer.

## 4. What it needs from the roles redo

Adding an off-map Facility, Konya or Akrotiri must be a config file, not code: N Facilities, rules by role, no
default Facility (ADR 0132, ADR 0172). `DES-ROLES.md` lists AI traffic ("off-map neighbouring Facilities") as a
later plan after FACSFAC and the filed-plan Bay with IFR clearances for CD/CTR/FACSFAC. Until Konya and Akrotiri
have Facilities, traffic there has no Strips. Claude also noted that a field without a tower needs a departure
release from Center or Approach (7110.65 §4-3-4), so the role model should allow a Facility that lacks a role.

## 5. Proof-of-concept order

1. Roles redo (`DES-ROLES.md`), then the plans it lists before traffic.
2. **CTR overflights** (human: first proof of concept), with the off-map neighbouring Facilities. Per H187 the
   scope-only synthetic tracks for the off-map Facilities are designed first.
3. Claude's proposed rest (not confirmed): arrivals and departures in the air for AP and LC; ground ops at
   Incirlik (its DCS server test can start early); VFR, flight following, self-announce calls and the
   weather/staffing mix.

## 6. Open questions before a design

- **Scope-only tracks:** where they come from (crc-sync's own simulator?), how they look to the surveillance chain
  (`presentTrack`, transponder, correlation) without being DCS truth, and where on the map a synthetic track turns
  into a real DCS aircraft (or whether it ever does).
- Where the traffic logic lives now that crc-sync spawns: inside crc-sync or a separate service (A or B above).
- How the off-map Facilities are set up: how many, which positions, their frequencies, whether they ever speak.
- Who files an AI flight plan and where it is kept (not in the pilots' DD1801 list in the SOT).
- The automatic station: confirm it, and what it does per station.
- What the AI hears and says on a staffed frequency (readbacks, check-ins) and on the CTAF; which voice.
- The Strip actions greyed out on an AI Strip (Claude's first pass is unconfirmed).
- The traffic mix numbers: base load, per-station load, the DCS server cap.
- The DCS server settings for the F10 map, external views and spectators (they decide the visibility check).
- The ground-ops server test: who runs it and when.
- How traffic survives the daily restart (Strips, ramp, flights in the air).
- Which civil mod.
