# Moving an AI helicopter (read from files, 2027-01-01)

Nothing was uploaded to or run on any server. **P** = proven from readable code, **S** = seen live earlier (aeroplanes only), **G** = guess.
Read: `ground-trial/dll/AIFM.dll` (SHA-256 f8fd7a1a...). The classes of the unit itself are in ED's protected files, which were not unpacked. `FMBase.dll`, which does the step, is not among our copies.

## Answer
- P A helicopter's AI flight model is `EagleFM::AIFM::AIHelicopterFM`. It is not the aeroplane's `woAIPlane`, so `aircraftNudge` is right to refuse it.
- P It points to an `EagleFM::DynamicBody`. The place, the speed and the step are there:

| Where | What | From |
|---|---|---|
| physics +0x18 | its owner (`IwoLA`) | constructor, `doSimulate` |
| physics +0x20 | -> DynamicBody (0x378 bytes) | `getDynamicBody` |
| physics +0x158 | freeze: 0 free, 1 everything is worked out but the body is not moved, 2 nothing runs | `getFreeze`, both `doSimulate` |
| body +0x28 | place, three doubles, x y z as in DCS | `getPosition` |
| body +0x40 | speed in the world, three doubles | `getVelocity_w` |

- G The SH-60B uses this class, and its step starts from body +0x28. The first is likely (the class is made for DCS's AI helicopters), the second very likely: all of AIFM.dll reads the place there, but the code that does the step is in FMBase.dll. `probe` answers the first, `test` the second.
- G How the unit points to its physics. So the DLL searches for it, by class, at most two pointers away.
- P `setPositionState(place, speed, yaw, pitch, roll)` is DCS's own way to set all of it at once. It is the second way, if writing the place alone does nothing.

## Do attitude and speed matter?
- P Speed: it is a state of its own, kept in the body. Moving the place does not change it. G So with the nudge alone its pilot's own movement goes on underneath, and it may touch down with a speed against the deck. `--pace` writes the speed that fits our path.
- P Attitude: kept apart from the place as well. It is left to DCS. G To keep it level, `helo.mjs` gives its pilot a route along with the ship at her speed, and not the "Land" task: that one aims at a place on the map the ship sails away from, and would tilt it.
- P `setFreeze(1)` stops the movement while the rotor is still worked out. `--hold` uses it once it is down. G That DCS does not set it back.

## showhelo.dll (`luaopen_showhelo`)
- `open()` 0 0 when DCS is as it was read. The offsets come from AIFM.dll's own functions at run time; if those look different after an update, it says so and only the search works.
- Read only: `probe(id)`, `watch(id, metres)`, `state(id)`, `pose(id)`.
- Writing: `nudge(id,dx,dy,dz)`, `pace(id,vx,vy,vz)`, `freeze(id,0|1)`, `put(id,dx,dy,dz,vx,vy,vz)`. Each answers true, or false and why.
- Guards, looked at again in every call: it was probed; it is the same unit; the way and the class at its end are the same; the place there is within 10 m of where the helicopter is seen; at most 0.5 m each way and 60 m/s; exactly one physics fitted.
- `choose(id, number, ...)`: if the class is another one, places of the probe's list can be written instead. An aeroplane needed two of them together, doubles and floats, for the height (S).
- Tested: `test.sh`, in Wine, with the real AIFM.dll mapped and a made-up helicopter. `helo.mjs` was run against a toy ship and helicopter only.

## Running it (each step needs the owner's yes)
```
cd /home/nklx/dev/personal/local-stack/deck-show
sh push.sh put native/helo/showhelo.dll Scripts/SourceGround
cd native/helo
node helo.mjs probe
node helo.mjs test            # if nothing moves: node helo.mjs test --put
node helo.mjs guide           # then with --pace, then --pace --hold
```
Needs the tunnel (`ground-trial/tunnel.sh`). A loaded DLL cannot be overwritten in DCS: `sh build.sh showhelo2`, and the new name in `helo.mjs`.

## Risks
- Writing into DCS's memory can crash the server with everybody on it. The guards make it unlikely, not impossible: the class and the place are checked, the thread is not. The aeroplane's nudge runs from the same hook (S).
- `--put` and `--hold` call DCS's own code from the hook: more risk than the plain nudge. Only if needed.
- `probe` may hold the simulation once for some tens of milliseconds (G, at most 60,000 small reads).
- The helicopter can touch jets or people on the deck: keep elevator 3 and the way in from the right clear.
- After the 25 s it is removed on the deck. If the script is killed, the hook stops moving it after 12 s, but the helicopter stays: delete group `SHOW-g`.
- Deck height 21.6 is from `guide.mjs`; whether the SH-60B's own middle is so high when its wheels are on deck is not checked.
