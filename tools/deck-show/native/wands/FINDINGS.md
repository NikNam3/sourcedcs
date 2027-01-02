# Lit wands on the deck crew at night (read from the files, 2027-01-01)

Nothing was run, uploaded or changed on any server. Marks: **P** = proven from readable files or code, **S** = seen live earlier, **W** = public source, **G** = guess.
Files: `CoreMods/tech/USS_Nimitz/scripts/{common.xml, takeoff_logic.xml, GroundCrew.lua}`, `animator_logic.dll` (readable, SHA-256 fb3059ef...), names only from
`Flight.dll` (protected, not unpacked; it holds `wCarrierCrew`, `wTakeoffCrew`). Assumed: players have the same files.

## State (20:55 local): read this first
Sent live: crew event 0x1432 for the idle yellow-12, crew 0, events 6, 8 and 1. No crash, the owner saw nothing. **The event alone is not enough.** Next step: record what DCS sends in a real taxi, then send that for our man: section 10.

## Answer (20:15 local, after the first reads of the running server)
- **The man lit at 18:42Z was yellow-01, a taxi director, not catapult 2's.** DCS's own plan for a jet from spot 12 (`crew.lua`, takeoff task 12) is brown-0-11, yellow-01, yellow-00.
  The server's records of exactly these three changed at 18:41:18, 18:42:02 and 18:44:38. So DCS's taxi crew also serves an AI jet that taxis; each man of the plan is lit while he has his turn (S for yellow-01, G for the others).
- **Why "the server says lit, the player says unlit" (brown-2-4):** he was last changed at 17:01:32. The owner's client joined again at 17:49:07. Each machine switches the wands itself when the crew
  message arrives; the joining player gets the men's places, but evidently not this light. On the server his turn never ended (event still 6), so there he stays lit.
- **What is sent** (G, good evidence): `procMsgCrewNetEvent(crew, man, event)`, three small numbers. The server keeps the last event of each man at +0x948+0x28: **6 for the one lit man, 0 for all 49 others**.
  I found no "attachment changed" message, which fits that setting the wands on the server never reached a player. So the event message has to be sent.
- Ready: `showwands2.dll` and `deck-show/wandsend.mjs` send that message for a chosen yellow or brown man (section 9). Never run, not uploaded.
- Without any upload: let an AI jet taxi from the spot whose plan has the wanted man (section 9).

## 1. The script that does it (`common.xml`, the catapult crews' behaviour tree)
- P Part `SetNightModeAttachments` (line 447): asks the crew data `night_mode`. If true: wands shown, **argument 0 = 0 (unlit)**, the light in the hand off, arm pose `Night_Stick_ArmPose*`.
  If not: no wands at all. So "they carry something but it is not lit" = night mode on, crew idle. It is asked at the crew's start, when an aircraft is taken, and after a launch.
- P Who is lit when (only if `night_mode` is true):

| Point in the script | Lit | Line |
|---|---|---|
| Aircraft assigned + operation allowed, before the taxi signals | director, both, yellow | 124-129 |
| Nose gear work | green_nw, one, blue | 240 |
| Nose gear work over | green_nw off, later the director off | 259, 274 |
| Aircraft ready on the catapult (tower's client status >= 13) | shooter, green and red | 309 |
| Salute, until the aircraft has gone | all six | 323-338 |
| After the launch | all off | 376-395 |

- P The permission is checked BEFORE the director's light: `GC_ORDER_OPERATION_ALLOWED == true` (that order's name fits `set_operation_allowed`, S: nothing moves without it).
- P The aircraft need not be in the catapult's service box to get that far: "out of the box" only releases the neighbour catapult.
- P Gates before the light, in order: crew ready for a new jet; has a jet (`CheckLA`); not a "runway start"; permission; `night_mode`. All are values kept in Flight.dll: what it wants of a jet cannot be read.
- P Switching off comes only with the launch bar work, the salute's end or the next jet. Taking the jet away runs no "lights off" step in the script (G: unless Flight.dll restarts the script).
- P A jet taken away in the middle may leave the script waiting in the middle: it asks for a new jet only when "ready for a new jet" is true again, and that is set at the start of a round.
  G: so a crew used for such a test may ignore the next jet until the mission is loaded again. Catapult 2 had finished a whole launch before its failed test, so this does not explain 18:45Z.
- P After the light the director signs "unfold wings" and "taxi" and the script waits. With folded wings it cannot pass "Wait wing and white". Most of the crew stays;
  if the taxi state is "stop" the two whites and green_nw walk too. (Corrected: at catapults 1 and 2 the shooter's way in `crew.lua` has no points, he does not move. So he is no sign that the script has started.)
- G What makes `night_mode` true (sun height or clock) is in Flight.dll. No message, mission option or Lua that sets it was found. Not needed: it is on.

## 2. What a wand is
- P `GPUAttachment::set_arg` (animator_logic 180014570): argument 0 below 0 = hidden, 0 to 0.5 = shown unlit, **0.5 and more = lit**. Argument 1 = colour: 0-0.25 red/orange,
  0.25-0.5 yellow, 0.5-0.75 green, 0.75-1 blue. Argument 2 = size by distance. The light in the hand is a separate attachment, switched by `show_attachment`, range 0.8 m.
- P A lit wand stays lit until something switches it off; walking and signals do not touch it (they use other data).

## 3. What each machine decides, what is sent
- P `show_attachment`, `set_attachment_arg`, `set_override_animation` only change the local man. Calling them on the server shows players nothing by itself.
- P (names) Crew messages in Flight.dll: aircraft assigned (`procCrewAssignAircraft(uint, uchar, bool)`), crew state (`procSyncCrewState`, `procCrewSendFullState`), events (`procMsgCrewNetEvent`), walks and
  stop signs, a check that client and server have the same crew script (`procMsgCrewConfigHash`). None is a "show wand" or "play animation" message. `night_mode` is in the script's list of named values (`remap_table`).
- G Therefore each player's DCS runs the script itself from the sent aircraft, orders and values. S: a launch ordered this way was seen complete by a connected player.
- P Each man also has a record for the network (`NetMemberState`, +0x948) with a list "name -> 4 bytes". S (read live): the list holds only `angle` and `turn_angle`, the turn he was told. Not the attachments: the `write` test of section 7 is dead.
- So what reaches a player for the light is, as far as can be read, only: which jet the crew has, its orders and values. Not "light on".
- P No animation or signal name carries the light (S: our stop sign to a yellow shirt, wands off): `Night_Stick_ArmPose_L` is an arm pose only. Sending it by `sign` lights nothing.

## 4. The 26 yellow and brown men (taxi crew)
- P They have the same wands and yellow lights (GroundCrew.lua), but their script `takeoff_logic.xml` only walks. Their wands are switched in Flight.dll.
- G Lit while one of them directs a player's taxiing aircraft. This is explanation B above. `add_taxi_crew_client@woATC(aircraft, taxi point)` is the function that by its name gives an aircraft such a guide; not tried, its second argument is unknown.

## 5. Public
- W ED's news of 2022-04-22 announced night animations and light wands: https://www.digitalcombatsimulator.com/en/news/2022-04-22
- W Players reported wands missing though the glow was there after 2.9, and no wands at night on one mission (search summaries only, the forum refuses automatic reading; no ED answer found):
  https://forum.dcs.world/topic/336300-dcs-29-supercarrier-night-ops-deck-crew-has-no-light-wands/ ,
  https://forum.dcs.world/topic/336656-light-wands-invisible-in-vr-salute-command-doesnt-work/
  So if a test shows glow without wand, that is a fault of the player's DCS.

## 6. Other ways, all weaker
- P DCS ships the wand as a model of its own (`USS_Nimitz/Shapes/Light_Stick.EDM`, also `Torch.edm`), same arguments: lit needs argument 0 >= 0.5. No unit type uses them. A static starts at 0 = unlit, and
  `SetDrawArg` on a static is local to the server. G: so a lit one cannot be made from the server.
- P `M92 NF-2 LightOn` (Massun92 Asset Pack, on the server) is a light cart by its name. It lights the place, not a man. G: that it gives light in the game.
- A light carried beside a man by the hidden soldier (the show's way): possible in principle, but no small lit object was found.

## 7. Older tests (replaced by section 9), cheapest first (night, a player looking, nobody else launching)
Script: `/home/nklx/dev/personal/local-stack/deck-show/wandread.mjs` (only syntax-checked). It needs `showwands.dll` here (built, SHA-256 0dc9bc2f..., never run), which needs the go:
```sh
cd /home/nklx/dev/personal/local-stack/deck-show
sh push.sh put native/wands/showwands.dll "Scripts/SourceGround"
```
1. `node wandread.mjs look`. Reads only. Every man with L lit, u unlit, - hidden, * lamp on; the network record of one director and one yellow shirt.
   "u" on the directors: the server's copy follows the script, so the next steps can be read without eyes. "-" everywhere: the server does not keep it, only the player's eyes count.
2. `node wandread.mjs watch 300`, and in a second window `node launch-cat2.mjs`. Who turns L, and when? A director: A. A yellow one: B. This is a launch, but the known one.
3. `node wandread.mjs held 2`. An AI Hornet with engines running that is never told to taxi; catapult 2 gets it for 60 s. Ask the player two things: does the director give signs, are the wands lit?
   - Lit: **that is the way to light a director without a launch.** After 60 s the jet is taken back and the script watches 15 s more: still lit = he can be walked anywhere.
   - Signs but no light: the script runs, but his night value is false at that moment. No signs: the script was stopped by an earlier gate.
   - G: that the Hornet really stays parked with engines on. If it starts to taxi, press Ctrl+C: the script then takes the jet back and removes it.
4. `node wandread.mjs give 2`. The failed test again (parked jet), now with the men's moves and wands written down. Compare with 3.
5. Any man: only if step 1 shows entries in "net map" that look like the wands AND they differ between a lit and an unlit man in step 2.
   `node wandread.mjs write MAN ENTRY VALUE float --yes-write-memory`. Empty map, or no difference: this way is dead.

If 3 fails: only a jet that taxis lights him. Then light him during a real launch and walk him away before the launch bar work. G, and it spoils that launch.

## 8. What uploading and running showwands.dll does, and its risks
- **Upload:** one new file in the DCS server's `Scripts/SourceGround`. Nothing loads it by itself. No DCS file changes, nothing goes to players. Once loaded, Windows keeps the file locked until DCS restarts.
- **Loading (`look`, `watch`, `give`, `held`):** the same base code as `showsign.dll`, which has run there. The new parts read fixed places in the men's memory and call DCS's own "get" functions. They write nothing.
  Every read of memory is checked first, so a wrong place should give nonsense or "?", not a crash. Risk low, not zero: it is our own C code inside the server process, and a fault there stops DCS for everybody.
- **`give` and `held`** also switch the crew, as `dirlit.mjs` did. That catapult takes no player meanwhile, and its crew may stay stuck afterwards (section 1). Cure: load the mission again.
- **`write`** is the real risk. It overwrites one 4-byte value in a man's network record, marks him as changed so that DCS may send it to ALL players, and puts the old value back after 20 s.
  What the values mean is a guess. Possible: nothing; a man looks wrong; a server or player crash. Only with nobody else on the server, and never before step 1 has shown what the entries are.
- The places are right for one DLL version only (`animator_logic.dll` fb3059ef...). After any DCS update: do not use before checking again.
- Shooter, whites and greens: the script lights them only with a jet on the catapult.

## 9. The way for a chosen man: DCS's crew event message
**How it works**
- P `edCore.dll` is readable: DCS's list of messages can be asked for name, flags and count by number. So the message's number is looked up by its name or by the function that receives it, nothing is taken from the protected file.
- P The message is built and sent the way `Transport.dll` does it in `receiveCommandFromStationHQ` (the lens call that worked): number, ship, then the three numbers, to all players.
- G the order is crew, man, event; G event 6 switches the wands on. P the man's number is his own (brown-2-4 = 16, yellow-01 = 1), not his place in the list. The taxi crew's number is asked from DCS.

**Order**
1. `sh push.sh put native/wands/showwands2.dll "Scripts/SourceGround"` (a new name; the loaded one is locked).
2. `node wandsend.mjs look`. Reads only. Wanted: a message `...procMsgCrewNetEvent` and "taxi crew" not -1.
3. `node wandsend.mjs watch 300` beside `node launch-cat2.mjs`. Shows yellow-01's event number when he lights and when he goes dark, and which message was counted then. This proves or kills the guess, before anything is sent.
   G: the count covers messages the server itself handles; one it only sends may not be counted. Bytes per message should be 7 (ship 4, three numbers).
4. `node wandsend.mjs send yellow-01 6 --yes-send` (or the number seen in 3). If he lights: walk him, and send the "dark" number from 3 at the end.

**Without upload:** `node launch-cat2.mjs`, and when yellow-01 is lit stop that script with `kill <its process id>` (your own run only): it takes the jet away and frees the catapults by itself. G: his turn then never ends and he stays lit, as brown-2-4 did
on the server; then walk him. Other men by spot (plan: first yellow men, brown): 1: 01 00 02, 0-11 | 2: 04 00, 1-12 | 3: 05 08 07, 2-4 | 4: 12 08 09, 3-5 | 5: 04 01 02, 2-4 | 7: 06 08 | 9: 11 12 04 01 00 02 | 12: 01 00, 0-11 | 16: 13 14 07 09.

**Risks of `send`**
- It goes to ALL players' machines. A wrong crew or man number could upset or crash a player's DCS: first time with the owner alone, and only after step 3.
- The event may start more than the light (a sign, a turn), and may be undone by DCS's next order to that man. It works on those connected at that moment: send it again for a player who joins later.
- It fits `edCore.dll` of 2026-12-11 only; the code checks two addresses and refuses otherwise. 72 bytes of the server's memory per message are not given back.
- Catapult men: same message with their catapult's number would be the way, but their lights follow the script of section 1, so this is not offered.

## 10. What is missing beside the event, and how to get it (never run on the server)
**What the recorded taxi shows** (`wandwatch.log`, S):
- The jet is made at 19:36:27. At 19:36:28 brown-3-5 and yellow-04 change together: their task starts. Brown's wands light 10 s later. So something tells the crew "this jet, this task" before any event.
- Event numbers, read beside the jet's movement (G): 6 brown has the jet, 8 the yellow man has it, 1 come ahead, 2 turn, 7 hand over to the next man, 9 take over, 0 done (dark). Lit at 1, 2, 6, 7, 8, 9.
- yellow-12 had no task. G: the player's DCS drops an event for a man without one. That decides it in `Flight.dll`, which is protected, so it cannot be read.

**Messages that can carry the task** (P the names and value kinds, G their use), likeliest first:
1. `procSyncTakeoffCrewAddClient(number, small, small)`: jet, then probably spot or task, and crew or man.
2. `procMsgTakeoffCrewTaskState(text)`: the state of the task, maybe with the man whose turn it is.
3. `procCrewAssignAircraft(jet, crew, yes/no)`: known from the catapults, here with crew 0.
4. `procSyncTakeoffCrew(text)`, `procSyncCrewState(text)`, `procTakeoffCrewLockMember(small, small, yes/no)`.
It may also be that the three numbers of the event stand in another order than we sent. The recording shows that too.

**Tool:** `showwands3.dll` (`rec.c`) + `deck-show/wandrec.mjs`. It notes every crew message the server sends, byte for byte, and can send a note again with changed bytes.
Tested in Wine against the server's own `edCore.dll` with a stand-in network (`test.sh`): notes right, passes every message on, sends the same bytes, leaves the network object as it was.

**Order, one at a time**
1. Upload: `sh push.sh put native/wands/showwands3.dll "Scripts/SourceGround"`, then `node wandrec.mjs look`. Wanted: `procMsgCrewNetEvent` as 1432 and the names above.
2. `node wandrec.mjs record taxi.jsonl 200 --yes-record`, and when it says "recording 1" start `node taxi.mjs`. The owner says whether yellow-04 is lit on HIS screen. Must end with "recording 0"; if not: `node wandrec.mjs stop`.
3. Jet gone, yellow-04 dark and idle. A parked jet must be there for its number. `node wandrec.mjs again taxi.jsonl <task notes>:<place>=<jet> <his event 8>` without, then with `--yes-send`. Numbers are written high byte first: 17007105 = 01038201.
4. Lit: leave out one note after the other until he stays dark. That gives the shortest list.
5. Same list with another man's number. If only men of the task's plan light, choose the task (`takeoff_tasks` in `crew.lua`) that has our man: every yellow and brown man is in one.
6. Then a walking man, then the player's jet instead of the parked one. To switch off: his event 0.

**Why not DCS's own director logic:** `add_taxi_crew_client` takes a taxi point, not a man; DCS picks the man by the parking spot and walks him itself, against our walking. So sending to the players only is the better way.

**Risks**
- Recording: the server's network object points to our copy of its table while it runs. A fault there stops the server for everybody. DCS closing the mission while recording is untested.
- Sending: goes to every player. A task message with a wrong jet or task number can crash a player's DCS more easily than the event did: owner alone.
- The server does not know of our task. Its next real taxi may clash with it: use men no AI jet needs just then.
- With a player's own jet the task may bring up DCS's taxi help on his screen. Hence the parked jet first.
- A player who joins later sees nothing until it is sent again.
