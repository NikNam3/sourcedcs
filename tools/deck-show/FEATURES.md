# Flight deck: every visual and audio feature

Made by `node show.mjs doc` from features/*.mjs; do not edit. 61 features.

- **SEEN** (16): a player saw or heard it
- **SERVER** (7): works on the server, a player has not confirmed this one
- **UNTRIED** (38): a way exists, never looked at
- **NONE** (0): no way found

## Ship

### S01 Deck lights: off, navigation, launch, recovery, automatic [SEEN, demo: yes]
- You see or hear: The flight deck floodlights and deck lamps change with each word.
- How: Mission command a_set_carrier_illumination_mode(unit, -2 off, 0 nav, 1 launch, 2 recovery, -1 auto).
- From: fact deckLights (ADR 0236)
- Test: `node show.mjs run S01`

### S02 Single deck lamps, one at a time [UNTRIED, demo: not judged]
- You see or hear: One lamp or lamp group lights per number; the number is on your screen. Say which is which.
- How: Ship model arguments from her airbossLightControl table, woShip::setDrawArgumentValue. Lights mode OFF first, or the mode overwrites them.
- From: PRIFLY panel DECK LIGHTS (ADR 0236, not built)
- Test: `node show.mjs run S02`
- Seen in the demo: not judgeable: argument numbers mean nothing to the watcher; needs lamp names

### S03 Blast deflectors up and down [SEEN, demo: yes]
- You see or hear: Each of the four deflectors rises and lowers, about 5 s each way.
- How: woShip::SetShieldFlag(i, up), i 0 to 3. Only 0 and 1 were seen before.
- From: machine F (F2-F5)
- Test: `node show.mjs run S03`

### S04 Elevator down and up, with fence and doors [SEEN]
- You see or hear: Elevator 2 goes down in about 18 s and comes up again.
- How: Server mod BAC_MENU.queueNative(ship, n, down). DCS's own setElevatorCommand is FAILED: its tower raises the elevator after 2 s.
- From: machine E, jet J7-J10
- Test: `node show.mjs run S04`

### S05 Lens: cut and wave-off lights [UNTRIED, demo: yes]
- You see or hear: The green cut lights, then the red wave-off lights of the lens (stand aft, port side).
- How: woShip::setOLSCutAndWaveOffLights(cut, waveoff). No argument change was measured on the server; only eyes can tell.
- From: LSO, waveoff
- Test: `node show.mjs run S05`
- Seen in the demo: COMPLETE: AI jet sent straight in (deckApproach) lights the lens steady; wave-off red and cut green both show (blinking, looks intended)

### S06 Lens: glide slope angle [UNTRIED, demo: no]
- You see or hear: The meatball moves as the glide slope is set to 4 degrees, then back to 3.5.
- How: woShip::setOLSGlideslopeAngle. Never called before.
- From: recovery
- Test: `node show.mjs run S06`
- Seen in the demo: meatball did not move

### S07 Ship's own wheel-chock flag [UNTRIED, demo: no]
- You see or hear: Anything at all at a parked jet's wheels (nothing is expected).
- How: woShip::SetWheelchocksFlag(i, on). Nothing changed on the server.
- From: machine C
- Test: `node show.mjs run S07`
- Seen in the demo: nothing at the wheels

## Jets

### J01 A cold jet rolls, turns and stops [SEEN, demo: yes]
- You see or hear: The jet rolls 8 m, takes a quarter circle to the right, then comes back the same way tail first.
- How: Jet with no fuel in the mission, told Start (DCS then shows it moving), placed each frame in the ship's frame by the hook.
- From: J5, J6
- Test: `node show.mjs run J01` (needs a cold jet, --jet NAME)

### J02 A jet backs into its place [SERVER, demo: yes]
- You see or hear: The jet rolls backwards 12 m and returns.
- How: The same, with places behind it.
- From: parking tail to the edge
- Test: `node show.mjs run J02` (needs a cold jet, --jet NAME)

### J03 A jet rides an elevator [SEEN]
- You see or hear: Stand the jet on the middle of elevator 2 first (J01/tow). It goes down with the elevator and up again.
- How: The jet keeps the surface under it: only the elevator is moved (S04).
- From: J7, J8, J10
- Test: `node show.mjs run J03` (needs a cold jet, --jet NAME)

### J04 A jet rolls in the hangar [SEEN, demo: partly]
- You see or hear: The jet appears on the hangar floor, rolls 15 m and comes back up where it was.
- How: The same placing with the height 10.7 m.
- From: J8, J9
- Test: `node show.mjs run J04` (needs a cold jet, --jet NAME)
- Seen in the demo: seen to drop from the deck; the hangar cannot be watched from the jet (the roll there was seen in earlier trials)

### J05 Wings folded, canopy: move a part of a parked jet [UNTRIED]
- You see or hear: Watch the parked jet: a part (wing, canopy, hook, gear strut) moves for each number. Note which number does what.
- How: MovingObject::setDrawArgumentValue (showextra.dll). DCS may write its own value back at once. Wings stay folded by themselves.
- From: unfold wings, ladder, canopy
- Test: `node show.mjs run J05` (needs a cold jet, --jet NAME) (risky: empty server first)

### J06 An AI jet taxies to its catapult under its own power [SEEN]
- You see or hear: An AI jet taxies over the deck, wheels and nose gear steering, to the catapult.
- How: DCS's own deck taxi (the hook's deckTaxi sets it ready). Wings open by themselves at the catapult.
- From: launch list, AI
- Test: `node show.mjs run J06`

### J07 An AI jet lands: wire, trap, taxi clear [SEEN]
- You see or hear: Hook down, wire pays out and retracts, jet rolls back and clears.
- How: All DCS's own, wire and sound included (ADR 0225).
- From: recovery, tanker
- Test: `node show.mjs run J07`

### J08 The rescue helicopter starts, flies and lands [UNTRIED, demo: partly]
- You see or hear: Helicopter appears aft port, rotor turning, leaves over the port quarter, later lands.
- How: crc-sync flies it (`orders: true` in the facility file).
- From: plane guard (ADR 0230)
- Test: `node show.mjs run J08`
- Seen in the demo: SH-60 flies and is seen/heard; DCS ignores spot choice (always forward port); crc-sync homeLua order crashes it into the sea; Land waypoint ignored; Land task comes down to deck height just astern then goes around

## Tractor

### T01 A tractor drives alone, turns, stops [SEEN, demo: yes]
- You see or hear: A grey Navy tractor drives a square, smoothly, on the deck.
- How: Static AS32-31A rides on a hidden ground vehicle (P20_drivable, set 2.48 m into the deck) that we report to each player 10 times a second.
- From: machine K, movement M12
- Test: `node show.mjs run T01`
- Seen in the demo: the top of the hidden truck below shows through now and then; the turning is not smooth

### T02 A tractor tows a jet [SEEN, demo: yes]
- You see or hear: The tractor stays on the nose while the jet rolls 25 m and turns.
- How: The jet is moved by the hook (deck.lua); the tractor is placed from the jet's place each tick.
- From: flow T, J5
- Test: `node show.mjs run T02` (needs a cold jet, --jet NAME)
- Seen in the demo: spawned AI jet towed with engines off: spawn with fuel=0, then the start order (2027-01-01)

### T03 A tractor pushes a jet back, tail first [UNTRIED, demo: yes]
- You see or hear: The jet rolls backwards, the tractor pushing at the nose.
- How: As T02 with the legs behind the jet.
- From: flow T
- Test: `node show.mjs run T03` (needs a cold jet, --jet NAME)
- Seen in the demo: turned-around tug: rear mount 2.85 m from its middle, measured with a tyre

### T04 Six tractors at once [UNTRIED, demo: yes]
- You see or hear: Six tractors drive squares together. Smooth, or do they stutter?
- How: T01 six times: 60 reports a second to each player.
- From: crew: five tugs and one standby
- Test: `node show.mjs run T04`
- Seen in the demo: six smooth; one was created on top of the mission's objects near the island and floats 10 m up (the crew and tugs must keep clear of them)

### T05 A driver on the tractor [UNTRIED, demo: no]
- You see or hear: Is there a man sitting or standing on the driving tractor, at a sensible height?
- How: A second static (a deck figure) linked to the same hidden vehicle.
- From: post DRIVER
- Test: `node show.mjs run T05`
- Seen in the demo: a figure is there but stands in the middle of the tug instead of sitting in the driver's seat

### T06 A tractor on the hangar floor [UNTRIED]
- You see or hear: Go to the hangar: a tractor drives there, on the floor.
- How: As T01, reported 11.5 m lower (the floor is at 10.6 m).
- From: J8, tows in the hangar
- Test: `node show.mjs run T06`

### T07 Tractor engine sound [UNTRIED, demo: yes]
- You see or hear: Stand beside the driving tractor with the canopy open: do you hear an engine?
- How: DCS gives its ground vehicles their own sound; nothing to add if it does.
- From: -
- Test: `node show.mjs run T07`
- Seen in the demo: with the truck's AI switched off nothing is heard (with it on they are audible)

## Weapons

### W01 Empty weapons cart rolls; the MJ-1 weapons loader drives [UNTRIED, demo: partly]
- You see or hear: A low empty weapons trailer rolls out and back, and beside it the loader drives.
- How: ERO_MHU-141 (a required mod) on a hidden vehicle; the loader is DCS's MJ-1_drivable, seen itself.
- From: flow L, K2
- Test: `node show.mjs run W01`
- Seen in the demo: loader moves; the empty trailer is not drawn on its hidden truck; hidden trucks stand a bit too high

### W02 Loaded weapons carts: Sidewinders, JDAM, HARM [UNTRIED, demo: partly]
- You see or hear: Three carts with weapons on them roll to a place; there the load vanishes.
- How: VPC's loaded carts (a required mod) each riding on a hidden vehicle; destroyed when "loaded".
- From: W1-W3
- Test: `node show.mjs run W02`
- Seen in the demo: mod weapon carts (ERO, VPC) neither ride a hidden soldier nor move as vehicles (human: they do not move, ship stopped). Only DCS ammo_cargo rides. FORD150CART is a pickup, not for the deck

### W03 A player's jet is rearmed [SEEN]
- You see or hear: The weapons appear on the player's own jet.
- How: DCS's own ground crew, from the radio menu. Nothing to build.
- From: W3
- Test: `node show.mjs run W03`

### W04 Weapons and a tank appear on one of our parked jets [UNTRIED, demo: partly]
- You see or hear: The jet vanishes for about 2 s and stands there again with two Sidewinders and a centre tank (a Hornet).
- How: The jet is removed and made again from its mission data with a payload, then put back. Changing it in place would be better: no script call for that is known, still to be looked for in DCS.
- From: W3
- Test: `node show.mjs run W04` (needs a cold jet, --jet NAME) (risky: empty server first)
- Seen in the demo: Sidewinders appeared on the remade Hornet. Human: never wingtip Sidewinders on folded wings (use a load that fits folded wings); the jet was starting its engine, must stay off

## Vehicles

### V01 Fire and crash truck driving [UNTRIED, demo: yes]
- You see or hear: The red truck drives a square. Does anything of the hidden vehicle show?
- How: Static AS32-p25 on the hidden vehicle.
- From: flow CRASH
- Test: `node show.mjs run V01`
- Seen in the demo: fire truck drives and turns correctly: front axle 1.34 m ahead of the middle, rear 0.97 behind, steering with the front wheels

### V02 Forklift driving [UNTRIED, demo: yes]
- You see or hear: A forklift drives a square.
- How: Static CV_59_H60 on the hidden vehicle.
- From: -
- Test: `node show.mjs run V02`
- Seen in the demo: forklift drives correctly with rear-wheel steering: axles 0.97/0.53, wheels 0.50 sideways

### V03 Crash crane standing by [UNTRIED, demo: yes]
- You see or hear: The crash crane stands on deck.
- How: Static linked to the ship.
- From: crash
- Test: `node show.mjs run V03`
- Seen in the demo: crash crane stands correctly

### V04 Start cart [UNTRIED, demo: yes]
- You see or hear: A start cart (huffer) stands beside the place.
- How: Static linked to the ship.
- From: start crew
- Test: `node show.mjs run V04`
- Seen in the demo: start cart stands correctly

### V05 Fire and smoke on deck [UNTRIED, demo: partly]
- You see or hear: Smoke and fire at the stage. Does it stay put while the ship sails? (Expected: no, it stays over the sea.)
- How: trigger.action.effectSmokeBig, stopped again after 20 s. A real crash brings DCS's own fire, which stays with the ship.
- From: flow CRASH
- Test: `node show.mjs run V05`
- Seen in the demo: scripted effectSmokeBig does NOT stay with the deck at full speed (left behind); fine only with the ship stopped

## Chocks

### C01 Chocks at the wheels (stand-ins) [UNTRIED, demo: yes]
- You see or hear: Two small things on the deck: which of them could pass as a chock? Each appears and vanishes as a chock would.
- How: DCS has no chock object. Small statics appear and vanish at the wheels (players see that; moved statics they do not).
- From: machine C
- Test: `node show.mjs run C01`
- Seen in the demo: static Hornet comes with chocks, tags and covers

### C02 Chains: a man kneels at a main wheel [UNTRIED, demo: yes]
- You see or hear: A man walks to a main wheel of the parked jet and kneels there. There are no chains to see.
- How: Walk order, then the kneeling animation of P14.
- From: flow CHAINS
- Test: `node show.mjs run C02` (needs a cold jet, --jet NAME) (risky: empty server first)
- Seen in the demo: man walks to a main wheel of the parked F-14 and kneels there

## Tow bar

### B01 Tow bar: in the rack, rolled by two, on a jet [UNTRIED, demo: partly]
- You see or hear: A tow bar lies on deck; two men roll it 10 m; then it sits between the tractor and the nose of a towed jet. Does it point the right way and reach both ends?
- How: CAM_TOW_Bar01 (Civil Aircraft Mod, added as a structure, so it rides a hidden truck; the mod is not required by the mission). The ERO bar is a ground unit and does not ride.
- From: machine H (H1-H18)
- Test: `node show.mjs run B01` (needs a cold jet, --jet NAME)
- Seen in the demo: green holdback men with posed arm look worse: they hold the holdback bar already, and the tow bar rolls on the deck, out of reach of the hand

## Fuel

### H01 Fuelling: a man kneels at the fuel port, one stands at the station [UNTRIED, demo: yes]
- You see or hear: One man at the right side of the nose kneels, one stands at the deck edge. No hose.
- How: As C02. No hose object is known.
- From: machine O
- Test: `node show.mjs run H01` (needs a cold jet, --jet NAME) (risky: empty server first)
- Seen in the demo: man kneels beside the nose; the first order did not show, after a step back and a fresh walk it did

## People

### P01 A man walks where he is told [SEEN, demo: yes]
- You see or hear: One man walks to the stage, with a real walk.
- How: CharacterMovable::move_command_world on DCS's own crew. One order per straight leg.
- From: movement M12, Go to
- Test: `node show.mjs run P01`
- Seen in the demo: walks normally; found by a crate floating over him

### P02 He faces the way he is told; stands and moves idly [SEEN, demo: partly]
- You see or hear: At the stage he turns to the bow, then aft.
- How: The heading goes with the walk order.
- From: director faces the jet
- Test: `node show.mjs run P02`
- Seen in the demo: walking turns are fine; at the start of a changed direction he shows the mirror image of the turn for one frame (45, 90, 135 seen; 20 not noticeable). Straight starts are clean. Turning on the spot does not work.

### P03 Walking people in their jacket colours [SEEN, demo: partly]
- You see or hear: Four men walk to the stage and stand: which jackets? Expected among yellow, white, green, brown (blue, purple, red never walk).
- How: DCS's crew has these colours itself; every pastime is a walk and a wait.
- From: posts; idle pastimes (look a jet over, chains, fetch, wait, look out)
- Test: `node show.mjs run P03`
- Seen in the demo: walking jackets: yellow, white, green show; brown reads as red

### P04 Fifty people on deck [SERVER, demo: yes]
- You see or hear: Fifty walking-crew figures about the deck (24 without the option). Any stutter or figure in the air?
- How: Mission option Supercarrier deck_crew = true, set in the test mission by hand. This step counts them and walks five.
- From: crew size
- Test: `node show.mjs run P04`
- Seen in the demo: 50 people on deck

### P05 Standing figures in all seven jacket colours (scenery, not crew) [SERVER, demo: yes]
- You see or hear: Seven figures in a row. Name each colour you see, left to right: yellow, green, brown, blue, purple, red, white.
- How: addStaticObject "us carrier tech" with a livery, linked to the ship. Scenery only: they cannot walk, work or step aside, so they are not crew.
- From: posts (yellow, green, brown, blue, purple, red, white)
- Test: `node show.mjs run P05`
- Seen in the demo: all seven jacket colours show on standing figures

### P06 A ring of four talking [UNTRIED, demo: yes]
- You see or hear: Four walk together and stand facing each other.
- How: Four walk orders with headings to the middle.
- From: flow TALK (pastimes)
- Test: `node show.mjs run P06`
- Seen in the demo: with the four catapult crews off (no jet assigned, not allowed to operate) the ring stays. Walking through each other is the algorithm's job.

### P07 Twelve at once in a line (FOD walk) [UNTRIED, demo: yes]
- You see or hear: A line abreast walks aft to forward, stops, walks on. Anyone hopping or left behind?
- How: Walk orders, 12 m per leg. 50 need the mission with deck crew on.
- From: flow FOD
- Test: `node show.mjs run P07`
- Seen in the demo: twelve abreast walk two straight legs: all good, no flash

### P08 Men walk beside a driving tractor (wing walkers, team of a tow) [SERVER, demo: yes]
- You see or hear: Two men go along, one on each side, about a second late, without hopping.
- How: A new order only when the last walk is over: long legs, never every second.
- From: M10, M11, flow WATCH
- Test: `node show.mjs run P08`
- Seen in the demo: wing walkers beside the driving tractor look good

### P09 Hand signals given by our people [UNTRIED, demo: yes]
- You see or hear: A man before you shows come ahead, left, right, brakes, unfold wings, lower launch bar, 10 s apart. Which do you see?
- How: The stop animation of a walk is sent to players by name (gestures/REPORT.md, never sent yet). set_animation is FAILED: players see nothing and one call froze DCS. Run on an empty server first.
- From: machine I (I2-I15), flows G, N, V
- Test: `node show.mjs run P09` (risky: empty server first)
- Seen in the demo: all six signals visible, come ahead too with every timing variant; speed and length variants have different uses (keep them all)

### P10 Hand signals and launch, by DCS's own catapult crew [SEEN]
- You see or hear: The crew takes the AI jet: whites to the wings, holdback fitted, director signals, launch, all walk home.
- How: wCarrierCrew set_LA (which jet) then set_operation_allowed. DCS plays everything, night wands and holdback bar included. Give the jet with --ai NAME --cat 1..4.
- From: flow S, WITH DCS
- Test: `node show.mjs run P10` (needs --ai NAME) (risky: empty server first)

### P11 Night: wands and jacket lights [UNTRIED, demo: partly]
- You see or hear: At night: do the walking crew carry lit wands or lamps?
- How: DCS's crew has light attachments it switches on for its own signals (GroundCrew.lua). Ours are only as DCS shows them; set the mission to night.
- From: directors at night
- Test: `node show.mjs run P11`
- Seen in the demo: server copy showed brown-2-4 lit; client showed him unlit: server state is not the client's

### P12 LSOs on their platform, hook runners at the wires [UNTRIED, demo: yes]
- You see or hear: Two men walk to the LSO platform (port, aft) and two to the wires. Do they stand on something, or in the air or deck?
- How: Walk orders. The platform is lower than the deck: the walk order is at deck height.
- From: flow R
- Test: `node show.mjs run P12`
- Seen in the demo: LSO pair (-110,-30) and wire pair (-70,+-3) stand properly at deck height; seen at night with an illumination bomb

### P13 Standing figures in the hangar (scenery, not crew) [UNTRIED]
- You see or hear: In the hangar: three figures on the floor, not floating, not sunk.
- How: Statics linked to the ship with the height of the hangar. Scenery only.
- From: crew in the hangar
- Test: `node show.mjs run P13`

### P14 A crewman kneels, and shows thumbs up kneeling [UNTRIED, demo: partly]
- You see or hear: One man kneels (two ways), then shows thumbs up on one knee. Does he stay down, or stand up again at once?
- How: DCS's own animations CrouchU_Loop, CrouchM_Loop, CrouchU_SignOk (GroundCrew.lua), sent the same way as the hand signals (P09). Never sent.
- From: chains, chocks, bar on the nose gear
- Test: `node show.mjs run P14` (risky: empty server first)
- Seen in the demo: kneeling shows (both ways), he snaps into it; CrouchU_SignOk shows as raising the sticks, not a thumb

### P15 A crewman runs [UNTRIED, demo: yes]
- You see or hear: One man walks 20 m, then is sent back fast. Does he run on your screen, glide, or walk? The speeds the server measured are printed.
- How: No run order is known. DCS's walking keeps a highest speed of 1.76 m/s; native/pace.c raises that number to 3.8 in the server's memory, and puts it back. Whether your DCS shows a run is what this shows.
- From: crash, late launch
- Test: `node show.mjs run P15` (risky: empty server first)
- Seen in the demo: running works: speed 3.81 (server), run legs sent every 0.62 s from the server clock; occasional leg snap accepted by the human

### P16 A walking crewman on the hangar floor [UNTRIED]
- You see or hear: One man sent to the hangar: does he get there and walk on the floor, or stay up, sink or hang in the air?
- How: A walk order with the height of the hangar floor (10.7 m). Never tried.
- From: crew in the hangar
- Test: `node show.mjs run P16`

## Screen

### M01 Text to one pilot [SERVER, demo: yes]
- You see or hear: A line of text, only on your screen.
- How: trigger.action.outTextForUnit.
- From: warnings, calls as text
- Test: `node show.mjs run M01` (needs you in a jet)
- Seen in the demo: text shown to the pilot

### M02 A director's signal as a picture, only for that pilot [UNTRIED, demo: yes]
- You see or hear: Seven cards, top middle of your screen: ahead, stop, left, right, start engines, over to him, cut engines.
- How: Mission trigger a_out_picture_u with a picture inside the mission. The argument order is not verified.
- From: signals (P09 fallback), mark over a director
- Test: `node show.mjs run M02` (needs you in a jet)
- Seen in the demo: signal pictures visible; only a fallback for hand signals

### M03 A radio menu for the pilot (ready, take me out) [SERVER, demo: yes]
- You see or hear: Communication menu, F10 Other: "Deck: ready to taxi". Choosing it answers you.
- How: missionCommands.addSubMenuForGroup.
- From: Z2 thumbs up
- Test: `node show.mjs run M03` (needs you in a jet)
- Seen in the demo: radio menu works

## Audio

### A01 Flight deck calls, heard by everybody [UNTRIED, demo: yes]
- You see or hear: Eight calls, one after another, each also as text. Do you hear them, how loud over the engine?
- How: trigger.action.outSound with a file in the mission. Plays in the headphones, not from a place.
- From: calls.js: eight calls
- Test: `node show.mjs run A01`
- Seen in the demo: heard loud and clear; voice quality is very poor: fine as a proof, not as the final calls

### A02 Whistle, "Clear!", "Get back!" for one pilot only [UNTRIED, demo: yes]
- You see or hear: A whistle and two shouts that only you hear.
- How: trigger.action.outSoundForUnit.
- From: calls.js NEAR
- Test: `node show.mjs run A02` (needs you in a jet)
- Seen in the demo: whistle and shouts heard by the one player (outSoundForUnit)

### A03 The ship's own loudspeakers, from where they are [UNTRIED, demo: yes]
- You see or hear: Stand on deck, canopy open: a DCS deck announcement from the speakers; louder near them?
- How: woShip::startShipMessageSound (showextra.dll) with one of DCS's own message names.
- From: 5MC
- Test: `node show.mjs run A03`
- Seen in the demo: DCS's own announcement (APU start time) heard from the ship's speakers

### A04 Our own words from the ship's loudspeakers [UNTRIED, demo: yes]
- You see or hear: The same speakers say "Foul deck".
- How: As A03 with the name of a file in the mission. Only works if a player's DCS looks there.
- From: 5MC
- Test: `node show.mjs run A04`
- Seen in the demo: our recordings from the ship loudspeakers heard by BOTH players (second PC confirmed)

### A05 A synthesised voice on a radio frequency [SERVER, demo: yes]
- You see or hear: Tune SRS to 305.000 AM: "Four zero five, signal Charlie."
- How: DCS-gRPC Transmit over SRS, as the ATIS does. Players need SRS.
- From: Air Boss, LSO, Marshal voices
- Test: `node show.mjs run A05`
- Seen in the demo: not re-run: SRS voice is already proven by the AI traffic sessions (the human)

### A06 A recorded call on the in-game radio, from the ship [UNTRIED, demo: yes]
- You see or hear: Tune a cockpit radio to 305.000 AM: "Stand clear of the catapults".
- How: trigger.action.radioTransmission with a file in the mission, from the ship's place.
- From: radio without SRS
- Test: `node show.mjs run A06`
- Seen in the demo: recorded call heard on the cockpit radio 305.000 AM (radioTransmission)

### A07 DCS's own sounds and voices [SEEN]
- You see or hear: Catapult, steam, wires, engines, the DCS LSO and ATC.
- How: Nothing to build: they come with a real launch or trap (P10, J07). DCS's deck announcements can be switched off by each player and by the mission (speakers_enabled).
- From: launch, trap, LSO
