# Dynamic air traffic: brainstorm notes

Written down 2026-12-02 from a brainstorm with Claude on 2026-11-29 (18:27 to 20:05), plus the human's ruling of
2026-12-02. **Refreshed 2026-12-21** against what v2.6.0 ships on `sm-s3`: the state model (ADR 0177, 0178,
`DES-STATE-MODEL.md`), one airspace system (ADR 0183) and a Center per FIR (ADR 0185). §1 and §2 are the human's record
and are unchanged. §2b adds the later rulings that bind traffic. §3 to §6 are rewritten: the 2026-12-02 text spoke of
Strips, Board states and hat offers, which the state model removed. This is not a design. What Claude proposes is kept
apart from what the human ruled, and is unconfirmed unless a ruling is cited.

**Decided 2026-12-22** (`docs/superpowers/specs/2026-12-22-center-overflights-design.md`, ADR 0194), where §3 to §6 say otherwise or
leave it open:
- The first piece is the Center overflights. Step 1, simulated only, is built on branch `traffic` and ships switched off.
- The traffic lives inside crc-sync, and the automatic station too: §3.5 (a), not the scripted session (b). It needs no
  exception in `may()`: it types through the same commands as a client. A person who signs on has the Position at once.
- It works a Center nobody human works, and for simulated flights only: a player offered to an empty Center still waits.
- Simulated aircraft are in the one track store, marked `simulated`, and squawk their strip's code (§3.1, §4).
- Beyond the map the Centers have long-range radars, and with no terrain grid nothing masks them (§3.7).
- A flight that leaves the Centers' airspace ends `LEFT_AREA`, not NO_PARTY (§5). They go on over a crc-sync restart; a
  mission reset ends them (§4).
- AI flights file no plan: the first Center makes the strip (§6). About six inside Ankara, one in five military.
- Next: DCS aircraft inside the map, a second SRS connection, voices, each with a plan of its own. The civil mod, the ground
  ops and Konya and Akrotiri stay open.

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

## 2b. Later rulings that bind traffic (2026-12-05 to 2026-12-19)

From `docs/parallel/decisions.md`. Each was made for the controllers' system, not for traffic, but traffic has to obey it.

- **H205, strict handovers:** every transfer, inside a Facility and between Facilities, is an offer that the receiver
  accepts on purpose. There is no plain pass. Anything that plays a controller offers and accepts like a person.
- **H211, crc-sync owns the flight records.** The SOT only gets the plan's status. A flight's id is its own, and every
  link to the world (radar track, DCS unit, SRS voice unit, DCS group) is an optional binding. DES §5.9 names "a
  synthetic flight of the dynamic air traffic work" as a valid flight with no binding.
- **H213, agencies nobody staffs** (an outside facility, LSO, JTAC): control goes NONE ("released outside CRC") at the
  route's trigger, with no offer and no accept. The way back is a pickup.
- **H207, formations:** never detected. crc-sync's made-up AI squawk goes only to each AI group's leader, and the
  others fly on standby. Not built yet: today `transponder.js` gives one code to every AI unit.
- **H282 to H284, the ladder:** an empty Position's work goes up its Facility's ladder (OPS, CD, GC, LC, AP). Center
  takes only an empty approach's airspace. With the tower closed the field is uncontrolled, and Center gives the
  clearances and releases.
- **H285 and H290, one grammar:** typed FAA words, several actions on one line. **H197 and ADR 0178:** the client holds
  no rule. The server describes per flight and per hat what is writable, and refuses with a reason.
- **H293:** ranges are not ATC's business. **H294:** nothing that only a letter of agreement settles has a flow in the
  system. **H295, H297, H302:** one airspace system; `ENT` is the one permission word, said only by the area's own
  Positions.
- **H303:** OPS files flight plans and works no strips. A filed plan posts to CD, or up the ladder when CD is empty.
- **H308 to H310:** a Center Facility per FIR on the Syria map, with one Position each.
- **Stage 4 alerts (2026-12-18/19, `STATE-MODEL-S4-ALERTS-RESEARCH.md` §5):** only what the FAA's systems raise, shown
  their way. An AI flight raises alerts exactly as a player does.

## 3. The 2026-11-29 picture on the state model (Claude's, unconfirmed)

The DCS limits from the brainstorm still stand. DCS-gRPC has no tasking calls, so spawning, routes, orbits,
altitude, speed, landing and "Start" go through Lua `Eval` (a small library loaded once per mission). AI taxis by its
own logic, lands the way DCS's tower tells it, holds only roughly, and costs server CPU. The ground tricks are not
repeated here: blocker, uncontrolled spawn, static swap, visibility check, last-chance rule and jam watchdog. What
changed is everything on the CRC side.

### 3.1 An AI aircraft is a binding, not a strip

An AI flight is an ordinary flight record with facts. The aircraft flying it is a world binding. A scope-only flight is
a record with no DCS binding.

**Code binding already does the work.** `world-feed/bindings.js` binds an ACTIVE flight to the live track that
squawks its code, and the track then feeds world events (`world-feed/track-events.js`): airborne, landed, 7700, 7600,
contact lost and the NO_PARTY end. These work for AI as they do for players.

**The one gap on the surveillance side.** Today `surveillance/transponder.js` gives every AI unit a made-up code from
the synthetic block (6000–6777, ADR 0059; `transponder.syntheticFor`). A traffic AI must squawk the code its clearance
gave (`clearance.values.code`), or it never binds.

### 3.2 The pilot reads facts

The old list of Strip actions (clearance, HELD, taxi state, Convert to Arrival, Divert, RUNWAY_QUEUE) is gone. A pilot
reads its record's facts and flies them:

| fact | what the pilot does | DCS AI | scope-only |
|---|---|---|---|
| clearance | stays parked until CLEARED and RELEASED; squawks the code; flies the route to the limit | spawn uncontrolled, "Start" | yes |
| vertical | the assigned altitude or block; climb or descend via | `Eval` altitude | yes |
| lateral | route, direct, heading, hold, approach, missed approach | new route; orbit for a hold, roughly | yes |
| speed | the assigned speed | `Eval` speed | yes |
| surface | taxi, hold short, LUAW, takeoff, land | partly: DCS picks the taxi route | yes |
| frequency | calls the receiver once SENT; stays silent on MON | voice (§3.7) | the call only |
| pattern | none at Incirlik: no VFR arrivals there (§2) | | |

The pilot never writes a fact. What it does comes back only as world events: the track (airborne, landed) and a call
heard on a frequency. The check-in cue, which offers the frequency `confirm` when SRS hears the aircraft, was deferred
in stage 2 (`STATE-MODEL-S3-HANDOFF.md` §4). An AI's call fits DES §5.4's "pilot requests the system can see".

### 3.3 Words an AI can't fly are refused, not greyed out

Under ADR 0178 the client draws what the server describes, so "grey out on an AI Strip" becomes a writer rule. It
reads the flight's binding kind (DCS AI, scope-only, player) and refuses with a reason in the field description. The
client needs no change and the grammar stays the same. The list differs by binding kind, because a scope-only flight
is our own simulator and can fly everything.

First pass for DCS AI: taxi routes and hold-short points beyond a blocker, touch-and-go, option, low approach, pattern
entries, SVFR, VFR-on-top, and crossing restrictions until DCS proves them.

### 3.4 Who makes the flight (the human's rule, in the model)

"The controller who gave the IFR clearance made the strip" (§2) now reads:
- **Departure from a towered field:** the traffic files a plan, which posts 45 minutes before its time to the field's
  CD, or up the ladder (ADR 0175, H303; `flight-runtime/plans/post.js`). The traffic plays the airline, as OPS does for
  the squadron.
- **Overflight or arrival from a neighbour:** the neighbour Center's Position creates the flight airborne, clears it,
  gives a code and offers it to the next Center (`flight-create`, `C ...`, `HO` or the frequency word). The try-out's
  `center.js` does exactly this over the real wire.
- **Departure from an uncontrolled field:** a pickup (piece 1b, stage 6 of the rework).
- **VFR:** no record until it calls; LC and AP may create one (H281).

### 3.5 The automatic station

The 2026-12-02 idea was an automatic controller as the last entry on every consolidation list, taking hats through
hat offers. The `hatOffers` frame has been cut since stage 2, and the ladder (H282) now covers empty Positions with
other controllers. What is left for an automatic station is smaller than before:

- **Incirlik needs none.** Empty Positions go up the ladder. With the tower empty the field is uncontrolled, and Center
  clears and releases (H284). With Center empty too, the AI self-announces and goes (AIM 4-1-9, §3 of 2026-12-02).
  Only pilots speak, never an automatic controller (as before).
- **Only the neighbour Centers need one.** They create flights and hand them in, and they take flights handed out.
  Two ways:
  - (a) inside crc-sync, as a holder of the Position. This needs an exception in staffing and `may`.
  - (b) a scripted controller session over the wire, as the try-out's `center.js` is. It uses the same messages,
    `may`, versions, history and H205 accepts as a person, with no exception in the model. It signs off when a person
    signs on to its Position, which needs a rule.

  Claude leans to (b): it adds nothing to the model, and it can run on the server (§2: "everything must be running on
  the crc-server").

### 3.6 The off-map Facilities are the ten Centers

The openAIP round made a Center Facility for every FIR on the Syria map: AMM, ANKARA (`CTR`), ATH, BAG, BEY, DAM, ERC,
IST, NIC and TLV. Each has one Position, jurisdiction areas from openAIP and the AIPs, and the real ACC frequency
(ADR 0185, RUNBOOK "The Centers' airspace"). These are the neighbouring Facilities §3 of 2026-12-02 asked for, so the
first proof of concept needs no new facility file. A handoff between them goes to the owner of the next airspace
(DES §6.4).

"Off-map" (H187) now means the parts of those FIRs beyond the DCS map edge, and anywhere no player can see.

### 3.7 Where scope-only tracks enter, and the radio

- **The picture:** `tracks.js` holds "every DCS unit, ground truth". The try-out feeds its aircraft in through a fake
  DCS (`e2e/helpers/fake-dcs`), and the whole chain then works unchanged: radar sweep, `presentTrack`, code binding,
  alerts. A scope-only track that enters the same store, marked as such, keeps that. Three things to look at:
  - Beyond the map there is no terrain grid, so radar line of sight and coverage have nothing to work on there.
  - Truth must not leak to a client by a new path (ADR 0059).
  - A synthetic flight turns into a DCS AI only where no player sees it happen (§2: nothing jumps).
- **The radio:** ATIS already speaks through DCS-gRPC `SrsService.Transmit` (`atis-transmit.js`). crc-sync now also has
  its own SRS clients that send voice packets (the relay, `src/radio/`, ADR 0160). That is a second way out for AI
  readbacks and check-ins, once audio is encoded. Piper stays the voice idea.

### 3.8 What exists to build on (duplication check, searched 2026-12-21)

| need | exists | where |
|---|---|---|
| a pilot that flies its record's facts | `step(ac, facts, fixes, dt)`, pure, 113 lines | `crc-desktop/e2e/tools/try-out/pilot.js` |
| a schedule and a once-a-second fly loop | departures by plan, arrivals by time | `try-out/traffic.js` (reads `state/flight-world.json`, test-only) |
| a played Center over the wire | creates, clears, offers to AP, accepts, takes the check-in | `try-out/center.js` |
| transponder codes for players | a fake SRS that reports each pilot's code | `try-out/fake-srs.js` |
| made-up AI codes | the synthetic block, one per AI unit (H207 wants the group leader only) | `crc-sync/src/surveillance/transponder.js`, `efsp/code-allocator.js` |
| binding a flight to its aircraft | by code, by hand, by group | `crc-sync/src/flight-runtime/world-feed/bindings.js` |
| plans that become flights | posting by adaptation, purge, status to the SOT | `crc-sync/src/flight-runtime/plans/` |
| the uncontrolled field | Center covering an empty approach; release owner = clearance issuer | `flight-runtime/approach-cover.js`; DES §5.2 |
| voice out | ATIS by DCS-gRPC; the relay's SRS clients | `atis-transmit.js`; `src/radio/` |

The try-out is test tooling inside crc-desktop's e2e. Traffic would move its pilot and played Center into a
production home, not copy them. Its world read (the state file) gives way to the wire or the store.

## 4. What is in place, and what is still missing

**In place with v2.6.0:**
- Facilities are config (roles redo, v2.5.0).
- Flights are facts with optional world bindings.
- Ten Centers with airspace.
- The uncontrolled field (H284).
- Plan posting by adaptation, and pickups (1b).
- One airspace system.
- The FAA-style alerts.

**Missing, found 2026-12-21** (each with its source):
- An AI squawks the assigned code, not a synthetic one (§3.1; `transponder.js`).
- The check-in cue (`STATE-MODEL-S3-HANDOFF.md` §4, deferred).
- Writer rules per binding kind (§3.3; `flight/writer-rules.js`).
- Aircraft category data (deferred: 4-7-4, 3-9-3 b 2). AI types need it anyway.
- The filed-plan cache is in memory only, so nothing posts after a restart until the SOT answers. Records end at a
  mission reset (DES §5.1, "fresh start"). Traffic in the air at the daily restart is therefore gone. Accept, or
  design for it.
- `E ILS` (expect an approach) needs a new value on the lateral fact.
- Stage 4's add-ons, still without a plan: the active runway from the wind (an AI departure or arrival needs a
  runway), stereo routes (a cheap source of plans), and telling a controller what the ladder gave them.
- Konya and Akrotiri have no facility files (§2 names them player airfields; Konya's coordinates in the fixture are
  invented, H267).
- A player handed into an unstaffed neighbour Center: the receiver lookup (`flight/receivers.js`) doesn't check
  staffing, so the offer goes to that Center's Position and waits with nobody to accept it. An `outside` receiver
  (H213) or the automatic station (§3.5) would answer it.

## 5. Proof-of-concept order

1. v2.6.0 (state model, airspace, Centers, alerts, pickups).
2. **Center overflights, scope-only** (§2, H187). A neighbour Center creates and clears a flight and hands it to
   ANKARA `CTR`. It crosses and goes on to the next Center, then ends by itself (NO_PARTY). Synthetic tracks only, no
   DCS AI. The try-out already does most of this as a test rig.
3. Claude's proposed rest, not confirmed:
   - DCS AI arrivals and departures, airborne, for AP and LC.
   - Ground ops at Incirlik. Its DCS server test can run at any time.
   - VFR, flight following, the self-announce calls, and the mix by weather and staffing.

## 6. Open questions before a design

**Settled or moot since 2026-12-02:**
- How the off-map Facilities are set up: the ten Centers, one Position each, with the real ACC frequencies (§3.6).
  Whether they speak is still open.
- Who makes a flight: the model answers it (§3.4).
- The automatic station "as the last entry on each consolidation list": the hat offers are gone, so the question is
  restated below.

**Still open:**
- Scope-only tracks: do they enter the track store marked as synthetic, or come from a source of their own? What is
  radar coverage beyond the map? Where does a synthetic flight become a DCS AI?
- Where the traffic logic lives: inside crc-sync, or a separate service that plays pilots and neighbour Centers over
  the wire (§3.5 b). Either way it runs on the server.
- The automatic station: (a) or (b) of §3.5. What happens when a person signs on to its Position, and who takes a
  player handed to an unstaffed Center.
- AI flight plans: in the pilots' `flight-plans.dd1801` (they post like any plan and show on the website's list), or
  kept by the traffic itself.
- The list of refused words per binding kind (§3.3).
- What the AI says on a staffed frequency and on the CTAF, which voice, and by which way out (§3.7).
- The traffic mix numbers: base load, per-station load, the DCS server cap.
- The DCS server settings for the F10 map, external views and spectators (they decide the visibility check).
- The ground-ops server test: who runs it and when.
- The daily restart (§4).
- Which civil mod.
- Konya and Akrotiri Facilities, before AI flies there.
