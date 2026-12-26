# The recovery tanker

2026-12-26. Part of the carrier design (`2026-12-24-carrier-facsfac-design.md`, §7). Its states are machine G on the state page
(`2026-12-26-carrier-state-machines/index.html`). Design only: no product code before the human's go.

## 1. Intent

crc-sync flies the recovery tanker (human, 2026-12-26). It is the one exception to "no carrier AI traffic". A jet that is low on fuel after a
bolter finds a tanker next to it, as in the Navy. DEPARTURE controls it (CV NATOPS 6.10). Today the mission does it with a MOOSE script.

## 2. Approaches

| | What | For | Against |
|---|---|---|---|
| **A, taken** | crc-sync flies an S-3B by routes, as it flies the traffic | hawking, both patterns, the ship's own plan known ahead, one place for all rules | needs the tests below |
| B | the mission's MOOSE `RECOVERYTANKER` | works today | no hawking, no orders from DEPARTURE; its pattern is 14 NM ahead, 9 astern, 7 abeam; lands ashore |
| C | DCS's own task `RecoveryTanker` | one order | racetrack only, no hawking |

Players cannot fly it: DCS has no tanker for players that suits a carrier.

## 3. Does this duplicate an existing or new system?

Searched on 2026-12-26 in the code of `arrivals-path` (newest traffic code).

| Need | Exists | Use |
|---|---|---|
| Sending Lua, at most 3 open, time-outs, knowing our aircraft again after a restart | `traffic/dcs-aircraft.js` | Reused; its `prefix` already separates two owners |
| Lua to make an aircraft and give it a way | `traffic/dcs-lua.js` | Extended: a task on the first point, a start and a landing on a ship, the side. Shared, not copied |
| Following a cleared route, look-ahead, landing at an airfield | `traffic/dcs-pilot.js`, `look-ahead.js`, `landing.js` | **Separate**: they fly a strip's route over fixed points. The tanker flies relative to a moving ship |
| Voice and calls | `src/voices/` | Reused with the tanker's own phrases |
| Who controls it, its strip | facts `control`, `frequency`, `surface`, `vertical` | Reused: the tanker is an ordinary flight record |
| Who refuels from whom | relation `tanking` (new in the carrier design) | One relation, not a second list |
| Where the ship will be | the route planner in `src/ship/` (new) | Read from it, never worked out again |
| Tanker or refuelling anywhere else | nothing (only aircraft data and a word in two lists) | - |

## 4. What it does

- **Launch**: first off the deck before a recovery. Then the package check: sweet or sour.
- **Waiting, every Case**: left-hand circle inside 5 NM. The ship is on its **right edge**, not in the middle: the tanker passes over her on her course and circles on the port side (CV NATOPS fig. 6-13), so its radius is at most 2.5 NM.
  Case I, II: at least 1,500 ft by day, 2,500 ft by night. Case III: at least 2,500 ft, 1,000 ft above the overcast or clear between layers (6.10.1.2; NAVEDTRA 14342 11-F).
- **Refuelling, every Case**: once the jet is connected, a racetrack: at most 10 NM ahead, 3 to 5 NM abeam, done before 6 NM astern (6.10.3). It must be in the route before the jet connects (rule 1 below).
- **Hawk**: DEPARTURE names the jet, at least 8 minutes before it reaches the deck. The approach times are known, so this is no burden. The tanker is then at the jet's 2 o'clock, about 1 NM, as it passes the deck.
  The jet joins on the tanker. 500 ft apart until the pilot sees it.
- **Give**: worked out from its fuel, less what it needs to get home. Shown to DEPARTURE, never typed.
- **Home**: after the last jet, or when its fuel says so.

## 5. Rules from the tests

1. **While a jet is on the hose the tanker gets no new route.** Not even the same one again: the jet is off within seconds. Speed may change by up to 15 kt at a time.
2. **Few orders.** A route is planned 25 minutes ahead, along the ship's planned track. A new one only when the tanker is more than 0.5 NM off or the plan changes.
   **The hawk**: left turn, line, left turn, straight run-in, planned from the tanker's real place and heading. Turns are 2.7 NM or wider; spare time goes
   into wider turns and a longer run-in. After that only the speed is corrected (210 to 265 kt), and a new path is sent only when it is more than 0.3 NM off
   or would have to hurry. An earlier planner that took the tanker to be exactly on its circle, or turned tighter, missed by 2 to 8 NM.
   Notice: with 8 minutes there is a path from 213 of 216 places tried on paper, with 7 min 20 s from 205, with 5 minutes from fewer than half.
   A new route every 10 seconds kept a jet from ever connecting in the circle, and spoiled the hawk.
3. **After refuelling, one correction.** On the hose the tanker turns wider and falls behind its pattern.
4. **An order without an answer is sent again.** The link to DCS stalled several times in the night, once for about a minute, while the mission ran on.
5. **Send it home about 20 minutes before it is to land.** DCS flies its own marshal first (up to 38 NM out), even when told to land from 5 NM on final.
6. **It needs a carrier that is in the mission file.** On a carrier added later no aircraft appears on deck.
7. It must be on the ship's side, not neutral as the traffic is: it lands on her, and players must be able to use it.

## 6. Tested in DCS (night of 2026-12-26, nobody on)

Two test ships at 22 kt and the mission's own carrier. Scripts and recordings are on the maintainer's machine, not in the repo.

| What | Result |
|---|---|
| Circle round a sailing ship, 3.5 NM asked, 20 minutes, with a 120 degree turn of the ship | 3.37 to 3.44 NM, height within 2 ft. Works |
| Racetrack round a sailing ship from one order | within 0.05 NM on the straight legs, up to 0.4 NM in the turns. Works |
| AI Hornet refuels on the racetrack | 2 of 2; connected on the downwind leg, stayed on through the whole turn, filled up |
| AI Hornet refuels in the circle | works with one long route (1 of 1), never with a new route every 10 s (0 of 2) |
| New route while a jet is on the hose | off within seconds, 3 of 3, and not back within 2 minutes |
| New speed while a jet is on the hose | 15 kt faster or slower: stays on, 3 of 3. 30 kt slower at once: off for more than a minute, 1 of 1 |
| Fuel | about 50 lb a second. The tanker burns 3,360 lb an hour; full it has 15,170 lb. After 90 minutes up it can have given about 6,000 lb |
| Hawk | 8 of 8 with the final planner, from eight places round the ship: at the jet's 2 o'clock, 0.94 to 1.08 NM, same heading, 0.02 to 0.17 NM from the goal |
| Jet missed the deck, joined, fuel flowing | 6 of 6 where the jet got its order: 2.8 to 3.6 minutes after the deck, 11 to 14 NM from the ship |
| Launch from the mission's carrier (she stood still) | works, 2 minutes from the parking spot to the catapult shot |
| Landing | 3 of 3: once on the mission's carrier, twice on a ship sailing at 22 kt. 18.7 minutes from the order |

**Corrected 2026-12-26**: the circle was tested round the ship as its middle, at 3.5 NM. The real one lies beside her and is tighter: **to test again**, with the hawk from it.

**Not tested**: a player at the hose (does a new route throw a player off too? does the radio menu keep working after new routes?), TACAN after new routes,
the catapult launch while the ship sails, night and bad weather, the hose failing.

## 7. Code

`crc-sync/src/ship/tanker/`, each file one job:

| File | Job |
|---|---|
| `pattern.js` | pure: circle and racetrack in the ship's frame, turned into a route along her planned track |
| `hawk.js` | pure: the way to the jet's 2 o'clock at a given time |
| `give.js` | pure: fuel it can give, when it must go home |
| `states.js` | machine G |
| `pilot.js` | compares where it is with its plan and decides when one order is due |
| `hose.js` | DCS's refuelling events to `tanking` (the event names only the receiver; the tanker is the nearest one) |
| `calls.js` | its phrases, spoken through `src/voices/` |

DCS-gRPC already has both refuelling events. The number of tankers is not fixed anywhere.

## 8. The mission

The trigger "INITIATE RECOVERY TANKER" must be removed when crc-sync takes over, else there are two. TACAN 10X (TKR) and 315.5 MHz stay as they are; crc-sync sets them.

## 9. Open for the human

Decided 2026-12-26: it launches first and lands last; one with every recovery. **BRIDGE** can take it out in the air plan (the air plan names the aircraft, 3.1.1; that this covers the tanker is my reading), PRIFLY launches it, DEPARTURE controls it in the air.

1. A try at the hose with a player, once it is built or in a short test together.

## Aircraft, record, pilot (2026-12-26)

The human: "the separation between record and jet and tanker is not sharp enough". So (state page, "Aircraft, flight record, tanker"):
- **Aircraft**: an airframe in DCS. It has no saved state: DCS reports what it does (takes off, in the wires, fuel flows, gone), and each report moves a fact on the flight record or the tanking link.
- **Flight record**: what controllers know and decided; 1 to N aircraft. A tanker's record has one fact more, `tanker` (UNCHECKED, SWEET, SOUR). `tanking` is a relation between two records.
- **The tanker's pilot**: crc-sync in the cockpit. It alone holds circle, racetrack, hawking, going home, and it alone gives DCS a route. With a player in the tanker it would not exist and nothing else would change.
