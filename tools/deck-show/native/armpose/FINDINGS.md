# Arm poses for walking deck crew (read from files, 2027-01-01)

Nothing was run, uploaded or changed on any server. **P** = proven from readable code or files, **S** = seen live earlier, **W** = public source, **G** = guess.
Read: `animator_logic.dll` (fb3059ef...), `animator.dll` (4e680302..., new, readable), `Bazar/shaders/animator/*`, Nimitz `GroundCrew.lua`, `common.xml`, `takeoff_logic.xml`, `crew.lua`.
`Flight.dll` is protected (only its names read); the animation files (`animations.edce`) are encrypted and were left alone. Assumed: players have the same files (DCS compares a hash of the crew setup, by its names).

## Answer
- No way was found to send an arm pose to ANY chosen walking man. In the code that can be read, the pose laid over a walk comes only from each player's own copy.
- But some men have such a pose at every player already, and keep it on our walks. Use those:
  - **Day and night: the 4 men `green_hbb`** (one per catapult). One arm held for the holdback bar, with that bar in the hand. Catapult 1: RIGHT arm; 2, 3, 4: LEFT arm.
  - **Only in night mode: the other 20 catapult men**, with unlit wands in the hand: `director` and `shooter` BOTH arms (8 men), `white1` left, `white2` right, `green_nw` left at catapult 1, right at 2-4.
- So the tow bar crew by day is up to four green shirts, each with his held hand towards the bar: the right-hand man on its left side, left-hand men on its right.
- Open: how the pose LOOKS (height of the hand). The names say "arm pose", the picture is in the encrypted files. Test 1 answers it.

## 1. How DCS lays an arm pose over a walk
- P Each animation has a kind: 0 whole body, 1 gesture, 2 additive, 3 "override": shown only on the bones of its mask, over whatever else plays (`_load_overrides`, `get_override`, `animation_compute_core.hlsl`).
- P A man's model holds ONE such override (`CharacterModelCookie` +0x270, flag +0x27c). Start of a walk (`_move_animation`), end of a walk and every sign (`_schedule_stopping_animation`) copy it onto each animation they start.
  So it stays on through walking, standing, and our "bs_move" run look.
- P The walk code always plays `bs_move_start`, `bs_move`, `idle`. No walk order carries an animation name.

## 2. Who gets it, and from where
- P `GroundCrew.lua` 418-421 gives member 5 of each catapult crew `override_animation = Holdbar_ArmPose_R/L`; the man's constructor in `animator_logic.dll` applies it. Every machine that loads the crew does this itself, nothing is sent.
- P `common.xml`: line 23 puts it on again and shows the bar at the start; 225 and 287 take it off once he sets the bar at a jet; 412 puts it back after he picks it up.
  At night 338/391: another pose for the salute, then off. So use these men only when no launch is going on at that catapult, and not between set-up and pick-up.
- P Lines 447-468: in night mode the script also poses the other five. By day it removes theirs (487-491), but not the holdback man's.
- P The 26 yellow/brown men (`takeoff_logic.xml`): no override anywhere. They never have a pose.
- G That each player's DCS runs `common.xml` itself. S supports it: a launch ordered by us was complete at a player.

## 3. What is sent, and why it does not help for other men
| Sent | Holds | Arm pose? |
|---|---|---|
| walk start (`procCrewMoveMember`) | crew, man, time, two sets of 4 numbers | P no name in it |
| walk end, our signs (`procCrewMoveMemberStopAnim`) | time, animation name, heading, speed | see below |
| final place, positions | numbers | P no |
| crew state, events (`procSyncCrewState`, `procMsgCrewNetEvent`: three small numbers) | unreadable | G script values, not poses |
| `NetMemberState` (+0x948, a list name -> 4 bytes) | filled in Flight.dll | G unknown; test 4 reads it |
| `CharacterModelCookie::serialize_state` | does include the override | G who calls it was not found; probably a way to feed other screens, not players |

Naming an arm pose in the walk-end message:
- P The player's DCS plays it as an ordinary whole-body animation and sets no mask; the kind "override" has no branch of its own in the shader. Then `idle` follows. On a WALKING man the legs therefore stop and he slides.
- P A name of kind "gesture" gets no mask either (mask number -1), so it should show nothing (G: reading outside the table gives 0).
- G On a STANDING man an arm pose name may look right (arm up, body still) or wrong (file may hold only the arm). Test 4, `named`.
- A walk WITH raised arms under its own name would work like "bs_move" (0.62 s resend). Whether one exists is unknown: the list of names is encrypted on disk, but the running server has it. Test 4, `anims`, prints it.

Names found in readable files: `idle`/`Idle`, `bs_move`, `bs_move_start`, `bs_move_stop_ls`, `bs_move_stop_rs`, `Holdbar_ArmPose_L/R`, `Holdbar_SetUp_L/R`, `Holdbar_PickUp_L/R`, `Night_Stick_ArmPose`, `_L`, `_R`,
`NoseGearOperation(1,2)_L/R`, `CrouchM_Loop`, `CrouchU_Loop`, `CrouchM_SignOk(2)`, `CrouchU_SignOk(2)`, `Sign_Ok_R`, `Sign_TaxiFwd(_L,_R)`, `Sign_SetBrakes`, `Sign_UnfoldWings`, `sign_unfoldwings_short`, `Sign_LowerLaunchBar`, `Sign_RaiseLaunchBar`, `Sign_PointL/R`, `Sign_CatapultLaunch_L/R`, `Sign_Launch_*`.
None is a carrying or pushing walk.

- W Two web searches found nothing on these names and nothing on posing the crew. ED's 2022-04-22 news announced the night animations and wands: https://www.digitalcombatsimulator.com/en/news/2022-04-22

## 4. Tests, cheapest first (not while anybody launches; the catapult crews are off meanwhile)
1. **Look at the four, no new DLL.** From `deck-show/`: `node native/armpose/carry.mjs look`. They line up aft and walk 12 m. Expected left to right: three left arms, one right arm, a short bar in the hand.
   Judge: is the hand low enough for a tow bar? If one walks without a pose, his script has taken it off: pick another.
2. **Carry, no new DLL:** `node native/armpose/carry.mjs bar LLLR` (the row as seen in test 1). The bar follows the first man, so he moves first. Side and hand distances (0.45 m, 1.2 m ahead) are guesses to tune.
3. **By night:** two `director`/`shooter` men, both arms held, walked behind or beside the bar. Same script with other names. Only if they really carry wands at that moment (S: idle catapult crew had unlit wands).
4. **With `showarm.dll`** (built here, never run, needs the go to upload). Load as `S.f9` like the other DLLs (`luaopen_trial`). The first two only read:
   - `S.f9.anims(ship, man, 0)`: all animation names with kind and mask. Look for a second walk, or a whole-body walk with arms. This decides whether "any man" is possible.
   - `S.f9.hands(ship, man)`: the pose on the SERVER's copy and where both hands are, in metres from the man. Run it on a `green_hbb` and on a `director` at night: gives the hand height and the side distance without guessing. G that the axes are as expected.
   - `S.f9.named(ship, man, g, 1, 0, 8, 1)`: sends an arm pose name to a STANDING man (g: 0 Holdbar L, 1 Holdbar R, 2 both sticks, 3 stick L, 4 stick R, ...). It refuses a walking man.
   - `wands.c`'s `wands(ship, man)` on a `green_hbb`: if its "net map" has an entry for the pose, that is a new way for any man. Empty: that way is dead.

## 5. Limits and risks
- At most four posed men by day, all in green; only one arm each. Two arms by day: not found.
- The holdback bar stays in the hand and cannot be hidden from the server by anything found.
- While they are at the bar, no catapult can launch a jet properly. `carry.mjs` switches the crews on again at the end; it does not give back a jet that was assigned before.
- `armpose.c` reads DCS memory at fixed places: only for the two DLL versions above.
