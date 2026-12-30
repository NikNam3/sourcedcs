### Changed in 2.16.0

- **The catapults and the landing area end at their foul lines.** Nothing may cross one, not even a nose. A catapult does not open while something is in its way, and names it. Fewer jets fit on deck with a launch and a recovery at once.
- **What you can press on a ship's board has a mark in its corner**, and three dots show where a jet's menu opens.
- **MARSHAL lists every jet it holds**, ready to be checked in.
- **A jet's menu on the STATUS BOARD offers what your Positions can say.**
- **FLIGHT DECK: AUTO also moves the jets you towed by hand**, once you hand it the deck.
- **Escorts take the nearest station** at the start of a mission.
- **The recovery tanker waits** while a player sits on its catapult or in its way, and it is flown home to the ship.
- **PRIFLY has a new layout with the deck lights**, and DELTA is off outside Case I.
- **A panel window can be split, and go full screen.**
- **The PAR scopes no longer zoom by themselves.**

### Changed in 2.15.2

- **An event you move in AIR PLAN stays where you drop it.** A moving outline shows that the ship is still working out her route. It no longer jumps back first.
- **A time the ship cannot make becomes the first one she can.** The panel says EARLIEST and that time for a moment, and no alarm stays. NOW and PLANNED in the alarm line mean a delay that came up later.
- **A recovery at short notice starts about 10 minutes sooner.** The ship no longer sails a whole circle once it is locked.

### Changed in 2.15.1

- **The carrier's APPROACH map can be closed again.** It opens when you sign on as STRIKE, and you can close it.
- **ADD EVENT in AIR PLAN adds the launch and its recovery.** Before, only the launch was added.
- **A launch or recovery you ask for as soon as possible is no longer shown as LATE.** For one with a time you set, LATE now also says that time.
- **TAXI in FLIGHT DECK works with one press** when the catapult was only proposed.
- **The deck no longer goes into the hangar after a plan you took back.** Jets sent below for it stay on deck, but for those on an elevator already.
- **An elevator with a spot kept for players carries no jet, down or up.** FLIGHT DECK says PLAYERS there. In the launch setup these are 2 and 4.

### Changed in 2.15.0

- **Four flight lists on the maps:** Sector Inbound and Sector Exit on the Center map, Arrivals and Departures on the Approach map. Sort by a column, choose the columns, drag them where you want.
- **Ankara's sectors have new names:** `S15L` is `LTAA15L`. The map still says `15L`.
- **Arrivals show where they land:** the destination is on the strip and the label, and they are under INBOUND at Approach, not OUTBOUND.
- **A flight no longer hands itself over between two different jobs you hold,** such as Center and Approach. All your radars count together.
- **The Ground map shows the control zone** and zooms out far enough for it.
- Cleared for an approach, a flight shows the published way, also as a line when you right-click it.
- **`T B A PRK 71` taxis an aircraft to a parking place.**
- **`FF` gives a VFR flight a squawk** and shows it on the strip. `X FF` takes it back.
- **`X ALT`: resume appropriate VFR altitudes.** An altitude you assign shows on a VFR strip until then.
- VFR strips have no clearance field any more.
- **Simulated pilots say "unable"** to a taxi route, a parking place or an instruction they cannot do.
- `C` on a simulated departure is read back with its destination and squawk, and the pilot asks for an altitude when you gave none.
- Overflights have a destination.

### Changed in 2.14.5

- **A Center and STRIKE held at once keep apart:** the Center map draws every aircraft as a Center map does, also those only the ship's radar sees, and with your From and To levels. It takes nothing over from STRIKE. Before, half of it looked like STRIKE's.
- The carrier is drawn on the ship's own map and on FACSFAC's, on no other. On a Center map a jet has its callsign; the side number stands there only while a Position at the ship has it.
- STRIKE's map draws aircraft in the ATC style like every other Approach map.
- **Each side number has its own squawk, always the same:** 403 squawks 5403. Point at the side number in STATUS BOARD to read it. The list is in the mission briefing.
- **A pilot's side number is read from the jet:** nobody types it.
- A recovery gets the event number of the launch it brings back, also with ASAP.
- 15 jets stand on deck for a launch, two of them packed at the stern.

### Changed in 2.14.4

- **STATUS BOARD has a column UP:** press it when the pilot says he is up and ready.
- **PRIFLY has one key LAUNCH** for every catapult that may launch now. It is lit while all of them do. The single keys are still there, also to secure one.
- **DEPARTURE shows what comes next, dotted:** KILO, then FACSFAC, or DUE when FACSFAC is closed. Press it when it is said.
- DEPARTURE has every jet from the catapult on, in Case I too. PRIFLY had it before.
- A jet on the launch list without an event joins the next launch as soon as it is planned.
- DUE is offered for every jet of the air wing.
- **MARSHAL shows what comes next, dotted:** its place in the stack with the approach time in one press, then EST, COM and the approach. In Case I its angels, then who gets the jet.
- **A jet another controller gives you stands dotted in MARSHAL and STATUS BOARD:** press it to take it. When it calls, press FUEL and type its fuel, or nothing.
- The menu of a jet has UNABLE, FORM UP WITH, BREAK UP, minimum fuel, urgency and UNDO. No Position at the carrier needs a typed command.
- **FACSFAC sees the carrier on its map:** Case, course and speed, her planned way, her 50 NM area, the control zone and the marshal radial with its stack. It can read AIR PLAN.
- PRIFLY no longer has to prepare the landing area before a recovery: it is prepared when the ship is steady and nothing stands in it.

### Changed in 2.14.3

- **FLIGHT DECK shows the elevators:** one that is not at the deck is a hole, with an arrow while it moves and the side number of the jet it carries.
- **STATUS BOARD can be written:** press an event, a side number, a callsign or a fuel state and type the new one. A press elsewhere in the line opens the menu as before.
- A jet flies as the filed plan that has its callsign.
- FINAL: right of course is above the line now, left below it. It was the wrong way round.
- A towed jet keeps clear of a player's open wings, and stands still while a player taxis near its way.
- FLIGHT DECK lists the elevators: free, moving, or who is in the way.
- FLIGHT DECK shows a towed jet where it is on its way, not where it began.
- In the hangar a jet rolls between its place and the elevator. The elevator waits for it.
- A RESPOT key is lit only when the deck is set that way or the jets are on their way there. If it is dark, press it.
- Jets HANDLER put on the taxi route by hand no longer give a yellow warning.

### Changed in 2.14.2

- **FLIGHT DECK shows a tow as soon as it is ordered:** a dashed line and outline while it waits, a solid line while the jet rolls. A tow HANDLER orders begins at once when its way is free.
- A cold jet that was destroyed is off the deck, and no model that jumps takes its place.
- A jet let go at the deck's edge is put where all its wheels are on the deck, and no longer gets stuck there. A tow of a few metres works too.
- **FLIGHT DECK says `NO WAY`** when a jet is boxed in, and which jets are in its way.

### Changed in 2.14.1

- The carrier is on the sign-on map: a click on her mark lists her Positions. A Position that is on no map is listed beside it.
- Each Position at the ship opens its own display: MARSHAL, APPROACH, DEPARTURE and BRIDGE their radar, PRIFLY and HANDLER their panel. The APPROACH map stays under PANELS and opens on the ship.
- The ship's panels fill their space at every size and no longer scroll, also with Windows display scaling.

### Changed in 2.14.0
- **The carrier is open: Abraham Lincoln, with eight Positions:** STRIKE, MARSHAL, APPROACH A and B, DEPARTURE, PRIFLY, BRIDGE and HANDLER. An empty one goes to the nearest above it that is worked
- **FACSFAC is open** as a Center of its own. When it is closed, `DUE` on the strip: the jet leaves with due regard
- **BRIDGE plans, the ship sails.** Set the launch and recovery windows in AIR PLAN; she turns into the wind in time with her escorts. HELM steers by hand
- **Marshal and approach:** stack, approach times and fuel in MARSHAL, both approaches in FINAL, and radars for them
- **PRIFLY and HANDLER:** landing area, catapults and launch list, and the FLIGHT DECK with cold jets that are towed out of the way
- **A recovery tanker** launches for a recovery, waits beside the ship and joins a jet that may miss the wires
- **Nicosia is five sectors**
- The ship's panels are in the panel menu once you work a Position aboard

### Changed in 2.13.0
- **Simulated aircraft arrive at Incirlik, taxi and depart.** They fly the published approach, land with your clearance and taxi over the taxiways on the strip. None departs while a player is on the ground there
- **They go around** without a landing clearance or with the runway occupied. Approach takes them back
- **New on the ground:** `CR 05` cross runway 05, `HP` hold position, `X HP` continue taxiing
- **Approaches:** `HI TAC 05` and `LO TAC 05` when the chart has a high and a low one, `LO LOC 05` for the localizer
- **Speed until final:** `S180 @5` is 180 knots until a 5 mile final, then it ends by itself
- **`SAY`**, or Say again in the strip's menu: a simulated pilot repeats its last call. `R ESTABLISHED`: report established
- **A dot before the callsign** on the maps: the pilot is on your frequency
- **Handoffs:** `HO S15L` offers the flight and the frequency stays until you type `S15L`. Offered too early, it says how far it still is. `CI` takes a call nobody sent you
- **You hear the frequencies of the Positions you cover**, and the radio works with its panel closed
- Fixed: the extended centreline sometimes stayed missing

### Changed in 2.12.2
- **Konya lands on one runway and departs from the other:** 01L or 19R to land, 01R or 19L to depart. The ATIS says it that way
- **Konya has its MVA** on the Approach map
- **ATIS frequencies are changed in the FREQUENCIES panel**, like every other frequency. The AIRPORT panel only shows them
- **The RADIO panel fits a narrow space:** volume, pan, mute and link move to a second line
- DCS and SRS are white when connected
- SETTINGS → MAPS: Training is now called MOA / MTR
- Fixed: two AIRPORT panels both showed the same airfield after signing off and on again

### Changed in 2.12.1
- **Simulated pilots do what the strip says, or say they are unable.** They fly crossing altitudes, hold at a clearance limit, and report the hold and leaving it
- **What they cannot fly is refused** when you type it, with the reason
- Fixed: `CO` climb-out instructions stay on the strip beside the approach until the threshold

### Changed in 2.12.0
- **Konya (LTAN) is open:** tower, ground, approach and OPS
- **A strip follows what the radars see.** When no radar of your Facility returns the aircraft, the track coasts (`CST`); after that radar contact is lost

### Changed in 2.11.1
- **A closed Approach map leaves nothing behind.** The Center map also shows its MVA, control zones, final and runway box, once you zoom in to about 60 NM

### Changed in 2.11.0
- **Each map is its own Position's.** On Center and Approach maps cyan is a flight of that map's Position, teal one of another Position you hold, grey somebody else's
- **A map you close is taken over by the next higher one:** without the Ground map the Approach map works the tower's flights, without that the Center map. Zoomed in on the airfield it becomes the Ground map
- **The map of your highest Position stays open.** Behind another tab, its tab turns orange when a flight is offered to you
- **Routes:** right click an aircraft or its label to show what is left of its route, with times and miles, on that map only. Right click the empty map to clear them. Selecting a strip draws no route any more
- **Unselect a strip** by clicking it again, or by clicking the empty map
- **V** behind a callsign is a VFR flight
- **SETTINGS is new.** DISPLAY has one table for all maps, the PAR and four themes; RADIO has the whole radio setup; MISSION the bullseyes. Click a value to change it, right click to go back. `Lists`, `Airspaces` and the RADIO panel's SETUP are gone from the maps and panels
- **On the tactical map** fixes are off at first: SETTINGS → MAPS → Fixes. Single airspaces can no longer be switched
- **RADIO ONLY and the altitude calculator** are in PANELS
- The letters on the Approach map's blue targets are green
- The RWY box only shows when it has something to say
- Fixed: a transmission no longer loses its rest when the connection slows down in the middle of it
- Fixed: two automatic sectors no longer hand a flight to and fro over a corner

### Changed in 2.10.0
- **Panels in windows of their own.** The button at the right of a panel's tab row moves it to another screen. The windows come back after a restart
- **More than one of a panel.** **+** in PANELS opens another map, PAR or AIRPORT panel, each with its own view. PAR and AIRPORT name their station in the tab, and a dropdown changes it
- **Ctrl+Tab** goes through the maps stacked in one place
- **AIRPORT** opens when you take the tower or approach and stays until you hold no airfield. PIN is gone
- **Black maps.** Center, Approach and tactical maps are full black. A Black and White theme for everything else is in SETTINGS
- **Approach maps** belong to one approach control, keep to its radars and show 60 NM. The lowest vectoring altitudes (MVA) show on them once the server has them
- **RADIO and FREQUENCIES fold by Facility**, and FIND in FREQUENCIES looks through all of them
- **Combined sectors share one bay**, and runways are always named with their airfield
- **Every Position can file a flight plan.** Levels go up to FL660
- **No low altitude alert for VFR flights**, unless the controller switches it on
- The star of a Mode C target on the STARS maps is centered and larger
- Fixed: the PAR scopes no longer leave the approach being worked when another field gets a flight

### Changed in 2.9.0
- **Several maps at once.** Every map is a panel you can close. Your Positions bring their own: Center, Approach, or the Ground map of your airport. Turn them on and off in **PANELS**
- **New Center and Approach maps.** Center looks like EuroScope, Approach keeps the STARS symbols. Your own flights are cyan, flights offered to you orange
- **Ground map** for GC, LC and the rest of the tower: runways, and the aircraft on the field turned the way they roll
- **Airspace on the maps:** sectors, TMAs, control zones, airways, navaids, fixes, training and danger areas, once the server has them. Filled is hot, dashed is hot within the hour. Point at a border to read it
- **Work a flight from its label** on Center and Approach. Point at it, then click a value: a list of levels or speeds, the next fixes with their times, the callsign to hand it off. **Drag the heading** to draw a new one; Esc gives it up
- **A click does the same** on a target and on its label
- **New top bar:** vectors in seconds (30, 60, 120, 240) and the levels shown. Everything else about a map is in SETTINGS → MAPS
- This release changes the wire protocol: update CRC, an older version shows "Update required"

### Changed in 2.8.0
- **Signing on is a map now.** With no Position signed on it stands in the scope's place: click a sector, a Center or an airport, then SIGN ON. FIND takes any Position by name (`LTAG LC`, `15`). Your last Positions are already picked. **POSITIONS** in the top bar opens it again
- **Ankara works in its 21 real sectors,** each in its height layers. Take one, or several that touch; a click on a small box takes a single layer. Empty sectors work by themselves
- **Ask for a Position somebody holds:** click it and press ASK. They see who asks and choose GIVE or KEEP. OBS signs you on as Observer, as before
- **Each sector has its own VHF frequency.** The radios of several sectors fold into one row; 119.425 and 380.250 are sector 15's
- **Every Center's airspace in full:** Ankara no longer ends in a straight line in the north. Istanbul's airspace is worked by Ankara's sectors
- This release changes the wire protocol: update CRC, an older version shows "Update required"

### Changed in 2.7.0
- **More than ten radios:** CRC opens further SRS connections by itself, so you can listen to and link as many frequencies as your Positions need
- **Radio sound no longer talks over itself** after a hiccup in the connection: the late part now follows what is already playing
- **Published points on the map:** Airspaces → Points shows the points of the Turkish AIP once the server has them, each drawn only once
- **Ankara has a VHF frequency** beside its UHF one, 119.425
- **RON in a hold** now says what ends a hold: a fix, a route or a heading
- **Ready for the simulated overflights:** airliners and military transports that cross the Centers and talk on the radio. They are switched on later on the server; install the Civil Aircraft Mod for DCS to see the airliners

### Changed in 2.6.0
- **New flight strips.** The Bays and Racks are gone. **STRIPS** lists your flights as OUTBOUND, INBOUND and TRANSIT; a strip moves by itself as the flight goes on, and a blue button shows when somebody asks you for something. Every flight starts fresh with this version
- **The command line:** click a strip or its aircraft, type what you told the pilot, press Enter: `L090 060 S210`. Suggestions show what is valid now, Space on an empty line takes the next thing that waits for you, Ctrl+Z takes the last line back. Everything also works with the mouse: click a field
- **Filed flight plans post themselves:** an IFR plan filed on the website becomes a strip at CD, or whoever covers it, 45 minutes before its proposed time. If the plan changes after that, the strip is marked and what you assigned stays
- **Pickups:** a plan from a field without your tower posts at the approach or Center that owns the airspace over it. Clear and release in one entry: `C REL VOID 1245`
- **Stereo routes:** FILE in the STRIPS header, at OPS
- **Departure releases:** automatic, or required per runway end (`05 HFR`). When required, the flight asks approach by itself and the tower cannot clear it for takeoff before
- **Ten Centers on the Syria map,** each with its real airspace and frequency: Ankara, Istanbul, Nicosia, Ercan, Beirut, Damascus, Tel Aviv, Amman, Baghdad and Athens
- **The ATIS runs by itself,** staffed or not, from the mission's weather and the runway in use. **PANELS → AIRPORT** replaces APRT and shows the runways, the weather and the ATIS text, or why it is off the air
- **Runway in use:** the wind picks it at the start of a mission, then it is the tower's: click the runway chip or type `05 USE ILS`
- **The PAR is new** (PANELS → PAR): elevation and azimuth scopes, range, deviations and the heading to fly. Approach announces `PA 05` and hands the flight on; `BD` begins the descent. Get the landing clearance from the tower by landline, then type `LD 05`
- **New alerts on the scope:** low altitude (LA), lined up with the wrong runway (RWY), and the distance to the aircraft ahead on final (ATPA), beside conflict alert and Mode C intruder. One click on the target acknowledges; SUPPRESS in the track panel takes one off your display
- **Runway safety for the tower:** a runway box with occupied, closed and converging alerts
- **Airspace:** PANELS → AIRSPACE lists what is hot, booked and who may enter. Areas go hot and cold by themselves at the booked times and in the booked block; `ENT` lets a flight in. Areas are drawn on the website, bookings are made there or here
- **Not in this version:** the carrier, the tactical Positions and TOFI, the SFA list, METRICS, and the heading and altitude gestures on the scope (Ctrl + right-drag, Alt + wheel)
- This release changes the wire protocol: update CRC, an older version shows "Update required"

### Changed in 2.5.0
- **Departure releases on request:** each runway is AUTO (released automatically, the default) or ON REQ, set by departure (AP, or the Center for a field that hands straight to it). On ON REQ the request goes by itself when LC takes the Strip; departure answers on a card in its departures Bay: RELEASED, REL AT or HOLD (expect N min), with an optional heading, altitude and void time
- **The hold is on the takeoff clearance,** not the push or the taxi. LUAW and CTO stand side by side in the runway queue; CTO says why when it is held
- **RELEASE on the Strip** shows only when it says something (RELL, RELL 1432, REL 1440, HOLD +10, EDCT, CFR), amber when void or taken back; it is no longer on AP's and CTR's Strips
- **One controller working the whole tower and departure sees nothing new:** no switch, no request, CTO as before
- **PUSHBACK is READY,** and the HELD state is gone from departures
- **Pick the receiver:** where a handoff or a transfer can go to more than one Position, you pick the Facility, then the Position, in the same popover as before. The hand-on buttons name the Position they go to
- **Any number of carriers and tactical Facilities:** the carrier panels and the carrier picker work for every carrier on the server
- **Filed flight plans:** the filed-plan queue works for any field whose Facility has one, and each card acts as its own Bay's Position
- **CD's face:** CRUS ALT sits on the bottom row with the other non-CRAFT items
- **A tower without approach control** takes the Center's arrival handoff directly
- **Drop on a tab:** a Strip dropped on a Bay tab or a Position tab goes to the Bay and Rack the rules pick for it, the same for every controller
- **No silent picks:** dot commands, undo, frequency edits and airspace actions ask which Position when you hold more than one; PAR asks you to pick a final when there are several
- This release changes the wire protocol: update CRC, an older version shows "Update required"

### Changed in 2.4.0
- **One source of truth for the squadron's shared data:** the mission clock, the theater, airfields, flight plans, airspace bookings and the station frequencies now come from one place, so every CRC, the website and the briefing tool show the same values
- **The mission clock:** if it cannot be read, the clock shows WALL (your computer's time) and says why in plain words
- **FREQUENCIES:** grouped by Facility, then by station. A frequency you change is saved once the server confirms it; if it cannot be saved, you are told and nothing changes. REMOVE only shows on a service no Position works
- **ATIS frequencies are set in APRT only;** FREQUENCIES shows them read-only. The VHF ATIS frequency must be in the VHF band
- **SFA:** a Rack with no frequency takes no Strip; with no frequencies at all, the SFA Bay shows FREQUENCIES UNAVAILABLE
- **Airspace entry blocks write flight levels with the theater's transition altitude** (Syria 10,000 ft)
- **Filed flight plans:** the list tells an empty queue apart from one it could not read
- This release changes the wire protocol: update CRC, an older version shows "Update required"

### Changed in 2.3.2
- **Ctrl + right-drag a heading:** from your own track's dot or label, drag a line with the right mouse button and let go: the heading (to 5°) is assigned to its Strip, replacing the one before. Esc cancels
- **Alt + mouse wheel an altitude:** over your own track's dot or label, each notch moves the assigned altitude 1,000 ft (Shift: 100 ft), a block as a whole; the label shows it with a `?` and it is sent when you let go of Alt
- **At or below / at or above:** ALT takes `<080` and `>FL240`. Conformance alerts only once the flight is past the limit
- **CANCEL FF:** ends flight following on a VFR strip and keeps the strip and its track; the code is released (also in the strip's `⋯` menu, or by emptying the code)
- **A click on a contact's dot does what a click on its label does.** An ATC controller never gets the track info panel; it stays the tactical controller's
- **Remarks on the label:** your own flights' labels show the first 20 characters of the Strip's remarks, in lavender (Settings → Colours → Track Labels → Remarks)
- **More highlight colours:** eight swatches and a #RRGGBB box; red stays ATTENTION's
- **Capitals everywhere:** every field that ends up on a Strip types in capitals
- **The route is the Strip's last row,** full width and never cut; it wraps onto more lines
- **Intercom:** on by default, on SRS's shared intercom (unit 100000001), so you share it with SRS-standalone controllers; if you removed it before, remove it once more and it stays removed. New intercom PTT key (RADIO → SETUP → Intercom PTT), also as a Global PTT input; it keys only the intercom
- **Mouse buttons as PTT:** the middle button and the two side buttons can be the PTT or the intercom PTT in the CRC window (RADIO → SETUP, press the button). Global PTT already took them on Windows and X11
- **Fixed: Global PTT's configure on KDE (Wayland) did nothing:** CRC now installs its own hidden desktop entry, so the desktop knows which app the shortcut belongs to
- **What's New shows only what changed since your last version**
- This release changes the wire protocol: update CRC, an older version shows "Update required"

### Changed in 2.3.1
- **VFR handoff to another Facility:** a VFR Strip can now be handed to CTR, and from CTR to any station with a VFR Bay. The receiver accepts and gets the Strip with its code, assigned values and track; the sender's Strip ends
- **A handoff to a Position you also hold is accepted at once,** including one you cover for an unstaffed Position. VFR moves straight away; an IFR HANDOFF is accepted, and CHECKED IN stays yours to press when the pilot calls
- **Click a contact on the map and the Strip panel jumps to its Strip:** the Position tab and Bay that hold it, selected and scrolled into view, for a Strip one of your Positions holds. It never switches while you are editing a Block or have a popover open. ATC targets too
- **Fixed: the first click on a label after dragging one** is no longer swallowed; a label drag starts after 8 px
- **A highlighted Strip's callsign shows its colour on the map** (both label styles), for a Strip one of your Positions owns
- **Highlight swatches end with ×**, which clears the colour
- **Fixed: clicking quickly through the highlight colours** (or any of offset, flip, attention) no longer says somebody else changed the Strip
- This release changes the wire protocol: update CRC, an older version shows "Update required"

### Changed in 2.3.0
- **Radio only:** CRC can start as the radio alone, in a small window, for controllers working in another tool. Press **RADIO ONLY** on the login screen or in Settings; **FULL CRC** goes back. It needs no login; log in to link frequencies through crc-sync
- **Global PTT:** RADIO → SETUP → Global PTT keys the radio from any program while CRC is in the background. Choose the input with PRESS A KEY (Windows, X11) or CONFIGURE (Wayland). Off by default in full CRC, on in radio-only. Only that one input is watched; nothing is logged
- **Fixed: a relayed pilot no longer cuts out for a moment.** When one direct packet was late, crc-sync's relayed copy played as a second transmission and its end tone sounded while the pilot kept talking
- PTT never keys a guard by itself: choose the radio or group it transmits on
- **Conflict alert: the orange closest-point circle is off by default.** Settings → RADAR → Show closest-point marker brings it back; the data block's CA is unchanged
- **Fewer nuisance alerts around airfields:** a VFR flight with no beacon code (not on flight following) gets no CA and counts as untracked; no MCI for an intruder inside Class D; no SAA for an untracked contact in a MOA or warning area
- **Fixed: a two-seat aircraft's transponder code no longer disappears until the pilot idents** (the back seat's SRS client reported the transponder off under the pilot's name)

### Fixed in 2.1.5
- **MARSHAL: TYPE and FUEL are boxes again** on every row the Marshal holds: type and press Enter (fuel in thousands, 4.8; Escape puts it back)

### Changed in 2.1.4
- **CARRIER MAP: click a contact.** On one with no Strip, type a side number and **CREATE STRIP**: it is checked in at the Marshal's stack, bound to that contact (Case II/III: its squawk and an EAT from where it is; no transponder: a warning, and the Strip all the same). On one whose Strip you hold: HDG, SPD and ALT, as on the main map
- **Case I:** the Marshal's TO PATTERN is now **SGNL C**
- **MARSHAL header reads the last flight in the stack**: its DME, ANG, EAT and APPR (the one you just checked in), or 21 NM, angels 6, EAT 00 with nobody in the stack
- **MARSHAL table columns** are now SEQ, SIDE, TYPE, FUEL, DME, ANG, EAT

### Changed in 2.1.3
- **MARSHAL: APPR in the header is the next check-in's approach button**, changing with every flight that checks in, so you can give it on initial contact. A flight keeps the lane it was told even when a flight below it leaves; Back to stack tells it a new one
- **MARSHAL: a flight checked in from the panel with its squawk gets its EAT from where it is**: ((range − 20 nm) + the 20 nm arc to the marshal radial) ÷ 5 nm a minute + 5 minutes, and always after the latest EAT in the stack. With no contact squawking that code, the slot's EAT
- This release changes the wire protocol: update CRC, an older version shows "Update required"

### Changed in 2.1.2
- **MARSHAL: check a flight in from the panel.** Type the side number (and the squawk, Case II/III) beside **+ New Strip** in the MARSHAL header: the flight joins the stack at the next slot
- **MARSHAL header** reads as one line: `CVN-72 CASE III CV-1 BRC 082M FB 073M ALTIMETER 30.06 MARSHAL 270 21NM ANG 6 EAT 04 APPR 15`, where the NM, ANG and EAT are what the next flight to check in gets and APPR the approach the next flight goes to (15 for APP 1, 17 for APP 2). In Case I it ends at ANG, the next altitude from 2
- **Case I**: a flight checking in is given the next altitude, one above the highest (from 2)
- **A carrier Strip is created by its side number alone.** The TYPE and DEP RAD / FUEL boxes beside New Strip are gone: type the side number, press New Strip, and type the type, the departure radial or the fuel on the Strip as on any Strip

### Fixed in 2.1.1
- **The Linux build of 2.1.0 was not published**: 2.1.1 is the carrier flow release (see 2.1.0) for both Windows and Linux
- **SRS radio: the microphone is sent in 40 ms frames**, what the SRS client itself sends, so its receivers' jitter buffer gets whole packets
- crc-sync starts on a Board saved by an older version: the carrier's old MARSHAL/PATTERN Strips are left out (a server fix: crc-sync is redeployed with this release)

### Changed in 2.1.0: the carrier flow
- **Carrier Strips are made by side number.** PriFly's and the Marshal's New Strip ask for the side number only; the type, departure radial and fuel are typed on the Strip; the callsign is set later from ⋯ → Set callsign…, which joins the flight to its ATO mission
- **Departures:** ON DECK → (Case II/III) LAUNCHED to departure control → KILO → DROP, or TO MARSHAL; in Case I PriFly drops it or hands it TO MARSHAL. TO MARSHAL makes the launch the flight's recovery in the stack (same Strip, same squawk)
- **Arrivals, Case II/III:** COMMENCE, TO APPR (to APP 1 or 2), DIRTY UP, FLY BULLS, TO PATTERN, DROP. **Case I:** TO PATTERN to PriFly, DROP. Each flight keeps the Case it was given on check-in; ⋯ → Abort to Case II/III stack sends a Case I flight to the stack once the ship is in Case II or III
- **The MARSHAL panel is the one panel for arrivals:** every recovery to its drop, one table per Case (Case I beside an overhead circle), each row's button its state and live for the Strip's owner only. The Marshal types fuel, EAT, angels and the holding DME. The fuel/bingo colouring is gone
- **Back to stack** is in ⋯ (the Marshal from COMMENCED on, the lane on its own approach); it clears the flight's heading, speed and altitude
- Carrier Strips carry only what the controller needs; Case II/III flights get HDG, SPD and ALT with conformance (heading and altitude). A Case I flight gets no squawk
- Carrier aircraft are labelled only on the CARRIER MAP; other scopes show them by their sensors. No conflict alert between two carrier aircraft
- **CARRIER MAP:** the cursor shows its radial and range from the ship; a right-drag measures
- This release changes the wire protocol: update CRC, an older version shows "Update required". For the server operator: delete `efsp-facility-carrier.json` from the `crc-sync-state` volume if a copy is there (its Bays name removed states), and carrier Strips on the Board are cleared by the mission reset

### Changed in 2.0.5
- **The carrier has a Departure Position (`CV_DEP`).** In Case III a launch now goes PriFly → Departure → Marshal: PriFly's **Launched** hands the airborne aircraft to Departure, whose **To Marshal** passes it to the Marshal's airborne Bay. In Case I and II there is no Departure and **Launched** goes straight to the Marshal
- **PriFly creates the launch Strip** (**PriFly · Launch**, in PriFly's new launch Bay); the Marshal's New Strip makes only the recovery
- This release changes the wire protocol: update CRC, an older version shows "Update required" (a server change: crc-sync is redeployed with this release)

### Changed in 2.0.4
- **A launched aircraft stays with the Marshal.** **Launched** no longer drops the launch Strip: it moves to the Marshal's new airborne Bay, and the Marshal presses **Drop** once the next controller (CTR, a GCI) has made their own Strip. The carrier still hands nothing off (a server change: crc-sync is redeployed with this release)
- **Acting As shows who holds a Position.** A Position someone else is Primary at shows their name in grey; signing on there makes you an Observer

### Fixed in 2.0.3
- **The carrier Positions have radar again.** MARSHAL, PRI-FLY and the CV approach Positions now see the carrier's radars whenever the carrier panel finds the ship. Before, a CVN-72 whose DCS unit was not named exactly `UNION` had a working carrier panel but no radar at any carrier Position (a server fix: crc-sync is redeployed with this release)

### Fixed in 2.0.2
- **MARSHAL: the fuel is a box you type in.** On a holding flight whose Strip you own, FUEL is always an input: type the low state in thousands (4.8) and press Enter. A figure that is not one is outlined and not sent; Escape puts the shown fuel back
- MARSHAL: typing in a fuel, EAT or angels box no longer freezes the rest of the board, and the click after it (EAT, Commence, the next fuel box) is no longer lost
- 2.0.1's login fix reaches Linux with this release (the 2.0.1 AppImage was not built)

### Fixed in 2.0.1
- **Login works again on a fresh install.** CRC no longer asks Casdoor to skip its login page, so if you are not already signed in you now get the Discord sign-in instead of "Session state missing"
- A login error from Casdoor is shown as itself (for example "Auth error: login_required") instead of a CSRF warning

### Changed: FAA vocabulary (read this first)
- Positions are renamed after the FAA's operating-position designators: Tower is now **LC** (Local Control), Ground is **GC** (Ground Control), Approach is **AP**. Their Bays follow (`lc-…`, `gc-…`, `ap-…`). `OPS`, `CD`, `RSU`, `SFA`, `PAR`, `CTR` and the tactical and carrier Positions keep their names
- The FIELD STATE panel is now **RUNWAY STATUS**; the short-term conflict alert tag is now **CA** (Conflict Alert); Block 5's label is **BEACON** (the assigned code); a Strip's Role is now its **strip type**; "FDR" is **flight data**
- Positions are **staffed / unstaffed** (not occupied / unmanned), you **sign on** to them (not hold them), and an unstaffed Position's Strips go to the Position it is **consolidated at** (not its covering Position); a coordination that is waiting is **INITIATED** (not PROPOSED)
- `docs/glossary.md` maps every old word to the new one; the controller's guide and the usage guide use the new words
- The server's EFSP state is reset with this release (no migration): open Strips, the Mutation log and the runway status start empty. Your saved panel layout resets once; panels return to the default positions
- For the server operator: before deploying client and server together, edit `infra/.env` (rename `ASACS_DOMAIN`/`ASACS_URL` to `CRCSYNC_DOMAIN`/`CRCSYNC_URL` if set; the old names are no longer read) and, in the `crc-sync-state` volume, delete `efsp-board.json`, `efsp-mutations.jsonl` and every `efsp-facility-*.json`, and delete `alerting.json` if it still has an `stca` key (the key is `conflictAlert` now; an unknown key stops start-up). A state file with an unknown key or an old shape stops start-up with the file named; delete that file for a clean start

### Changed: after the live test
- Incirlik has no SFA Position any more: AP files a single frequency approach on its SFA Bay's frequency Racks and presses **Hand off to PAR**; the pilot keeps the frequency
- PAR's final line has HDG and ALT, **Begin descent**, **Cleared to land**, **Landed** (hands the Strip to GC) and **Missed approach** (back to AP for another approach); "Landing assured" is gone
- Conflict Alert is only between two aircraft with Strips; an aircraft with no Strip that squawks altitude is a **Mode C Intruder** (MCI). One formation, and one MARSA, never alert against each other
- Selecting a Strip no longer rings its aircraft: use **Show on map** in the Strip's ⋯ menu. Clicking a contact still selects its Strip
- A contact squawking a Strip's assigned code is that flight, even if an earlier flight had the same jet; `NO TRK` names the flight that has a duplicate code
- TYPE (Block 3) is typed in ICAO order as one field, `2/F16/M`; the wake is ICAO L/M/H/J and filled from the type. Block 1 is labelled ACID, and every label's hover names its FAA block
- Only an airspace's controlling Position defines it; OPS, Incirlik's using agency, schedules, activates and approves entry
- The handoff chips `COMMS:` and `CTRL:` are plain grey; the coordination send button names its target ("Hand off to CTR"); the SPLIT chip is gone
- The combination line lists only the frequencies to monitor, in grey; click it to acknowledge
- Time-to-find counts a first selection within 30 seconds; a mission under an hour shows one metrics column
- Stereo routes fill route, altitude and airports only, no remarks; the picker shows their names
- For the server operator: delete or fix `efsp-board.json` in the `crc-sync-state` volume before starting this crc-sync (a Board saved with the old SFA rotation stops start-up), and remove any `remarks` key from a `state/efsp-stereo-routes.json` (an unknown key stops start-up)

### Changed: for the v2 launch
- There is no RSU: the tower works pattern traffic on its own Strips. P/S (PAT/STR) and OPT (T&G/FS/LA) cells, an IN PATTERN Bay, and ⋯ **Closed traffic** / **Leave pattern**
- Handoffs are **released** by default: the receiver presses **Checked in** when the pilot calls and control moves then; untick Released to keep control until the aircraft is in the receiver's airspace. **Request release…** asks for it sooner. The old Comms to / Control to / release form are gone
- The PAR final is an ordinary Strip (HDG, ALT, Landed, Begin descent, Cleared to land; Missed approach and Show in PAR panel in ⋯). The PAR azimuth scope is in degrees; red below the glidepath starts at 0.5° (the FAA lower safe limit). The "Default glideslope" setting is gone: the PAR controller sets TDZE, TCH, DH and GPA in the PAR panel's header
- MARSA declared locally or at an MTR entry is no longer voided by an assigned heading or altitude; only a tanker MARSA before rendezvous is
- The Strip's airspace badge is amber only while the aircraft is inside an approved airspace that is not active
- No radar shows ground vehicles; Settings "Hide ground units" is gone. A flight's code shows in its data block only while it squawks the wrong one
- TOFI with one counterpart reads **TOFI to CTR** and sends at once; the ⋯ menu prints each heading once
- ATO and DD-1801 types arrive as ICAO designators (F-16C becomes F16)
- The carrier: the Marshal creates Strips (**Marshal · Recovery** / **Marshal · Launch**); PriFly has no pattern legs; **Trapped** sends the Strip to PriFly's RECOVERED Bay
- For the server operator: before deploying, read `infra/RUNBOOK.md` "v2 launch": delete `efsp-board.json` and `efsp-mutations*.jsonl` (an old handoff or RSU Strip stops start-up), check any `state/efsp-facility-incirlik.json` (no RSU) and `state/efsp-airspaces.json` (it must carry the jurisdiction areas), then build the terrain cache

### Changed: after the final tests
- Correlation is by beacon code or a binding only, never by callsign: `TRK?` and the `?` on a label are gone. To correlate an AI flight, type the code it squawks (6000–6777) into its Strip's beacon code; if that code later goes to a different AI aircraft the Strip says `NO TRK` instead of following it
- Airspace types are the FAA's: MOA, restricted, prohibited and warning. A range is no airspace type (make the airspace over it restricted, warning or a MOA, with the range controller as its user). A prohibited area is always in force (`IN FORCE`, no activation)
- The Incirlik RAPCON is the unclassified Adana MTMA (IFR separated from VFR, VFR to VFR traffic advisories); the control zone is Class D. Each jurisdiction area shows its VFR service, and Edit… sets CLASS and VFR SERVICE
- Once PAR has the flight nothing of its clearance alerts; after Begin descent only leaving the glidepath does (`GP ↓`/`GP ↑` on the Strip, `BELOW`/`ABOVE GLIDEPATH` on the PAR panel). The PAR azimuth window is fixed at ±3° (Shift+wheel zooms, double-click resets)
- The heading alert waits as long as the turn takes (3° a second, slower for a fast aircraft at 25° of bank) plus 15 s, and fires early if the turn stops or goes the wrong way
- Incirlik's runway and PAR final course are DCS's own runway (052.7°/232.7° true, 047° magnetic): they were 3° off. The DCS F10 ruler reads about 049.6 for the same line because it measures from grid north
- The PAR approach values can be set with nobody on the final; the `UNACTIVATED AIRSPACE ENTRY` chip appears only while the aircraft is inside the non-active airspace, like the amber badge
- The airport surface shows while you hold GC or LC (Incirlik), also on the black ATC scope, in dim grey
- LC's departure face no longer shows P/S, OPT and HOOK (they are in ▼); a cell you may not write on someone else's Strip is read-only
- The PANELS panel starts with ACTING AS; the radar list is folded behind one grey `RADARS · n` line
- The bullseye readout beside the cursor is hidden on an ATC-only scope and off the map
- A click or double-click never moves a Strip: the drop follows the dragged Strip, and a tab takes a drop only after 16 px of travel. A Strip that flashes on arrival keeps flashing when it is redrawn
- For the server operator: before deploying, read `infra/RUNBOOK.md` "v2 launch": a `RANGE` or `DANGER` airspace or `headingGraceSec` in `state/alerting.json` stops start-up; after the deploy AP edits LTAG-RAPCON to unclassified (or reset the Board)

### New
- Radar line-of-sight: radars now respect terrain — a target can be masked by mountains/terrain between it and the radar, instead of every radar seeing straight through the ground within its range ring
- Ground/ship radars use a realistic assumed antenna height (airborne radars still use live altitude) so LOS masking isn't unrealistically easy to trigger
- LOS terrain profile chart: hover a radar in the RADARS panel (with Radar Debug on) to see a terrain-vs-distance chart along its current beam, with the sight line and exactly where it's blocked
- Elevation contour overlay, toggleable under Settings → Map Overlays
- In-app update indicator in the topbar (checking / downloading % / ready-to-restart), so you can see and control an update without digging through logs
- "What's New" dialog after an update installs, showing what changed in the new version
- Flight following: start radar service on a contact with no Strip from the track panel (Strip, code and track in one step), and end it with **Radar service terminated** in the Strip's ⋯ menu
- The airspace-conflict alert: an aircraft inside an active airspace it may not be in shows an amber `SAA` on the scope and "Airspace conflict" on its Strip, by airspace type
- MARSA: a receiver under tanker MARSA is watched against the tanker (1,000 ft, 3 NM); a void stays shown until someone presses **Acknowledge**
- Remarks on every Strip: a one-line RMKS row, the whole remark in a small window on a click (Save, Ctrl+Enter, Esc); ⋯ → Edit remarks… writes the first one. A long value is cut with "…" and shown whole on hover
- ARSPC can be cleared back to undecided; an airspace copied from a mission drawing replaces the drawing on the map
- Map labels appear after login without a reload
- Jurisdiction areas: the airspaces panel shows whose airspace an aircraft is in (the LTAG control zone, the Incirlik RAPCON, the carrier area); off-by-default outlines on the map
- The airspace card lists the flights inside and filed through a restricted, prohibited or warning area or a MOA, with **Approve**
- Transits: **Request transit** through an active MOA, warning or restricted area from the Strip's ⋯ menu; the side that separates its users approves or declines on the airspace card. A grey `COORD` mark shows a flight filed through one that nobody has coordinated
- **Entry block…** in the ⋯ menu sets or lifts an approved entry's altitude block
- The FREQUENCIES panel: set, add and remove your own Facility's station frequencies at run time, including SFA spares
- The topbar clock reads `PAUSED` while the DCS mission is paused; no EFSP time moves until it resumes
- The map works without MapTiler: labels use bundled fonts, the basemap falls back to OpenFreeMap (a grey FALLBACK BASEMAP note), and terrain masking and contours come from DCS itself
- Settings → RADAR → Map: DCS drawings, DCS text marks and Airport surface (aprons, taxiways, runway numbers when zoomed in on a field); Conflict Alert → Show predicted paths
- The airspace editor's Pick DCS drawing list outlines the drawing on the map as you hover it
- The MARSHAL panel: click a holding flight's fuel or EAT to type it; the carrier map draws the marshal stack as its holding pattern, and the approach path and pattern while a recovery is under way
- Every panel scrolls when made small, with thin dark scrollbars
- Click a contact's data block to assign heading, speed or altitude when you own its Strip (Enter sends, Tab moves, Esc closes; TRACK or Shift+click opens the track panel)
- CD can create a departure Strip itself, and **VFR…** (or `.vfr`) makes a VFR departure in one step: a discrete code, a Strip in Cleared with its direction of flight (DIR), and the line to read
- **Transit complete** ends an approved transit by hand; the deciding side sees a grey `transit complete` line until it presses **Acknowledge**
- The PAR panel shows **FIN HDG** (the heading that holds the final course in the wind) beside the aircraft's heading, with a small heading scale on the azimuth scope
- The METRICS panel's Server section shows what crc-sync costs in CPU, memory and event-loop delay over the last minute
- Hover a Strip's coloured left edge to see what it means and what to do
