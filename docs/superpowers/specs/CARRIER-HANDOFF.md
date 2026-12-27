# Carrier and FACSFAC: where it stands (2026-12-27)

Branch `carrier-facsfac`, pushed, not in `main`. **All eight steps are built (2026-12-27).** ADR 0219 to 0227:

| Step | What | ADR |
|---|---|---|
| 1, 2 | the ship as a place, her aircraft as records of their own, linked to the flights | 0219, 0220 |
| 3 | what DCS shows of her, once a second | 0223 |
| 4 | her route and escorts: the maths, then steering in DCS | 0221, 0224 |
| 5 | FACSFAC's airspace and the ship's own area | 0222 |
| 6 | the flight deck and the FLIGHT DECK panel | 0227 |
| 7 | the recovery tanker | 0225 |
| 8 | the facility file and the panels | 0226 |

As shipped, crc-sync orders nothing in DCS: `steering`, `tanker` and `deckPlan` each have `"orders": false`. How to turn them on, and what the mission needs: `infra/RUNBOOK.md`, "The carrier and FACSFAC".
See it without DCS: `npm run try-out -- --ship` in `crc-desktop/`.

## Read in this order

1. This file, and `CARRIER-DECISIONS.md`: what was decided without the human.
2. `2026-12-26-carrier-state-machines/index.html`: every state, what changes it, the rules between them, what CRC already has, the human's decisions.
   `everything.html` beside it is all of it in one diagram. Both are built from `machines.py` and `flightdeck.py`; where an older document disagrees, this page is right.
3. `2026-12-24-ship-panel-mockup/index.html#ALL`: every panel on one simulation. One panel: `#HELM`, `#AIRPLAN`, `#FORMATION`, `#FACSFAC` and so on.
4. `2026-12-24-carrier-facsfac-design.md`: airspace, the ship's path, DCS tests (§5a), Positions and panels (§8a), order of work (§9).
5. `2026-12-26-recovery-tanker-design.md`, `2026-12-25-carrier-state-machines.md` (who says what to whom), `2026-12-25-carrier-comm-flow/`.

## Approved by the human

- All panels: HELM, AIR PLAN, FORMATION, RADAR, PRIFLY, STATUS BOARD, RACETRACK, MARSHAL, DEPARTURE with its radar, FINAL; the ship radars of Marshal and Approach.
- MAP FACSFAC: the idea is liked (the Center map with other tags).
- FLIGHT DECK (2026-12-26). With it: pilots are briefed, report ready to the tower, and TAXI is spoken on the tower frequency; the elevators through the mod BAC; HANDLER a seat of its own (yes, the seats are still to be talked through).
- STRIKE is one seat; Red Crown's friendly check is a step of its own in it, so it can become a seat with the tactical work (design §8a).
- Backend check, 2026-12-26: 14 transitions and two machines added (direct landings hold the ship, way out after a bolter, practice landings, the PRIFLY words, marshal radial, due regard). What today's code cannot do for a ship, and the new order of work: design §9. Practice landings are in; the rescue helicopter is later, its script stays.
- Launching from catapults 1 and 2 while others land: yes (2026-12-26). Landing area and catapults are separate states now. PRIFLY, AIR PLAN and FLIGHT DECK mockups do not show it yet (design §9).
- The backend as on the state page: "makes sense" (the human, 2026-12-26), with the two elevator rules.
- **Order: the whole backend first, then the panels (the human, 2026-12-26).** Eight steps in design §9; step 1 is built (`docs/superpowers/plans/2026-12-26-carrier-backend-1-ship-states.md`; what waits for later steps is the table at its end).
- No FINAL seats: APPROACH A and B each do approach and final, one frequency each (2026-12-26). The FINAL panel stays, for both.
- The path algorithm, the southern border at 34°27'N, the decisions at the end of the state page.
- Record and aircraft: the human said "good" to this on 2026-12-26.

## The cut between record, aircraft and tanker

- An **aircraft** has no saved state. DCS reports what it does, and each report moves something saved.
- The **flight record** is a set of facts, each with its own state. New: due regard. One record holds 1 to N aircraft. **Launch, Recovery and Tanker stand on the ship aircraft**, a record of its own for each aircraft at the ship (the human, 2026-12-26, "option C"; design §9).
- **Tanking** is a link between two records.
- The **tanker's pilot** is crc-sync. Only it knows circle, hawking and racetrack. With a player in the tanker it would not exist.
- Today a record is tied to one track (`crc-sync/src/flight-runtime/world-feed/bindings.js`); it must hold one for each side number.

## Next steps

1. When `arrivals-path` (PR #183) is in `main`: merge `main` into this branch. Both have an ADR 0221: renumber one. Effect row 38 is kept free for it. Compare `crc-sync/src/traffic/dcs-aircraft.js`'s queue there with `src/dcs-orders.js` here: one queue.
   The new names of `ankara-sector-ids` when that is in.
2. In DCS, with the human's leave, nobody on the carrier, no AI jet that takes off: the steering on the real mission, the deck (cold jets, elevators), the tanker (test B: never flown by our code in DCS).
3. The mission: she and each escort in a DCS group of her own with the unit names of the file, the static aircraft off her deck, the script "INITIATE RECOVERY TANKER" out.
4. The SOT: FACSFAC's outline import, the frequencies, Nicosia's file at the same time.
5. Before a release: start the new crc-sync on a copy of prod's `state/`; the freeze and soak are not rebuilt.

## What was tried in DCS

**Test A, done 2026-12-26: display jets can be moved on the sailing deck, AI jets cannot.**
- Display jets (static objects linked to the ship) keep their place through a 90 degree turn and can be moved in 1 m steps and turned. How it looks from a cockpit is not seen yet.
- A cold AI jet always takes DCS's first free parking place; the place asked for is ignored. A ground start stands where asked, but is left hanging in the air when the ship sails.
- So FLIGHT DECK can move display jets; a jet that is to launch needs DCS's own parking place, or a player. Not tested: cold AI jets while the mission's carrier sails.

**Deck trials of the session GroundOps, 2026-12-26 (their report; home PC, CVN_72, single player, the human watching). This replaces what stands below about DCS's own taxi points.** Their DLL writes a jet's place and heading in the ship's frame, so nothing is spawned again and nothing flickers.
- Worked: a cold E-2C pulled out of spot 5 by a tractor and pushed back (the human: looks good); two Hornets and a Tomcat moved with engines on and backed into bow places; more than 8 minutes standing, also while she turned.
- Not known, so nothing is built on it yet: whether other players see it (above all the tractor); whether such a jet shuts and opens a player's spot. Nothing is avoided on the way. The jets must belong to the mission's ship from the start.
- For `deck-plan.js` when backend 6 is built: the bow place [149, 13.5, -131] puts a Hornet's wheels over the edge, 146.4 / 10.5 is right (the human); the other bow places probably need the same shift. Tomcat: 119.7 / 12.3 instead of 122 / 15, not judged yet.

**FLIGHT DECK (2026-12-26, approved the same day; its states are in the state page: cold jets, respot, players' spots, catapults, elevators, from `flightdeck.py`).** For the aircraft handling officer (CV NATOPS 5.10, 7.1). A computer version of the deck table (the human asked for that; look from DVIDS 1548129). Look since 2026-12-26 (the human: it felt like a web app beside the raised buttons): an ISIS board as STATUS BOARD and DEPARTURE, `.isis` styles reused, around the deck on black. **The deck is traced from a photo of CVN-72 from above** (U.S. Navy 060725-N-7981E-170, on Wikimedia; copy and fitting script in `~/dev/carrier-research/deck/photos/`): outline, landing area stripes, foul lines, wires, catapult tracks, blast deflectors, elevators, the 72. Laid over DCS's coordinates it agrees to about 3 m, and DCS's spots 5 to 16 lie on the jets parked in the photo. The paint was then taken from a photo of USS Nimitz with an almost empty deck (navalgazing.net, The Nimitz Class; `~/dev/carrier-research/deck/fit68.py`), which agrees to about 1 m: stern line, elevator outlines, helicopter spots with their numbers. Foul lines: one line, red and white in turn on DCS's ship (DCS Supercarrier Operations Guide p. 18); in the photos of the real ships only the white dashes show. The human refused the first drawing, made from coordinates only. The crew's names for the areas (Street, Rows, Six Pack, Corral, Junkyard, Finger) are on navysite.de/cvn/flightdeck.htm, not used yet. The Navy's CVN flight deck manual (NAVAIR 00-80T-120) has no marking plan and is marked for U.S. Government and contractors only: nothing taken from it. No Navy standard for the table's pins: every ship has its own (the handler of USS Enterprise in an Air & Space article the human pasted), so there are none.
- Cyclic operations: before a launch the cold jets stand aft and along the starboard edge, the bow and spots 5 to 8 are clear; before a recovery they stand on the bow and forward, and the landing area, the stern and the places beside the island are clear. RESPOT FOR moves only what stands in the way; what finds no place goes to the hangar, never over a spot kept for players.
- **Where a player appears** (DCS's own file `USS_Nimitz_RunwaysAndRoutes.lua`, tested live with AI Hornets, 7 of 7): 16 spots; DCS takes the lowest-numbered one with nothing on it. A display jet on a spot shuts it, taking it away opens it. Spots 1 to 4 were never used. With 5 to 16 all shut the jet came out by catapult 1.
- So the panel shows where DCS will put the next player (PARKING FA18, PARKING F14) and keeps spots free ahead of time: DCS picks the spot by itself, so a display jet must be gone before the player takes the slot. For a launch 5 to 8, for a recovery 5 and 6. When none is free the handler (played) takes the display jet off the lowest spot that then fits. No gear on spots any more.
- **What DCS's own guide says** (Supercarrier Operations Guide, `~/dev/carrier-research/deck/dcsguide/`, pp. 53-56, 100-106; free on DCS's site): spots 1 to 4 are switched off once a multiplayer server runs, which is why the test never got them. A player in an F-14 also shuts the spot beside it on each elevator and one at the stern. No spot free: "your flight is delayed to start". After landing DCS sends the player to a free spot from the stern forward; static objects in the taxi route count as obstructions; with no way to a spot the jet is moved to elevator 4 or the hangar. Pages 104-106 show where static objects may stand for a launch and a recovery with 4, 8 and 16 aircraft.
- **Built after it (2026-12-26, the human: "fix it. also follow the super carrier guide"):** the green areas for 8 aircraft (p. 105) are measured into `deck-zones.js` (good to about 2 m; script `zones.py` beside the guide). Every place a cold jet is sent to lies inside them; a drag shows the area, a jet dropped outside it turns yellow and is named in the one warning line (TAXI ROUTE). Jets that land park in the order of p. 101: 16, 15, 14, 10, 9, three places beside the island, then elevator 4, else the hangar. PARKING OPEN counts the first eight. A Tomcat uses only 5, 7, 9, 11, 13, 14, 16 and shuts the spot beside it (p. 100).
- Open spots are drawn as painted marks (a T and the number), white for the next Hornet: green jet outlines looked like an arcade game (the human). A seat of its own (the human, 2026-12-26); empty, BRIDGE has it, and the mode AUTO (default) lets the system work the deck (2026-12-27).
- The handler's exact responsibilities: design document §8a. Since 2026-12-26 each can be done in the panel (the human: "fix the panel so that each duty is possible"). The launch plan (order, catapult, told, broken) is one record on the jet (`deck-launch.js`), read by STATUS BOARD and DEPARTURE too; a jet launches only when it stands on its catapult. PRIFLY's HOLD is the same one. In the simulation 306 always takes another catapult than told, to show that case. For the build: tell the pilot by radio or by the automatic voice (`crc-sync/src/voices/`, branch `arrivals-path`), no second voice; in DCS a pilot changes jets by taking another slot.
- **Words** (the human: "it feels so chatty"): short codes under a heading (DECK CAT 1 to 4 and LA; PARKING FA18, F14, LDG, OPEN), meaning in the tooltip; a cell warns by its colour where it stands, one line below only for what has no cell.
- **Hangar and elevators in DCS** (looked up 2026-12-26): DCS has a real hangar deck with 16 places and its own elevator logic, but only for its own aircraft: a jet that taxies onto elevator 1 or 2 is taken below (guide p. 101; its file also lists 3), waiting aircraft come up on elevator 4 (`GT.Elevators`: 1 to 3 DESPAWN, 4 SPAWN). DCS's own scripting has no elevator command, but the server has the mod BetteraircraftCarrier (BAC: `Scripts/Hooks/BAC_ServerHook.lua` and `Scripts/BAC/bac_native.dll`; our copy of the hook is in `~/dev/carrier-research/deck/bac/`, not ours, never into the repo). By its comments and code (read, not tried by us): it drives DCS's own elevators, 1 to 4, down and up; DCS shows it to every player, with or without the mod; aircraft on the platform ride along; it holds a lowered elevator against DCS's own logic, and raises it after 60 s when a player called it by the F10 menu.
  - A mission script asks for it with `BAC_MENU.queueNative(carrier, n, down, 0)`. `BAC_MENU` exists only after a player has taken a slot, and a call made this way is not raised by itself: we must raise it.
  - Proposed: LOWER tows the jet onto the elevator, sends it down, removes the display object below, raises it empty. RAISE the other way round. Without the mod: the object is only removed or placed.
  - Without the mod (from the names inside its DLL, not run or taken apart): it calls functions DCS's own `Transport.dll` exports by name, `woShip::setElevatorCommand` and `woShip::getElevatorState`, inside the server process, and patches the first so DCS's own logic cannot raise a lowered elevator. Scripts cannot reach these; a small server-side DLL of our own could. Settled by the human (2026-12-26): use BAC while it is on the server, behind one function of ours, and write our own only if BAC goes away or breaks.
  - Settled by the human (2026-12-26): the jet disappears once the elevator is down, where hardly anyone sees it. Players spawn on deck, so the panel has no hangar picture, moves nothing below and lists no players there.
  - **Tested 2026-12-26 evening** (own ship, own scripts, the human watching): our script can call the mod, also with no player in a slot. A display jet left on the elevator hangs at deck height; one put down while it is lowered stands on the lowered platform, 11 m below. Down: moves 4.5 s after the order, is down at 20 s. Up: moves at 11 s, is up at 27 s. So LOWER takes the jet away as the platform starts down, RAISE puts it there once the platform is up. (The human's wish was "disappears below"; making it ride needs many spawns, see next point.)
- **How a tow looks (seen by the human, 2026-12-26):** a display object put down again step by step flickers, and the many spawns make the ship herself jump back and forth; with them stopped she sails smoothly. So a tow never shows movement: the jet is gone at the start and stands in its new place when the tow time is over, two changes for each tow. Seen on a sailing ship at one tow each 20 s: no jump, no flicker of the others. Not tried: many changes at once, so the build spreads a respot's changes out.
- **Cold AI jets instead of display objects?** They taxi smoothly, but only on DCS's own way to a catapult, about 100 s after `Start`; the spot is DCS's; switching the AI off does nothing while it taxies; on our own sailing ship they were not created at all. Not usable for a respot. **Changed 2026-12-26 (session GroundOps, home PC, CVN_72):** with their DLL an F/A-18C drove to points of our own in ship coordinates, on a ship that is in the mission from the start (on a scripted ship DCS removes the jet after 0.8 s). Not working yet: holding at the end point (it went on and launched). The human: AI jets never launch, only the tanker. Look at their result before backend 6.
- **How the pilot hears it** (looked up 2026-12-26): not from the handler. The launch spot goes to the ready rooms (CV NATOPS 5.1), engines start on the Air Boss's word over the deck loudspeakers, the pilot reports "up and ready" with his weight to the tower by radio (CNATRA P-816), yellow shirts lead him by hand signals, the flight deck officer sets the pace (5.2.3). DCS has no yellow shirt before the catapult. Settled by the human (2026-12-26): the plan is briefed; READY in the launch list; TAXI is spoken on the tower frequency by PRIFLY or the automatic voice. In the build TAXI is `surface` TAXIING, which exists; the launch fact stores only order, catapult, ready and HOLD.
- **Who decides the catapult:** the handler plans the starting and launching sequence (CV NATOPS, the duties before each launch); yellow shirts lead the jet there. In DCS the player chooses unless the briefing says otherwise (guide, Launch Operations), so CATAPULT in the panel is a word to the pilot, not something DCS enforces.
- **Does this duplicate an existing system?** No (searched crc-sync, crc-desktop, sot, weather, also on `arrivals-path`): nothing moves display objects. Orders to DCS are to go through the queue of `crc-sync/src/traffic/`, not a second one.
- Not tested: a real player (needs somebody in a cockpit); whether deck gear shuts a spot as a jet does; two players at the same moment; how a towed jet looks.
- The slanted parking on the bow is the photo's, checked against the guide's area. Ours, no source: 4 tractors at 2 m/s, a jet turning cold 4 minutes after landing.
- Files: `deck-marks.js` (paint), `deck-shapes.js` (jets), `deck-plan.js` (places and rules), `deck-zones.js` (where display objects may stand), `deck-jets.js` (cold jets), `deck-players.js` (players' jets), `deck-launch.js` (the launch plan), `deck-board.js` (the tables, which only show and pick), `deck-keys.js` (the push buttons in PRIFLY's grey box; actions as table cells confused the human), `deck-view.js` (picture), `flightdeck.js` (panel). `deck-picture.js` is the old small drawing, used by nothing.

**Asked, not answered:** may test B run on the DCS server while nobody is on it?
- B: the tighter tanker circle, about 2.5 NM with the ship on its right edge, and hawking from it.

Leave for test A was given on 2026-12-26 (with no player on the carrier); B needs its own. The alternative offered: write the build plan now, FLIGHT DECK later.

## Told to the human, not confirmed

- The deck turns FOUL by itself after a landing. BINGO is entered by the Air Boss.
- FACSFAC over the eastern land of northern Cyprus: yes.
- FACSFAC's map shows callsigns, the ship's radars side numbers. The ship layer on a Center map is one switch in Settings. The fuel state stands in the opened tag only.
- When the Case changes, a jet that has COMMENCED finishes under the old Case; the others hold their old place, marked, until MARSHAL gives a new one.
- Ship out of airspace with a jet on approach and nobody on BRIDGE: PRIFLY gets the alarm, she turns back once no jet is on approach.
- Nobody controls: an open recovery is never cut off; a jet standing idle on deck stops holding her after one cycle; recoveries at the same minutes of each cycle.

## DCS tests still open

Side numbers (can a script read them, also of a player from a dynamic slot); does the rescue helicopter's script follow a ship that crc-sync steers; does the deck height tell a touch and go from a wave off. (No test of AI jets launching: players do that, the human, 2026-12-26.)

## Needed from the human at some time

Training areas (the human adds them later, do not wait for them); a check of 22 kt least headwind, 5 min steady, 5 min gap,
the knots of each engine order, turn radii 1.5/0.75/0.5 NM, 1 NM between ships, the formation distances; TACAN and ICLS seen from a cockpit; a player on the tanker's hose.

## Later

- **Due regard back at the coast** (the human, 2026-12-27: leave it for now, look into it later). A flight with due regard that flies back within 12 NM of a
  coast keeps it, and the conflict alert stays off for it. Idea: turn the alert back on there and mark the flight, so the controller sorts it out with the
  pilot; ending it by itself would say he is with ATC when nobody has talked to him. Code: `facts/due-regard.js`, `alerts/inhibits.js`.
An alarm system (other ships, coast); the planner steering round other ships; launches with their own wind area; ship height in crc-sync's horizon check
(ships count as height 0 today, so ship radars lose them at 14 NM instead of about 25); the comm-flow page still has the old Case I handover.

## Working notes

- Rebuild the state pages in their folder: `nix shell nixpkgs#graphviz -c sh -c 'python3 -B build.py && python3 -B everything.py'`.
- Manuals, photos, DCS test scripts and the check scripts are on the maintainer's machine only (`carrier-research/`, checks in `checks/`). They never go into this repo.
- Before touching `crc-sync/src/traffic/`, read what the AI traffic work (branch `arrivals-path`) has changed there: its queue for orders to DCS is to be shared with the ships.
- The branch was 33 commits behind `main` on 2026-12-26. Merge `main` in before planning.
- PR #180 (PAR: no automatic zoom, the cross) belongs to FINAL and waits for the human.
- How panels were judged: from real photos, never like a web app or arcade; no chatty text; keep a look the human liked and change only what they named; one panel at a time.

**Backend 2, Tasks 2 to 4 are built (2026-12-26, night): linking, launch, recovery** (`crc-sync/src/flight/ship-aircraft/`, `facts/ship-aircraft/`, `effects/rows-ship-aircraft.js`, `world-feed/ship-aircraft.js`; ADR 0220's amendment). What a controller types on an aircraft of the ship is in `docs/strip-commands.md`, "Aircraft at the ship". Backend 3 has to send these world inputs, all tested here with hand-made ones: `launch off`, `recovery seen`, `recovery passed { touched }`, end `ABOARD`, end `GONE`, and make a ship aircraft (`{ source: 'world', shipAircraft: { ship, unit, side, type } }`) for each jet that stands on deck.

**Backend 3 is built (2026-12-27): what DCS shows** (`crc-sync/src/ship/measured/`, `src/flight-runtime/ships/`; ADR 0223). It sends all the inputs named above, and binds `shipMotion`, `shipPosition` and `coastNm`. Seen working on the live carrier, read only: she, her nine escorts, the parked S-3B. Not seen live: a launch, a pass or a trap of a real player.

- For backend 4b: give `createShips` its `stationsOf(ship)` (Map of DCS unit to place); the escorts and the formation then have a state. The escorts of the squadron's mission are in the carrier's own DCS group: whether DCS lets each be steered alone must be tested, else the mission has to give each its own group.
- For the panels: `ships.motionOf` (state, since, wind over the deck, `isWindAlarm`), `positionOf`, `escortsOf`, `formationOf`, `observationOf` are there and sent to nobody yet.

**Backend 4a and 5 are built and merged (2026-12-26, night).** The ship's route as pure maths (`crc-sync/src/ship/`, ADR 0221): nothing calls it yet. FACSFAC and Nicosia's sectors in the outline tool, the ship's moving area, and plans from a ship (ADR 0222): no real facility file names a ship or FACSFAC yet, so nobody sees it.

- Backend 4b: a plan of an evening takes 0.1 s, at worst 0.3 s, and a new sea chart 0.4 s, on crc-sync's one event loop, where the radio relay runs too. Measure what the radio hears before it goes live; if it stutters, move the planning to a worker thread.
- Backend 8: the list "What her facility file must say" in ADR 0222, and the hand steps in the plan of backend 5.

**Round 2, state on 2026-12-26 (late):** option C is in the design (§9), the state page (`machines.py`, `index.html`) and the plan of step 2 (`docs/superpowers/plans/2026-12-26-carrier-backend-2-ship-aircraft.md`). Shared names for the three agents are in: `ships.<id>.area`, `shipAreaOf`, lookups `shipPosition` and `coastNm`, the test ship's transfers and coverage. Not written yet: the plans of the route maths (`src/ship/`, also the coast distance; ADR 0221) and of the airspace (step 5; ADR 0222); option C changes neither. No agent has been started; ask the human for the go.

## The record is built (2026-12-26, ADR 0220)

`shipAircraft` is in the engine, saving, undo, the mission reset and what a ship's Positions are sent, and step 1's `holdsShip` reads it.
That is Task 1 of the step 2 plan and the sending part of its Task 7. Next in that plan: Task 2 (`launch`), which also brings the first
words and messages for it. The plans of the planner (0221) and the airspace (0222) are not written.

**Step 2 is finished (2026-12-27):** Tasks 5 to 8 of its plan: windows and waiting jets, due regard, the ship's numbers, what her controllers are sent
(ADR 0220, last amendment). Before the merge: `arrivals-path` has an ADR 0221 too, one of the two needs another number.

**Backend 4b is built (2026-12-27): the ship is steered** (`crc-sync/src/flight-runtime/ships/steering/`, `src/ship/{ship-points,escort-way,hand-route}.js`, `src/dcs-orders.js`; ADR 0224). It did
not need `arrivals-path`. Nothing steers a ship yet: no facility file says `steering`. Before it does, on the server and with the human's leave: a mission with each of the
ten ships in a group of her own, then `orders: true`, and listen to the radio relay while a route is planned.
At the merge with `arrivals-path`: its queue in `traffic/dcs-aircraft.js` (`settle(ok, why, answer)`, `park`, `order`) goes onto `src/dcs-orders.js`, whose `done(ok, answer)` is the same.
For the panels: a ship's place carries `steering` (legs, window answers, edge, escorts with state and minutes; `steering/index.js` `viewOf`).

Next: step 7 (the tanker) needs nothing else; step 6 (the deck) needs `arrivals-path` only to move the jets in DCS.
Known and left (review of 2026-12-27): a stranger marked AGAIN that is on deck and then joined with LINK loses its place on the launch list; a
`flight-world.json` saved by this branch before 2026-12-27 stops start-up ("recovery values misses doubt"): delete such a development file.
