# Strip commands

Everything the command line of the STRIPS panel takes. The words are crc-sync's grammar (`crc-sync/src/flight/grammar/`);
`crc-sync/tests/strip-commands-doc.test.mjs` runs every example here through it.

Altitudes are hundreds of feet with three digits (`060` is 6,000 ft), times are four digits Zulu in game time, headings are
three digits. Where a command takes a runway, leave it out when the flight already has one.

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

## Clearance and release

| Command | What it does |
|---|---|
| `CAF` | cleared as filed |
| `CLR KEMER ERGEP` | cleared via this route |
| `A LTAG` | clearance limit: an airport, also the destination |
| `F KEMER` | clearance limit: a fix |
| `REL` | released |
| `REL@1230` | released, not before 1230 |
| `V1245` | released, void if not off by 1245 |
| `HOLD 10` | release held, about 10 minutes |
| `05 RQD` | every departure off runway 05 needs a release |
| `05 AUTO` | departures off runway 05 are released by themselves |

`REL`, `REL@`, `V` and `HOLD` are approach's. At a field without a tower add them to the clearance: `CAF REL`, `CAF HFR` (hold
for release), `CAF REL V1245`.

## Frequency and handoff

| Command | What it does |
|---|---|
| `FC AP` | contact approach; on a handoff route it also offers the flight |
| `MON LC` | monitor tower |
| `CI` | the aircraft called you |
| `HO CTR` | offers the flight, the frequency stays |
| `HO CTR @KEMER` | the same, control moves at a fix (or `@240` an altitude, `@1230` a time) |
| `HO CTR NR` | the same, not released for turns or altitude |
| `FC AP GA` | back to approach after a go-around |
| `FC LC SFA` | to the tower on a single-frequency approach |
| `PU` | takes control of a flight nobody controls |
| `UN` | unable, to what you were asked |
| `SB` | stand by, to what you were asked |

## Ground and runway

| Command | What it does |
|---|---|
| `TX A B HS 05` | taxi via A, B, hold short of 05 |
| `HS 05` | hold short of 05 |
| `LUAW 05` | line up and wait |
| `LUAW 05 @B2` | the same, at intersection B2 |
| `CTO 05` | cleared for takeoff |
| `CXT` | cancels the takeoff clearance |
| `AB` | airborne, when the radar did not see it |
| `L 05` | cleared to land |
| `TG 05` | cleared touch-and-go |
| `SG 05` | cleared stop-and-go |
| `LA 05` | cleared low approach |
| `LA 05 R` | the same, altitude restricted |
| `OPT 05` | cleared for the option |
| `CONT 05` | continue |
| `LND` | landed, when the radar did not see it |
| `PRK` | parked; after a landing the strip goes |
| `05 CLSD` | runway closed |
| `05 OPEN` | runway open |
| `05 WORKS` | runway suspended for works |
| `05 INSP` | runway suspended for an inspection |

## Altitude

| Command | What it does |
|---|---|
| `240` | climb or descend and maintain |
| `B200240` | block, 20,000 to 24,000 ft; `200B240` is the same |
| `CRZ120` | cruise |
| `PD100` | at pilot's discretion |
| `CVIA` | climb via the SID; `CVIA230` with a top |
| `DVIA` | descend via the STAR; `DVIA110` with a bottom |
| `CR KEMER 120` | cross KEMER at 12,000 ft; `120A` at or above, `120B` at or below |
| `EXP240 10M` | expect 24,000 ft 10 minutes after departure; also `@KEMER` or `@1230` |
| `VFRC065` | VFR climb or descent to 6,500 ft |
| `OTP085` | VFR-on-top |

## Heading, route, approach

| Command | What it does |
|---|---|
| `DCT KEMER` | direct |
| `FH090` | fly heading 090 |
| `TL090` | turn left heading 090 |
| `TR090` | turn right heading 090; any heading can carry an altitude, `TR090 060` |
| `RH` | runway heading |
| `RON` | resume own navigation |
| `RTE KEMER ERGEP` | new route |
| `H KEMER N 10NM EFC1230` | hold north of KEMER, 10 mile legs, expect further clearance 1230; `L` for left turns, `NDE` for no delay expected |
| `ILS 05` | cleared ILS approach |
| `ILS 05 030` | the same, maintain 3,000 ft until established |
| `VA 05` | cleared visual approach |
| `PA 05` | cleared precision approach (PAR) |
| `TA 05` | cleared TACAN approach |
| `CXA` | cancels the approach clearance |
| `MA` | missed approach |
| `CO RWY HDG 030` | climb-out instructions, free text |

The other approaches: `SA` surveillance, `CT` contact, `RNAV`, `GPS`, `NDB`, `VR` VOR, `BC` back course, `FMS`. Behind the runway `SI`
is straight-in, `C` circling, `SS` sidestep.

## Speed

| Command | What it does |
|---|---|
| `S250` | 250 knots; `S250+` or greater, `S250-` or less |
| `M82` | Mach .82 |
| `RNS` | resume normal speed |

## Pattern

| Command | What it does |
|---|---|
| `PAT DOWNWIND` | enter or fly that leg: `UPWIND`, `CROSSWIND`, `DOWNWIND`, `BASE`, `FINAL`, `INITIAL`, `BREAK`, `HIGHKEY`, `LOWKEY` |
| `#2` | number two to land |
| `CL` | closed traffic |
| `GA` | go around |
| `RP INITIAL` | report passing |
| `RX KEMER` | report crossing |

## Radar and flight rules

| Command | What it does |
|---|---|
| `RC` | radar contact |
| `RTERM` | radar service terminated |
| `IFR` | now IFR |
| `CXL` | IFR cancelled |
| `INIT` | reported initial |
| `SVFR` | special VFR |
| `VFR` | special VFR ended |
| `FF` | flight following |
| `CLC` | Class C service |
| `CLB` | Class B service |
| `ROS` | remain outside and stand by |
| `RST` | VFR radar service terminated |

## With other flights and positions

Inside a command the other callsign is typed in full.

| Command | What it does |
|---|---|
| `PO AP` | point out to approach |
| `VS COLT21 T` | visual separation from that flight, by the tower; `P` by the pilot |
| `XVS` | visual separation ended |
| `FLW COLT21` | follow that flight |
| `XFLW` | no longer following |
| `MARSA COLT21` | MARSA with that flight |
| `MT` | MARSA ended |
| `FORM COLT21` | that flight joins the formation |
| `SPLIT COLT21` | that flight leaves the formation |
| `IN <area>` | cleared into the airspace |
| `PART <area> PR` | taking part in the airspace: `PR` reported by the pilot, `UA` by the using agency, `JU` joint use |
| `XPART <area> LEFT` | has left the airspace; `RCL` recalled |

## Emergency

| Command | What it does |
|---|---|
| `MINFUEL` | minimum fuel |
| `PAN` | urgency |
| `MAYDAY` | distress |
| `NORM` | over |

`CW AP` behind any command says you coordinated it with approach: `240 CW AP`.
