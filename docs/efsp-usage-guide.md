# Strips and panels: the controller's guide

How to drive CRC: the flight strips, the scope, and the panels around them. What can be typed is in
[`strip-commands.md`](strip-commands.md); why it works this way is in ADR `0177` (the server) and `0178` (the client).
The guide to the old panel (up to v2.5.0) is `archive/efsp-usage-guide-old-model.md`.

Every time in CRC is **in-game Zulu**, never your PC's clock. Altitudes are typed in hundreds of feet, headings are
magnetic.

## 1. What works now, and what does not

| Works | Off until stage 4 | Off until its own rework |
|---|---|---|
| Strips at Incirlik (`CD` `GC` `LC` `AP` `PAR`) and Center (`CTR`), airspace for `OPS` and `CTR`, handoffs, releases, point-outs, filed plans, VFR service, MARSA, formations, runway status, the ATC scope with Conflict Alert and Mode C intruder, the PAR panel | heading and altitude conformance, the airspace-entry alert, the single frequency approach's own list, METRICS, stereo routes, alert scramble, flights on the airspace cards, silencing a conflict alert from an ATC Position | the carrier, then the tactical Positions and TOFI |

## 2. Sign on

**PANELS → ACTING AS**: tick your Positions. You may hold several.

**An empty Position is covered by the next one on its list.** At Incirlik `CD` goes to `GC`, then `LC`, `AP`;
`GC` to `LC`, `AP`; `LC` and `PAR` to `AP`. `OPS` files flight plans and looks after its areas; it has no strips, and nobody covers it. Alone at Incirlik as `AP` you work all of it.
When somebody signs on to a Position you covered, its strips are theirs. Nothing crosses to another Facility: Center
does not cover an empty approach yet.

## 3. The STRIPS panel

Open **STRIPS** from the PANELS list. From top to bottom:

- **The header**: the Positions you work (covered ones too), a chip per runway end, **FILE** at `OPS` (a stereo route)
  and **`+`** for a new strip.
- **The strips**, in at most three sections per Position: **OUTBOUND**, **INBOUND**, **TRANSIT**. With several Positions
  the heading names the Position. `LC`'s outbound strips are grouped by runway.
- **The command line**, with the words that are valid now as chips above it.

**A strip moves by itself.** Its section and its place follow from what is true about the flight, so there is nothing to
file. Drag a strip onto another of the same list to change the order; everybody at your Facility sees that order. While
the pointer is over the list, strips do not change places under it.

**A strip you have given away stays, dimmed, until control has moved.** Then it leaves.

### Reading a strip

Left to right: the callsign, the type with its wake category and the beacon code; the fields; the marks; the route on its own line;
the buttons; `⋯`.

| On the strip | Means |
|---|---|
| bright left bar | you hold control. Hover the bar for who does |
| `P1430` | filed departure time, until the flight moves |
| `T A B 05`, `HS 05`, `W 05`, `TO 05`, `LD 05` | where it is on the ground or the runway, in the words you type |
| `C`, `C VIA`, `… REL`, `… HFR 10M` | the clearance and its release. Amber: held for release, or the void time passed |
| an altitude or speed struck out | the value before this one |
| a dim altitude | the filed one, not assigned |
| bold text before the route | the last instruction: `DCT KEMER`, `H090`, `ILS 05` |

A field with nothing to say shows its name, dim, when you may fill it. Nothing is shown for a normal flight; a mark is
there because something is not the normal case. Hover any mark for what it means.

| Mark | Means |
|---|---|
| `LC` (another Position) | who holds control |
| `LC ▸ AP AIRBORNE` | handoff accepted, control moves when the condition is met |
| `▸ AP` | handoff offered, not accepted yet; `SB` behind it: told to stand by |
| `NOBODY` (amber) | nobody holds control |
| `→ AP` | sent to that frequency, has not called in yet |
| `REL? AP`, `PO? CTR` | release or point-out asked, not answered yet |
| `PLAN CHANGED`, `PLAN CXLD` (amber) | the filed plan changed or was cancelled after the strip was made |
| `IFR OPEN` | landed, its IFR plan is not cancelled yet |
| `MIN FUEL` (amber), `PAN`, `MAYDAY`, `NO COMMS` (red) | emergency or lost radio |
| `RADAR LOST` (amber), `X RC` | radar contact lost, radar service terminated |
| `FF` `ROS` `GA` `CL` `#2` `MARSA …` `VS …` `FLW …` `FORM …` | service, pattern and what ties it to another flight |

**The blue button** is there only when somebody asks **you** for something: `LC ▸` is a handoff from the tower, `REL` a
release, `PO CTR` a point-out from Center. Click it to say yes. Unable and Stand by are in `⋯`, or type `UN` or `SB`.

**`CI`** appears when a flight was sent to your frequency: click it when the pilot calls.

### Working a strip

**With the keyboard.** Click a strip, or its aircraft on the scope: the cursor goes to the command line. Type what you
told the pilot and press Enter, one call as one line: `L090 060 S210`. `V11 240` enters on another strip without a click. **Space** on an empty line goes to the
next thing that waits for you and answers it. The words and keys are in [`strip-commands.md`](strip-commands.md).

**With the mouse.** Click a field: a small box opens with the valid words of that field. Click a word or type one. The
route is edited whole. Esc or a click outside closes it and changes nothing.

Nothing changes on a strip before the server has taken it. When it refuses, the reason stands in red beside the line, and your
text stays to be corrected. A strip somebody changed while you were typing says so; look again and press Enter.

**Undo** is Ctrl+Z on an empty line, or in `⋯`: the last line entered on that strip, with everything that followed from it. It
is refused when the strip has moved on since.

**`⋯`** holds the rest: Unable and Stand by, the Position the flight goes to next, Undo, Bind or Unbind, Drop strip, a colour mark, remarks. Colour and remarks are
your Facility's: the others at your field see them, nobody else does.

### New strips

**Filed plans post by themselves**, 45 minutes before their proposed time: an IFR DD1801 from Incirlik at `CD`, or at
whoever covers it. A later change of the plan is marked, never written over what you assigned.

**By hand:** `+`, then callsign and type (`VIPER11 F16`), VFR or IFR, on the ground or airborne. `CD`, `LC`, `AP`
and `CTR` may.

**A stereo route, at `OPS`:** FILE, then callsign, type and a time if not now (`VIPER11 2/F16 1430`, mission Zulu),
and the route (its route is the button's tooltip). It files an ordinary IFR plan with the route's route, level and
airports, as if filed on the website; it posts at `CD` 45 minutes before its time, like any plan. A callsign with an
open plan is refused: delete that one on the website first.

### Handing a flight on

Type the Position's name, or take it from `⋯`: `GC`, `LC`, `AP`, `CTR`. On a handoff route this also offers the flight. The other side accepts
with the blue button or Space, and the flight changes frequency. `CI` says it called.

- Control moves at the accept, at the check-in, or at a condition the route names: a departure is the tower's until it is
  airborne, an SFA arrival is approach's until 3 NM final.
- `HO CTR` offers without a frequency change. `AP @KEMER` moves control at a fix.
- Between two Positions you both hold there is nothing to accept, but the flight still goes through each of them.
- From the offer until the other side has the flight, a new altitude, speed, route or clearance needs their approval:
  coordinate, then say so, `240 CW AP`. The same after a point-out they approved. Not when you hold that Position too.

### Departure releases

Approach decides, per runway end. **Automatic** (the normal case): a clearance is also the release. **Required** (`05 HFR`, the
runway chip reads `05 HFR` in amber): a flight at the runway asks approach by itself, approach gets a blue `REL`, and the tower
cannot clear it for takeoff before. Approach may also answer `REL @1230`, `VOID 1245` or `HFR 10M`.

### Pickups

A plan from a field without your tower (a satellite, an uncontrolled field) shows on the ground in your **OUTBOUND**,
held by you: approach, or the Center covering an empty approach or owning the airspace over the field. Clear and release
in one entry: `C REL VOID 1245`, `C REL @1240` or `C HFR 10M`; on the pilot's call `REL VOID 1300`. A passed void time
turns the release amber; overdue (void + 30) is yours to act on, nothing alerts. When the radar did not see the
departure, `AB` enters the pilot's airborne call. A flight that departs without its release shows it in amber.

### Runways

Click a runway chip in the header, or type the runway first: `05 CLSD`, `05 OPEN`, `05 WORKS`, `05 INSP`. The chip is amber
while the runway is not open or needs releases. A closed runway takes no takeoff, landing or touch-and-go clearance; a low
approach is still possible.

### Runway in use and the ATIS

At a mission's start the server puts the runway most into the wind in use (under 5 kt, the field's calm-wind runway). From
then on it is the tower's: click the runway chip, or type `05 USE`, `05 USE ILS`, `05 ARR`, `05 DEP`, `05 X USE`. The chip
reads `▶05`, `▶05 ARR ILS`, … Both ends of one runway are never in use at once, and a runway must be open to be in use.

The ATIS is the server's: it is on the air, whether or not anybody works the field, while it has a frequency, the weather and
a runway in use. A new letter comes every observation (hourly unless the facility file says otherwise), on each runway
change and when a runway closes or opens; a new mission carries on from the last letter. **PANELS → AIRPORT** shows your fields: RUNWAY (the ends in use, the wind on each), WEATHER (amber in IFR, orange
in LIFR) and ATIS (the letter, the text, the two ATIS frequencies to set). When the ATIS is off the air the line says why,
in amber.

## 4. The scope

### Which contact is which flight

A flight finds its aircraft by **beacon code**. When the code cannot tell (no transponder, the wrong code, two aircraft on
one code), bind it: `⋯` → **Bind**, then click the aircraft. Esc stops. A binding you made stays until you unbind it or the
aircraft is gone.

A click on an aircraft selects its strip. The selected flight's route is drawn on the map.

### What you see depends on your Positions

| Signed on to | You see |
|---|---|
| `LC` | the field radar (40 nm), aircraft on the ground too |
| `AP`, `PAR` | the approach radar (80 nm); `AP` the field radar as well |
| `CTR` | every approach radar in the theater |
| `OPS`, `CD`, `GC` | nothing: these Positions have no scope |

The radars your Positions give you are listed in the PANELS panel under `RADARS`. Terrain hides what it should, no radar
shows ground vehicles, and a player without SRS has no transponder. Which scope stands at which console is squadron
configuration.

### Data blocks

| You see | Means |
|---|---|
| white block, your letter | yours |
| flashing white block | being handed to you: click the target to accept |
| flashing yellow block with `PO` | a point-out to you: click the target to approve it |
| green `120 28` | someone else's. The letter on the target says whose: `T` tower, `A` approach, `P` PAR, `C` Center, `D` delivery, `G` ground, `O` ops |
| green code and altitude with `*` | squawking, no strip here |
| `+` | primary return only |
| `•` before the callsign | the pilot is on your frequency. Yours without it: not called in yet. Another's with it: still with you |

Altitude is in hundreds of feet, speed in tens of knots, in turn with the type. An assigned altitude and heading stand on
the third line (`A060↓ H250`), behind the code while the aircraft squawks a wrong one. Above the block: `EM` `RF` `HJ`
(emergency codes), `CA` or `MCI`, `SA` (declared hostile). `CST`: no return for two sweeps.

- **Click the target** to accept, to acknowledge what blinks, or to step a block down and open it again.
- After the receiver accepts, your block carries their letter, and the strip still says who holds control.
- **Settings → ATC Map Background** off gives a black STARS scope while all your radars are ATC radars.

### Alerts

crc-sync raises them, the FAA's own (ADR 0186); you see one where you have track control of the flight. A new one
flashes red above the block (`CA`, `MCI`, `LA`, `RWY`); **one click on the target** acknowledges it and it stays steady.
The track panel's **SUPPRESS** takes it off your display (RESTORE brings it back); suppressing it at one hat does it at
every hat you hold.

- **CA**: two flights predicted to come within 3 NM and 1,000 ft. **MCI**: a flight against an aircraft without a strip
  that reports its altitude, above 500 ft AGL at Incirlik and 5,000 ft at Center; never inside the control zone.
  Formation and MARSA silence it. Settings → RADAR → Conflict Alert switches the predicted paths.
- **LA**: below the terrain plus 500 ft within 1 NM, now or in 30 s, more than 2 NM from a runway end; on an ILS final, more than 0.75° under the
  glidepath between 10 NM and 1 NM. The track panel's **LA INHIBIT** stops it for that track. No terrain for the theater:
  the list says `LA OFF`.
- **RWY** (ARV): lined up with another runway than the one the flight is cleared to.
- **ATPA**: on final, the distance to the aircraft ahead ends line 3, yellow 45 s and red 24 s before the wake or radar
  minimum is lost, with a cone toward the leader.
- **Lists**: the scope's **Lists** button shows the LA/CA/MCI list and the Coast/Suspend list; drag them where you like.

On the block: a received code that is not the assigned one flashes white on line 3 until a click; `DB` in white is a
code two aircraft squawk. On the strip: the altitude field's character (`C` conforming, `↑`/`↓` climbing or descending to
it, `+`/`-` off it, `XXXX` no Mode C), the received code in the tab, and an amber `R2501 4 MIN` for an active airspace
ahead you have no permission for.

**At the tower (LC):** the runway box lists the field's runway alerts (`05 OCC`, `05 CLSD`, `ARR CONV`, `DEP OCC`, …),
red octagons mark the targets; **ACK** silences a row, **ARR OFF** stops the arrival alerts for three minutes, and the
track panel's **RWY INHIBIT** takes one target out (a square marks it).

### Colours off the ATC scope

Blue answered Mode 4 or is on your datalink, grey squawks without Mode 4, yellow answered nothing. Orange and red are only
ever a controller's declaration. It is what your radars got back, so two controllers may see different colours.

## 5. Airspace

**PANELS → AIRSPACE** lists what matters now: hot blocks first, then the airspaces without times that a flight may enter, then
the bookings of the next 12 hours. A row is the code, the block, the times, HOT or COLD and the callsigns. A callsign is
bright while that flight is inside and dim while it has no strip yet. The full name is the tooltip.

**An area goes hot and cold by itself**, at the booked times and only in the booked block. The area's using Position (the using
agency the area names: OPS at Incirlik, another Position elsewhere, or none) and the Position that controls the area may both change everything about it; everybody else sees it. Whoever changes it has settled it with
the other one on the landline first. Click a field and type over it, click HOT or COLD, `+` books an area. Or type it, with no strip selected:

| Typed | Does |
|---|---|
| `MOAE HOT` | hot now: its booking of the next 2 hours starts now, else the whole area for one hour |
| `MOAE HOT 090B180` | hot now in that block |
| `MOAE HOT 090B180 COLD @2000` | the same, until 2000 |
| `MOAE COLD` | cold now; `MOAE COLD @2015` at 2015 |
| `MOAE 050B100` | another block |

`MOAE COLD 050B150` says which one when two blocks are hot. A clash with another booking is refused and names it.

**`ENT` says a flight may enter**: `ENT MOAE`, and for a prohibited area, an IR route or Class B (`ENT B`, a VFR flight) the
same word. `ENT MOAE 160B250` also assigns the block. `X ENT MOAE` takes it back.

- For an area, its using Position or the Position that controls the area gives it; for a prohibited area only its using Position
  (none named: nobody); for Class B
  and an IR route whoever controls the flight. An altitude behind it only from a Position that also controls the flight.
- A using Position that works no strips (OPS) puts the callsign on the area's row with that row's `+`. A prohibited area always
  has a row in its using Position's AIRSPACE list for that, even with nobody let in; the others see it only while somebody is.
  A callsign there needs a strip: there is no booking for it to wait in.
- A cold area takes no `ENT`. It ends by itself when the area goes cold, or for the others when the flight has left.
- Callsigns on a booking get theirs by themselves when it goes hot.
- The strip says nothing about airspace, and nothing alerts yet on an aircraft inside without it.

**On the map** a hot block has a solid outline with its limits and end, a cold area a dashed one. **Airspaces ▾** picks kinds and
single areas. KIND → JURISDICTION shows whose airspace it is; outside every one nobody controls.

**Areas are made and edited on the website** (the airspace page, admins), bookings there or here. **OLD** means the server's
source is unreachable: booked times still run and `ENT` still works, but no area can be changed.

## 6. Frequencies

**PANELS → FREQUENCIES** lists every station frequency by Facility and owner, with one value each.

- Click a value of your own Facility, type the new one, Enter. Everybody has it at once.
- **ADD** takes a new service, **REMOVE** shows only on one no Position works.
- The ATIS frequencies are set here too; the airport panel only shows them.
- **OLD** means the server's source is unreachable and these are the last known values. **FREQUENCIES UNAVAILABLE**: there are none.

## 7. Radio

- **Radio only**: RADIO ONLY on the login screen, or Settings. It needs no login; logged in, it can link frequencies.
- **Intercom**: an INTERCOM row is there from the start, on the intercom SRS uses outside DCS. Its own PTT key is in SETUP.
- **Global PTT** (RADIO → SETUP) keys the radio while CRC is in the background. On Windows and X11 press a key that you do
  not type with (function keys, Scroll Lock, mouse 3 to 5); on Wayland the desktop sets it. The receiving program still gets
  the key.
- While the command line has the keyboard, a push-to-talk key inside the window is not heard. Global PTT and a joystick are.

## 8. Mission, clock and map

- **The clock** in the top bar is mission time. `PAUSED`: DCS is paused and no time moves. `WALL`: there is no mission time and the
  server's own clock runs. `?`: the theater's offset is unknown.
- **A new mission ends every flight.** Their plans close, the strips go, the old session is archived on the server.
  Airspaces, frequencies and who is signed on stay. A lost link to DCS or a restart of crc-sync ends nothing.
- **Headings are magnetic**, from the World Magnetic Model at the mission's date. The DCS map ruler measures from grid north and
  reads differently. The transition altitude is the theater's (Syria 10,000 ft).
- **The map** falls back to a free basemap by itself (**FALLBACK BASEMAP**); nothing you need depends on it. Terrain and contours
  come from DCS.
- **Settings → RADAR → Map**: DCS drawings, text marks, the airport surface (shown at `GC` and `LC`).
- All settings are yours and stay on this computer.

## 9. Trying it without DCS

`cd crc-desktop && npm run try-out` starts a server of its own with flying aircraft, three filed departures, two arrivals and
a played Center, one airspace hot and one booked, and opens a window. `npm run try-out -- BOB` opens another controller's window on it. Ctrl-C ends it.

## 10. The PAR

**PANELS → PAR** is the final controller's scope, for a `PAR` Position (or whoever covers it). It shows the PAR
approaches of your fields and the flights you work on them.

- **A flight comes to you** when approach announces it (`PA 05`) and hands it on (`PAR`): it is on the scope from your
  accept until control leaves you or it is on the ground. `BD` puts it on the glidepath (ALT reads `GP`).
- **The landing clearance** you get from the tower by landline; then type `LD 05` (or `TG 05`, `LA 05`) on the strip.
  The tower has the flight on its list from then until it is off the runway. On the roll-out, `GC` or `LC` as the LOA
  says; after a missed approach, `AP`.
- **The approach chips** pick the runway; the flight chips show when you work more than one. The strip you select is
  the one shown, when it is on your final.
- **The values** (`TDZE`, `TCH`, `DH`, `GPA`): click one, type, Enter. Empty goes back to the file's value; a set one is
  underlined. A new mission resets them all.
- **The scopes**: elevation over azimuth, touchdown on the left. Red is outside your tolerance above DA; amber `NO PLOT`
  is three seconds without one; `EL INOP` or `AZ INOP` says that part is out. Grey squares are other aircraft the PAR sees.
  The scopes show 10 NM and never zoom by themselves. The wheel zooms range and height together, Shift+wheel on the
  azimuth scope its angle; a double-click goes back. The cross is your aircraft, the dots behind it where it came from.
- **Settings → PAR**: your three tolerances.
- **Talk-down headings are spoken, not typed.** A heading typed on the strip (`H048`, or `MA 040 R230`) vectors the
  flight off the approach and it leaves your scope.
