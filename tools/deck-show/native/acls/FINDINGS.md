# ICLS and ACLS without DCS's AI ATC (read from files and the web, 2027-01-01)

Nothing was run against a server or mission. Marks: **P** proven from code or from our own files; **W** public source (link); **G** guess.
Addresses: `Transport.dll`, SHA-256 87d8b256... (the server's). `Flight.dll` (tower and ACLS logic) is protected: only its export NAMES
are readable, so how ACLS decides is NOT proven here. ED's forum refuses automated reading: links marked (s) were seen as search extracts only.

## Answer
- **ICLS, TACAN**: plain beacons, no link to the tower. They need no radio call. If they stop, sending the command again is the cure.
- **ACLS (Hornet)**: the reports are right. It is part of the ship's tower, and public sources say the pilot has to call INBOUND, and again after
  a wave-off or bolter. No mission command does that for him. Our DLL in the server can probably do it: the functions are there by name, untested.
- **F-14**: has its own ACLS (Heatblur). The tower cure most likely does nothing for it; check its setup first.

## 1. The parts
| Part | What it is | Tower involved? |
|---|---|---|
| TACAN | beacon | no (P) |
| ICLS | two beacons, localizer 0x20100 and glideslope 0x20200 | no (P) |
| Link 4 | the ship's datalink transmitter with a frequency | switching on: no (P). What is sent to one aircraft: see ACLS |
| ACLS | a flag, a test message to everybody, and a per-aircraft lock | flag and test: no (P). Lock: yes (P that it sits in the tower, G how it picks) |

ICLS and TACAN:
- P `woShip::procActivateBeacon` (180152660) makes the beacon and switches it on. No tower, aircraft, player or Case is looked at.
- P Joining players get them: the ship's start state (`woShip::updateStatus`) switches TACAN, both ICLS beacons and the ACLS flag on again.
- P Only the Deactivate commands (and a repeated activate) remove them in this DLL. A new route for the ship does not.
- P Repeating is safe: the old beacon is removed, a new one made, and it is sent to all clients. G: needles may blink for a moment.
- W Yet carrier TACAN/ICLS dying in multiplayer is an old, unexplained report; people re-send on a timer:
  https://forum.dcs.world/topic/291757-going-on-4-years-of-carrier-tacanils-shutting-off-with-no-fix/ (s),
  https://forum.dcs.world/topic/275268-guide-how-to-restart-the-carrier-tacan-if-it-stops-during-a-mission/ (s)

ACLS:
- P `woShip::activateACLS` (18013eae0) only sets a flag on the ship (+0x1c60) and one in the tower's ACLS object (tower+0x538, +0x30).
  It acts only when the ship has her datalink. If the tower did not exist at that moment the second flag stays unset and nothing sets it later.
- P While the flag is on, the ship sends a general test message every 3 s to everybody (`sendUTM`, 180154500). So a Hornet can pass its ACL
  self-test without any call and still get no lock. That fits "it is there but does not work".
- P The per-aircraft part is `ACLS::updateACLS` in Flight.dll, run from the ship's air service with that tower object.
- P (names only) Flight.dll has `ACLS::lockByACLS(id)`, `ACLS::freeClient(id)`, `woATC::calculateACLS_TrafficControl(ClientData&, ...)`,
  `woATC::sendACLSMessage(id, ...)`. `ClientData` is the tower's record of one aircraft. So the steering data is made for aircraft the tower
  has a record of. G: a lock needs such a record with an approach status, which INBOUND creates and a wave-off ends.
- W ED's own procedure (for the free Stennis) starts "Call inbound from ATC radio menu", then ACL RDY inside 5.5 nm, +-630 ft of 1,200 ft, +-5 degrees:
  https://www.digitalcombatsimulator.com/en/news/changelog/release/2.7.14.24228/
- W ED's Supercarrier guide (20 Nov 2024): Case III starts with INBOUND, lock at about 6 nm. It never says ACLS works without a call, and says
  nothing on a second lock after a wave-off:
  https://www.digitalcombatsimulator.com/upload/iblock/e1b/430ooc582lpb0npynbsewan6omd5ohvs/DCS_Supercarrier_Operations_Guide_EN.pdf
- W "bolters & waveoffs aren't implemented yet (and neither does the ACLS reacquisition)"; repeat the whole approach from INBOUND (about 2022/23):
  https://forum.dcs.world/topic/312957-case-iii-procedure-in-case-of-a-bolster/ (s). No later fix found in the changelogs searched; not all were read.
- W ACLS with several aircraft was buggy; fixes in 2.8.4: https://www.digitalcombatsimulator.com/en/news/changelog/release/2.8.4.39731/ .
  A 2026 thread still calls it unreliable in multiplayer: https://forum.dcs.world/topic/386343-acls-in-multiplayer-isnt-good (s)

F-14:
- W ED gave the Forrestal DCS's ACLS "for the F-18, not for the Tomcat" (2.7.14 changelog above); a forum user says the F-14's ACLS code is internal to
  Heatblur's module: https://forum.dcs.world/topic/303591-f14-acls-over-shoots-and-misses-the-wires/ (s)
- W It needs the carrier as datalink host: https://forum.dcs.world/topic/272682-jester-confusion/ (s). Safe to engage about 3 nm astern,
  within 2.5 degrees / 1 degree (2.7.14 changelog).

## 2. What we send today
- P Mission 21.4.9 (newest in `carrier-mission/`, CVN-72, unit 2453), at the ship's first waypoint: TACAN 55X HST, Link 4 336.000, ICLS channel 15, ACLS.
  All four name the right ship. So "never switched on" is not the cause, if this is the mission being flown.
- P crc-sync (origin/main) sends none of these for the ship. Its only beacon command is the recovery tanker's TACAN. So nothing repairs a dead beacon.
- P crc-sync gives the ship new routes (`setTask`, `steering/dcs-ship-lua.js`) without these commands. By the code above that does not switch them off.

## 3. Simpler explanations to rule out
1. Players say "ICLS" for the ACLS needles. In the Hornet they are separate choices (ILS / ACL): https://forum.dcs.world/topic/277937-icls-hud-symbology-not-showing/ (s)
2. ICLS channel not 15, or looked for from abeam or far out: the needles exist only in the sector astern.
3. The beacon died (section 1): then TACAN is usually gone too, for everybody, call or no call.
4. F-14: carrier not chosen as datalink host, or 336.0 not set.
5. G Case I: DCS chooses the Case itself (ADR 0225). ACLS may not lock in its Case I even after a call.

## 4. What can be done, server only
**A. Re-send the four commands** from crc-sync: after mission load and every 10 minutes or so, not while somebody is inside about 10 nm astern.
   Cheap, safe, cures a dead ICLS/TACAN and an unset tower flag. Will not by itself give an ACLS lock without a call.
**B. Do INBOUND's work for the player in our DLL.** The hook already finds the ship's tower and sets a status (`deckStatus`, `setDeckStatus`). In order of preference:
   1. `ACLS::lockByACLS(id)` on tower+0x538 for a Hornet inside about 6 nm astern; `freeClient(id)` after a wave-off, then lock again on the next pass. Touches least.
   2. Give the tower record an approach status. The lens code treats 18, 19, 20, 28, 29, 34, 35 as landing (P); AI land as 17, 18/19, 20, 21 (ADR 0225).
      `setDeckStatus` refuses an aircraft the tower has no record of.
   3. Send the tower the same request the radio menu makes: `woATC::onMessage(id, ATCMessage)`. The number for INBOUND is not known: not built.
   Risks (G): 2 and 3 may make the AI controller talk on 307.5, hold back AI landings or takeoffs, and put the player in DCS's marshal.
   A wrong call can crash the server: first on the home PC, never first on the live server.
   G: that a lock set on the server reaches the player's jet. Exact calls, and a status call that should tell the clients too: section 6.
**C. Not a cure:** Deactivate/Activate ACLS after each wave-off. In this DLL it only flips the flags (P). One free try is in the tests.
   No mission command or documented script function was found that makes the INBOUND call for a player.

## 5. Cheapest tests, in order (one Hornet; home PC or a quiet server)
1. **ICLS alone.** Channel 15, ILS chosen, no radio call, 5 nm astern at 1,200 ft. Expected: needles. Wave off, come round: needles again.
   This settles ICLS. If there are none: re-send `ActivateICLS` and look again (dead beacon, cure A).
2. **ACLS alone.** Same pass, Link 4 336.0, ACL on, no call. Expected: self-test passes, no lock. Then INBOUND and a new pass: lock. Wave off, new
   pass without a call: no lock. Do it in Case III weather; repeat in Case I.
3. **Watch the tower during test 2, no new code.** Ask the hook once a second `{do="deckTaxi", mission, shipId, id}` with the player's id: it answers the
   tower's status and changes nothing unless the status is 6 (starting on deck; so only ask once airborne). Write down the status before the call, after it, at lock, after the wave-off.
   No status before the call proves "no record, no lock".
4. **The free try:** after a wave-off send `DeactivateACLS`, then `ActivateACLS`. Lock on the next pass?
5. **New code, home PC:** with no call, at 5 nm, `lockByACLS(id)`; if nothing, `setDeckStatus` with the numbers seen in test 3; then the same after a wave-off.
6. **F-14, separately:** ILS 15, carrier as datalink host on 336.0, no call, engage at 3 nm; wave off, again. Expected: works without a call.

## 6. The exact calls (second round; built, never run)
Visual C++ writes the whole signature into an exported name, so these are not guessed. What the functions DO inside is not readable.

| Call | `this` | Arguments | Signature | Effect |
|---|---|---|---|---|
| `void ACLS::lockByACLS(unsigned)` | ACLS object | aircraft id | certain | name only: G that it makes the lock, it could also only note one |
| `void ACLS::freeClient(unsigned)` | ACLS object | aircraft id | certain | name only: likely drops that aircraft |
| `void woATC::setClientStatus(ClientData&, ClientStatus, wMsg)` | the ship's tower | tower record, status, 4000 | certain | P Transport.dll calls it just so, with 4000 |

- **ACLS object**: pointer at tower+0x538. P: `controlSecondaryService` (1800d6dd0) hands exactly that to `ACLS::updateACLS`. The build also demands that
  its table is DCS's exported `ACLS` table, so a moved offset gives "no ACLS", not a crash. The tower comes from `shipTower()` as in the product.
- **Id**: P the tower's own key is the object id (`Unit.id_`), live-proven for statuses. Strong G for ACLS: same type, same class name `freeClient(id)`.
- **Tower record** (`ClientData`): P at map node +0x28, first number 0, +4 the id, +0x20 the status (`getInboundAircraft`, 1801482af).
- **Status call**: Flight.dll has `setClientStatusServer` and `setClientStatusClient` beside it, so `setClientStatus` most likely picks one, and the
  server's tells the clients. The hook's present `procSetClientStatus` looks like the receiving end: this server only. So for a player use the former.
- **A bolter in DCS's own code** (P, 1800d78c8): on tower message 22, an aircraft with status 27, or the one the LSO is working, is set to 19 (cleared);
  others, unless away (15), to 0. G: message 22 is "has left the deck". So DCS does put a bolter back to 19; a wave-off without touching was not found.
- **What would crash them** (G, all but the first guarded): an aircraft the tower has no record of (refused; `force` overrides, only on the home PC);
  an id of something gone; ACLS off; a wrong object; being called outside DCS's simulation thread (the hook's Eval is the same way the product's calls go).
  Not guardable: a state inside ACLS we cannot see. A crash handler would not help, DCS would go on with half-done data.

## 7. The test build
`acls.c` (the calls), `keys.h` (reads DCS's maps safely, tested by `test_keys.c`), `build.sh` -> `showacls.dll` = `../showsign.c` + `acls.c`; `acls.mjs` runs it.
Built and the local test passes. NOT uploaded, NOT run. `acls.mjs` refuses to start without `DCS_GRPC_HOST`, so it cannot hit the live server by default.

Steps (home PC first: own mission, CVN-72 with Link 4, ICLS, ACLS on; one player Hornet; the jet started on her deck, so that her tower knows it):
1. Put `showacls.dll` into `Scripts\SourceGround`, then `node acls.mjs watch` and leave it running. It reads only.
2. Fly a pass WITHOUT any call, then INBOUND and a pass with a lock, then a wave-off and a pass without a call. Note the times of ACL RDY / lock / loss.
   The log shows the tower's status, whether there is a record, and which ids the ACLS object holds. This alone may settle how it works.
3. New flight, no call, 5 to 6 nm astern, 1,200 ft, in line, ACL on: `node acls.mjs lock`. Lock in the jet? If yes: wave off, `unlock`, next pass `lock`.
4. If "no record": step 2 told whether INBOUND makes one. Then only on the home PC `lock force`; it may crash DCS.
5. If called but no lock: `landing 17`, and with no lock `19`, then `lock` again. Use the numbers seen in step 2 instead if they differ. `landing 0` at the end.
6. Same on the server with two Hornets, only after 3 or 5 worked and with the human's yes: does the second one's lock disturb the first?

## 8. In the product (origin/main fbb45d03)
Already there, to be reused, not built again:
- `tools/dcs-ground/native/deck.c` `shipTower`, `tower.c` `entryAt`/`towerStatusAt`, `deckStatus`, `deckSetStatus`: the tower and its records.
- `crc-sync/src/ship/measured/jet.js`: every second each jet's phase at the ship: DECK, AIR, PATTERN, FINAL, with `passed { touched }` (true = bolter or touch and go,
  false = wave-off) and `hasLanded` (trap). `ships/index.js` `jetsOf(ship)` gives unit, type, phase and place. This is when to lock and free; no new detection.
- `crc-sync/src/ground/hook.js` `onceEach`: one question once, answered (as `holdFinal`, `setApproach`), with a `hello` capability number.
- Nothing there touches ACLS, ICLS or Link 4 today.

New, small: in `deck.c` `deckAcls(shipId, id, isLocked)`; in `SourceGround.lua` `{do="deckAcls", mission, shipId, id, isLocked}` and `hello.acls = 1`;
in `hook.js` `canAcls()`/`setAcls()`; one file `ships/acls.js` on the `ships` ticker:
- **Which**: players only (the track has `player`), FA-18C_hornet, of the ship's side. Not AI, not the recovery tanker (AI, held by `final`), not the F-14 (own ACLS), until it is tried.
- **Lock**: phase FINAL and 6 nm or less behind her. FINAL begins at 10 nm and already asks for in line, slow, near or under the glidepath and sinking;
  a jet level at 1,200 ft is not sinking, so FINAL comes too late for a lock at 6 nm: the lock needs its own looser rule on the same measured place
  (behind her, within 5 degrees of the line, within 630 ft of 1,200 ft or of the glidepath: ED's own numbers). In Case I only in the groove, if it locks there at all.
- **Free**: `passed` (bolter, touch and go, wave-off), trap (phase DECK), or out of that window for some seconds; also when he leaves the jet. On the next pass it locks again by itself.
- **Whoever calls the AI himself** keeps DCS's own: never lock or free an aircraft whose tower status is already a landing one and not from us.
- **Several at once**: lock each in the window; G whether DCS holds more than one. If not, the nearest.
- Beside it the cheap re-send of TACAN, ICLS, Link 4 and ACLS (section 4 A), which needs the ship's channels in her facility file or read from the mission.
If only the status way works, the same file sends a status instead of a lock, and the AI's voice on 307.5 and held AI landings have to be checked first.
