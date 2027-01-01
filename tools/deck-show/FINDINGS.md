# Flight deck show: what DCS can display (findings)

Feature list: `FEATURES.md`. Verdicts per test, as seen in the game: `results.jsonl`. The notes below are in the order they were learned (2027-01-01); a later note supersedes an earlier one.

Not in this repository (on the maintainer's machine): the built DLLs, the test missions, the sound files, `../ground-trial/` (the tunnel and the earlier ground findings) and `../../tower-trial/` (`aircraft.c`, needed to build the DLLs). The scripts assume those places.

`tools/deck-show/` (README.md, FEATURES.md from features/*.mjs, results.jsonl with the human's verdicts). 61 features, each with a DCS test.

2027-01-01 ~13:40 local: test mission `Missions\CRCLAB_deckshow.miz` (copy of `Today\SOURCE_today.miz`) loaded on the DCS server with the human's yes; showtrial.dll and showextra.dll copied to Scripts\SourceGround.

**Learned 2027-01-01 (all seen by the human):**
- Hidden vehicle = `P20_drivable`, its AI off (silent). A vehicle is drawn while reported; one created right under a jet's nose is not drawn: create ahead, drive up.
- Things ride it only if declared with `add_structure`/`support_unit` (`CAM_TOW_Bar01`, `AS32-31A`, `Cargo06`); `add_surface_unit` ones (ERO tow bar, VPC/ERO carts) do not ride or move, they can only stand on the ship.
- Rolling tow bar: `CAM_TOW_Bar01`; measured with tyres (supersedes the eye fit): nose wheel 2.985 m ahead of the Hornet's middle (DCS `nose_gear_pos`), bar 2.49 m (jet end) + 1.62 m (tug end) from its middle, tug mount 1.63 m from its middle, no sideways offset. Tug AS32-31A: axles 0.77 m (front, steers, driver looks that way) and 0.90 m (rear, fixed) from its middle; a hidden vehicle must be turned about the REAR axle, not its middle (T01's square looked odd for that). It has a mount at both ends (human); the other one is unmeasured. Navy manual (NAVEDTRA 14311, maritime.org/doc/pdf/aviationboatswainsmateH.pdf): A/S32A-31A front-wheel steering, dual rear drive, couplers front and rear; hooking onto a bar on a jet the driver BACKS onto it (tug faces away from the jet). The human chose the Navy way (2027-01-01): tug turned around, REAR mount 2.85 m from its middle (tyre), rear axle 0.90 m on the jet side (`corner.mjs turned`). Corner tow seen right (`corner.mjs`): tug leads, bar trails the mount, jet trails nose wheel (wheelbase 5.42), each its own angle; follower places 0.1 m apart WITH interpolation or they jump. sourcedcs-crew `tools/dcs-ground/deck.lua` `tugAt` keeps tug and bar in one line: tell that session it needs this.
- A rider's height cannot be set, but it is FIXED where the truck stands when the load is put on it. The human's idea, seen working: create truck + load beside the island (ship f -48, r 26; rides 7.38 m instead of 2.43), drive out, sink the truck by the measured ride: load on deck, no truck visible. Use this for every hidden truck with a load.

**Crew walking (seen 2027-01-01):** straight starts are clean; a start in a new direction flashes the mirrored turn for a frame. No turn on the spot, no legs under ~1 m (teleports), so no chained small turns. Fix that works: just before the walk order call `CharacterMovable::sync_final_pos(pos{f,up,r}, heading)` (server only, in `deck-show/native/face.c`, showface2.dll; heading there = MINUS the ship heading) with the man told HALF way round: he snaps half the turn, pauses, turns the rest smoothly, no flash. The pause is the same at half, three quarters and all told, so it is the player's DCS's own and stays: the human first took B (half), then decided: NO half turn, just tell him ALL the way (full snap, then walk). BETTER (seen 2027-01-01): a NEW walk order sent while he is still walking turns him smoothly with no flash (30° and 90°); so start straight, then steer. Only a flash at the STOP of a walk that was turned on the way (seen at 90°). A walk with no turn stops clean (also told/untold). Did not help: telling the facing before the stop (also teleports him), other end facings, repeating the same order at once or near the end. Cause unknown. The server keeps no facing of a man: the algorithm must remember the last heading it gave. RECIPE that works (human, 2027-01-01): from standing, tell him the new facing, then the walk order: he turns about on the spot, no flash at start or stop. Men sent away walk back to the catapults after ~0.5 s UNLESS the four catapult crews are off: S.d.assign(ship,cat,0,1) + S.d.crew(ship,cat,0) for cat 0-3 (seen by the human 2027-01-01: they stay; deck-show/stay.mjs). The algorithm needs this; while off DCS's crew may not launch anyone.

**To restore after testing:** `orders-on.sh` if `orders-off.sh` was run (prod crc-sync: the human runs these), then `node load.mjs Today/SOURCE_today.miz` (with `../ground-trial/tunnel.sh` up; only while nobody is on).

**Own sounds from the ship speakers (solved 2027-01-01):** `woShip::startShipMessageSound` with the name `../../mission/l10n/default/<file>` (no extension) plays a file carried inside the mission from the ship's loudspeakers; nothing installed, no sdef needed. Human heard it; their dcs.log shows every other path failing with "can't load wave". The client log (`Saved Games\DCS.openbeta\Logs\dcs.log` on the home PC over ssh, read only) names every sound it cannot load: check it instead of asking. Not yet seen on another player's PC.

**Ruling (2027-01-01):** director signals shown as pictures on the pilot's screen are NOT an option ("i repeat"). Our crew must give real hand signals.

**Hand signals by our crew WORK (seen 2027-01-01):** `S.d.sign(ship, man, 0-5, 1)` (l_sign in native/showtrial.c: puts the Sign_* name into a standing man's stop animation and calls DCS's own net send) shows real arm signals; no freeze. Launch signals not in the list on purpose. signals.mjs puts a yellow shirt ahead of the pilot's nose (catapult crews off meanwhile).

**Signal timing is controllable (seen 2027-01-01):** showsign.dll `S.f3.sign(ship,man,g,1,start,end,speed)` (seconds from now; 0,3,1 = the old one; -0.88 start as DCS; end 6-8 longer; speed 0.5/2). All variants of come ahead visible; the human: they have DIFFERENT USES (keep all, do not pick one). An earlier "come ahead shows nothing" did not repeat (cause unknown).

**Running crew, agent search 2027-01-01:** no ready run order. Server walk speed = compiled float 1.762 in animator_logic.dll at +0x740ec (pace.c changed only the ORCA cap); the run LOOK is a gamble (stop-animation message naming "bs_move" with a speed). Draft, never run: deck-show/native/run/ (run_draft.c: l_runspeed, l_runlook). Test order: look first, then speed; all crew speed up while changed; put 1.762 back. Needs the human's go (server crash risk).

**Fire truck AS32-p25 (human, tyres, 2027-01-01):** front axle 1.34 m ahead of the middle, rear 0.97 behind; turning looks accurate with `s.drive(..., {axles:[front,back]})` (path = front axle, rear trails; stage.lua). Every vehicle driven alone needs its own two numbers. Also fixed: after a mission reload the hook mover stalled (model time restarts).

**RUN animation exists (seen 2027-01-01):** showrun.dll `S.f4.runlook(ship,man,3.81,1)` on a walking man: message 1 = legs stop (slides), messages 2 and 3 = running legs for ~1 s, then sliding at walking pace. No crash. Still needed: repeat the message about every second AND raise the speed constant.

**Run SPEED works (2027-01-01):** showrun2.dll `S.f5.runspeed(3.81)` (+ S.d.pace 3.81) gave 3.4 m/s on server and client; put back with runspeed(1.762), verified. Run legs: messages every 1 s = 1 s run, 1 s slide (open). The run constant affects ALL walking crew while raised.

**Run interval (2027-01-01):** side by side 0.62/0.64/0.66/0.68 s all snap, 0.62 least; 0.6 snaps, no slide; 0.7 slides. Probably the limit (each message restarts the stride; network jitter, inferred). stage.lua `S.runs[i]={every,send}` sends on the server clock.

**Running crew DONE (human, 2027-01-01): use 0.62 s** between run messages (2 s window), speed 3.81; occasional leg snap accepted.

**Correction:** at full speed the scripted smoke/fire does NOT stay with the deck (human). A scripted effect is unusable under way; only DCS own damage fire would ride the ship.

**Under way (2027-01-01, ~7 m/s):** sail.mjs <m/s> (0 stops); crane + start cart ride the deck steadily; effectSmokeBig fire stays with the deck (seen at ~3 m/s).

**Tow (2027-01-01):** corner tow with turned tug works with the ship sailing 8 m/s (jet started by order). A jet SPAWNED at run time cannot be towed cold (wheels hang, does not know the deck; same as FINDINGS.md "jet made elsewhere"). Cold tow of the MISSION parked jets was already proven 2026-12-26 (FINDINGS.md, E-2): do not retest; check ground-trial/FINDINGS.md before proposing a trial. Ship motion affects nothing that stands or walks on deck (human): no more under-way checks.

**Parked look (human, 2027-01-01):** DCS static jets have a stowed look (chocks, remove-before-flight tags, engine covers) and that looks very good for parked jets: a wanted feature.

**Spawned cold jet SOLVED (2027-01-01):** spawn with payload fuel=0, then send Start (SHOW_JET_START=1): it settles on the deck, tows, engines stay off. No DLL needed.

**Static FA-18C_hornet on deck (seen 2027-01-01):** shows chocks, remove-before-flight tags and engine covers. This covers the chocks need (C01/C02) for parked jets.

**Carrier under a load (2027-01-01):** one "Soldier M4" infantry unit works instead of the P20 truck (tow bar, smooth, nothing visible) with the island-spot trick: rig(s,name,load,at,{base:"Soldier M4"}). Smallest carrier; use it.

**Static -> AI jet swap (seen 2027-01-01):** same place within 10 cm, not super smooth but fine for the human.

**Tomcat tow (2027-01-01): "works perfectly".** F-14B nose_gear_pos 6.305, main -0.849 (wheelbase 7.154), from CoreMods/aircraft/F14/Entry/F-14B.lua; DCS own numbers match the measured Hornet ones, so take every type gear from these files, never tyres. JET_TYPE=F-14B for spawnjet.mjs and corner.mjs; nose.mjs 8.8 13.27.

**Batch 2027-01-01:** walking crew jackets yellow/white/green/brown: brown reads as RED to the human. Standing figures all 7 colours show. Wing walkers beside soldier-carried tractor good. Forklift (CV_59_H60) needs rear-wheel steering and its axle positions.

**Forklift CV_59_H60 (tyres, human accurate):** front axle 0.97 ahead of middle, rear 0.53 behind, wheels 0.50 sideways; steers with the REAR wheels: s.drive(..., {axles:[0.97,0.53], rearSteer:true}).

**Crew list order is NOT stable (2027-01-01):** S.d.men index of a man changes (seen after catapult crew changes; boxes went to other men). Address a man by name + place, re-resolve before each order. Tell the deck-crew session. To point out a man to the human: white box overhead (rig Cargo06 on Soldier M4, S.over), never by position words among 50.

**P12 done (2027-01-01):** LSO pair and wire pair stand properly. At night the port stern is unlit even with recovery lights; illuminationBomb helps see it (test aid). groupStopMoving does NOT stop the ship after a setTask route (still 8 m/s).

**Lens lights: OPEN** (human 2027-01-01: do not call a feature not controllable after barely trying it).

**Lens green flash ON DEMAND (2027-01-01):** switch lights launch(1) -> recovery(2); seen twice. Red wave-off and setOLSCutAndWaveOffLights: not seen yet, still open.

**Hiding carriers under the sea: FAILED routes (2027-01-01):** island max ride 7.38; sail-over gives 1.3; sideways offsets garbage; stacked/free statics not counted; server memory rewrite (+0x18c and copy) seen neither by a connected player nor after rejoin. So carriers stay ~7 m down (visible in hangar) unless an invisible GROUND unit is found.
**Lens (code reading, untested, deck-show/native/lens/FINDINGS.md):** client lights it only with an inbound aircraft AND lights mode -1/2 (launch mode 1 forces off); cut/wave-off need receiveCommandFromStationHQ (net msg 0x297).

**Lens hold (2027-01-01, seen):** resend lights mode 2 ~5x/s -> green flashes repeatedly with nothing inbound.

**Wave-off works (seen 2027-01-01):** showwave.dll S.f8.station(ship,3,1|0.5), release station(1,0); flashes red (less often than green) while lights mode 2 is resent.

**AI jet inbound for the lens (2027-01-01, night):** spawned 6 nm astern with a Land waypoint, it was sent to marshal (climbed away), so no steady lens. Untried: a player flying an approach without ATC.

**LENS SOLVED (2027-01-01, human):** steady with an inbound jet (AI: spawn astern + SOURCE_GROUND deckApproach inMin 0, 1.2, 10, as the tanker; player: by itself); S.f8.station(ship,3,1) red wave-off, (ship,2,1) green cut, release (1,0). Both blink, looks intended. Deck lights must be recovery/auto. Check ground hook/tanker code FIRST when AI must do something.
