# Strip commands

Everything the command line of the STRIPS panel takes. The words are crc-sync's grammar (`crc-sync/src/flight/grammar/`);
`crc-sync/tests/strip-commands-doc.test.mjs` runs every example here through it.

## The five rules

Say who, then what.

1. **A value alone is the instruction.** `240` altitude, `L090` heading, `S210` speed, `KEMER` direct, `AP` contact approach.
2. **Otherwise the verb, then its object.** `C LTAG`, `T A 05`, `H KEMER`. A runway clearance always has its verb: `05` alone clears nobody.
3. **`@` is where or when.** `120 @KEMER`, `AP @KEMER`, `REL @1230`.
4. **`X` cancels what comes after it.** `X TO`, `X ILS`, `X FLW`.
5. **`E` is expect, `R` is report.** `E 240`, `R KEMER`.

Altitudes are hundreds of feet with three digits (`060` is 6,000 ft), times are four digits Zulu in game time, headings are
three digits. Where a command takes a runway, leave it out when the flight already has one; with none you are asked which.

On a simulated flight what its pilot cannot do is refused ("the simulated pilot cannot do that"): SID and STAR, VFR, the
pattern, following and joining another flight. An approach (`TAC`, `ILS`, `LOC`), a full-stop landing and a go-around only the pilot of a flight that is to land at
that field takes.

Type three letters of what you mean and the list offers the word for it: `mis` finds `MA`, missed approach.

## Keys

| Key | What it does |
|---|---|
| Enter | sends the line |
| Space, on an empty line | the next thing that waits: goes to the strip, accepts the offer, takes the check-in |
| Tab, Shift+Tab | through the suggestions while typing |
| Up, Down | on an empty line from strip to strip, else through the suggestions |
| Ctrl+Z, on an empty line | undoes the last entry on the selected strip |
| Esc | clears the line, then the selection |

## Which strip

| Type | What it does |
|---|---|
| `V11` or `VIPER11` | selects the strip |
| `V11 240` | enters on that strip and selects it |
| `240` | enters on the selected strip |
| `V11 L090 060 S210` | several at once, see below |

## Several actions on one line

One call is one line. Type the actions one after the other, with a space between them.

| Line | What it does |
|---|---|
| `L090 060 S210` | left 090, maintain 6,000, speed 210 |
| `C SID 060 E 240 10M GC` | cleared as filed, climb via the SID to 6,000, expect 24,000 ten minutes after departure, contact ground |
| `L090 ILS 05 030` | left 090 to the final, cleared ILS 05, maintain 3,000 until established |
| `GA 030 L090 AP` | go around, climb to 3,000, left 090, contact approach |
| `T A B 05 LC` | taxi A, B to runway 05, contact tower |
| `060 S210 CW LC` | both approved by the tower |

- All or nothing: when one is refused the message names it, nothing is entered, and the line stays.
- Ctrl+Z takes the whole line back.
- They count from left to right, so the handoff goes last.
- No action may take back an earlier one: `S210 S250` and `ILS 05 L090` are refused.
- An altitude with a crossing (`120 @KEMER 060`) and a speed with an approach (`S180 ILS 05`) both stay, in either order.
- `R` and `CO` take everything behind them, so they go last.
- A runway's own words (`05 HFR`) stay one to a line.

## Clearance and release

| Command | What it does |
|---|---|
| `C` | cleared as filed; a simulated pilot reads back where to and the strip's code, and asks for an altitude when the strip has none |
| `C VIA KEMER ERGEP` | cleared via this route |
| `C LTAG` | clearance limit: an airport, also the destination |
| `C KEMER` | clearance limit: a fix |
| `REL` | released |
| `REL @1230` | released, not before 1230 |
| `VOID 1245` | released, void if not off by 1245 |
| `HFR 10M` | held for release, about 10 minutes |
| `05 HFR` | every departure off runway 05 needs a release |
| `05 X HFR` | departures off runway 05 are released by themselves |

`REL`, `VOID` and `HFR` are approach's. At a field without a tower add them to the clearance: `C REL`,
`C REL VOID 1245`, `C REL @1230`, `C HFR 10M` (a hold names its expected delay).

## Handoff and frequency

| Command | What it does |
|---|---|
| `AP` | on a handoff route: offers the flight, and the pilot is sent over once it is accepted (after a go-around too). Behind `TO 05` a simulated pilot calls once it is up. Without a route: contact approach, no handoff. The word's tooltip says which |
| `AP @KEMER` | the same, at a fix (or `@240` an altitude, `@1230` a time) |
| `LC SFA` | to the tower on a single-frequency approach |
| `ADV` | change to advisory frequency |
| `MON LC` | monitor tower |
| `CI` | the aircraft called you, sent to you or not |
| `HO LTAA15L` | offers the flight, the frequency stays until you type `LTAA15L` (before or after the accept); another Center's sector once it is the next airspace on the track, 60 NM ahead or less; a sector of your own Center also by its number, `HO 15L` (so behind `FC`, `MON` and `PO` too) |
| `HO LTAA15L @KEMER` | the same, control moves at the fix |
| `HO LTAA15L NR` | the same, not released for turns or altitude |
| `PU` | takes control of a flight nobody controls |
| `UN` | unable, to what you were asked |
| `SB` | stand by, to what you were asked |

Working several Positions of a field, you need no handoff to yourself on the ground: `T`, `W` and `TO` take the flight over from your other Position.

## Ground and runway

| Command | What it does |
|---|---|
| `T A B 05` | taxi via A, B, hold short of 05 |
| `T B A PRK 71` | taxi via B, A and park on stand 71; a simulated pilot that has landed takes one that is free and big enough |
| `HS 05` | hold short of 05 |
| `CR 05` | cross 05; of several on the way, one at a time |
| `HP` | hold position |
| `X HP` | continue taxiing |
| `W 05` | line up and wait |
| `W 05 @B2` | the same, at intersection B2 |
| `TO 05` | cleared for takeoff |
| `X TO` | cancels the takeoff clearance |
| `AB` | airborne, when the radar did not see it; at a field without a tower the pilot's call, by whoever gave the clearance |
| `LD 05` | cleared to land |
| `TG 05` | cleared touch-and-go |
| `SG 05` | cleared stop-and-go |
| `LA 05` | cleared low approach |
| `LA 05 RSTR` | the same, altitude restricted |
| `OPT 05` | cleared for the option |
| `CONT 05` | continue |
| `LND` | landed, when the radar did not see it |
| `PRK` | parked; after a landing the strip goes |
| `05 CLSD` | runway closed |
| `05 OPEN` | runway open |
| `05 WORKS` | runway suspended for works |
| `05 INSP` | runway suspended for an inspection |
| `05 USE` | runway 05 in use, arrivals and departures |
| `05 USE ILS` | the same, with the ILS approach in use (also `TAC`, `VA`, `PA`, `SA`, `CT`, …) |
| `05 ARR` | runway 05 in use for arrivals (`05 ARR ILS`: with the approach) |
| `05 DEP` | runway 05 in use for departures |
| `05 X USE` | runway 05 out of use |

## Altitude

| Command | What it does |
|---|---|
| `240` | climb or descend and maintain |
| `200B240` | block, 20,000 to 24,000 ft |
| `120 @KEMER` | cross KEMER at 12,000 ft; `120A` at or above, `120B` at or below |
| `E 240` | expect 24,000 ft; when is added behind it: `10M` after departure, `@KEMER` or `@1230`. On the ground without one it is `10M` |
| `X E` | no longer expected; it also goes when that altitude is assigned |
| `X ALT` | resume appropriate VFR altitudes: a VFR flight picks its own again, the strip says `VFR` |
| `CRZ 120` | cruise |
| `PD 100` | at pilot's discretion |
| `SID` | climb via the SID; `SID 230` with a top |
| `STAR` | descend via the STAR; `STAR 110` with a bottom |
| `VFRC 065` | VFR climb or descent to 6,500 ft |
| `OTP 085` | VFR-on-top |

## Heading, route, approach

| Command | What it does |
|---|---|
| `KEMER` | direct |
| `VIA KEMER ERGEP` | new route |
| `H090` | fly heading 090 |
| `L090` | turn left heading 090 |
| `R090` | turn right heading 090; any heading can carry an altitude, `R090 060` |
| `RH` | runway heading |
| `RON` | resume own navigation |
| `H KEMER N 10NM EFC 1230` | hold north of KEMER, 10 mile legs, expect further clearance 1230; `L` for left turns, `NDE` for no delay expected |
| `ILS 05` | cleared ILS approach |
| `ILS 05 030` | the same, maintain 3,000 ft until established |
| `VA 05` | cleared visual approach |
| `PA 05` | this will be a PAR approach to 05 (a radar approach is announced, not cleared: an assigned speed stays) |
| `TAC 05` | cleared TACAN approach |
| `HI TAC 05` | cleared high TACAN approach: the chart has a high and a low one, so say which; `LO TAC 05` the low one. On vectors to final `TAC 05` is enough |
| `LO LOC 05` | cleared low localizer approach |
| `X ILS` | cancels the approach clearance |
| `MA` | missed approach |
| `CO RWY HDG 030` | climb-out instructions for after a low approach or touch-and-go, free text; the approach clearance stays, so `GA`, `MA` and `X ILS` still work |

The other approaches: `LOC` localizer, `SA` surveillance, `CT` contact, `RNAV`, `GPS`, `NDB`, `VR` VOR, `BC` back course, `FMS`. Behind the runway `SI`
is straight-in, `CIR` circling, `SS` sidestep.

## PAR

The approach values are the runway's, typed on its line by the PAR. Each is the facility file's until set.

| Command | What it does |
|---|---|
| `BD` | begin descent: on the glidepath, no altitude assigned until the next one |
| `05 GPA 3.06` | glidepath angle 3.06° |
| `05 TCH 50` | threshold crossing height 50 ft |
| `05 DH 200` | decision height 200 ft (DA is TDZE plus DH) |
| `05 TDZE 238` | touchdown zone elevation 238 ft |
| `05 X GPA` | back to the file's value; `X TCH`, `X DH`, `X TDZE` the same |

On a PAR or surveillance approach the final controller gets the tower's clearance by landline and types it on the strip:
`LD 05`, `TG 05` or `LA 05`, for the approach's runway only. The PAR panel sends the values as these same lines.

## Say again

`SAY`, alone on its line, or "Say again" in the strip's `⋯` menu: a simulated pilot repeats its last call on your
frequency, word for word (P/CG SAY AGAIN). Nothing on the strip changes.

## Ship

The ship's words and her catapults', each on the ship or the catapult it is for. The ship's panels send these same lines.

| Command | What it does |
|---|---|
| `CVN72 WIN LAUNCH 1400 15M E1` | a window for launching at 1400, 15 minutes long, event 1; without a time as soon as possible, without minutes the usual length |
| `CVN72 WIN RECOVERY 1420 E1` | a window for landing; it starts after the launch of the same event |
| `CVN72 WIN BOTH` | a window for both at once: catapults 1 and 2 launch while others land |
| `CVN72 CHG W2 1430 25M` | window 2 at 1430, 25 minutes long; one of the two is enough |
| `CVN72 CHG W2 T2` | two recovery tankers for window 2; `T0` none. `T` also stands behind `WIN RECOVERY`; without it one |
| `CVN72 CLOSE W1` | closes the open window early |
| `CVN72 CLOSE W1 CFM` | the same although jets are waiting for it |
| `CVN72 X WIN W2` | takes window 2 out |
| `CVN72 PREP` | prepares the landing area; secures the catapults it crosses |
| `CVN72 RDY` | landing area ready |
| `CVN72 FOUL 5` | landing area foul, about 5 minutes |
| `CVN72 MINWIND 25` | at least 25 knots down the landing area |
| `CVN72 CASE 3` | Case III recovery |
| `CVN72 LCASE 1` | Case I launch |
| `CVN72 LIGHTS LAUNCH` | the deck lights for a launch; also `OFF`, `NAV`, `RECOVERY`, and `AUTO` (by themselves) |
| `CVN72 MRAD 170` | marshal radial 170 |
| `CVN72 X MRAD` | marshal radial follows the ship again |
| `CVN72 DRAD 020` | departure radial 020 |
| `CVN72 X DRAD` | no departure radial |
| `CVN72 DIV LTAG` | Incirlik is a divert field |
| `CVN72 X DIV LTAG` | no more |
| `CVN72 HELM 020/18` | steer by hand: course 020 true, 18 knots; one of the two is enough, `020` or `/18` |
| `CVN72 HELM 020 CFM` | the same although the deck is open or a jet is on approach |
| `CVN72 X HELM` | the planner steers again |
| `CVN72 FORM COLUMN` | that formation, from the file or a saved one |
| `CVN72 STN DDG1 325/5.9` | that escort 325 degrees right of the course for flying, 5.9 NM away |
| `CVN72 STN DDG1 325/5.9 DDG2 180/5` | the same for several at once |
| `CVN72 GUARD DDG1` | plane guard |
| `CVN72 X GUARD` | no plane guard |
| `CVN72 SAVE NIGHT` | keeps the formation as ordered now under a name, also into the next mission |
| `CVN72 X SAVE NIGHT` | deletes it |
| `CVN72 DELTA 6` | everybody waiting waits 6 minutes longer |
| `CAT3 LCH` | catapult 3 launches |
| `CAT3 SEC` | catapult 3 secured |

The cold jets on her flight deck, by their side numbers. The tow, the elevators and the respots need `deckPlan` in the facility file; only HANDLER types them.

| Command | What it does |
|---|---|
| `CVN72 TOW 403 BS1` | towed to that parking place |
| `CVN72 TOW 403 122/15/229` | the same by hand: 122 m ahead of her middle, 15 m right of it, its nose 229 degrees from the bow |
| `CVN72 TOWSTOP 403` | stands where it is; its tow is over |
| `CVN72 TURN 403 90` | turns on the spot |
| `CVN72 LOWER 403` | to the nearest free elevator and below |
| `CVN72 RAISE 403` | up on a free elevator |
| `CVN72 AWAY 403` | off the deck at once: a player waits for its spot |
| `CVN72 SPARE 403` | ready for a pilot whose jet breaks; `X SPARE` |
| `CVN72 DOWN 403` | broken, below first; `X DOWN` |
| `CVN72 RESPOT RECOVERY` | the deck is set for a recovery; `LAUNCH`, `BOTH` |
| `CVN72 DECK AUTO` | the system sets the deck for the next window; HANDLER may still tow |
| `CVN72 DECK HAND` | only HANDLER moves jets |
| `CVN72 FIRST 403` | its tow, fuel and weapons come before all other planned work; `X FIRST 403` |
| `CVN72 FODWALK` | everybody walks the deck once nothing launches or lands; `X FODWALK` |
| `CVN72 REMOVE 304` | the pilot of 304 on deck is warned, and a minute later the aircraft is taken off the deck; `X REMOVE 304` |
| `CVN72 AGAIN 304` | the crew lets go of the pilot of 304 and begins anew from where he stands |

## Aircraft at the ship

On the aircraft's row, here the one with side number 405. The ship's panels send these same lines.

| Command | What it does |
|---|---|
| `405 LINK ROMAN11` | flies as that flight; one she waits for and does not see on radar becomes this jet |
| `405 X LINK` | flies as no flight |
| `405 SIDE 406` | its side number |
| `405 CS CHEVY11` | its flight's callsign; a filed plan with that callsign becomes its flight |
| `405 LIST` | on the launch list |
| `405 X LIST` | off the launch list |
| `405 EVT 4` | launches in event 4 |
| `405 ORD 3` | third to launch |
| `405 CAT 2` | launches from catapult 2 |
| `405 HOLD` | the others launch first |
| `405 X HOLD` | launches in its turn again |
| `405 UP` | up and ready |
| `405 DOWN` | not ready, its catapult is free |
| `405 TAXI` | told to taxi to its catapult |
| `405 POPEYE` | in cloud at the top of its climb |
| `405 ONTOP` | above the clouds |
| `405 KILO` | ready for its mission |
| `405 SWEET` | identified as friendly |
| `405 CKIN 5.5` | checked in with 5,500 pounds of fuel; the fuel may be left out |
| `405 FUEL 4.1` | 4,100 pounds of fuel |
| `405 EAT 26 A` | approach time at minute 26 (or `EAT 1426`), approach A; the approach may be left out |
| `405 ESTB` | established in the holding pattern |
| `405 COMM` | commencing the approach |
| `405 X COMM` | back to the holding pattern |
| `405 WO` | wave off |
| `405 SPIN` | climbs and goes round again |
| `405 ZONE` | cleared into the ship's zone |
| `405 HOOKUP` | touch and goes |
| `405 HOOKDN` | arrested landing |
| `405 AGAIN` | lands and launches again |
| `405 X AGAIN` | lands and stays |
| `405 BINGO` | goes to its divert field |
| `405 SOUR` | a recovery tanker whose hose does not work |

## Speed

| Command | What it does |
|---|---|
| `S250` | 250 knots; `S250+` or greater, `S250-` or less |
| `M82` | Mach .82 |
| `S180 @5` | 180 knots until a 5 mile final, 5 to 60; there it ends by itself. With an approach in one line: `S180 @5 ILS 05` |
| `X S` | resume normal speed |

## Pattern

| Command | What it does |
|---|---|
| `DOWNWIND` | enter or fly that leg: `UPWIND`, `CROSSWIND`, `DOWNWIND`, `BASE`, `FINAL`, `INITIAL`, `BREAK`, `HIGHKEY`, `LOWKEY` |
| `#2` | number two to land |
| `CL` | closed traffic |
| `GA` | go around |
| `R KEMER` | report that point |
| `R ESTABLISHED` | report established on the approach: on the final course, past its first fix on the chart; the only report a simulated pilot makes |

## Radar and flight rules

| Command | What it does |
|---|---|
| `RC` | radar contact |
| `X RC` | radar service terminated |
| `IFR` | now IFR; a flight with no plan takes its callsign's filed plan |
| `X IFR` | IFR cancelled; before the clearance it cancels the filed plan |
| `INIT` | reported initial |
| `SVFR` | special VFR |
| `X SVFR` | special VFR ended |
| `FF` | flight following, with a beacon code when the flight has none; the strip shows it |
| `X FF` | flight following terminated; its code is given back (squawk VFR) |
| `DUE` | proceeds with due regard: nobody separates it any more; not within 12 NM of a coast |
| `X DUE` | with ATC again |
| `ROS` | remain outside and stand by |
| `X ROS` | may enter after all |

## With other flights and positions

Inside a command the other callsign is typed in full. With only one such flight, `X` needs no callsign.

| Command | What it does |
|---|---|
| `PO AP` | point out to approach |
| `VS COLT21 T` | visual separation from that flight, by the tower; `P` by the pilot |
| `X VS` | visual separation ended |
| `FLW COLT21` | follow that flight |
| `X FLW` | no longer following |
| `MARSA COLT21` | MARSA with that flight |
| `X MARSA` | MARSA ended |
| `FORM COLT21` | that flight joins the formation |
| `X FORM COLT21` | that flight leaves the formation |
| `TKR MAULER61` | sent to that recovery tanker |
| `HAWK MAULER61` | that recovery tanker is sent to it, to be beside it as it passes the deck; at least 8 minutes before |
| `X TKR` | not sent to the tanker any more |
| `ENT MOAE` | may enter the airspace; an area's own Positions say it, for an IR route and Class B the one that controls the flight |
| `ENT MOAE 210` | may enter, maintain FL210; `ENT MOAE 160B250` a block |
| `ENT B` | cleared into the Class B airspace (a VFR flight) |
| `X ENT MOAE` | no longer; `X ENT` alone when there is only one |

## Emergency

| Command | What it does |
|---|---|
| `MINFUEL` | minimum fuel |
| `PAN` | urgency |
| `MAYDAY` | distress |
| `X MAYDAY` | over, `X PAN` and `X MINFUEL` for the others |

`CW AP` behind any command says you coordinated it with approach: `240 CW AP`. It is needed while a flight is being handed to
them and after a point-out they approved, not when you hold approach yourself.

A name that means two things is asked for. `DCT MARSA` is direct to the fix MARSA, `FC AP` is contact AP: the long forms of
`MARSA` and `AP`.
