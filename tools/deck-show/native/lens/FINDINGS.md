# What switches the carrier's lens (IFLOLS) on, and how a server can do it (read from the files, 2027-01-01)

Nothing was run against the server or mission. All addresses: `Transport.dll`, SHA-256 87d8b256..., the same file as on the server now.
P = proven from its code, S = seen live earlier, G = guess. Not readable (protected): Flight.dll (LSO logic), WorldGeneral.dll,
DCS_server.exe, edSupercarrier.dll. Assumed: the players' Transport.dll does the same as the server's copy.

## Answer
The lens is OFF unless the ship has an **inbound aircraft**. Each machine decides that for itself, on every control step of the ship.
A spectator alone is not one. A light mode other than automatic (-1) or recovery (2) also forces it off.

## 1. The switch
- P `woShip::controlFlightDeck` (1801422f0), end at 18014253e: `lens.enable( getInboundAircraft() != null && forcedMode is -1 or 2 )`.
  Called by `woShip::doControl`, no server check in front of it, so each client does it too.
- P `woShip::getInboundAircraft` (180147f20). The ship must be red or blue (not neutral). It looks for, in this order:
  1. a HUMAN's aircraft in the target list of the ship's own coalition (WorldGeneral `get_listHumanTargets`);
  2. any aircraft the ship's tower knows with status 18, 19, 20, 28, 29, 34 or 35 (landing statuses; this covers AI).
- P Conditions for both: aft of the ship's origin, and
  - recovery CASE 0/I: within 2778 m (1.5 nm), and no more than about 11.5 degrees to starboard of the line astern;
  - CASE II/III: within 37040 m (20 nm), anywhere in the aft half.
  Not checked there: height, speed, gear, hook, heading, time of day, ship's speed, ICLS, cockpit or outside view.
- G A human parked aft on the deck meets these numbers too; whether the human list holds parked aircraft is in the protected DLL.

## 2. What is drawn
- P `IFLOLS` object at `woShip+0x1af0`, vtable 1802ac1c8: +0x18 enable, +0x20 update, +0x28 glide slope, +0x30 cut, +0x38 datum/wave-off.
- P `enable(false)` (180240d90) writes 0 to 404, 405 and 151 every control step. `enable(true)` from off sets cut 0 and datum 0.5.
- P `update` (180240e90) runs from `woShip::renderUpdate`, does nothing while off, else writes each time:
  - 404 = cut value; 405 = datum value (0.5 = steady datums). Value exactly 1 = wave-off: alternates 0.75 / 1, twice a second;
  - 151 = the ball, worked out from the CURRENT CAMERA (`globalView`), any view: only within 20 degrees of the lens's axis and about
    2.3 to 4.7 degrees of elevation (3.5 basic angle, 1.7 coverage). Otherwise 0. So cut and datum do not depend on the camera, the ball does.

## 3. Why the live tests showed nothing
- P The green flash: `procCarrierLightsForcedMode` (180152a90), run on clients by net message 0x2a5, enables the lens at once for
  mode 2 or -1; the client's next control step finds no inbound aircraft and turns it off. (S: flash on launch -> recovery.)
- P `setOLSCutAndWaveOffLights` and `setOLSGlideslopeAngle` only write into the local object. No net send: clients never hear of it.
- P Draw arguments 404/405/151 set from outside are overwritten (lens on) or zeroed (lens off) by each machine itself.
- P The demo's launch lights (mode 1, `stage.mjs` default) keep the lens off even with an aircraft inbound.

## 4. What goes over the network
- P Lights mode: message 0x2a5, sent by `setCarrierLightsForcedMode` to all. No "same as before" check, so repeating a mode sends again.
- P Cut / wave-off: message 0x297, `{int station, int command, float value}`, sent by the exported
  `?receiveCommandFromStationHQ@woShip@@QEAAXAEBUStationHQCommandData@@@Z` (1801532a0) to all (peer 0) and to the local world.
  The receiver is `procCommandFromStationHQ` (180152ad0), with no check of who sent it. station 0 = LSO. Commands match ED's
  `SupercarrierActions.lua`: 1 = manual control (value > 0.1 on, else off), 2 = cut lights, 3 = wave-off lights.
  2 and 3 also set the LSO's manual override, on every machine. G: that stops DCS's own LSO from changing the lights; release it with command 1, value 0.
- P It does not enable the lens; section 1 still rules.
- P The ball is never sent. No message for the glide slope was found in this DLL.
- G The player's LSO station uses the same function. The function does nothing when a dispatcher flag is set (looks like track replay).
- G DCS's own wave-off comes from the LSO code in Flight.dll; who runs it and when is not readable.

## 5. Supercarrier ownership
- P The lens code asks for the plugin "Supercarrier" only to attach the on-screen lens overlay; without it that pointer stays empty and
  the lamps work the same. No other licence check in the lens path.

## 6. "Carrier/Lights/OLS Enabled"
- P A debug switch in `woShip::debugLights`, a variable inside one process, default 0. Of no use for players.

## 7. Ways to do it from the server
- A. Real traffic: mode 2 or -1 and an aircraft inbound as in section 1. The lens is steady by itself. Wave-off or cut is one 0x297 call;
  it stays until changed or until the lens goes off (then back to datum 0.5).
- B. No aircraft: repeat mode 2 faster than the ship's control step (period not found, in the protected DLL). Each repeat lights the
  lens until the next step: steady or flickering, only eyes can tell. Wave-off then has to be sent again after every repeat.
- C. G: give an AI aircraft astern one of the landing statuses. Not studied.

## 8. Cheapest tests
1. No new code, no aircraft, spectator aft of the ship. Repeat ten times a second for 15 s, through `s.trigger` of `stage.mjs`:
   `a_set_carrier_illumination_mode(<unitId>, 2) return 'done'`
   Expected: green datums lit, steady or flickering, not one flash. G: that the mission command sends again on an unchanged mode.
2. Steady lens: a player of the ship's coalition flies within 1.5 nm astern, mode 2. Every viewer should see the lens.
3. Then wave-off, with the lens on (new export in the DLL, `ship` as `shipOf()` gives it):
   `struct { int station, command; float value; } c = {0, 3, 1.0f}; receiveCommandFromStationHQ(ship, &c);`
   Off: `{0, 3, 0.5f}`. Cut on/off: `{0, 2, 1.0f}` / `{0, 2, 0.0f}`. At the end `{0, 1, 0.0f}`.
