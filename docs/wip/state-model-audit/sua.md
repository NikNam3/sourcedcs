# SUA audit: the FAA's special use airspace against today's code (2026-12-05)

Research for DES-STATE-MODEL. Read-only; no code changed. Marks: **FAA** (the code does what the text says), **FAA-DIFF**
(the text says something else, cited), **OURS** (no FAA basis found), **UNVERIFIED** (not read in the text; listed at the
end). Proposals in the last section are proposals only.

## SOURCES READ

Fetched from faa.gov / ecfr.gov on 2026-12-05 (HTML, converted to text; the earlier audit's copies of 7110.65 and the
P/CG in `/tmp/claude-1000/s/167868036279/scratchpad/faa2/` reused for those, same day):

- **JO 7110.65BB**: 2-1-11 (MARSA), 2-7 (single altimeter setting in SUA), 4-7-12 (SUA activation), 5-2 (code 4000 in
  restricted/warning areas), 5-13-1 (ERAM CA/MCI, Group Suppression), 5-13-10 (ERAM SAA status), 5-14 (STARS: CA/MCI,
  MSAW, ARV; no airspace alert), 8-6 (separation from airspace reservations), 9-2-6, 9-2-13, 9-2-21 (by grep),
  **9-3-1 to 9-3-4 in full**, 13-1-1 to 13-1-4, 13-1-17 (EDST, airspace configuration elements).
- **JO 7400.2R**: 21-1-1 to 21-1-17 (SUA policy: types, joint use, controlling/using agency), 21-2 (legal descriptions,
  times of use, "by NOTAM", 21-2-5 NOTE), 22-1 (prohibited), 23-1 (restricted, joint use 23-1-5), 24-1 (warning),
  25-1 (MOA, joint use 25-1-6), 26-1 (alert), 27-1, 27-3 (CFA), 28-1 (NSA).
- **JO 7210.3EE**: 2-1-18 (areas exempt from the boundary minima), 2-1-19 (SAA scheduling), 2-1-28/29 (ATCAA data, SUA
  frequencies), 6-3-5, 6-6-1 to 6-6-5 (EDST, Airspace Status View), 8-2-10 (ERAM SAA adaptation: cold/pend/hot), 18-2
  (weather into active SAA). Grepped 2-2, 2-6, 3-7, 3-8, 4-3, 6-1, 6-4, 8-1, 8-3, 10-3, 10-4, 12-6, 18-5: nothing more.
- **JO 7610.14A** (Non-Sensitive Procedures for Special Operations): 3-3-1 to 3-3-5 (ATCAA and MOA procedures), 8-1-8 to
  8-1-11 (MRU: ATC facility duties, release of airspace, Whiskey Alert), 9-1, 9-2 (ATCAA).
- **AIM**: 3-4-1 to 3-4-9 (SUA), 3-5-2 (MTRs).
- **14 CFR**: 73.1-73.19 (restricted), 73.81-73.85 (prohibited), 91.133. 91.137 fetched, not relevant (TFRs).
- **P/CG**: SPECIAL USE AIRSPACE (all seven sub-entries), SPECIAL ACTIVITY AIRSPACE, ATC ASSIGNED AIRSPACE, AIRSPACE
  CONFLICT, AIRCRAFT CONFLICT, MARSA, ALTITUDE RESERVATION, STATIONARY ALTRV, MILITARY TRAINING ROUTES. The P/CG has **no**
  entry USING AGENCY, CONTROLLING AGENCY, PARTICIPATING or JOINT USE (searched); those terms come from 7400.2 21-1-10/11,
  14 CFR 73.15/73.17 and the 9-3-2 NOTE.
- Code (worktree `sourcedcs-v26-p1`, commit ba0b1292): `crc-sync/src/efsp/airspace-schema.js`, `airspace-store.js`,
  `airspace-entry-alert.js`, `airspace-calendar.js`, `airspace/`, `authority/airspace.js`,
  `board/ops/approve-airspace-entry.js`, `marsa-store.js`, `flight-data-store.js` (`airspace.owner`, separation regimes),
  `conflict-alert.js`; `sot/src/domains/bookings/`; `sourcedcs-web/routes/bookings-airspace.js`; ADRs 0119, 0125, 0128,
  0144; `docs/wip/DES-STATE-MODEL.md` §5.2, §5.5, §6.3, §10b; `state-model-audit/faa.md` M17.

## FAA MODEL BY KIND

Common frame (7400.2R 21-1-3, 21-1-4; AIM 3-4-1): SUA = "airspace of defined dimensions wherein activities must be
confined because of their nature, or wherein limitations may be imposed upon aircraft operations that are not a part of
those activities, or both". Seven types: prohibited, restricted, MOA, warning, alert, CFA, NSA. Prohibited and restricted
are regulatory (14 CFR 73); the rest are not. SUA is a subset of **Special Activity Airspace (SAA)**, which also holds
ATCAAs, ALTRVs, MTRs, refueling tracks/anchors, TFRs (P/CG SAA).

Two parties (7400.2R 21-1-10, 21-1-11; 14 CFR 73.15, 73.17):

- **Using agency**: the unit whose activity needs the airspace. Uses it only for its purpose; schedules it (procedures in
  an LOA/LOP); keeps the controlling agency informed of changes "to include the completion of activities for the day";
  gives a point of contact for schedules, emergencies, weather diversions. For a restricted area it also "Authorize[s]
  transit through, or flight within, the restricted area as feasible" (73.15 (c)(2)).
- **Controlling agency**: "the FAA ATC facility that exercises control of the airspace when a SUA area is not activated"
  (21-1-10); a military ATC facility may be named. None is designated for prohibited, alert, CFA or NSA (21-2-5 NOTE).
  It "may authorize transit through or flight within a restricted area in accordance with a joint-use letter" (73.17).

**Activation, schedule, release** (7400.2R 21-1-8, 21-2-4, 23-1-5; 7610.14A 3-3-2, 3-3-3; 7210.3EE 2-1-19, 8-2-10):

- *Times of use / time of designation* are published: specific hours, continuous, "by NOTAM", "other times by NOTAM",
  sunrise-sunset, intermittent (21-2-4). "Under no circumstances may SUA be activated by a NOTAM unless the words 'By
  NOTAM' ... are stated in the SUA legal description." The controlling agency originates the NOTAM for MOA activity at
  other than published times, at least 2 hours before (7610.14A 3-3-3).
- The using agency establishes "a real-time activity schedule ... and forward[s] the schedule and any subsequent changes
  to the controlling agency", and reports periods of nonuse of 1 hour or more (7610.14A 3-3-2).
- **Joint use**: "SUA must be returned to the controlling agency and become available for access by nonparticipating
  aircraft during periods when the airspace is not needed by the using agency" (21-1-8 a). Restricted, warning and MOA
  are joint use unless justified; prohibited never; alert and CFA "joint-use by design" (21-1-8 b, c). The joint-use
  LOA/LOP holds "the real-time activation/deactivation of the airspace" and "the timely activation, return, or recall of
  the airspace" (21-1-8 d, 23-1-5 b).
- Words: the area is **released to the controlling agency** (7110.65 9-3-1 c) = **returned** (7400.2 21-1-8 a); the
  using agency **recalls** it (23-1-5 b, d). Separately, ATC may **release** airspace **to an MRU** and "retains the
  authority to recall delegated airspace" (7610.14A 8-1-9 NOTE, 8-1-10): the same verb, the other direction.
- Automation status: ERAM adapts every SUA (except CFA and alert) and ATCAA in its problem-detection area for "SAA
  scheduling and alert processing"; each is **cold (inactive), pending (pend), or hot (active)** (7210.3EE 8-2-10). The
  Airspace Status View must reflect current SAA status (6-6-2, 6-6-3; 7110.65 5-13-10). Facility directives name a
  primary and secondary position that update status and activation schedule (6-6-5 b). "Activating or scheduling the
  SAA in the Airspace Status View does NOT constitute coordination for activation of airspace" (7110.65 13-1-17 NOTE).
  SAMS holds the schedules (2-1-19 a.2).

| Kind | What it is | Activation | ATC duty to nonparticipating IFR | VFR | Inside |
|---|---|---|---|---|---|
| **Prohibited** (P-) | "no person may operate an aircraft without permission of the using agency" (22-1-1; 73.83); national security; surface up, "normally ... 'continuous'" (22-1-4) | none: continuous; no controlling agency (21-2-5 NOTE); no joint use (21-1-8 c) | 9-3-2 minima (500/1000 ft, 3/6 NM), unless an area facility management exempts (7210.3 2-1-18: "vector aircraft to remain clear of the peripheral boundary") | denied too (73.83, 91.133) | only with using-agency permission **and** an FAA certificate of waiver/authorization (22-1-5); emergencies, SAR and law enforcement excepted |
| **Restricted** (R-) | flight "not wholly prohibited, is subject to restriction"; hazardous activities (23-1-1, 23-1-2) | time of designation; intermittent ones need "by NOTAM" (21-2-4); joint use by LOA: "Flight within an active restricted area is controlled by the using agency except when the area has been returned to the controlling agency" (23-1-5 a) | 9-3-2 minima or LOA routing through it; boundary-exempt areas only vectored clear (2-1-18); non-joint-use: "clearance cannot be issued for flight therein without the appropriate approval" (9-3-4 NOTE) | denied without advance permission of the using or controlling agency (73.13; 91.133 a) | participants (using-agency approved) may deviate from part 91 subpart B as needed (91.133 b) |
| **MOA** | "to separate or segregate certain non-hazardous military flight activities from IFR aircraft and to identify for VFR aircraft where these activities are conducted"; outside Class A (25-1-1) | times of use, "by NOTAM" for other times (7610.14A 3-3-3) | "IFR aircraft may be routed through the airspace, by agreement between controlling and using agencies, when approved separation can be provided from the MOA activity" (25-1-6 a); "Otherwise, ATC will reroute or restrict" (AIM 3-4-5 a) | "VFR aircraft are not denied access" (25-1-6 a); pilots should contact the controlling agency for traffic advisories (AIM 3-4-5 c) | ATC separates inside if it provides IFR service, unless MARSA (7610.14A 3-3-4 a); pilot stays inside (3-3-4 b) |
| **Warning** (W-) | from 3 NM offshore, "activity that may be hazardous to nonparticipating aircraft"; purpose: "to warn" (24-1-2) | as restricted; joint use where FAA has ATC authority (24-1-5) | 9-3-2 minima, or LOA transit (24-1-5 applies 23-1-5) | "not excluded ... on notice" (24-1-3 d) | participants in grandfathered segments may deviate from part 91 B (24-1-3 c) |
| **Alert** (A-) | high volume of training or unusual activity, **not hazardous**, all VFR, all under the CFRs without waiver (26-1-2, 26-1-5) | none (charted, information) | **none**: 9-3 "not applicable to Alert Areas" (9-3-1 NOTE) | free; "equally responsible for collision avoidance" (AIM 3-4-6) | no ATC rule |
| **CFA** | ground-based hazardous activity that is **suspended** when an aircraft approaches; not charted; user keeps visual lookout; no NOTAM (27-1, 27-3) | by the user, OSG approval letter | **none**: "no requirement for nonparticipating aircraft to avoid the airspace, nor are any communications or ATC separation requirements imposed" (27-1-3 b) | free | user's responsibility entirely |
| **NSA** | "voluntary flight avoidance is requested"; may be temporarily prohibited by 14 CFR 99.7 via NOTAM (28-1-2, 28-1-3) | none (or an SSI/TFR NOTAM) | none in 9-3 (NSA is not in 9-3-1's list) | voluntary avoidance | n/a |
| **ATCAA** | "Airspace of defined vertical/lateral limits, assigned by ATC, for the purpose of providing air traffic segregation between the specified activities ... and other IFR air traffic" (P/CG); not SUA, not charted; DoD ATCAAs at or above FL180, normally over SUA as a "SUA/ATCAA complex" (7610.14A 9-1-2, 9-1-3) | scheduled by the using agency (3-3-1, 3-3-2); "The controlling agency is the approving agency for the use of an ATCAA" (9-1-3 b); entered in SAMS (9-2-1) | 9-3-2 minima, same as SUA; VFR-on-top phraseology adds "(name) IS ATC ASSIGNED AIRSPACE" (9-3-3) | n/a (Class A above FL180) | as MOA (3-3-4); an approved ALTRV does **not** exempt from an ATCAA (9-3-1 d) |
| **Stationary ALTRV** | a reserved fixed volume for a time (P/CG) | approved by the FAA (CARF) | 9-3-2 minima; space ones: remain clear | VFR not prohibited (9-3-2 NOTE) | mission project officer's approval (9-3-1 NOTE) |
| **MTR** (IR/VR) | low-altitude, >250 kt training routes (AIM 3-5-2) | scheduled; IR per 9-2-6 | 9-2-6 (separation on IR routes; MARSA routes by LOA, 9-2-6 c) | "not prohibited from flying within an MTR" (AIM 3-5-2) | MARSA only where designated (9-2-6 c) |

Temporary restricted areas (30 days max, 23-1-6) and temporary MOAs (45 days, 25-1-7) are the same kinds, uncharted, by
Domestic Notice.

## ATC DUTIES

**Who is nonparticipating.** "Nonparticipating aircraft refers to those aircraft for which you have separation
responsibility and which have not been authorized by the using agency to operate in/through the special use airspace,
ATCAA, or stationary ALTRV" (9-3-2 NOTE). So the rule binds only flights ATC separates (IFR, and VFR where the class says
so); a VFR aircraft in a MOA is no one's nonparticipant.

**When the rules do not apply** (9-3-1): the airspace is an alert area or CFA; or (a) the pilot says permission was
obtained from the using agency; (b) the using agency says it gave permission ("may be relayed to the pilot"); (c) the
restricted/warning area, MOA, ATCAA or stationary ALTRV "has been released to the controlling agency"; (d) the aircraft
is on an approved ALTRV, unless the area is an ATCAA.

**Minima from active SUA/ATCAA/stationary ALTRV** (9-3-2), unless an LOA/LOP provides for clearance in/through/adjacent:

1. Vertical: an altitude per 4-5-2/4-5-3 "at least 500 feet (above FL 290-1000 feet) above/below the upper/lower limit".
2. Radar: 3 miles (FL600 and above, 6 miles) from the peripheral boundary. Exception: areas facility management has
   identified (security or non-aircraft hazards, 7210.3 2-1-18): "vector aircraft to remain clear of the peripheral
   boundary"; and the 500/1000 ft addition is not required for them (9-3-3 exception).
3. Nonradar: airways/routes whose width or protected airspace does not overlap the boundary.
4. Space launch/reentry areas (AHA/THA): special rules, not relevant here.

**VFR-on-top** near active SUA: 500 ft above/below the limits, or a routing with approved separation (9-3-3).

**Transit of active SUA/ATCAA** (9-3-4): with an LOA/LOP with the using agency and permission granted, "Comply with the
instruction/clearances issued by the Using Agency and provide the applicable separation minima between aircraft when two
or more aircraft are transiting"; if unable, clear per 9-3-2. "The FAA has no jurisdictional authority over the use of
nonjoint use prohibited/restricted/warning area airspace; therefore, clearance cannot be issued for flight therein
without the appropriate approval."

**With an MRU working the area** (7610.14A 8-1-9, 8-1-10, 8-1-11):

- Airspace is released to the MRU by LOA; "ATC must resolve all conflicts prior to releasing"; "The Using Agency assumes
  responsibility for separation of participating aircraft"; MRU gives boundary calls and confirms the altitude block on
  entry.
- An IFR nonparticipant cleared to transit restricted/ATCAA/warning: ATC coordinates with the MRU "at least 5 minutes
  prior to the ATCAA/SUA boundary penetration to obtain from the MRU a release to ATC of altitude(s) and/or flight
  level(s) throughout the entire ATCAA/SUA"; sub-areas may be used if on all units' radars; ATC transfers the flight
  information to the MRU.
- A VFR nonparticipant on radar advisory service: ATC "must alert them of the active MOA/Warning Area"; if the pilot
  will penetrate, ATC advises the MRU and transfers the flight information; "It is the pilot's responsibility for
  separation from non-participating aircraft" (8-1-9 a).
- Spill-out: the MRU calls "WHISKEY ALERT" to the controlling agency (location, code, altitude, intentions...), 8-1-11.
- MRU returns unneeded airspace and advises when activities end (8-1-11).

**Without an MRU (ATC works the area)**: "When IFR service is provided by the ATC facility within the area, the
separation within the area is the responsibility of the ATC facility unless MARSA is established"; the pilot cleared in
"is responsible for remaining within the area" and ATC "should assist" (7610.14A 3-3-4).

**MARSA** (2-1-11): "a military command prerogative"; "ATC facilities do not invoke or deny MARSA. Their sole
responsibility ... is to provide separation between military aircraft engaged in MARSA operations and other
nonparticipating IFR aircraft." "ATC is not responsible for determining which military aircraft are authorized to enter
special use airspace/ATCAAs" (2-1-11 c). Group Suppression of CA in ERAM only for "military aircraft engaged in special
military operations where standard en route separation criteria does not apply" (5-13-1 c).

**Other duties**: on SUA/MTR activation, act to separate nonparticipating IFR and issue advisories; the D NOTAM need not
be read to the pilot (4-7-12). Code 4000 in restricted/warning areas unless assigned (5-2); single-altimeter-setting
operations inside are DoD's (2-7). Weather deviations into active SAA: telecon with the using agency, TMIs (7210.3 18-2).

**Who authorises participation and transit**: the using agency (73.15 (c)(2); 9-3-1 a-b; 9-3-4; 2-1-11 c: DoD ensures
its pilots "have coordinated with the scheduling agency, have obtained approval for entry"). The controlling agency only
when the area is released to it, or under a joint-use letter in which the using agency notifies it that it may grant
transit (73.15 (b), 73.17). For ATCAAs the controlling agency approves the use of the ATCAA itself (7610.14A 9-1-3 b).

**FAA automation**:

- **ERAM/EDST**: predictive. EDST "uses current plan data, forecast winds, aircraft performance characteristics, and
  track data to derive expected aircraft trajectories, and to predict conflicts ... between aircraft and special use or
  designated airspace" (13-1-1, 7210.3 6-6-1). P/CG AIRSPACE CONFLICT: "Predicted conflict of an aircraft and active
  Special Activity Airspace". P/CG AIRCRAFT CONFLICT: "A Blue alert is used for conflicts between an aircraft and
  predefined airspace." The controller scans for "aircraft-to-airspace alerts" and acts "as early as practical"
  (13-1-2); trial planning tests a clearance against them (13-1-3). Alerts only against **hot** SAA (P/CG "active").
- **ERAM display**: SAA status view; "SAA DOWN" when status stops updating (5-13-10).
- **STARS**: 7110.65 5-14 names CA/MCI, MSAW, ARV; **no aircraft-to-SUA alert** in the text.
- **CA suppression**: Group Suppression for MARSA-type operations (5-13-1 c.1(b)); STARS inhibit (5-14-6 c.2).

## TODAY'S CODE VS FAA

### Airspace registry (`airspace-schema.js`, `airspace-store.js`, `authority/airspace.js`)

| Rule in the code | Verdict |
|---|---|
| AREA types MOA, RESTRICTED, PROHIBITED, WARNING (ADR 0144) | **FAA** for the four ATC works; **FAA-DIFF** by omission: ATCAA (an SAA ATC separates from, 9-3-2) is missing; alert/CFA/NSA rightly carry no ATC duty (9-3-1 NOTE, 27-1-3 b) |
| ROUTE types IR, VR, SR, LLTR | IR/VR/SR **FAA** (AIM 3-5-2, 9-2-6); LLTR **OURS** (not an FAA term) |
| States SCHEDULED, ACTIVE, RELEASED, RETURNED; "hot/cold display sugar" (from the implementation guide §4.6.4) | **FAA-DIFF**: ERAM's states are cold, pend, hot (7210.3 8-2-10). RELEASED and RETURNED are two steps where the FAA has one act: released to the controlling agency = returned (9-3-1 c, 21-1-8 a). RELEASED-but-not-RETURNED has no FAA meaning |
| The using agency schedules and requests activation; the controlling Position approves; with no using agency the controlling Position activates alone | **FAA-DIFF/inference**: the using agency schedules and keeps ATC informed (21-1-11, 7610.14A 3-3-2); activation is per the joint-use LOA's "real-time activation/deactivation" (21-1-8 d). An ATC approval step exists only for ATCAA use (9-1-3 b) and for release to an MRU ("resolve all conflicts prior to releasing", 8-1-10 a). In the FAA the status entry is not the coordination (13-1-17 NOTE); here it is (**OURS**, acceptable: the board is the phone) |
| DenyActivation (area), DelayActivation (route, "ATC should not deny, only delay", cited as JO 7610.14 6-6-5) | Deny: **OURS** (no FAA text found where ATC denies a scheduled MOA). Delay for routes: not re-read (**UNVERIFIED**) |
| No "recall" by the using agency of a returned area, and no ATC recall of airspace released to an MRU | **FAA-DIFF** (23-1-5 b, 8-1-9 NOTE) |
| `ScheduleAirspace` window, and separately the SOT booking calendar ("information only, never changes state") | **OURS**: two schedules. FAA has one (SAMS, 2-1-19; the using agency's real-time schedule, 3-3-2) |
| Booking conflict: 999 ft between bookings of one airspace, one altitude per booking (SOT `bookings/conflict.ts`) | **OURS**. FAA: the using agency determines "priority of use" (7610.14A 3-3-2 a); a booking is a time and an altitude block, no fixed 999 ft |
| Only the controlling Position (or the web admin) defines an airspace (ADR 0119 §1) | **OURS**, stands in for FAA HQ/OSG designation (21-1-5); fine for a squadron |
| PROHIBITED always in force, never scheduled (ADR 0144) | **FAA** ("normally ... continuous", 22-1-4); entry approval by the using agency **FAA** (73.83) but the FAA also needs a waiver (22-1-5), not modelled |
| A PROHIBITED area has a controlling Position "only so the alert reaches someone" | **OURS** (21-2-5 NOTE: none designated) |
| Every area joint use (ADR 0144, SUA-Q6 a) | **FAA-DIFF**: non-joint-use restricted/warning areas exist and ATC cannot clear into them (9-3-4 NOTE, 21-1-8 b) |
| No boundary-exempt flag | **FAA-DIFF**: 7210.3 2-1-18 areas are vectored clear without the 3 NM/500 ft |
| `flight.airspace.owner` CONTROLLING_AGENCY/USING_AGENCY, separation regimes ATC/MARSA/USING_AGENCY/DUE_REGARD/SEE_AND_AVOID (ADR 0018, 0025) | from the implementation guide, **OURS** as structure; USING_AGENCY separation matches 8-1-10 c; DUE_REGARD is a real military term not read here (**UNVERIFIED**) |

### Airspace-entry alert (`airspace-entry-alert.js`, ADR 0119/0144)

| Rule | Verdict |
|---|---|
| Fires on actual containment, now; no look-ahead | **FAA-DIFF**: EDST predicts (13-1-1; P/CG AIRSPACE CONFLICT "Predicted") |
| No buffer: alerts only inside the area | **FAA-DIFF**: a nonparticipating IFR aircraft must be 3 NM (6 NM at FL600+) and 500 ft (1000 ft above FL290) clear (9-3-2); inside the area the minimum is long lost |
| Only in force (ACTIVE, or PROHIBITED) areas | **FAA** (9-3-1 c; ERAM alerts on hot SAA) |
| Tracked IFR without approval in MOA/WARNING alerts (marked "ours" in the ADR) | **FAA** in substance: an unauthorised IFR aircraft is a nonparticipant separated from the area (9-3-2); the "ours" label can go |
| Tracked VFR in MOA/WARNING never alerts | **FAA** (25-1-6 a; 24-1-3 d; 9-3-2 NOTE: not a flight ATC separates) |
| Any aircraft (VFR too) in RESTRICTED/PROHIBITED without approval alerts | **FAA** for the rule (73.13, 73.83, 91.133); the **alert for VFR** is OURS (no FAA automation does it), harmless |
| Untracked contact reporting altitude in RESTRICTED/PROHIBITED alerts; never in MOA/WARNING | **OURS** (no FAA automation alerts on an untracked target vs SUA) |
| MTRs never alert | **FAA** in spirit (AIM 3-5-2: nonparticipants not prohibited) |
| Approved = Strip `airspaceEntry`, flight data `comms.airspaceId`, an MRU TOFI, an APPROVED transit | Transit and entry: **FAA** (9-3-1 a-b, 9-3-4). `comms.airspaceId` (the working frequency) and the TOFI as approval: **OURS** (the TOFI one close to 8-1-10). The approval record does not say **who** permitted (pilot report, using agency, released area): **FAA-DIFF** with 9-3-1 a/b, which name the source |
| "VFR" = no active assigned altitude and no heading (ADR 0119), later the VFR strip (ADR 0146) | the heuristic was **OURS**; flight rules are a filed/cleared fact |
| Filters < 50 kt, track < 10 s; amber `SAA` tag in the data block; click acknowledges | **OURS** (P/CG: EDST Blue alert in a list, not a data-block tag; STARS has none) |
| Not limited to en route | **OURS** (STARS has no SUA alert) |
| Delivered to the controlling Position and the Strip holders | **OURS**, reasonable |
| "Inside" amber badge and UNACTIVATED_AIRSPACE_ENTRY when a working flight is in a not-active area (guide §9.11) | **OURS** (implementation guide, no FAA text: an area not active is simply the controlling agency's) |
| COORD mark: an IFR flight's filed route crosses an active transit-type area with no transit or approval (ADR 0136) | the closest thing to an EDST airspace probe (predictive, by route): **FAA** in spirit, **FAA-DIFF** in detail (no 3 NM/500 ft buffer, filed altitude instead of the current plan, no time) |

### Transit (`airspace-store.js` transit ops, `authority/airspace.js`, ADR 0128/0136/0144)

| Rule | Verdict |
|---|---|
| Transit exists for active MOA, WARNING, RESTRICTED; none for PROHIBITED; none when not active | **FAA** (9-3-4; 9-3-1 c; 22-1-5) |
| Requested by a Strip holder of the flight | **FAA** (the controller coordinates with the using agency, 9-3-4) |
| Decided by the MRU's Positions when the using agency is an MRU | **FAA** (8-1-9 b.1, 8-1-10) |
| Otherwise decided by the **controlling Position**; a scheduling using agency (OPS) only reads | **FAA-DIFF**: the using agency authorises transit (73.15 (c)(2); 9-3-4); the controlling agency only when released or per joint-use letter (73.15 (b), 73.17). 7610.14A 3-3-4 a (ATC separates inside an ATC-worked area) says who separates, not who permits |
| IFR only; VFR gets nothing new | MOA/WARNING: **FAA**. RESTRICTED: **FAA-DIFF**: a VFR aircraft needs permission too (73.13); today only via `ApproveAirspaceEntry` |
| Self-coordination when requester = decider | **OURS** |
| No release record: restrictions are ordinary assigned altitudes on both sides' Strips (H151) | **FAA-DIFF** in form: 8-1-9 b.1 is "a release to ATC of altitude(s) ... throughout the entire ATCAA/SUA", obtained ≥ 5 min before entry; the human chose not to model it (H151 MT-Q2 b) |
| "Transit complete" by hand, COMPLETED then Acknowledge; decline shown 5 min; NO_LIVE_STRIP sweep | **OURS** (FAA silent on how a transit ends; the research's inference was one passage) |
| Release of the area ends every transit | **FAA** (9-3-1 c) |
| An approved transit suppresses the entry alert | **FAA** (9-3-4 "permission has been granted") |
| No 5-minute prior coordination with the MRU, no transfer of flight information to it | **FAA-DIFF** (8-1-9 b.1), not built (ADR 0128 "Not covered") |

### Entry approval (`approve-airspace-entry.js`)

| Rule | Verdict |
|---|---|
| Approves a flight to work in an area, with a frequency and an optional altitude block; warns, never refuses, if not active | approval **FAA** (9-3-1 a-b); the frequency change and "warn when not active" **OURS** |
| Sent by the Strip holder (relay) or the using agency | using agency **FAA** (73.15 (c)(2)); the holder **FAA** only as a relay of a permission that happened (9-3-1 NOTE); today the holder can approve without any using-agency act recorded (**FAA-DIFF**) |
| Entry block checked by conformance when no assigned altitude (ADR 0128 §4) | **OURS**, consistent with 8-1-10 e (block confirmed on entry) |

### MARSA and CA (`marsa-store.js`, `conflict-alert.js`)

| Rule | Verdict |
|---|---|
| An ACTIVE MARSA relation is one CA group (no alerts inside it) | **FAA** (5-13-1 c.1(b) Group Suppression; 2-1-11 b) |
| MARSA void on a controller's course/altitude change | **FAA** only for refueling before rendezvous (9-2-13: "Altitude or course changes issued will automatically void MARSA"); H206 removes it as a general interlock: agrees with 2-1-11 |
| No CA relief for participants of an area released to an MRU (USING_AGENCY separation) | **FAA-DIFF** by omission: 8-1-10 c puts their separation on the using agency, so ATC's CA between them is noise (STARS/ERAM inhibit by adaptation, **UNVERIFIED** detail) |

## MISSING

What the FAA requires or describes that the code does not do:

1. **The 9-3-2 buffer and a predictive probe**: separation of nonparticipating IFR from active SUA/ATCAA by 3 NM (6 NM at
   FL600+) laterally or 500 ft (1000 ft above FL290) vertically, and an EDST-style predicted aircraft-to-airspace alert.
   Today: containment only, and the COORD mark without buffer.
2. **ATCAA** as a type (normally FL180 and up over a MOA; controlling agency approves its use; VFR-on-top phrase 9-3-3).
3. **Joint use / non-joint use** per area (9-3-4 NOTE) and **boundary-exempt** areas (7210.3 2-1-18).
4. **One status with the FAA's three values** (cold, pend, hot) and one act for "released/returned to the controlling
   agency"; the using agency's **recall**; ATC's **release to an MRU** and **recall** from it (8-1-9 NOTE, 8-1-10).
5. **Who permitted** an entry or transit, recorded: pilot report (9-3-1 a), using agency (9-3-1 b), area released
   (9-3-1 c), ALTRV (9-3-1 d).
6. **The using agency as transit authority** for ATC-worked areas (73.15 (c)(2)), and the controlling agency only by a
   joint-use letter flag (73.17).
7. **VFR permission for restricted areas** as a transit, not only as an entry approval (73.13).
8. **VFR advisory duty** near an active MOA/warning area for flights on radar advisory service, and passing the VFR
   flight's information to the MRU (7610.14A 8-1-9 a).
9. **MRU coordination ≥ 5 min before** an IFR transit's boundary, with a release of altitudes (8-1-9 b.1) (H151 chose
   Strip assignments; noted, not re-argued).
10. **Spill-out** (participant leaving the area: pilot's duty to stay in, 3-3-4 b; MRU's Whiskey Alert, 8-1-11): no alert
    or record exists.
11. **Participation as a fact** on the flight (faa.md M17): nothing says "this flight is a participant in area X", so the
    `separation` fact cannot be derived.
12. Minor: code 4000 expectation in restricted/warning areas (5-2); weather-deviation coordination into active SAA
    (7210.3 18-2); "SAA DOWN"-like staleness of status (5-13-10); prohibited-area waiver (22-1-5).

## PROPOSAL

All of this is a **proposal** for the human, in DES-STATE-MODEL's terms (facts, relations, pure alerts, `may()`).

**P1. Airspace status: the FAA's three values, one holder.** The registry record (non-flight, carried over at the
switch-over, §11) gets `status: COLD | PENDING | HOT` (7210.3 8-2-10) instead of SCHEDULED/ACTIVE/RELEASED/RETURNED.
COLD = the controlling agency has it (21-1-10); HOT = the using agency has it; PENDING = scheduled to go hot (exact ERAM
meaning **UNVERIFIED**). Acts: using agency **activates** (HOT) and **releases** (COLD, "released to the controlling
agency", one act); the using agency **recalls** a COLD joint-use area (HOT). An ATC approval step only where the
definition says so (`activation: USING_AGENCY | CONTROLLING_AGENCY_APPROVES`), which covers ATCAAs (9-1-3 b) and MRU
releases (8-1-10 a). PROHIBITED: always HOT (keep ADR 0144). Definition gains `type` ATCAA, `jointUse` (default true),
`boundaryExempt` (default false), `timesOfUse` (text or windows). **One schedule**: the SOT booking list is the schedule
(PENDING comes from it); drop the separate `ScheduleAirspace` window. The 999 ft rule stays a squadron booking rule,
marked OURS. Cost: a state rename across the registry, client card and wire; no flight data involved.

**P2. Participation is a relation flight-to-airspace, not a value.** A small machine in the relations store (§5.5),
`airspaceAuth { flightId, airspaceId, kind: PARTICIPANT | TRANSIT, source: PILOT_REPORTED | USING_AGENCY |
JOINT_USE_LOA, block?, by, at }`: AUTHORIZED → ENDED (exit, "transit complete", area COLD, flight gone). It replaces the
Strip's `airspaceEntry` and the airspace record's `transits[]` (one shape for both). REQUESTED/DECLINED stay as a
request (§5's requests, `to` = the authority). The **separation fact** is then derived, and per the FAA text
**PARTICIPATING is not itself a separation regime**: participation only lifts the 9-3-2 area rule for that flight.
Between aircraft inside, separation stays ATC unless MARSA (relation) or the area is released to an MRU
(USING_AGENCY, 8-1-10 c; waits for the tactical machine, H204) (7610.14A 3-3-4 a). Proposal: replace the `PARTICIPATING`
value in §5.2 with "ATC, exempt from area separation" as a derived flag (`areaExempt: [airspaceIds]`) and keep
USING_AGENCY for the MRU case.

**P3. Alerts, as pure functions over facts.**

- *Airspace probe (FAA, EDST-like)*: for every flight ATC separates (IFR; SVFR/VFR where its class requires) with no
  AUTHORIZED relation for that area: predicted position along the current plan (assigned altitude, route/vector) and
  the present track, against each HOT area expanded by 3 NM (6 NM at FL600+) and 500 ft (1000 ft above FL290), no
  buffer for `boundaryExempt` areas. Look-ahead window **OURS** (EDST's horizon **UNVERIFIED**). One alert kind,
  "AIRSPACE CONFLICT <name>" (P/CG term), on the flight's field; it replaces both today's containment alert for IFR and
  the COORD mark.
- *Restricted/prohibited without permission* (73.13, 73.83): any tracked flight (VFR too) inside or about to enter: keep
  (rule FAA, alert OURS). Untracked altitude-reporting contact: keep, marked OURS, or drop (human's call).
- *VFR advisory prompt* (7610.14A 8-1-9 a): a VFR flight on flight following predicted to enter a HOT MOA/warning area:
  a grey prompt to the holder ("advise active MOA"), not an alert (dark cockpit).
- *Spill-out* (3-3-4 b, 8-1-11): a PARTICIPANT leaving its area or block while the area is HOT: amber to the holder and
  the controlling Position.
- Drop the 'inside a not-active area' badge and UNACTIVATED_AIRSPACE_ENTRY (OURS from the guide; with P2 a participant
  in a COLD area is simply an ATC-separated flight), or keep as a grey note.

**P4. Who answers, with tactical off (H204).** The FAA's order of authority, mapped to what exists in stage 1:

1. The **using agency Position** named on the definition (`usingFacilityId`'s Positions with `use`, e.g. OPS, or the
   range's `usingPositionId`) answers transit and participation requests (73.15 (c)(2), 9-3-4). Today's rule that a
   scheduling using agency only reads goes.
2. When the definition's joint-use letter delegates it (`transitByControllingAgency: true`, 73.15 (b), 73.17), the
   **controlling Position** may authorise too.
3. When nobody staffs the using agency, the **Strip holder records** the permission with `source: PILOT_REPORTED`
   (9-3-1 a) or `USING_AGENCY` (9-3-1 b, phone/relay); `may()` lets the holder write those two sources only.
4. MRU deciders (TAC_C2, 8-1-9 b.1) come back with the tactical machine; until then no area is released to an MRU and
   the MRU TOFI no longer counts as approval.
5. COLD area: no authority needed (9-3-1 c).

## UNVERIFIED

- EDST's look-ahead time and the buffer its aircraft-to-airspace probe applies (P/CG gives Red/Yellow distances only for
  aircraft pairs; 13-1-2 NOTE says probe alerts are "based on approved radar separation").
- ERAM's **pend** status: what it means exactly and whether ERAM changes SAA status by the schedule on its own.
- Whether STARS has any SUA alert or display function beyond video-map boundaries (7110.65 5-14 shows none; STARS
  manuals not read).
- JO 7930.2 (NOTAM) 6-1-2 and JO 7400.10 (SUA descriptions): not read.
- The 7210.3 joint-use LOA format/appendix: not read (4-3 has no SUA text).
- 7610.14 "6-6-5" route delay rule cited by `_delayActivation`: not re-read. JO 7610.14B (effective 2026-12-24) exists;
  the paragraphs above are from the 7610.14A HTML.
- DUE REGARD as a separation regime: not read in this pass.
- 9-2-6 (IR routes) and 9-2-13 (refueling) read by grep only, through the earlier audit's copy.
- Change level of 7110.65BB, 7400.2R, 7210.3EE served on 2026-12-05: the HTML names only the base edition.
- CA/MCI inhibit for participants of an MRU-released area (ERAM/STARS adaptation): not found in the text.
