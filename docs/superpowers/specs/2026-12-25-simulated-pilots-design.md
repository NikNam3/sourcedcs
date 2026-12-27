# What a simulated pilot does and says: one system for all AI traffic

**Status.** Approved by the human on 2026-12-25, with one condition: FAA correct all the way. Every line was then checked against JO 7110.65CC
and the AIM; §3 and §4 say what that changed. The method is the human's: go through the state machines, and give each change its
action in the game and its voice line, for all AI traffic. Extends ADR 0194, 0196 and 0197. The arrivals
(`2026-12-25-ifr-arrivals-design.md`) build on it. "**(human)**" is what the human decided, "**(my call)**" what this document proposes.

## 1. Intent

A controller types on a strip; the strip's state changes; the aircraft does it and the pilot says it. Today the two halves are written
apart, and nothing checks that they agree. Typing every command of `docs/strip-commands.md` on a simulated flight (2026-12-25) showed what
follows from that: pilots read back a crossing altitude they never fly, and get instructions that nobody hears or does.

**Goals**
1. Every change of a strip has its answer: what the aircraft does, what the pilot says. "Nothing" is an answer; none at all stops start-up.
2. One system from instruction to voice **(human)**. Overflights, arrivals and whatever comes later use it; none has words of its own.

**Non-goals**: understanding speech, wrong readbacks. ("Say again" was one too; the human asked for it in the first live arrival: `SAY`, ADR 0196.)

## 2. The list

The list of every transition is the appendix. It was checked against the code: 82 transitions of a flight, 17 between flights, then what
happens to an aircraft with no change of its strip.

**DCS gets only five orders**, whatever was typed:

| Order | What is sent |
|---|---|
| SPAWN | `coalition.addGroup` with the first way (in use) |
| ROUTE | `setTask` "Mission" with up to 60 points for the next 20 minutes, each a place, an altitude and a speed (in use). Heading, hold, arc, climb and speed are only points |
| LAND | the same task, its last point `type="Land"` with the `airdromeId`; option 36 = 0, straight in **(trial)** |
| BREAK | LAND at another field of the same side, 2 s later ROUTE, sent again every 5 s until it obeys, at most a minute **(trial)** |
| REMOVE | `destroy` (in use) |

## 3. How a pilot talks

- **Never "level"** **(human)**: a flight at its altitude says the altitude alone. The one place where the AIM has another form
  (5-3-1 b 2: "LEVEL (altitude)"); the human's rule wins.
- **First call to an Approach (human)**: station, callsign, position, altitude, ATIS letter, request (AIM 4-2-3 a allows all of them in the
  first call). In one transmission **(my call)**: a pilot answers what is typed, so a separate "go ahead" would have nothing to start the
  second half. The position is distance and direction from the field, to 5 NM. No ATIS on the air: no letter.
- **"Leaving" an altitude** (AIM 5-3-3 a 1) is part of the readback: a pilot starts at once, also at pilot's discretion, where the AIM leaves
  the moment open (4-4-10). Only the altitude it was assigned and was at; one that is still climbing leaves none.
- **A crossing** (4-5-7 c, d; AIM 4-4-10): said before the altitude, as it is given. The way down to it is at the pilot's discretion, after the
  fix it goes on to the assigned altitude. One it cannot make is answered with "unable" (P/CG UNABLE).
- **The clearance limit**: it holds there when nothing follows (4-6-1, 4-6-2 note), right turns, on the course it came.
- **Reports in a hold** (AIM 5-3-3 a 6, 7): time and altitude on reaching the holding fix or the limit, and leaving it, the latter with the
  readback of the clearance that ends the hold.
- **"Clear of runway"** once it has left the runway, to whichever human works the runway **(human)**. The AIM does not ask for it at a
  towered field (4-3-21), and does not forbid it.
- **An airport by its name**, never its code.
- **An airspace permission (`ENT`) is not said.** It is a permission on the strip; the order has no words to a pilot for it (9-3-1, 9-3-4).
- **What it cannot fly** is refused on the strip with a reason, as the overflights' design says (§5). That was never built.

## 4. Climb-out instructions

The order knows two things, and a full-stop arrival has only the second:

- **After a low approach or a touch-and-go**: climb-out instructions before the final descent, a heading or route and an altitude (4-8-12,
  5-10-12). That is `CO`. A simulated pilot lands full stop, so `CO` is refused on its strip.
- **After a go-around**: the approach clearance already holds the published missed approach (4-8-9 a). Something else is given **with the
  go-around**: "GO AROUND (additional instructions as necessary)" (3-8-1), or a vector once it has begun (4-8-9 d). That is typed today and
  works: `GA RH 040`, `GA 030 L090`. The pilot flies it instead of the published one. "In the event of a missed approach, fly …" in advance
  is not the order's: another procedure than the charted one must be the published alternate (4-8-9 b).

`CO` has two faults for players: after it `MA` is refused, and `GA` does not become a missed approach, because `CO` takes the strip out of
"approach cleared". The climb-out is to be **kept beside the approach**, and the strip stays "approach cleared" until the threshold.
(Built 2026-12-25: step 2, `lateral.js` `climbOut` and `flyClimbOut`, effect row 37, walk `climb-out.json`.)

## 5. How it is built

**Not as a list the program works through.** "Transition X, so send Y and say Z" breaks in this system:

- **Two instructions meet.** `L090 060 S210` is three transitions, one way for the aircraft and one call.
- **An undo** is no instruction, yet the aircraft must turn back and the call must not be made.
- **A restart** has no transitions to replay; the aircraft must know from the strip alone what it is doing.
- **The same transition differs by moment.** `GA` before the release is a ROUTE, after it a BREAK.
- **On final it would be dangerous.** Today any new version of lateral, vertical or speed sends a new ROUTE. After the release that would
  take the landing away, even for an `E 240` that changes nothing now.

What a pilot *says* and what the aircraft *does* also have different sources, so they get different forms:

| Question | Read from | Form |
|---|---|---|
| Does this transition concern the pilot at all? | the transition | **one word on the state machine**, beside `writers` and `cites`: `FLIES`, `SAYS`, `NOTHING` or `CANNOT` |
| Where should the aircraft be going? | the whole strip as it is | **one pure function**, `cleared-path.js`: route, heading, hold, crossings, limit, approach, with altitude and speed |
| Which order does DCS need? | that, and what the aircraft is doing now | **a small state machine per aircraft** |
| What does the pilot read back? | before and after, several facts at once | **one function per fact**, as `phrases.js` has it |
| What does the pilot say unasked? | the aircraft's state machine and the track | **one small detector per call** |

1. **The word on the machine.** `defineFact` and `defineRelation` refuse to start when a transition has no writer or no cite. They do the
   same for `pilot`. So a transition added in a year cannot be forgotten: crc-sync does not start. `CANNOT` is what refuses it on
   the strip of a simulated flight. Where it depends on the arguments (`TAC` yes, `VA` no), the word is a function of them.
2. **The aircraft's state machine** (`src/traffic/phase.js`, pure), what no strip knows:
   `EN_ROUTE → ON_APPROACH → RELEASED → ROLLING_OUT → PARKED`, and `RELEASED → BREAKING_OFF → EN_ROUTE`. Each step has one order. An order goes
   out when the *way* changed or the step did, never because a version number did. It is kept with the aircraft, so a restart goes on.
3. **The voice** stays one system, `src/voices/`: `phrases.js` with a function per fact, and `own-calls.js` with the detectors (first calls move
   there from `calls.js`). It reads strip, track and step. Traffic never asks for a call.

**Rejected**: the list as the program (above); listeners that act on each transition (the same faults, and spread out); a state-machine
library (the strips have an engine, and a second one would hold the same state twice).

**Kept in mind**: a call's text must stand still for up to 30 s or its sound is never ready (ADR 0196 §2), so the position is "as last looked
at", like the altitude.

**Tests**
- Every command of `docs/strip-commands.md` runs on a simulated flight. `FLIES`: the way changed. `SAYS`: there are words. `NOTHING`: neither.
  `CANNOT`: refused. This is what would have found the crossings.
- The aircraft's machine: every step from every step; undo and restart in each; a speed or an expected altitude after the release leaves
  the landing alone.
- Words for the pilots exist only under `voices/`.

## 6. Does this duplicate any existing or new system?

Searched in `origin/main`, 2026-12-25.

| Piece | Verdict |
|---|---|
| Instruction to voice line | **Exists once**: `src/voices/`. Nothing else words an instruction. Extended, no second one |
| Speech, SRS, spoken digits | **Reused**: `speech/piper.js`, `radio/`, `spoken.js`, shared with the ATIS |
| What a strip tells an aircraft | **Exists once**: `cleared-path.js`. Extended |
| The word per transition | **Extends** `fact-kit.js` and `relation-kit.js`, which already demand a writer and a cite |
| The aircraft's steps | **New.** `dcs-pilot.js` knows only whether DCS has the aircraft. The strip's `surface` says what was cleared, not what DCS is doing |
| ATIS letter, runway in use | **Reused**: the field's `atis` and `runwayUse` facts |
| The try-out's `pilot.js` | silent; it flies by `cleared-path.js` and gets crossings with it |

## 7. Build order

1. **The word on every transition, its test, and what is wrong today.** Helps the overflights at once and can be released alone. What only an
   arrival needs (approach, landing, go-around) is `CANNOT` in it, and becomes `FLIES` or `SAYS` with step 3. Plan:
   `docs/superpowers/plans/2026-12-25-simulated-pilots-1.md`.
2. **Climb-out** on the strip: the two faults of `CO`, for players. Nothing waits for it.
3. Then the arrivals, with the aircraft's state machine and the approach and tower words.

## Appendix: every transition

"-" is nothing. "later" comes with departures.

**clearance** (the clearance)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| clear | C, C VIA … | flies the cleared route | ROUTE | Cleared to Incirlik as filed, squawk four five one two. | wrong: says LTAG as a word |
| limit | C KEMER | flies to the limit and holds there if nothing follows: right turns, on the course it came | ROUTE | Cleared to KEMER. | wrong: the aircraft does not know its limit |
| holdForRelease | by itself | on the ground: departures only | - | - | later |
| released | REL, REL @1230, VOID 1245 | on the ground: departures only | - | Released … | later |
| holdRelease | HFR 10M | on the ground: departures only | - | Hold for release … | later |
| voidPassed | by itself | on the ground: departures only | - | - | later |

**lateral** (where to fly)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| route | VIA KEMER ERGEP | flies the new route | ROUTE | Cleared via KEMER, ERGEP. | ok |
| direct | KEMER | turns to the fix | ROUTE | Cleared direct KEMER. | ok |
| heading | H090, L090, R090 | turns that way, holds the heading | ROUTE | Turn left heading zero niner zero. | ok |
| runwayHeading | RH | runway heading; in cruise the present one | ROUTE | Fly runway heading. | ok |
| resume | RON | back to its route | ROUTE | Resume own navigation. | ok |
| hold | H KEMER N 10NM EFC 1230 | flies the hold | ROUTE | Hold north at KEMER, one zero mile leg, expect further clearance one two three zero. | ok |
| approach | TAC 23, ILS 23 | flies the arc or the final, then lands | ROUTE, at 5 NM LAND | Cleared TACAN runway two three approach. | build |
| approach, others | VA, PA, SA, CT, RNAV … | cannot: refused | - | - | build |
| cancelApproach | X ILS | keeps heading and altitude; after the release it breaks off | ROUTE, or BREAK | Cancel approach clearance. | build |
| missed | MA, or by itself | the published missed approach, turning only after the missed approach point | BREAK, before the release ROUTE | Missed approach. By itself: going around. | build |
| climbOut | CO RH 040 | cannot: it is for a low approach or touch-and-go, and it lands full stop; refused | - | - | build |
| cancelSid | by itself | nothing | - | - | - |

**vertical** (how high)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| maintain | 240 | climbs or descends at once | ROUTE | Descend and maintain flight level two four zero, leaving flight level two niner zero. | wrong: "leaving" is missing |
| block | 200B240 | goes into the block, stays in it | ROUTE | Maintain block flight level two zero zero through flight level two four zero. | ok |
| cruise | CRZ 120 | goes to that altitude | ROUTE | Cruise flight level one two zero. | ok |
| pd | PD 100 | may start when it likes, so it starts at once | ROUTE | Descend at pilot's discretion, maintain flight level one zero zero, leaving flight level two niner zero. | wrong: "leaving" is missing |
| restrict | 120 @KEMER | is at that altitude over the fix, then goes on to the assigned one | ROUTE | Cross KEMER at flight level one two zero. If it cannot get there in time: unable to cross KEMER at flight level one two zero. | wrong: says it, never does it |
| expect | E 240 | nothing | - | Expect flight level two four zero … | ok |
| expectOver | X E | nothing | - | - | - |
| climbVia | SID | cannot, no departures: refused | - | - | wrong: says "climb via SID", stays level |
| descendVia | STAR | cannot: refused | - | - | wrong: taken, stays level, silent |
| otp | OTP 085 | cannot, IFR only: refused | - | - | wrong: flies it, silent |
| vfrClimb | VFRC 065 | cannot, IFR only: refused | - | - | wrong: flies it, silent |
| beginDescent | BD | cannot, no PAR: refused | - | - | build |

**speed** (how fast)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| assign | S210, M82, S250+ | changes speed; on an approach 250 kt at most (14 CFR 91.117), and slower by itself in time for the final approach fix. A speed its type cannot fly (`config/traffic.json` `limits`): stays as it was | ROUTE | Maintain two one zero knots. / Unable three five zero knots, maximum speed three three zero knots. | ok |
| resume | X S | own speed again | ROUTE | Resume normal speed. | ok |
| clear | by itself | own speed again | ROUTE | - | ok |

**frequency** (whom it talks to)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| send | AP, LC, GC, FC … | changes frequency after the readback | - | Contact Incirlik Tower, two three three point niner five. Then the first call there. | ok |
| send, at a place | AP @KEMER | changes there | - | Contact Incirlik Approach … at KEMER. | ok |
| send, back to approach | AP GA | changes frequency | - | Contact Incirlik Approach … | ok |
| send, monitor | MON LC | changes, no first call | - | Monitor Incirlik Tower … | ok |
| send, advisory | ADV | changes to the tower frequency | - | Change to advisory frequency approved. | wrong: says "Contact advisory" |
| send, stays | HO … | nothing | - | - | ok |
| confirm | CI, or by itself | nothing | - | - | ok |
| lost | by itself, 7600 | nothing | - | - | - |
| regained | regained by the controller | nothing | - | - | - |

**surface** (on the runway and the ground)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| land | LD 23 | goes on and lands | - (LAND runs from 5 NM) | Runway two three, cleared to land. | build |
| land, others | TG, SG, LA, OPT | cannot: refused | - | - | build |
| continue | CONT 23 | goes on; without a clearance it goes around at 1.5 NM | - | Continue, runway two three. | build |
| landed | by itself, LND | rolls out, leaves the runway | - (DCS) | Clear of runway two three, once it is. | build |
| park | PRK | taxis in, is parked | - (DCS) | - | build |
| taxi | T A B 05 | cannot, DCS picks the way: refused | - | - | build |
| holdShort | HS 05 | cannot: refused | - | - | build |
| luaw | W 05 | cannot, no departures: refused | - | - | later |
| takeoff | TO 05 | cannot, no departures: refused | - | - | later |
| cancelTakeoff | X TO | cannot, no departures: refused | - | - | later |
| airborne | AB, or by itself | nothing | - | - | ok |

**pattern** (the traffic pattern)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| goAround | GA | the published missed approach | BREAK, before the release ROUTE | Going around. | build |
| goAround, with instructions | GA RH 040, GA 030 L090 | flies what was given with it | BREAK, before the release ROUTE | Going around, fly runway heading, climb and maintain four thousand. | build |
| sequence | #2 | nothing | - | Number two. | build |
| report | R ESTABLISHED | nothing | - | Report established. On the final approach course: Established. | ok |
| report | R KEMER | nothing | - | Report KEMER. Over it: KEMER, and the altitude. | build |
| inbound | inbound to the field | nothing | - | - | - |
| enter | pattern entry | cannot, IFR only: refused | - | - | build |
| leg | DOWNWIND … | cannot: refused | - | - | build |
| closed | CL | cannot: refused | - | - | build |
| depart | leaves the pattern | nothing | - | - | - |
| leave | by itself | nothing | - | - | - |

**rules** (IFR or VFR)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| ifr | IFR | nothing, it is IFR | - | - | - |
| svfr | SVFR | cannot: refused | - | - | build |
| vfr | X IFR | cannot, it never cancels: refused | - | - | build |

**vfrService** (service to VFR flights)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| provide | FF | cannot, IFR only: refused | - | - | build |
| terminate | X FF | nothing | - | - | - |
| remainOutside | ROS | cannot, IFR only: refused | - | - | build |
| mayEnter | X ROS | nothing | - | - | - |

**radarId** (radar contact, between controller and scope)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| identify | RC | nothing | - | - | ok |
| lost | by itself | nothing | - | - | ok |
| regained | by itself | nothing | - | - | ok |
| terminate | X RC | nothing | - | - | ok |
| handedTo | by itself | nothing | - | - | ok |

**control** (which controller has it)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| take | PU | nothing | - | - | ok |
| offer | HO … | nothing | - | - | ok |
| agree | handoff accepted | nothing | - | - | ok |
| move | by itself | nothing | - | - | ok |

**plan** (the filed plan)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| file | by itself | nothing | - | - | ok |
| activate | by itself | nothing | - | - | ok |
| awaitCancel | by itself | nothing | - | - | ok |
| close | by itself | nothing | - | - | ok |
| cancel | X IFR before the clearance | nothing | - | - | ok |
| purge | by itself | nothing | - | - | ok |

**emergency** (no simulated pilot declares one)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| minimumFuel | MINFUEL | nothing | - | - | ok |
| declare | PAN, MAYDAY | nothing | - | - | ok |
| squawk | by itself | nothing | - | - | ok |
| lostContact | by itself | nothing | - | - | ok |
| end | X MAYDAY … | nothing | - | - | ok |

**airspaceEntry** (may enter an airspace)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| grant | ENT MOAE | nothing: a permission on the strip, no instruction | - | - | ok |
| grant, IR route | ENT IR141 | cannot, it flies no military training route: refused | - | - | build |
| regrant | ENT MOAE 210 again | nothing; the altitude in it is an altitude like any other | - | - | ok |
| enter | by itself | nothing | - | - | - |
| end | X ENT | nothing; to keep it out, give a route or a heading | - | - | ok |

**pointOut** (between controllers)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| propose | PO AP | nothing | - | - | ok |
| approve | approved | nothing | - | - | ok |
| end | by itself | nothing | - | - | ok |

**marsa** (between military flights)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| record | MARSA COLT21 | cannot: refused | - | - | build |
| terminate | X MARSA | nothing | - | - | - |
| leave | by itself | nothing | - | - | - |

**formation** (flying as one)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| join | FORM COLT21 | cannot: refused | - | - | build |
| split | X FORM COLT21 | nothing | - | - | - |
| end | by itself | nothing | - | - | - |

**visualSep** (separation by sight)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| apply | VS COLT21 T | nothing, the tower separates; by the pilot (P): cannot, refused | - | - | build |
| end | X VS | nothing | - | - | - |

**follow** (behind another flight)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| issue | FLW COLT21 | cannot, it sees nobody: refused | - | - | build |
| end | X FLW | nothing | - | - | - |

**aircraft** (what happens to the aircraft, with no change on the strip before it)

| Transition | Typed, or when | Aircraft | DCS order | Pilot says | Today |
|---|---|---|---|---|---|
| appears | 5 NM inside the DCS map | becomes a real aircraft there | SPAWN | - | ok |
| leaves | at the map's edge | crc-sync flies it on | REMOVE | - | ok |
| points run out | every few minutes | the next 20 minutes of the same way | ROUTE | - | ok |
| first call | on a new frequency | nothing | - | Center: station, callsign, altitude. Approach: also position, ATIS letter, request. Tower: position, approach, runway, full stop. | wrong: "level flight level", altitude only |
| over the holding fix or its limit | the first time | nothing | - | KEMER at one two three zero, flight level two four zero. | build |
| leaves the hold | with the new clearance | nothing | - | Cleared direct MUT, leaving KEMER. | build |
| fit to land | 5 NM on final, slow enough | DCS lands it from here | LAND | - | build |
| not fit at 4 NM | too fast, too high, beside | goes around; strip: lateral missed | ROUTE | Going around. | build |
| decision distance | 1.5 NM, no landing clearance or runway blocked | goes around; strip: lateral missed | BREAK | Going around. | build |
| off the runway | after the landing | taxis in | - (DCS) | Clear of runway two three. | build |
| nobody on tower | 10 NM, final, clear of the runway | nothing | - | Incirlik traffic, C-17 Reach 412, one zero miles northeast, descending through four thousand, TACAN approach runway two three, Incirlik. | build |
| parked long enough | 10 minutes, no player near | is taken away | REMOVE | - | build |
