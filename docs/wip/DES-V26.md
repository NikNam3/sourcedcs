# DES-V26: crc-desktop v2.6.0, filed plans by adaptation, the go-around hand-back, the lean panels and the airport panel

Design, 2026-12-03. To build after the roles release (crc-desktop-v2.5.0, protocol 10, shipped 2026-12-03). Mockups:
`docs/wip/V26-HELD-mockup.html` (piece 3, v2) and `docs/wip/V26-AIRPORT-mockup.html` (piece 4). Every ruling below is
the human's unless marked **(my call)**; those are open to correction at review.

## 1. Why

- **Filed plans reach the wrong people by hand.** Today every OPS sees one global card queue of every DD1801 plan
  (`bay/ops-cards.js`, polled from `GET /api/flight-plan-list`) and picks plans out of it by clicking. Only OPS can use
  it, and only Incirlik has the Bay. In the real system distribution is automatic: the flight data processor prints a
  strip at the facility adapted for the departure field, a set time before the proposed time.
- **A go-around at the tower goes nowhere.** LC's only go-around is FINAL→TRAFFIC_PATTERN, keeping the Strip. An IFR
  missed approach belongs back with the radar controller that sent it.
- **The runway status and frequency panels draw everything for everyone.** With more fields (Konya, v3) they become a
  wall. A controller opens each for one question: "which runway, and can I use it?" and "contact who, on what?".
- **The airport panel is a bad ATIS panel.** You pick a field from the whole map, build ATIS text in a non-FAA format,
  press transmit, and the numbers do not match the DCS briefing: temperature is read at sea level
  (`crc-sync/src/grpc-client.js` `getAptWeather`), the wind direction is treated as radians plus 270° although the
  proto says `heading` is the direction it comes from, and visibility and clouds are manual (default 10 km, sky
  clear). The same wind feeds the wind-derived active runway and the PAR's field wind.

One release, **v2.6.0**, with all four pieces (human, C1). Each piece gets its own plan (`docs/wip/V26-PLAN-<n>.md`),
two reviews and an FAA walk before it is built.

## 2. Approaches considered

| Question | Options | Picked | Why |
|---|---|---|---|
| Unnamed departure fields | (a) Center file names `"*"`, the catch-all; (b) explicit lists, unlisted plans post nowhere with a warning | **a** (human) | A filed plan never vanishes; the openAIP round can replace the catch-all with per-FIR areas. |
| Stale proposed Strips | (a) removed a set time after P-time; (b) kept until dropped | **a, 2 h, per facility file** (human) | The real system purges unactivated proposals after an adapted time. |
| Pickup clearance at an uncontrolled field | (a) clearance and release one action by default, HOLD available; (b) always hold for release, release in a second call | **a** (human) | Most real pickups are one transmission. |
| Go-around receiver may refuse | REJECT or not | **no REJECT** (human) | The missed approach is pre-coordinated by LOA. |
| Where mission weather is read | (1) the SOT, `sim.weather`; (2) crc-sync extends `airport-weather.js` | **1** (human, A1) | Same pattern as `sim.time`/`sim.mission` (ADR 0168); atobrief can read it too. |
| Where NAVAID status, NOTAMs, bird watch live | (1) a crc-sync per-field store; (2) on the runway-status record; (SOT) | **the SOT, with a proper NOTAM domain** (human, B) | Shared run-time data; NOTAMs will grow past field NOTAMs. |
| Release grouping | (1) one v2.6.0; (2) weather + ATIS first as v2.5.x | **1** (human, C1) | |

## 3. Piece 1: filed plans post themselves by adaptation

### 3.1 Who gets a plan
- Each facility file gets **`planFields`**: the ICAO codes of the departure fields it receives plans for. Default
  (key absent): the Facility's own tower field, `runwayStatus.airportIcao`, when the Facility has an LC; else none.
  An approach file may add satellite or uncontrolled fields. **Exactly one** file in the deployment names `"*"`: every
  field no other file names (human, a). Shipped: CENTER `["*"]`.
- Start-up refuses: a field named by two files, two `"*"`, or no `"*"` while any file sets `planFields` **(my call:
  without a catch-all a plan could vanish, which the ruling forbids)**.
- A plan's departure field is `depAerodrome`. `ZZZZ` (field 18 `DEP/`) goes to the catch-all **(my call)**.
- Which Position, in the Facility that receives the field:
  1. **The field is the Facility's own tower field** (a controlled field):
     - the Facility has an **OPS** role: the plan posts to OPS as **PROPOSED** in OPS's PROPOSED Bay. "Has an OPS" is
       the military marker; there is no new flag (my call, accepted by silence in the conversation). OPS changes it,
       or assigns a beacon code, which unblocks its NLA; the NLA press hands it to CD as PENDING_CLEARANCE, as today
       (`departure.js` PROPOSED NLA).
     - no OPS: the plan posts to **CD** as **PENDING_CLEARANCE** in CD's pending-clearance Bay.
  2. **Any other field** (satellite or uncontrolled): a **pickup** (§4), to the Facility's AP, else its CTR.
- An unstaffed receiving Position works like any left Position: the Strip lands at it and the hat goes by its
  `consolidation` list (ADR 0110).

### 3.2 When it posts
- **The plan's `depTime` is real-world Zulu** (human, 1b: pilots file before a session, in real time). Posting reads
  the **wall clock**: a plan posts **45 min before its proposed time** in real time; a plan filed later posts at once.
  The date of flight (DOF, field 18) dates it; with no DOF, the next occurrence of the HHMM. Mission pause or a
  mission far from real time does not move it.
- **One time base each, converted at one place** (human: "the board can show either one as long as we stay
  consistent"). The plan keeps its real-world P-time as filed; posting, the post window and the purge read it against
  the wall clock. **The Board shows mission time** (ADR 0079), as every other Strip time: the Strip's P-time is the
  real P-time shifted by the current offset (mission now − wall now), recomputed when that offset moves by a minute or
  more (a pause, a mission time jump), so "departs in 30 min" stays true. One converter module does it; nothing else
  mixes the two. The filed real-world time stays in the filed data.
- **The lead time is per facility file** (`planPostLeadMin`, default 45) **(my call: expandability; the human gave
  45 min)**. JO 7210.3 ¶6-5-3 and AIM 5-1-6 give no strip-printing lead; it is an adaptation value.
- A plan whose proposed time is more than the purge time (§3.3) in the past is never posted.
- **A changed `depTime` re-arms both the post window and the purge clock** (AIM 5-1-13: a pilot delayed 2 h or more
  sends a new proposed time) **(my call, FAA walk)**.
- **The sourcedcs-web flight plan page gets a note** (human): the departure time is real-world UTC, and the plan goes
  to the controllers 45 min before it. (A redesign of that page to look like a DD1801 form is wanted later, not in
  v2.6.0.)
- **Which plans post** (human, 2c): IFR (`I`) and part-IFR (`Y`, `Z`) post as above; VFR (`V`) plans do not post and
  stay lookup data for a hand-made Strip.
- **A plan from a ship** (human, 4) posts to the Facility whose `planFields` names the ship: a FACSFAC Facility (the
  Navy's offshore control) once one exists, with the Center getting it through the catch-all until then. Nothing is
  built for FACSFAC in v2.6.0 **(my reading of "FACSFAC (and center of course)")**.

### 3.3 After it posts
- **One Strip per plan.** A live Strip whose callsign matches the plan's `aircraftId` stops the post; the existing
  Strip stays (a CD-made Strip wins). The plan is marked posted for this Board lifetime so it never posts twice.
- **Amended plan:** updates the Strip's filed data while it is PROPOSED or PENDING_CLEARANCE (the FAA reprints an
  amended strip). Once CLEARED or later, the change goes through the controller: the Strip shows that the filed plan
  changed (amber, needs-attention) and nothing is overwritten **(my call)**.
- **Pinned:** a controller's edit of Block 1 (callsign), 3, 3A or 3B (aircraft data, type, wake), any filed field or
  the P-time pins the Strip: its plan no longer reshifts it or overwrites a field (`planRef.pinned`, `plan-ref.js`).
- **Cancelled plan** (deleted in the SOT): removes the Strip while it is PROPOSED or PENDING_CLEARANCE; later, the
  same needs-attention note.
- **Purge:** a posted Strip still PROPOSED or PENDING_CLEARANCE **2 h after its proposed time**, or after its EDCT
  where it has one, is removed (`planPurgeMin`, default 120, per facility file; human. AIM 5-1-13 "a minimum of 2
  hours after the proposed departure time or EDCT"; JO 7210.3 ¶8-1-4 makes it a facility setting). It is audited like any removal. A Strip a controller made by
  hand is never purged **(my call)**.
- **Mission reset** (ADR 0108): the Board empties; plans whose window is open post again.
- **The card queue goes away**: `filed-plans` Bay view, `bay/ops-cards.js`, `GET /api/flight-plan-list` and the
  `ops-filed` Bay. The callsign lookup for a hand-made Strip (`GET /api/flight-plan-lookup/:callsign`) stays.
- Posting is a server actor, not a controller: the Mutation's actor is the system, named in the audit as plan
  posting **(my call)**.

## 4. Piece 1b: the pickup clearance at an uncontrolled field

**Built on the state model (2026-12-21): ADR 0191 and `docs/wip/V26-PLAN-PICKUPS.md` replace this section.** What
changed from the text below: no pickups Bay and no strip lifecycle (a pickup is a flight record, HELD by its target);
a field no file names goes to the owner of the airspace over it; the clearance carries the release (`C REL VOID t`,
`C HFR 10M`); the time check is the topbar clock; no overdue alarm and no field-blocked mark (the human's Q2); the
clearance issuer enters `AB` at a field without a tower (Q3); VFR to IFR adopts the plan (Q4); a ship's plan posts
nowhere (Q5). The text below is the earlier design, kept for the record.

From JO 7110.65 ¶4-3-4 (departure release, hold for release, release times, void times).

- The plan posts as a **DEPARTURE** in **PENDING_CLEARANCE** at the Facility's AP, else CTR, in a new **pickups** Bay
  (a Bay view, one per Position, like the others).
- **Short lifecycle**: PENDING_CLEARANCE → CLEARED → DEPARTED; no READY, TAXI, RUNWAY_QUEUE, LUAW (no tower). From
  DEPARTED it is an ordinary DEPARTURE: an AP hands it to the Center by `departureHandoff`; a Center keeps it.
- **The clearance and the release are one action by default** (human, a): the clearance carries a release answer from
  ADR 0174 (RELEASED, REL AT hhmm, HOLD with expect-N-min), each with an optional void time. HOLD gives a later release
  on the pilot's call. A clock-time release or void time carries a time check in the prompt (¶4-3-4c2, f2).
- **Void expiry does not cancel the clearance** (¶4-3-4f note): the Strip stays CLEARED and needs a new release. At
  void + 30 min (release + 30 with no void time) the obligation is **overdue** (¶4-3-4f1, ¶10-3-1), and until then
  the field shows as blocked to other IFR traffic (AIM 5-2-7) **(my call, FAA walk)**.
- **The release card works on the pickup Strip itself**: a field with no tower has no release airfield
  (`release-position.js` `airfieldOf` needs an LC), so the release answer is the pickup controller's own.
- **DEPARTED is the controller's** (radar contact). The airborne observer *prompts* when a track lifts off near the
  field; it never sets the state.
- **Made by hand:** CTR and AP may create a DEPARTURE only for a **pickup field** of their Facility (a field in its
  `planFields` that is not its own tower field; the catch-all counts for the Center), and it is always a pickup
  Strip. AP cannot create a departure at its own tower field; CD's and OPS's rights are unchanged **(my call)**. New
  in `authority/`: this is the walk the earlier ruling asked for.

## 5. Piece 2: the IFR go-around hand-back

Ruling 2026-12-03 (Q11 b), refined (human, 3): "IFR in general does return to the approach controller (or center if
center is managing the arrivals) but other arrangements can be made"; the controllers must stay **free**, with no
rules that box them in. The two real cases:
- *Planned go-around*, the climb-out given before: "upon completion of the approach fly runway heading climb 5000 ft
  return this frequency squawk 4353" (the aircraft goes back to the controller who gave it).
- *Missed approach*, after an ILS: the pilot flies the published missed approach and LC says where to go: "VENOM11
  going around." "VENOM11 roger, contact Incirlik Approach local channel 6." "VENOM11 push 6."

So:
- **Trigger:** LC, an ARRIVAL in FINAL (ARRIVAL Strips are IFR), **GO AROUND**. A PAR final keeps its own
  MISSED_APPROACH.
- **One press, a preselected receiver, free to change**: the GO AROUND choice opens with the receiver preselected and
  LC may pick any other Position that takes ARRIVALs (the slice-4 receiver picker: Facility, then Position), or
  **KEEP** (stays with LC, FINAL→TRAFFIC_PATTERN, as today). No restriction on whom LC picks.
- **The preselected receiver**: the Position that handed the arrival in, if staffed; else the facility file's
  `missedApproachTo` for LC (the LOA's default, JO 7210.3 ¶10-3-16), which defaults to the `arrivalFrom` sender (AP,
  or the Center at a field with no AP). An arrival LC took into closed traffic preselects KEEP **(my call)**.
- **New Strip state:** the Position that handed the arrival in is not recorded today; the Strip gets it on the handoff
  into LC and keeps it through pattern legs.
- **A HANDOFF exchange** (the ruling's PROPOSE and ACCEPT), also inside one Facility (LC→AP at Incirlik), which today
  has no PROPOSE: LC keeps the Strip until the ACCEPT. One narrow PROPOSE for LC (amends ADR 0172's rule that LC only
  receives). **No REJECT** (human). On ACCEPT the Strip lands as an ARRIVAL in **INBOUND** in the receiver's inbound
  Bay. An unanswered one raises the existing unanswered-handoff alert.
- **The prompt shows the receiver's frequency** (SOT records), nothing else: LC says what it says (dark cockpit).
  For military aircraft the pilot is not switched before the missed-approach altitude, MEA or MVA (¶4-7-4); that is
  the controller's to know, not a rule the Strip enforces.
- **Second approach:** the Strip carries a missed-approach count ("MA 1", "MA 2") and goes back to LC by the ordinary
  arrival handoff. Nothing else resets.

## 6. Piece 3: runway status and frequencies show what the controller asks

Mockup `docs/wip/V26-HELD-mockup.html` (v2). The blue question lines and the grey text around the panels are notes,
not product.

- **Runway status: one line per field**: ICAO, name, active end, and whether it can be used.
  - Your own field (any Facility you hold) always; any other field only when not normal: a runway closed, under works
    or inspection, a runway change open, or **arresting gear down** (human: kept as a not-normal case; a field with no
    gear configured says nothing about it).
  - Amber when waiting on someone or degraded; orange-red when the runway cannot be used.
  - A click on a line opens today's runway card (gear, pads, and the buttons at your own field). The normal fields fold
    into one grey "N more fields, all open" line, which opens them in place and folds again on reload.
- **Frequencies: who you send pilots to.**
  - First the Positions you hand pilots to, **Position and frequency only** (human: no "when to use it" hints; dark
    cockpit). Derived from the strip flow and the topology (`receiverFor`, `departureHandoff`, `arrivalFrom`), the
    same source as piece 2's go-around frequency.
  - Your own frequencies as one grey line; a click edits them as today.
  - Every other station behind a fold, grouped by Facility as today.
  - Not normal, shown even when folded: a station a facility file names has no value, or the SOT is unreachable
    (values OLD).

## 7. Piece 4: the airport panel

Mockup `docs/wip/V26-AIRPORT-mockup.html` ("looks fine", human). It replaces the APRT panel (`aprt-panel.js` and its
helpers, the topbar airport selector's ATIS role, manual weather, ATIS build/transmit/loop).

### 7.1 The panel
- **The field of the Facility you hold.** No picker. Holding two Facilities, or a Facility with satellite fields:
  a tab per field **(my call)**. Nothing held: the panel says so.
- Sections, one grey line each, open on a click:
  - **RUNWAY** (human: the runway info belongs here too, so the controller looks in one place): the active end and
    status, with crosswind and head/tail on the active end; open: both ends, the runway card and LC's buttons, the
    same component the runway status panel uses.
  - **WEATHER**: a METAR-style line (wind with gusts, visibility, cloud, altimeter, temperature); open: where each
    number comes from and when it was read.
  - **ATIS**: the current letter, its time, on air or not, and the frequencies; open: the full text. Read-only.
  - **NAVAIDS**: in service or out; OPS clicks one out or back (a NOTAM, §7.4); everyone else reads it.
  - **FIELD**: bird watch condition and field NOTAMs.
- Colours: grey when normal; amber waiting or degraded; orange-red cannot be used (the EFSP tokens).

### 7.2 The weather: `sim.weather` in the SOT
- The SOT reads **the mission's weather, the numbers the briefing shows**, through DCS-gRPC: there is no typed
  weather call in `dcs-grpc-protos`, so it is the mission-side `Eval` of `env.mission.weather`, which the SOT's DCS link already has
  (`sot/src/sim/dcs-link.ts`; human: "readable from the mission briefing via the protos"). Read at every mission load. A new answer each observation
  (§7.3). No answer: `NONE` with a reason, never a default; the ATIS goes off the air rather than read old weather.
- What it gives, per field. The SOT `airfields` record has no position or elevation today; the SOT reads them from
  DCS itself (`GetAirbases`) at mission load, like the sim facts, rather than adding admin data **(my call)**:
  - wind at the ground (`wind.atGround`), gusts from `groundTurbulence`;
  - **visibility from fog** (`enable_fog`, `fog.visibility`, `fog.thickness` against the field elevation) and dust
    (`enable_dust`, `dust_density`), else `visibility.distance`;
  - **the low-cloud edge case** (human): a cloud base at or below the field puts the field in cloud and brings
    visibility down; a low base gives the ceiling;
  - clouds from the **preset table** (the mission names only `clouds.preset`; a table of DCS presets to layers, cover
    and base offset, lives in the SOT's code or data);
  - temperature at field elevation (the mission gives it at sea level), QNH (`qnh`, mmHg) to inHg and hPa, QFE.
  - **No dew point**: DCS has no humidity; the ATIS omits it.
- **One weather for every field**: crc-sync's wind-derived active runway and the PAR's field wind read `sim.weather`
  too. `getAptWeather` stays only for the carrier's wind over deck (`ship-wind.js`, ADR 0113: a moving ship, at deck
  height), with its wind-direction and sea-level-temperature bugs fixed **(my call)**. The live wind with turbulence a unit flies through is a
  different thing and is out of scope.
- Dynamic weather (DCS weather systems that move) is not modelled: the briefing's static weather is the observation
  **(my call)**.

### 7.3 The ATIS: made and sent by crc-sync, automatic
- crc-sync builds the text in **FAA order** (JO 7110.65 ¶2-9-3): field name and letter, time of the observation, wind,
  visibility, sky, temperature, altimeter, approach in use, runways in use, NOTAMs (field and NAVAID), bird watch,
  "advise on initial contact you have information X" (the full ¶2-9-3 list is in the FAA walk; MANPADS, laser,
  wind shear and RwyCC items are left out until something produces them).
- **A new letter** (A-Z in order, ignoring the new day; back to A after an interruption of more than 12 h, ¶2-9-1) on
  (¶2-9-2b): every new official observation, changed or not; a runway or approach-in-use change; a new or cancelled
  NOTAM; a bird watch change. The routine observation interval is a field setting, **default 60 min** (human: hourly, the FAA/USAF practice). With the
  DCS briefing's static weather, new weather means mission load plus the routine observation; no SPECI thresholds.
- **No transition altitude**: the FAA format has none (¶2-9-3) **(my call, FAA walk)**.
- Sent over SRS with the existing server path (`atis-transmit.js`, DCS-gRPC TTS) on the field's `<ICAO>/ATIS` and
  `<ICAO>/ATIS-VHF` records, looping. **No client loop, no build, no transmit button, no mic recording** (human: fully
  automatic; my reading that recording is dropped, not contradicted).
- Runs for a field that has an `<ICAO>/ATIS` record and an OK `sim.weather` answer, **while any Position of the field's
  Facility is staffed** **(my call: DCS TTS is not free, and an unworked field has no ATIS)**.
- The current letter is on the wire, so the panel, the strips (ATIS block, if any) and the go-around prompt agree.

### 7.4 NOTAMs and field conditions: in the SOT
- A new SOT domain **`notams`** (human: "a proper NOTAM section into the SOT even if we only have field notams for
  now"). Modelled on the ICAO NOTAM: an id (series, number, year), type (NEW, REPLACE, CANCEL), location (item A,
  ICAO), start and end (items B/C, Zulu, `PERM` allowed), optional schedule (D), text (E), optional lower and upper
  limits (F/G), and a **structured subject** so a program can read it (the Q-code idea):
  - `FIELD`: free text (taxiway closed, lights out, works);
  - `NAVAID`: a NAVAID id from the field's list and a condition (`U/S`), what the panel's NAVAID buttons write.
    **Back in service CANCELs the U/S NOTAM**; a NOTAM states the abnormal status only (JO 7930.2 ¶4-2-1).
  - Other subjects (runway, airspace) later; the shape must allow them without a migration of the old ones.
- A change is cancel-and-reissue (FAA domestic) or REPLACE (ICAO); since the fields are ICAO locations, ICAO's NEW,
  REPLACE, CANCEL stays.
- Times are Zulu dated by the mission clock (`sim.time`), so a NOTAM's validity follows the sim. Expired NOTAMs drop
  out of the answer (kept in the audit).
- **Field conditions**: a small SOT record per field (`airfields.conditions` or its own domain; the builder picks the
  name): bird watch condition (LOW, MODERATE, SEVERE). Not a NOTAM.
- **The field's NAVAID list** (TACAN channel, ILS per runway end, PAR) is shared reference data: a new field on the SOT
  `airfields` record, sent by admin **(my call; it is nowhere today)**.
- **Senders, as in reality** (human, 6; JO 7930.2 ¶5-1-1: airport management observes and reports the aerodrome,
  the tower only reports to it): at a military field **OPS** (Airfield Management) issues NOTAMs and NAVAID outages
  through `crc-sync`; at a civil field `admin` stands in for airport management. LC and the others see NAVAIDS and
  NOTAMs read-only and tell OPS. `admin` can always send. Bird watch condition: OPS as well, until DAFI 91-212 is
  checked by hand for who declares it. crc-sync acks a controller's change only after the SOT answers (as frequencies, ADR 0171).
- crc-sync follows both topics; the panel and the ATIS read them.

## 8. Release

- WIRE_PROTOCOL bump (new Bay views, the pickup lifecycle, the go-around op, ATIS state, field status): `npm run
  wire:record`. Tag `crc-desktop-v2.6.0` after the merge, as v2.5.0.
- Facility file changes: `planFields`, `planPostLeadMin`, `planPurgeMin`, the pickups Bay, the `ops-filed` Bay gone.
  `state/` is strict: check prod `state/` before the release (feedback: boot the new crc-sync against a copy).
- SOT: `sim.weather`, `notams`, field conditions, the `airfields` NAVAID list; migrations; admin sends the NAVAID lists.
- Each new SOT domain gets an ADR, as 0169-0171. New ADRs also for plan posting (amends the OPS card queue), the
  pickup lifecycle, the go-around PROPOSE (amends 0172) and the automatic ATIS (amends 0158 §5's client loop).

## 9. Left to the builder

- Module layout per piece (no god files, split before ~300 lines). Expected homes: `crc-sync/src/efsp/plan-post/`
  (window, matcher, purge), the pickup rules in `authority/strip-types/`, `crc-sync/src/atis/` (text, letter, loop),
  SOT `src/domains/notams/` and the weather reader beside `src/sim/`, the airport panel as `panels/airport/`.
- Thresholds for a significant weather change, from the FAA text.
- The cloud preset table's source and format.
- The field-conditions name in the SOT.
- Which roles may send NOTAMs, proposed in the piece's plan.
- Whether the mission table's `wind.atGround.dir` is "from" or "to": check against the DCS briefing screen before
  trusting either.

## 10. Open

None held for the human. To check by hand: DAFI 91-212 (bird watch levels, who declares them, BWC on the ATIS) and
DAFMAN 13-204 (Airfield Management's NOTAM role); the e-publishing site refuses automated reads.
