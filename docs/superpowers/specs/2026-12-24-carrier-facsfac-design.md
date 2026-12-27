# The carrier and FACSFAC

**Status.** Design for approval, 2026-12-24. Nothing is built. "**(human)**" was decided by the human, "**(my call)**" is proposed here.
Map: `2026-12-24-facsfac-map/index.html`. Paragraphs are of JO 7110.65CC, JO 7610.14B, OPNAVINST 3770.2M and CV NATOPS (NAVAIR 00-80T-105, 2009).

## 1. Intent

Bring the carrier back exactly as the FAA and the Navy work it **(human)**. Our older carrier code and rulings do not bind it **(human)**.

**Goals**
1. A FACSFAC that owns airspace, takes and gives radar handoffs, and links the ship with ATC **(human)**.
2. Due regard, as a declared state of a flight **(human)**.
3. Cyclic operations: launch, recover, run back, again, without leaving the ship's box.
4. The strike group is steered from CRC, in the formation the mission has **(human)**.
5. The ship shares Incirlik's training areas **(human)**.

**Non-goals**: the LSO, helicopters flown by CRC (for now, §9), a second carrier's own box (the code must allow several ships), enemy avoidance.

**Anti-goals**: a second handoff, booking or DCS order system; a panel that tells controllers their job; any rule only an LOA fixes.

## 2. Approaches

**Airspace.** Picked by the human: FACSFAC owns a block of sea, from Ercan's eastern part and part of Nicosia, split along Nicosia's real sectors.
Not taken: the ship's area beating every other (it could take Incirlik's airspace by sailing north); FACSFAC as scheduler only (no handoffs through it).

**Turning the formation.** Picked by the human: A.
- **A. TURN: every ship turns together.** Same rate, same speed, same path shifted. No crossing; 180 degrees takes about 9 minutes at 15 kt.
- B. A wheel with a speed per ship. The outer ships are 4.7 NM out, so 180 degrees takes an hour at 15 kt. A cycle has two turns.
- C. One DCS group on a gradual curve. As slow as B, and DCS still picks each ship's way.

## 3. Does this duplicate an existing or new system?

Searched in the code (origin/main, v2.11.0) on 2026-12-24.

| Need | Exists | Use |
|---|---|---|
| Handoffs Center, FACSFAC, ship | `flight/receivers.js`, `facts/control.js`: the owner of the airspace ahead | Reused, unchanged |
| Splitting Nicosia, combining its sectors | `tools/fir_outlines/`, `combinesWith` (Ankara) | Reused with new data |
| An empty FACSFAC | `src/automation/`, the automatic Center | Reused: FACSFAC's role is `CTR` **(my call)** |
| Whose airspace is a point in | `airspace/geometry/jurisdiction.js`, fixed areas only | Extended by one rule for the ship's moving area (§4) |
| Training areas, bookings, entry | `src/airspace/`, `bookings.airspace`, relation `airspaceEntry` | Reused. Only the using Position is filled in |
| Ship as a place | `PLACE_KINDS` has `ship`, no facts yet | Gets its first facts (§5, §7) |
| Carrier roles | `CV_MARSHAL`, `CV_PRIFLY`, `CV_APP`, `CV_DEP` | Reused; one new role for air operations (§5) |
| A plan from a ship | `plans/ship-departure.js` finds it and posts it nowhere | Now posts at the ship and FACSFAC |
| Who separates | `facts/separation.js` has `DUE_REGARD` and `USING_AGENCY` reserved, unanswered | Gets the two rules |
| Orders to DCS | `traffic/dcs-lua.js`, `dcs-aircraft.js`: Lua through Eval, at most 3 open | The sending part (limits, time-outs) is moved out and shared. Ship Lua **stays separate**: aircraft are spawned and removed, ships are neither |
| Wind | `sim.weather` from the SOT, `src/wind.js` | Reused |
| Request and answer wire | `src/wire/answer.js`, `replay.js` | Reused for `ship-order` |
| Ship track, turn, station maths, planning a track to times | Nothing (the traffic's routes are drawn once, with no times to meet) | New: `src/ship/` |

## 4. Airspace

- **FACSFAC owns East Low**: surface to FL305, the real Nicosia sector east of Cyprus, including Ercan's part of it.
  Larnaca approach's airspace is cut out to FL205. The eastern land of northern Cyprus is FACSFAC's too (told to the human, not confirmed).
- **Nicosia becomes its other five sectors**: West, West Low, South 1, South 2, East. East keeps everything above FL305. Where Nicosia has
  nothing below FL195 today, it stays that way **(my call)**.
- Source of the lines: VATGlasses `lc.json` (VATSIM), CC BY-NC-SA 4.0, may be used **(human, 2026-12-27)**; not in this MIT repo, only in the SOT, with the credit. The Cyprus AIP could not be read; EUROCONTROL's 2022 report confirms five sectors
  and a planned sixth, not the lines. The outline is fitted to our borders with Ankara, Beirut, Damascus and Tel Aviv.
- **The ship's area** is 50 NM around the ship, surface up, **limited to FACSFAC's airspace** (CV NATOPS: may be limited by adjacent controlled
  airspace). It exists while a ship Position is staffed; else FACSFAC works it **(my call)**. It moves with the ship and is never stored
  in the SOT. This replaces H144's "the carrier area wins".
- The air officer's control zone is 5 NM, surface to 2,500 ft.
- **Training areas** are custom, shared with Incirlik **(human)**, and not entered yet. FACSFAC is the using agency of those over the sea.
  Recommended: one in the north of FACSFAC's airspace, so that ship flights reach it without leaving FACSFAC.

## 5. The strike group

**Mission.** Each of the ten ships becomes its own DCS group, once, in the mission template.

**Stations stay as they are in the mission (human)**, relative to the recovery course:

| Ship | Bearing and distance |
|---|---|
| Destroyers and submarines ahead | 325 / 5.9, 345 / 6.2, 016 / 6.3, 038 / 6.4 NM |
| Cruisers abeam | 090 / 4.7, 271 / 4.7 NM |
| Destroyers astern | 147 / 6.0, 180 / 5.0, 214 / 6.0 NM |

Sources: a bent-line screen across the front was the usual one, a full circle the ideal (navyhistory.org, Fletcher-class operations). CV NATOPS fig. 4-4
lists a surface combatant in lifeguard station among the ways to meet the minimum rescue cover. Proceedings, August 2018: ships really sit about 4,000 yards astern, and the
LSO School and staff LSOs asked for 150 to 210 degrees at 3 to 5 NM, where aircraft on final pass at 1,200 ft. Ours is at 180 / 5.0 NM.
The final approach comes from 171 relative and passes about 0.8 NM beside it.

**Turning.** All ships start the same arc at the same moment and keep their true bearing from the carrier (the station-keeping rule in the
Fletcher-class account). On the run back the screen is therefore behind the carrier; the 1950s screens were moved round to the front each time, ours is not
**(my call)**: the leg is half an hour, and the formation is right again for the next recovery. A recovery course more than 20 degrees off the
last one sends the escorts to new stations one after another, never during a launch or recovery **(my call)**.

**Course into the wind.** LSO NATOPS (NAVAIR 00-80T-104, 2009): keep the recovery headwind as close as possible to the optimum and to
the centerline of the landing area (6.6.6). The optimum itself stands in the Aircraft Recovery Bulletins, per aircraft, not public. More than the optimum
makes the burble worse (8.5). A crosswind over 7 kt needs the commanding officer's approval (8.5). The usual 3.5 degree glideslope is for less than about 32 kt.
Our target is 27 kt **(my call)**, one tuning value. With wind `w` from `d`:
course = `d` + asin(27 sin 9° / `w`), speed = 27 cos 9° less the headwind part. Example: 10 kt from 250 gives course 275, 18 kt.
**It is always a headwind (human)**: the air moves from bow to stern while the deck is open. An order whose launch or recovery would have
a tailwind down the deck is refused, and a test checks every wind direction. Winds are read as the direction they come from, as the SOT answers them.

**Light, strong and gusty wind (my call)**
- **Under 7 kt**: straight into the wind. The ship makes the headwind itself, so it comes from ahead and about 4 kt cross the angled deck.
- **From 7 kt**: right of the wind by asin(target sin 9 deg / wind): 37 degrees at 7 kt, 25 at 10, 16 at 15, 12 at 20.
- **Over about 22 kt**: the ship keeps 5 kt to steer, and the headwind goes above the target.
- **Gusts** change the target, and the course by a few degrees at most: half the gust is taken off 27 kt, never below 22 kt, so that the peak stays lower.
  With 12 kt of gust the headwind is 22 to 34 kt instead of 27 to 39. The 22 kt floor needs a check against the aircraft we fly.
- **When the stack does not fit** (light wind, long runs), the course is bent in steps of 5 degrees while the crosswind stays within 7 kt.
- **Drift**: under about 4 kt of wind the ship cannot get back in time, at most 2.4 NM a cycle in a calm. The next cycle starts about 5 minutes later, or the
  controller takes the drift.

Checked on ten simulated years of the weather service's model: a full stack, 22 kt or more of headwind and 7 kt or less across on every day. The course had to
be bent on 5 % of the days; 14 % drift. Gust peaks reach 32 kt on 21 % of the days and 38 kt on 3 %.
A mission has one ground wind from start to end, so the course is worked out once per mission. DCS's `groundTurbulence` is read as a gust in m/s
above the wind; that is still unproven (ADR 0188), so step 0 measures the wind on the deck.

**The cycle is 1+30** (Proceedings 2018: a new cycle usually every 90 minutes; the ship slows before it turns). In 10 kt of wind:

| Minute | Ship | Deck |
|---|---|---|
| 0 to 5 | steady on the recovery course, 18 kt | |
| 5 to 20 | the same | launch |
| 20 to 40 | the same, 11.7 NM in all | recovery |
| 40 to 46 | turn, 15 kt, 0.5 NM radius | closed |
| 46 to 84 | back, 18 kt | closed |
| 84 to 90 | turn | closed |

15 and 20 minutes are defaults **(my call)**, sized for a normal event of 8 to 12 aircraft (Tactical Training Group Pacific, 2020: that many per cycle, 8 to 10 events of
1+15 or 1+30). NATOPS gives spacing, no length of a window that we found: at least 30 seconds between Case III launches (5.13.3.4), normally 1 minute between
aircraft leaving Marshal (6.4.5). So 15 minutes hold up to 30 launches at the minimum, 20 minutes up to 20 Case III landings with no bolter. **The windows follow
the event (my call)**: air operations sets both, the ship stays on course until the last aircraft is off or aboard, and the run back starts then.
The turn radius is measured (§5a). In a calm the ship makes 27 kt
itself and drifts about 2 NM a cycle even at 30 kt back; the panel shows it. The map plays one cycle to scale.

**No fixed-wing launch or recovery while the ship turns or runs back.** It needs the wind down the deck. Helicopters may, in a steady turn within the wind limits
(CV NATOPS 5, helicopter launch). The airspace stays open: flights are handed over, hold at Marshal, and may start an approach timed to reach the ship once it is steady.

**Limits: the airspace itself, no box (my proposal, tried in the mockup).** The planner checks every leg: 15 NM ahead inside FACSFAC's airspace; for a leg with a recovery also
39 NM astern (a stack to 24,000 ft), a launch alone does not need it; the carrier 12 NM or more off any coast. That is about 1,400 NM2 for the start of a 35 minute leg
on a typical course, against 100 in the earlier 27 by 27 NM box. **Always a way back**: from the end of a leg the ship must reach a good start for the next window in time, in the wind
of the day; otherwise it could end in a corner up to 92 NM from the next usable start. The middle, 35.04N 34.82E, is where it goes with nothing to do.

**A southern border for the carrier: 34°27'N (human)**, where FACSFAC's western border leaves the arc around Larnaca and turns south (34°27.4'N 33°39.6'E).
Further south everything gets harder and the training areas get far away. It binds the carrier only: the stack and FACSFAC's airspace still reach beyond it.
Over 200 winds of the weather model, 35, 60 and 85 minutes with a recovery always fit on the best course; calls at short notice are as quick as without it.

**Control from CRC.** A SHIP panel for one Position, air operations (now BRIDGE, see §8a)
**(my call)**: the events with their windows, and by hand course, speed and time of the turn; a course by hand stops the planner until it is given back. It shows the ordered and the actual course and speed.
The wind over the deck is always shown **(human)**: speed, direction relative to the bow, the part down the angled deck and the crosswind.
The mockup is made and approved before the panel is built.

**The planner (human: the controller sets the windows, the ship follows).** Air operations enters for each event when launch starts, when recovery starts
**(human)** and how long each lasts, and can extend or close a window while it runs. The server plans the ship's track for the next events and again after every change of a window, the wind
or the ship's real position.

- **Always kept**: the limits above; the marshal stack (21 to 39 NM) inside FACSFAC's airspace from the first to the last minute of the open
  deck; a headwind; crosswind 7 kt or less; no turn while a window is open.
- **What it may change, in this order (my call)**: where the leg lies, the speed back (30 kt at most), the course (the crosswind allows it), the headwind
  down to 22 kt. If that is not enough the event opens late, and the panel says by how many minutes as soon as the window is entered.
- **Locked for Marshal (my call)**: from 20 minutes before a recovery its course and the marshal radial no longer change by themselves; only the controller can.
- **Windows of any events share a leg** when less than 25 minutes lie between them **(my call)**: an event's jets usually land just after the next event's launch.
  Further apart, the ship runs back in between.
- **No event to come**: the ship laps in the middle, the escorts already on the stations for the coming course **(human: it must not wander off)**.
- **Windows never overlap (human)**: a changed start jumps to the next free place, a longer or late window pushes the following ones back, and an event's recovery never comes before its
  launch is over. At least 5 minutes lie between two windows **(my call)**.
- **The panel lists windows, not events (human: two entries per event were confusing)**: one line each, in time order, with start, end, minutes and course.
- **On call (human: events are seldom planned far ahead)**: LAUNCH NOW and RECOVER NOW open the deck as soon as the ship can. Simulated over 40 days of the weather service's winds,
  minutes from the call to an open deck (the last 5 of them steady on course), launch and recovery together:

  | The ship is | Half of the calls within | 9 of 10 within | Worst |
  |---|---|---|---|
  | launching (5 minutes of it left, then the gap) | 10 | 10 | 10 |
  | just turned away | 6 | 6 | 9 |
  | running back | 13 | 14 | 17 |
  | idle | 6 launch, 13 recovery | 14 | 20 |

  No called window was cut short, and no escort was in the final or the departure path. With little time the planner keeps the course near the last one, which costs about a minute and
  keeps the escorts on station.
- **Every ship is steered by itself (human)**: ten ships, ten routes. An escort steers for its station on the carrier, with its own turn, speed and acceleration.
  Simulated, they hold station within 0.1 NM in turns and while the course into the wind stays much the same; after a late change that swings the course far, some are
  still NMs away when the deck opens. The planner therefore prefers a course near the last one; whether the deck then waits for them is open.
- **Extending** a running window is taken while the leg still fits; the panel shows how many minutes are left before the ship must turn.

With the earlier box, simulated with the weather service's winds, 200 days of 8 events each, straight legs and two turns of 9.4 minutes. The box and the stack held in every event:

| Schedule | On time | Worst delay |
|---|---|---|
| 40 minutes open, 1+30 | 100 % | 0 |
| 15 to 45 open at random, 1+15 to 1+45 | 100 % | 0 |
| 10 to 20 open, 1+00 | 100 % | 0 |
| 35 open, 1+15 | 99 % | 1 min |
| 60 open, 1+45 | 85 % | 14 min |
| 40 open, 25 minutes between | 64 % | 15 min |

**How it is steered.** The order is a fact of the ship place, so it survives a restart and has a history. `src/ship/` turns it into one route per
ship and sends each route once, two cycles long, so the ships go on safely if crc-sync stops. The carrier is the guide and is never
corrected. An escort more than 0.3 NM off station gets a new speed **(my call)**.

Modules, one job each: `ship/wind-course.js`, `ship/planner.js`, `ship/turn.js`, `ship/stations.js`, `ship/box.js` (all pure), `ship/dcs-ships.js` (sends),
`ship/index.js` (joins them), and the fact `flight/facts/place/ship-order.js`.

## 5a. Tested in DCS (2026-12-25, empty live server, test ships of my own)

- **Ten ships, ten routes, steered separately: works.** 61 minutes with two open decks, three turns and a run back; 366 rounds of orders, none failed. **But the ship turned too early** (see below).

  | Part | Carrier off its plan | Escorts off station | Headwind on the deck |
  |---|---|---|---|
  | Turns, 15 kt | up to 291 m | up to 60 m, 20 m at the end | - |
  | Deck open, 12 kt | up to 101 m | up to 14 m, 1 m at the end | 26.8 to 30.1 kt |
  | Run back, 6 kt | up to 309 m | up to 58 m | - |

- **The deck opened on time but did not stay steady to the end.** The carrier left its course 1.3 minutes before the window closed and was 14 to 17 degrees off at its last
  minute (headwind still 28 kt, crosswind up to 5 kt). DCS steers for the points beyond the turn and cuts the corner. **Rule: while the deck is open a ship only gets points straight
  ahead; points of the turn only after the window has closed.** **Tested in the second formation run: works.** In both windows the course was within 0.2 degrees
  to the last second, headwind 27.2 to 27.3 kt, crosswind 0.9 kt, the carrier within 2 m of its plan.
- **Formation change, first run:** COLUMN and back to OPS with a plane guard, 62 minutes, 372 rounds of orders, none failed. Nearest two ships 0.74 NM. Most escorts were on station after
  15 to 20 minutes, the farthest (6 NM) after 25 to 28. The carrier crept up to 0.35 NM ahead, turned 2 minutes early and then ran an extra circle at 30 kt, 0.8 NM off: the test's orders
  lacked the correction for being ahead or behind, which the sailing test had. **Rule: speed follows the distance ahead or behind along the track, never the distance to the next point.**
- **Formation change, second run, with both rules:** carrier never more than 200 m off its plan and no extra circle; 372 rounds, none failed. An escort is in station (within 0.15 NM) after
  7 to 9 minutes for 1.6 NM off, 14 to 19 for 2.6 to 3.5, 22 to 26 for 5; the farthest (6 NM) needs more than 28. A plane guard called from 7 NM away was still 0.9 NM short after 28 minutes.
  Nearest two ships 0.59 NM (a destroyer and a submarine crossing).
- **Plane guard on station, 28 minutes** (165 degrees, 0.55 NM; two turns and one open deck; 168 rounds, none failed): during the window exactly on station (within 4 m), never nearer than
  0.50 NM. In the turns it kept its place in the formation, which is laid out on the coming course, so it passed ahead of the bow at about 0.55 NM. **To change: the plane guard's
  station follows the carrier's own heading, not the formation's axis**, then it stays astern in turns too. Not tested yet.
- **Turns.** The carrier turns in 0.36 NM by itself, escorts in 0.15 to 0.19, without losing speed. Planned radius: **0.5 NM** (a half circle in 5.5 to 6 minutes at 15 kt).
- **Speed changes**, kt a minute: carrier 14, cruiser 27, destroyer 31, submarine 47. The planner may count on 14.
- **Orders** every 10 s, one call for all ships, from where each ship really is; the call took 0.6 s at most. A new route does not slow a ship down.
- **Landing on a ship that gets new routes: works.** Three AI F/A-18C landed on a steady carrier (course 197, 11.5 kt) with a new route every 10 s (104 orders), and three with none;
  six of six, first pass, 60 to 100 seconds apart. The course and speed did not change with the orders. AI only: a player's approach and the landing aids are not covered by this.
- **Wind** must be read at deck height (20 m): 15.5 kt there against 13.4 in the mission's ground wind.
- Not testable from outside: whether TACAN, ICLS and ACLS keep working through new routes, and how a landing feels.

## 6. Flights

- **Out**: the ship's departure control keeps the flight until FACSFAC accepts the handoff; FACSFAC gives it to Ankara S15 or an area.
- **Back**: FACSFAC identifies, hands to Marshal at the 50 NM line. Control moves when the receiver has radar contact (6.4.12).
- **Case I and II departures and recoveries, Case III launch** (1,500 ft, the arc at 7 to 10 NM) follow CV NATOPS ch. 5 and 6.
- The public texts do not say where a FACSFAC and a ship transfer. The 50 NM line is ours.

## 7. Recovery

- Facts of the ship place: Case, expected recovery course (from the ship's order), Marshal radial, expected final bearing, altimeter, Delta.
- **Marshal** is on the reciprocal of the expected final bearing, 1 NM out for each 1,000 ft plus 15, lowest 6,000 ft, left turns, 6 minutes.
  The controller can move the radial. The board shows side number, angels, distance, approach time and fuel.
- Case I flights go to the tower at 10 NM with the ship in sight; Case II are controlled until then; Case III to the ramp.
- **Recovery tanker**: flown by crc-sync (human, 2026-12-26), see `2026-12-26-recovery-tanker-design.md`.
- Minima inside the ship's area are CATCC's (5 NM beyond 50, 3 inside, 2 on approach inside 12, 1.5 on final inside 5).

## 8. Due regard

The pilot declares it, the controller records it before the flight leaves the frequency (7110.65 1-2-1). Then `separation` answers `DUE_REGARD`, nobody
responsible, and conflict alerts for the pair stop counting it as ours. It ends with a new clearance and radar contact.
It is refused over land and in territorial waters (12 NM). In FACSFAC's airspace it is not needed, and it is not the same as "going tactical".

## 8a. Scope, Positions and panels (2026-12-25)

**In scope (human):** PriFly, Marshal, Departure, Approach 1 and Approach 2 all work; FACSFAC; due regard; the ship and its escorts steered from CRC by the planner;
launch and recovery windows; several formations, ordered by the bridge; Air Boss and bridge can be one person.
**Deck handling** came in on 2026-12-26 at the human's wish: panel FLIGHT DECK, see `CARRIER-HANDOFF.md`.

**Not in scope (my proposal):** the LSO (sits in DCS, not in CRC), CDC's tactical control and fleet defence (STRIKE's routine check-in is in), a second carrier (the code allows it).

**Positions of a ship's Facility (my proposal).** Any of them can be combined.

**Who covers an empty seat (the human, 2026-12-27): top down, inside the ship.** FACSFAC is a Facility of its own and covers nobody aboard; with it closed jets go out with due regard. STRIKE > MARSHAL > APPROACH A > APPROACH B > DEPARTURE > PRIFLY > BRIDGE > HANDLER.
An empty seat goes to the nearest staffed seat above it, never to one below.

- HANDLER has a mode, AUTO or MANUAL, and AUTO is the default: the system then works the deck for whoever has the seat, themselves or as cover. So nobody has to park jets because they cover it.
- Nobody at or above PRIFLY: the system does the deck status and the Case. FACSFAC empty: the automatic Center has its airspace.
- PRIFLY alone covers BRIDGE and HANDLER, not MARSHAL or APPROACH: enough for Case I.
- STRIKE and FACSFAC both empty, MARSHAL staffed (my proposal): returning flights go straight to MARSHAL, who can then do STRIKE's check-in.

| Position | Real job | Works | Hands to |
|---|---|---|---|
| BRIDGE (new role, replaces `CV_OPS`) | Officer of the Deck, for the group's commander and the screen commander | windows, course, speed, formation | - |
| PRIFLY (`CV_PRIFLY`) | Air Officer (Air Boss) | sets the Case; launches; Case I and II pattern, landing order, ready or foul deck (CV NATOPS 4.1.3, 4.2, 6.5.4.1) | DEPARTURE |
| DEPARTURE (`CV_DEP`) | departure controller | Case II and III departures (5.13) | FACSFAC |
| MARSHAL (`CV_MARSHAL`) | marshal controller | check-in at 50 NM, the stack, approach times, Delta (6.4.1, 6.4.2, 6.4.9) | APPROACH A or B; Case I: PRIFLY at 10 NM |
| APPROACH A, APPROACH B (`CV_APP`; the human's APP 1 and 2) | approach control and final control in one | its jets from leaving Marshal to "call the ball": intervals, holes for bolters and waveoffs (6.4.7, 6.4.8), then azimuth, glidepath and range on the FINAL panel (6.4.7.8). One frequency each | Case III: the LSO on the ball; Case II: PRIFLY with the ship in sight |
| HANDLER (new role; yes, 2026-12-26, details to be talked through) | aircraft handling officer | where every jet stands, launch order, respot (5.1, 5.10, 7.1) | - |
| STRIKE (new role; yes, 2026-12-26) | Strike, and Red Crown's friendly check | returning flights before 50 NM, two steps: the friendly check ("sweet/sweet"), then the check-in with position, altitude, low fuel state, faults; gives weather and expected Case. | MARSHAL |

**BRIDGE, exact responsibilities (2026-12-25).** One Position, three real jobs. N = CV NATOPS, S = OPNAVINST 3120.32D 4.15.3, A = NAVEDTRA 14342 11-B.

| Real job | Responsible for | Source | In SHIP |
|---|---|---|---|
| Officer of the Deck | in charge of the ship and its safe operation: no grounding, no collision | S a, b(1) | EDGE, southern limit, picture |
| | orders to helm and engines: course, speed, taking and keeping station | S b(3) | PLAN, HAND, CRS, KT |
| | knows the plans and intentions | S b(2) | table, next hours |
| | tells PriFly every coming turn early enough to secure the deck | N 7.1 | TURN; the same time on PRIFLY |
| | gives the air officer permission to launch | N 5.2.4 | said by voice, no control |
| | gives the wind the launch needs (from the air officer) | N 5.1, 5.2.4 | MIN WIND, WIND, XW |
| | agrees the recovery time and the expected BRC | N 6.5.1 | table: START, BRC |
| Air operations officer | carries out the air plan: launch and recovery times, and their changes | N 3.1, 4.1.2; A | windows, ADD EVENT, as soon as possible |
| Group's commander, screen coordinator | the formation and which ship guards | general Navy descriptions; no manual text found that names who assigns plane guard | FORMATION, PLANE GUARD |

**Not BRIDGE's**: the Case, the deck, the pattern (air officer, N 4.1.3); the stack and approach times (CATCC); any aircraft on the radio; the decision to divert (commanding officer, N 6.7; the air officer or air operations recommends, N 6.11).

**HANDLER, exact responsibilities (2026-12-26).** The aircraft handling officer, in flight deck control. N = CV NATOPS, DCS = DCS Supercarrier Operations Guide. "Reading" = follows from the text, but no source says it in these words.

| Responsible for | Source | In FLIGHT DECK |
|---|---|---|
| which aircraft fly in each event of the air plan | N 5.1 | launch list; EVENT moves a jet to another launch |
| the order in which they start and launch, and so the catapult of each | N 5.1; the catapult is our reading | NO, ORDER; CAT proposed (free, not blocked, near), changed by hand; the panel follows a pilot who takes another one (DCS, Launch Operations) |
| the launch spot of each aircraft, told to the ready rooms | N 5.1 | SPOT in the list, PARKING FA18, PARKING F14; DCS gives the spot, the handler keeps it free |
| tells PriFly, CATCC and the ready rooms the side numbers of the launch, early | N 5.1 | nothing to do: STATUS BOARD and DEPARTURE show them |
| what is towed or taxied forward after the launch, and where jets that land are parked | N 5.1, 5.10 | RESPOT RECOVERY, a drag, PARKING LDG, PARKING OPEN; DCS leads the player's jet, the handler steers it by what he keeps free |
| begins a respot early enough, but keeps the deck ready as long as aircraft are airborne | N 7.1 | RESPOT (latest time), TOWS; a warning 5 minutes before |
| the landing area is clear of parked jets in time | reading of N 5.10, 7.1; the check for loose gear is the arresting gear officer's (N 6.5.1) | LA, yellow or orange when fouled before a recovery |
| what is done with broken and spare aircraft | N 5.1 | DOWN, SPARE, LOWER; a pilot whose jet is DOWN gets the spare |
| allows jets to be moved (so may the air officer, the flight deck officer and the hangar deck officer) | N 7.1 | TAXI for a player, a drag or LOWER for a cold jet, TOW STOP |

**Not the HANDLER's**: launching and landing, the ready or foul deck, the Case, the pattern (air officer, N 4.1.3); course and wind (BRIDGE); leading a jet by hand signals (yellow shirts; in DCS its own deck crew); firing the catapult (catapult officer); anything airborne.

**Left out, with no use in DCS**: weapons loading plan, fuel and repair boards, tiedowns, jerseys and safety gear, tractors and cranes, helicopter spots.

**Who sits there (yes, 2026-12-26):** a Position of its own, HANDLER. Empty, BRIDGE has it, then whoever is next above; with the mode AUTO, the default, the system works the deck for them (2026-12-27).

**Checked (2026-12-25).** NAVEDTRA 14342 ch. 11 sections A and B: CATCC has marshal, departure, "two approach control positions, Approach A and Approach B", and final control;
two approach and two final controllers are normally manned in Case III. Approach keeps the responsibility for separation after final control has the jet (11-G-3, and the CV NATOPS glossary).
**No FINAL seats (the human, 2026-12-26).** Frequency changes are to be done by platform (6.4.6) and final control takes over below it (8 to 3.5 NM), so both would talk on the same frequency (our conclusion,
not stated in a manual): a second person there gives no more radio time, a second APPROACH does. In CNATRA P-816 one voice, "Approach", does both. So APPROACH A and B each do both jobs with the FINAL panel;
if FINAL is ever wanted, it is one more Position on the same frequency and one more handoff. A full talk-down takes 3 to 4 minutes, one at a time on each frequency: when many want one, MARSHAL gives larger intervals.
CNATRA P-816 ¶204: Red Crown (air defence, on an escort), then Strike before 50 NM, then Marshal; CV NATOPS 6.1.1 also names Strike before Marshal.
No source found says where a FACSFAC comes into that chain. That aircraft alternate between A and B is still only common practice.

**STRIKE and Red Crown (the human, 2026-12-26).** One seat now, built so that Red Crown can become its own with the tactical work.
P-816 ¶204 teaches both check-ins as the ordinary way home and names no wartime condition; CV NATOPS 6.1.1 names strike, not Red Crown. No source found says how often a peacetime flight near the coast calls Red Crown. On the way out none names either of them:
CATCC keeps the flight until CDC or another agency accepts it (5.13), here FACSFAC.
- The friendly check is a step of its own, a mark on `recovery`, never folded into CHECKED IN.
- Rules name the job (role) that may set the mark, not STRIKE. Today the STRIKE seat holds both jobs.
- It reads the IFF answer CRC has (`crc-sync/src/surveillance/`: `mode4Of()`, `classifyIff()`); no second IFF. The controller sets the mark; a missing reply is shown and blocks nothing (my call).
- With Red Crown as a seat: FACSFAC → RED CROWN → STRIKE → MARSHAL, one more frequency; its place in the order of cover is then above STRIKE. It should then use its escort's radar.
- Not prepared: fleet defence (unknown aircraft, warnings, fighters). New rules and a panel of its own, designed then.

**Panels (my proposal).** Shared by all of them: STRIPS, the frequencies, the scope, and one line of ship status (Case, BRC, final bearing, altimeter, deck, window).

| Panel | For | Shows | From |
|---|---|---|---|
| HELM | BRIDGE | heading, rudder, speed, wind over the deck, planned turns, her area; steering mode TRACK CONTROL or MANUAL | new (mockup approved 2026-12-26; HELM, AIR PLAN and FORMATION replace SHIP) |
| AIR PLAN | BRIDGE | events: launch and recovery times, recovery tankers, the ship's courses under them | new (mockup approved 2026-12-26) |
| FORMATION | BRIDGE | every ship's station and the minutes to it; a single ship moved, plane guard | new (mockup approved 2026-12-26) |
| FLIGHT DECK | HANDLER | every jet on deck, catapults, landing area, the next player's spot, tows, hangar | new (mockup approved 2026-12-26) |
| PRIFLY | PRIFLY | Case, ready or foul deck, launch list, landing order, aircraft left to recover | new |
| MARSHAL | MARSHAL; the others read it | stack: side number, angels, distance, approach time, fuel, approach frequency; Delta | new, from the ship aircraft; the old board was cut |
| FINAL | APPROACH A, APPROACH B | azimuth and glidepath to the moving deck | the PAR panel (ADR 0190) with the ship as its runway; this replaces ADR 0116 for the ship |

**FINAL against a moving deck.** The radar's own computer puts the aircraft into a stabilised system fixed to the touchdown point on the deck (NRTC 14030 ch. 9), so the picture
looks as on land. What differs from a runway:
- Reference point, course and height come from the ship at every sample; the course is the ship's true heading minus the deck angle (9 degrees), the angle about 3.5 degrees.
  `src/par/geometry.js` `measure()` takes the reference as input and the trail is kept in relative values, so both can serve; `approach.js` reads a fixed runway end and needs a ship variant.
- `headings.js` has to add the ship's velocity: the deck slides to the right under the final bearing, by 3.2 ft/s at 12 kt and 7.1 ft/s at 27 kt.
- Rate of descent follows the closing speed, not the ground speed: at 135 kt and 27 kt down the deck about 670 ft/min, whatever part the ship makes. The panel shows closing speed.
- No final while the ship turns; the panel says so. Deck pitch and heave are left out: the reference is the mean deck height.

On the map, not a panel: the marshal radial and stack, final bearing, 10 and 50 NM rings, the planned track, moving with the ship.

**Formations.** A formation is data: a list of stations (bearing, range) with a name; any number. First: FLIGHT OPS (the mission's), COLUMN, and PLANE GUARD (one destroyer close
astern, an addition to FLIGHT OPS) **(my pick)**; later the bent-line and the circular screen. A change assigns each ship a station, keeps the ships clear of each other and of the
final and departure paths, and says when it is done; the deck does not open on a change that is not done without a warning. Station distances still need a modern source.

**Shared, not copied:** the queue for orders to DCS in `src/traffic/dcs-aircraft.js` (3 open, 10 s, pause after a failure) and the Lua helpers in `dcs-lua.js` become one module for
aircraft and ships; Position combining is `src/positions/`; the PAR maths and panel serve FINAL.

## 9. Order of work

**The backend first, all of it, then the panels (the human, 2026-12-26).** Each step is a plan of its own with its own tests; nothing reaches a controller until the ship's facility file ships, so no step can disturb the running squadron.

| Backend | Builds | Needs |
|---|---|---|
| 1. The ship's own states | the ship and each catapult as places; air plan, landing area, catapults, Case, Delta; the clock. Plan: `docs/superpowers/plans/2026-12-26-carrier-backend-1-ship-states.md` | - |
| 2. An aircraft at the ship | the ship aircraft (below) with `launch` and `recovery`, its link to the flight; flight fact `dueRegard`; ship's numbers; practice landings, AGAIN; handoffs between her Positions. Plan: `docs/superpowers/plans/2026-12-26-carrier-backend-2-ship-aircraft.md` | 1 |
| 3. What DCS shows | carrier, escorts and formation measured; launches and landings seen; low altitude and conflict alert near her; her weather | 1, 2 |
| 4. Steering | course into the wind, route planner, stations, `shipOrder`; one shared queue for orders to DCS. Plan of 4b: `docs/superpowers/plans/2026-12-27-carrier-backend-4b-steering.md` | 3 |
| 5. Airspace | FACSFAC and Nicosia's sectors; her moving area; plans that depart from a ship | 1 |
| 6. The deck | cold jets, respot, elevators, players' spots; HANDLER's mode AUTO (default) or MANUAL | 3, 4 (the queue); to move the jets in DCS branch `arrivals-path` |
| 7. The recovery tanker | a ship aircraft's fact and a relation, its pilot, its voice (ADR 0225; built 2026-12-27). Plan: `docs/superpowers/plans/2026-12-27-carrier-backend-7-tanker.md` | 2, 4 |
| 8. Panels | the approved mockups on top, the ship's facility file, the wire protocol number | all but 6 (the human, 2026-12-27: 8 may go before the deck); the FLIGHT DECK panel comes with 6 |

**One flight record, and one ship aircraft for each aircraft at the ship (the human, 2026-12-26: "option C").** A flight at the ship differs too much from one at an airfield to carry both in one record.

| Record | One for | Holds | Lives |
|---|---|---|---|
| **flight** (as today) | one flight, 1 to N aircraft | callsign, plan, track, controller, frequency, radar contact, altitude, rules, due regard | from the filed plan or the first contact until it has landed |
| **ship aircraft** (new) | one aircraft at one ship | side number, type, DCS unit; `launch`: event, order, catapult, HOLD, report; `recovery`: event, approach time, approach, fuel, hook, passes | from its appearing on deck or the check-in until it is aboard for good |

- **The name is ship aircraft, in code `shipAircraft`** (the human, 2026-12-26): not "sortie", which tactical may need, and which `flight/sections.js` already uses for an airfield flight out and back.
- **Nothing is stored twice.** A ship aircraft names its flight and reads the rest from it; the altitude given by MARSHAL is the flight's `vertical`. A ship aircraft always means a real aircraft: a filed plan makes a flight only. A jet on deck may have no flight yet; it gets one when HANDLER lists it, at the latest when it takes off. The two are tied by the DCS unit, by the system; the plan of step 2 has the whole table.
- **Two jets of one flight** are two ship aircraft with the same flight. When MARSHAL gives them approach times of their own, or one breaks away, the existing formation split makes the second flight and its ship aircraft follows it.
- **A visitor** (from Incirlik) gets a ship aircraft when it checks in with the ship.
- **Strips:** the ship's Positions work from the ship aircraft, in their panels. Her ship aircraft are no strips and airfield strips carry nothing of the ship; FACSFAC sees the flight's ordinary strip. The sorting of strips stays as it is.
- Rejected: launch and recovery as facts of the flight (data for each aircraft inside a record of several, ship exceptions in the strip and runway rules used every day); a ship record with its own callsign, track and controller (two truths, and a translation at every handoff to FACSFAC).
- Cost, read in the code: a third table beside `flights` and `places` in the engine's world, so the places that tell the two apart, the change references undo uses, saving and what a controller is sent all learn it. Transitions, writer rules, effects and history stay as they are. The care goes into the link.

**Open for more later, without a rebuild:** ships, catapults, elevators and Positions are data (a second carrier, an assault ship with no catapults); a new job on board is a role; a new state is one fact file and one line in the registry; a new rule is a row. The rescue helicopter, Red Crown and tactical work come in that way.
**No test with AI jets taking off (the human, 2026-12-26):** players launch. Only the tanker, and later the helicopter, are flown by CRC.

**Where today's code knows airfields only (found 2026-12-26, read in the code, not run):**

| What | Today | Needed |
|---|---|---|
| landing | `surface` `landed` needs a runway end (`world-feed/track-events.js`) | landing on the ship |
| low altitude alert | off within 2 NM of runway ends (`alerts/low-altitude-kind.js`) | off on the ship's final, in her pattern, after a launch; else IFR approaches to her set it off |
| conflict alert | 3 NM, 1,000 ft everywhere (`config/alerting.json`) | the smaller minima of CV NATOPS 4.3 in her area, none in her pattern |
| what is sent | places of the Facility's airfields (`wire/session-view.js`) | the ship's place, and what is measured (carrier, escorts, spots); a wire protocol change |
| side numbers | not read from DCS; the DCS-gRPC unit has none | a DCS test (mission file, dynamic slots); else typed once on the launch list |
| weather | observations for airfields (`sim/field-observations.js`) | one at the ship |

**Practice landings (the human, 2026-12-26: an important part of training).** HOOK UP marks a jet for touch and goes; states R15 to R17 on the state page. CNATRA P-816: touch and go and bolter are flown alike.
**Launching and landing at once (the human, 2026-12-26): from catapults 1 and 2 only.** The landing area and each catapult have a state of their own (machines D and Y). 3 and 4 launch only while the landing area is CLOSED, because it crosses them;
CV NATOPS has the waist catapults made flush before a recovery and leaves the bow slots unsealed for carrier qualification (6.5, 6.7). It needs a window of the kind BOTH, on the course of a recovery. A jet marked AGAIN lands, taxies to 1 or 2 and launches on the same ship aircraft.
The approved panels need for it: PRIFLY keys for the catapults apart from the landing area, HOOK UP and AGAIN; AIR PLAN the kind BOTH; FLIGHT DECK a RESPOT BOTH.

**Rescue helicopter: later, the way stays open (the human, 2026-12-26).** A script in the mission flies it today and it stays up for ever. For now:
- The script goes on. To check once: that it follows a ship steered by crc-sync.
- CRC leaves it out of the landing order, the bolters and the alerts near the ship. It is on the map as any contact.
- Later: PRIFLY controls it during launches and recoveries (CV NATOPS 4.6.1). Its pilot would be crc-sync, as the tanker's, sending routes; that needs no DLL as far as we know. Landing and refuelling on the ship are the open part: helicopters were never tested.
- Nothing in the build may take every aircraft at the ship for a jet with a hook.

## 10. Left to the builder

Names of ids and files, the frequencies' records, how the automatic Center flies the FACSFAC sector, limits for sending corrections.

## 11. Open for the human

1. The custom training areas (the human adds them later): outlines, heights. Names on the radio list: LTR 1 to 4, LCR 6. Not the SOT's `LTR-1`, `LTR-2` (AIP, near Ankara), if they are elsewhere: then the codes must differ. The SOT copy of 2026-12 has no LCR 6.

**Settled 2026-12-27 (the human's list).** Ship: PRIFLY 307.5, DEPARTURE 315.5, MARSHAL 377.2, APPROACH A 339.5, APPROACH B 339.6. They equal the SOT's records `CVN-72/{PFLY,DEP,MRSHL,APP1,APP2}`
(ADR 0171), so the facility file names those records; no new ones. BRIDGE and HANDLER are not on the radio list. Recovery tanker: Mauler 6-1, 311.5.
LTAG's values on that list are out of date; the SOT's stay.
**FACSFAC, STRIKE, Nicosia (the human, 2026-12-27: Nicosia's real ones, the other two made up).** FACSFAC 249.8 and 120.95 (`FACSFAC/CTR`, `CTR-VHF`), STRIKE 270.8 (`CVN-72/STRK`): ours, free on every list we have.

| Nicosia | Record | MHz | From |
|---|---|---|---|
| east | `LCCC/CTR` | 126.305 | in the SOT already |
| west, upper | `LCCC/W` | 125.505 | AIP Cyprus, amendment 002/26: West / West Upper, primary |
| west, lower | `LCCC/WL` | 131.005 | the same, secondary |
| south 1 | `LCCC/S1` | 124.205 | the south sector's |
| south 2 | `LCCC/S2` | 128.080 | Nicosia ACC in the same amendment; which sector it belongs to is not confirmed |

The AIP was read through a search engine's quotes only: its site refuses automated reading. Check S1, S2 and WL in ENR 2.1 before the import.
**Divert fields (the human, 2026-12-27):** Incirlik (LTAG), then Konya (LTAN).
**FACSFAC's radar:** on the Turkish side of Cyprus (the human). KANTARA, 35.380 N 33.882 E, 653 m: over DCS's terrain it sees 82 % of FACSFAC's airspace at 1,000 ft, all of it from 5,000 ft.
Range control: LTR 1 231.54, LTR 2 342.775, LTR 3 276.5, LTR 4 247.8, LCR 6 280.175. The rest of the list: Magic 261.5, common advisory 251.0, SHELL 2-1 254.0.
