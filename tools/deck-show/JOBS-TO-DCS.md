# Deck crew jobs in DCS: what can be shown, and how (state of 2027-01-02)

Jobs: `sourcedcs-crew` `crc-sync/src/flight/ship/deck/crew/flows.json` (25 flows) plus the arming change in `arming-design/`.
Verdicts: `results.jsonl` (the human's own words). Scripts named below are in this folder. Where this file and `FEATURES.md` disagree, this file is newer.

Marks: **SEEN** = the human saw it in the game. **FLAW** = works with a known fault. **OPEN** = not working or not tried.
"Server only" means nothing is installed on a player's PC beyond the mission's required mods.

## 1. Building blocks (the best known way for each)

### 1.1 A thing that moves on deck (vehicle, bar, pallet) — SEEN
- The thing is a static linked to a **hidden ground unit** that every player is told about 10 times a second. A unit is drawn only while reported, and moves on a sailing deck only while reported.
- Hidden unit: one **`Soldier M4`** (smallest; nothing visible). `P20_drivable` with its AI off also works (AI on = engine noise).
- Height cannot be set, but is fixed where the unit stands when the load is put on it. **Create unit + load beside the island (ship f -48, r 26: rides 7.38 m), drive out, sink the unit by the measured ride.** The island sometimes gives no height: measure, and make it again (`rig()` in `features/machines.mjs`, 4 tries).
- Lifting and lowering = changing that sink value while reporting (pallet lift, 25 cm). Tilting = the pitch in the same message, then correct height by `H sin q` (H = 7.38) (`showtilt.dll`).
- **Only objects declared with `add_structure` / `add_support_unit` / cargo ride**: `CAM_TOW_Bar01`, `AS32-31A`, `AS32-p25`, `CV_59_H60`, `Cargo06`, `ammo_cargo`, `m117_cargo`. `add_surface_unit` objects do **not** ride or move (ERO and VPC weapon carts, ERO tow bar). They can only stand on the deck.
- Telling DCS a different model for a riding object (`shape_name`) changes only the server; players see the original. Making a mod object its own ground unit does not move it either.
- Nothing vehicle-like may be created under a jet's nose (not drawn): create elsewhere and drive up.
- Follow another mover with **interpolated places 0.1 m apart**; constant speed looks smooth, a chasing follower does not.
- After a mission reload the model time restarts: reset the movers.

### 1.2 Steering (every driven vehicle needs its own axles) — SEEN
| Vehicle | Type | Axles from the middle | Steers with |
|---|---|---|---|
| Tow tractor | `AS32-31A` | 0.77 front, 0.90 rear; coupler 2.85 behind (turned) | front |
| Forklift | `CV_59_H60` | 0.97 front, 0.53 rear; wheels 0.50 sideways | **rear** |
| Fire truck | `AS32-p25` | 1.34 front, 0.97 rear | front |
- No vehicle turns on the spot. Give it a path; `stage.lua` drives it (`axles`, `rearSteer`, `back`; reversing a rear-steered vehicle was added today).
- A load never turns by itself: give it its own fixed heading.

### 1.3 Crewmen (the ship's own 50; nothing else counts as crew) — SEEN
- Walk: `S.d.walk(ship, k, f, r, heading)`. Heading = facing on arrival; give it every time (0 = bow).
- No flash recipe: from standing, **tell the new facing, then send the walk order**. Changing course while already walking is smooth; only a walk that was turned may flash at its stop. No walk shorter than about 1 m (teleports).
- The server keeps no facing: the planner remembers what it ordered.
- **Crew numbers in the list are not stable.** Find a man by name and place before every order.
- A man sent away walks back after 0.5 s unless the four catapult crews are off (`S.d.assign(ship,cat,0,1)` + `S.d.crew(ship,cat,0)`, cat **1 to 4**). While off, DCS launches nothing. Send catapult men home to their `crew.lua` places afterwards.
- People walk through each other and through things: avoiding that is the planner's work.
- **Run**: speed constant 3.81 (`showrun2.dll`, put back 1.762; it affects **all** walking men while raised) and a run-legs message every **0.62 s** (`showrun.dll`). FLAW: occasional leg snap.
- **Kneel** (`S.d.sign(ship,k,6,1)`): SEEN, but the order does not always show; a fresh walk and resend fixed it. The system must not rely on seeing it.
- Arm signals by a standing man (`S.d.sign` 0 to 5, `showsign.dll` for start, end, speed): SEEN. Director pictures on the pilot's screen are **ruled out** by the human.
- A held arm while walking exists only for some men (four `green_hbb` by day, side L L L R; others only at night). Not usable for a tow bar. No way found to pose any chosen walking man.
- Jackets: yellow, white, green, brown walk (brown reads as red); all seven colours exist only as standing figures, which cannot walk.
- Night lighting of men: see wands. Mark a man for a person testing with a box over his head, never by place among 50.

### 1.4 Wands at night — SEEN
- One message lights any man, sets his gesture and needs no jet and no real taxi: DCS's `SyncTakeoffCrew` (id `117c`, 41 bytes): ship(4), count `01`, man(1), time(4, float), gesture(1), sub(1), places. `node gesture.mjs <man> <gesture>`.
- Gestures: **0 off**, 1 come ahead, 2 right, 3 left, 4 crossed (stop/brakes), 5 idle, 6 one arm up one down, 7 both arms out once, 8 both overhead (I have you), 9 to 20 idle.
- Wands stay lit while he walks. Seen: brown-14 = man 24, yellow-06 = man 5, yellow-12 = man 10.
- To do for the product: build the message ourselves instead of patching a recorded one (the trailing place bytes are not understood), check the man does not get moved by them, and resend for players who join later (not tried).
- Needs `showwands3.dll`. Launch and catapult signals were not catalogued.

### 1.5 Jets
- Parked look (chocks, tags, covers): static `FA-18C_hornet` — SEEN.
- A cold AI jet at run time: spawn `TakeOffParking`, `uncontrolled`, linked to the ship; it stands without a Start command. Towing a spawned jet cold: spawn with fuel 0, then Start — SEEN. Mission jets tow cold already.
- Tow places: nose gear from DCS's type files, never tyres (Hornet 2.985 ahead of middle; F-14B 6.305) — SEEN for both.
- **Weapons on a parked jet: remove and make again with the payload** (same place within 10 cm, a short blink) — SEEN. No way to change it in place is known. No wingtip missiles on folded wings; the engine must stay off. A player is armed by DCS's own rearm menu.
- Deck taxi, catapult, wire, trap: DCS's own, works.

### 1.6 Sound and text
- Own recordings from the ship's loudspeakers, heard by all, nothing installed: `woShip::startShipMessageSound("../../mission/l10n/default/<file>")` with the file inside the mission — SEEN.
- For one pilot: `outSoundForUnit`. Cockpit radio: `radioTransmission`. SRS voice: proven. DCS's own announcements work and are to be off (ADR 0239).
- Text to one pilot and radio menus — SEEN.

### 1.7 Ship
- Deck lights off/nav/launch/recovery/auto (`a_set_carrier_illumination_mode`), blast deflectors, elevators (`BAC_MENU.queueNative`) — SEEN.
- Lens: steady only with an inbound jet (a player by himself; an AI by `deckApproach`), with recovery/auto lights; wave-off `station(ship,3,1)`, cut `(ship,2,1)`, release `(1,0)` — SEEN.
- Fire and smoke by script do not stay with a ship at speed. Ship motion affects nothing standing or walking on deck.

## 2. Job by job

| Flow | What must be seen | How | State |
|---|---|---|---|
| **T Tow** | hook bar, chocks off, walkers, tractor pulls jet | tow set (below), movers, walk | SEEN. Chocks: see C |
| **U Fuelling** | man carries hose, plugs in, waits, stows | walk + kneel | FLAW: **no hose object found**; the man alone |
| **L Arming** | forklift fetches pallet, brings it, loaders, weapons appear | `armflow.mjs` | **SEEN, "works for me"** |
| **RET Take a pallet back** | forklift returns a pallet | as L | not run, same parts |
| **G Guiding** | directors placed along the way, signal the pilot | walk + signals / wands | SEEN parts; a pilot being marshalled in from his seat is not tried |
| **N Sending a jet off** | plane captain signals, bar and chocks off | walk, signals (engine start sign not identified) | parts SEEN |
| **V Receiving a jet** | captain and chock man, chocks on, cut engines | walk + signals (cut sign not identified) | parts SEEN |
| **S Launch crew** | stations, DCS's own crew launches | `crew()`/`assign()`; AI launch recipe `launch-cat2.mjs` | SEEN; wands lit then |
| **R Landing crew** | hook runners to the hook and out again | walk/run | SEEN parts |
| **HOT Landing standby** | tractor with two men waiting, bar on the tractor | movers | tractor SEEN; **bar riding on the tractor not tried** |
| **BAR / PUT / AWAY** | two men fetch, carry, fit, stow a bar | bar follows a walking man (`barwalk.mjs`) | FLAW "good enough": flat, rolls; not held in the hands |
| **SAFE** | chocks on, bar connected | as C and H | as there |
| **HOSE** | hose put away | walk only | no hose object |
| **CRASH** | crash crew, fire truck, crane, smoke | movers, statics, `effectSmokeBig` | truck and crane SEEN; smoke stays only with the ship stopped |
| **FOD** | the line walks the deck | walk | twelve abreast SEEN |
| **ELEV, WATCH** | men at posts, walking with a wing tip | walk | SEEN |
| **BREAK, TALK, LOOK, CHAINS, FETCH, VIEW, BYTUG** | walking, standing, kneeling | walk (+kneel for CHAINS) | SEEN. No chains object; FETCH carries nothing visible |

## 3. Things with states: how each is shown

| Thing | Shown by | State |
|---|---|---|
| H Tow bar | `CAM_TOW_Bar01` (Civil Aircraft Mod, **must be added to the required list**) | SEEN |
| C Chocks | static jets bring their own; taking them off a single jet is not solved | OPEN for change over time |
| O Fuel hose | nothing | OPEN |
| W Weapon pallet | `ammo_cargo` (or `m117_cargo`) on a hidden unit; gone when loaded | SEEN |
| K Vehicles | tractor, forklift, fire truck | SEEN. FLAW: tractor turning not smooth, truck shows through now and then |
| K Driver | figure stands in the middle of the tractor | OPEN |
| I Sign | signals and wands | SEEN |
| Weapons cart | mod carts stand but never move | replaced by forklift + pallet |

**Tow set (confirmed by the human, `towset.mjs`)**, from the jet's middle J: bar centre J+4.635 m, 1 cm left; **short end (1.62) on the nose wheel, long end (2.49) = ring to the tractor**; ring end up 7 deg (pitch -7), +14 cm; tractor facing **away** from the jet at J+9.98. A man pulling a bar holds the long end. A corner tow has tractor, bar and jet each at their own angle (`corner.mjs`). The deck branch's `tugAt` (`tools/dcs-ground/deck.lua`) keeps them in one line, with the bar the other way and flat: **it needs this change**.

**Arming recipe (`armflow.mjs`)**: pallets at a bomb farm; forklift approaches forks first, box 2.0 m ahead of its middle; lift 25 cm; drives beside the wing with the box, sets it down, backs off; two loaders walk in and kneel; box removed, jet remade with the load.

## 4. Not solved or not tried
1. Rescue helicopter at night (J08): lands by itself by day (`Land` waypoint linked to the ship); at night goes around. Likely Case III and not in the marshal list (not proven). `node landwatch.mjs 5 150 80 SH-60B` reads it, changes nothing.
2. Fuel hose, chains, chocks changing on one jet, driver in a seat, single deck lamps.
3. Catapult and launch signals by our men; engine start / cut signs.
4. ACLS without the ATC call: built, never run (`native/acls/FINDINGS.md`).
5. Wings and canopy on a parked jet (suggested: drop).
6. Anything with a second player for wands, movers and kneels (loudspeaker sound was confirmed on two PCs).
7. Lens angle and the ship's chock flag: nothing happened; not needed.

## 5. How to build it in the product

**Duplicate check** (searched `sourcedcs-crew`): the deck system already has the state (`deckTeams`, the flows) and a hook with movers (`tools/dcs-ground/deck.lua`, `movement.lua`, `pace.lua`, `way.lua`, `native/`). This folder's `stage.lua` movers and trial DLLs duplicate part of that and must **not** be shipped: their findings move into the existing hook and DLL. Nothing new is needed in crc-sync beyond values the flows already hold.

1. **The server plans, the hook shows.** crc-sync sends each thing's goal or path once; the hook moves it and reports it 10 times a second. Node must not time animation over the network (the demos do, and it is their weakest part).
2. **One hidden-unit carrier** for every moving thing (1.1), made beside the island at crew start, kept, reused. Keep a pool; making one takes 2 to 4 s.
3. **One table per type** (vehicle axles and coupler, bar ends, nose gear, pallet offset on the forks): data, not code.
4. **One DLL**: fold walk facing, tilt, signals, run, wands, lens and ship sound into the existing native module, each checked against the DCS version at load and switched off by itself if it does not match.
5. **Repeat what DCS may forget**: positions (always), signals and wands (periodically, for late joiners), kneels (once more if the man walked).
6. **Never trust the picture**: a signal, kneel or light may not show; the job's state moves on the server's own clock and measurements.
7. **Crew control**: the catapult crews must be off while we walk those men, and handed back for a launch. This decides how launch jobs and other jobs share the 24 catapult men.
8. **Mission checklist**: required mods (Civil Aircraft Mod for the tow bar; the cart mods are not needed), our sound files inside the mission, DCS's deck crew option at 24.
9. **Risks**: native calls and memory writes can crash the server; every DCS update can break them.
