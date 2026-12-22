# V26-PLAN-PICKUPS: the pickup clearance at a field without an operating tower, on the state model (piece 1b)

Design and build plan, phase 1, 2026-12-21. Branch `v26-pickups`, cut from `sm-s3` at `c4da3bc6`. **Nothing here is
built.** ADR number kept for it: **0191**. Rulings and assumptions this plan makes are listed in §10 for the supervisor
to number. Every rule not written as the human's is marked **(my call)**.

**Short version.** On the new model a pickup is almost free. The clearance fact already requires a release at a field
without an operating tower (`C REL`, `C HFR`, `C REL VOID 1245`), gives the release to the clearance issuer (H219),
turns the clearance VOID PASSED on the clock and refuses nothing the world does. What is missing is narrow:
1. a pickup plan **posts** nowhere (`post.js` drops it) and, with ten Centers, the catch-all sends every unnamed field
   to Ankara;
2. a pickup at a Center lands in the **transit** section (the Center works no field);
3. the typed words have three holes: `C HFR` takes no expected delay, the suggestions never offer `C REL` / `C HFR`, and
   nobody may type `AB` at a field without a tower;
4. two H193 pieces were never built on the new model: a VFR → IFR flight **adopting** its filed plan, and the pilot's
   cancel of a plan that is still FILED.

No new fact, no new relation, no new frame, no new strip field. Nothing new is drawn, so there is no mockup.

---

## 1. The behaviour already ruled

From `DES-V26.md` §2–§4, `decisions.md` H193 (and H202, H213, H219, H228, H231, H284), `V26-PLAN-1B.md`,
`V26-PLAN-1B-REVIEW.md` and `V26-1B-SURVEY.md`. Those three were written for the old Board: their behaviour is kept,
their design (a `pickup` flag, a pickups Bay, the NLA chain, `ReleasePickup`, `PICKUP_OVERDUE`) is not.

| # | Ruled | Source | On the new model |
|---|---|---|---|
| B1 | A filed I or Y plan whose departure field is not a receiving Facility's own towered field posts as a pickup, at the Facility's AP, else its CTR (the catch-all included). | DES-V26 §3.1, §4 | §4.1, §4.2 |
| B2 | Clearance and release are **one action by default**; HOLD is available. | DES-V26 §2 (human, a) | built: `C REL [VOID t]`, `C REL @t`, `C HFR`; §4.4 adds the delay |
| B3 | HOLD carries no void time; the later release does. | 1B review, code | built (`clear`, `holdForRelease`) |
| B4 | A clock-time release or void time carries a time check. | 4-3-4 | the topbar Zulu clock (`index.html #zulu-clock`, seconds); nothing new (§4.4) |
| B5 | Void expiry does not cancel the clearance or the plan; a new release lifts it. | 4-3-4 NOTE, 1B review I9 | built: `VOID_PASSED`, `released` from it |
| B6 | No departure before the release time; none after the void time. | 1B review I11, H231 | the model never refuses the world: §4.6 |
| B7 | **A Center keeps its departed pickup** and it never reads "handed off" when nobody received it. | H193 | built: control stays HELD; there is no HANDED_OFF state |
| B8 | An AP hands its departed pickup to the next airspace's owner. | DES-V26 §4 | built: `receivers.js` (S2) |
| B9 | "Field blocked" (AIM, one IFR at a time) is **deferred**. | H193 | stays deferred |
| B10 | 1b keeps **only the overdue alarm**. | H193 | in conflict with ADR 0186: open question Q2 |
| B11 | Z plans never post; V never; adoption takes I, Y and Z. | H193, H263 | built (`plan-ref.js`) |
| B12 | A hand-made flight **or a VFR → IFR conversion** adopts the callsign's filed plan, scoped by Facility, field and time; empty fields filled, nothing typed overwritten, later amends shown. | H193, 1B review C1 | hand-made: built (`adopt.js`); VFR → IFR: not built, §4.8 |
| B13 | A plan deleted on the web while the flight is FILED ends it, even mid-edit. | H193, H263 | built (`linked.js` PLAN_GONE) |
| B14 | DEPARTED is the controller's or the radar's; a lift-off only prompts. | DES-V26 §4 | the world `airborne` from the bound track is a fact, not a guess (H196 keeps AIRBORNE?); §4.6 |
| B15 | A re-route that changes who receives the plan (two Facilities, or own field ↔ pickup field in one) is one end and one post, never two strips. | 1B review C2 | §4.7 |
| B16 | Center takes an empty approach's airspace only; with no tower the field is uncontrolled and the Center gives clearances and releases. | H284 | §4.2 (cover at post) |
| B17 | No DEP role; departure control is approach's function. | H193 | nothing to build |
| B18 | Carrier and tactical stay off. | H204 | ship plans: Q5 |

## 2. What the new model already gives

| Piece | File | What it does for a pickup |
|---|---|---|
| Routing | `flight-runtime/plans/routing.js` | answers `{ facilityId, pickup: true, positionId: null }` for a non-own field; window and purge times per Facility |
| Posting | `plans/post.js` | the world create: callsign, IFR, planRef, plan FILED, holder, aircraft, a minted beacon; **drops pickups** (`if (!route \|\| route.pickup) return null`) |
| Follow-ups | `plans/linked.js`, `notes.js`, `purge.js`, `filed-cache.js`, `status-outbox.js` | amend, PLAN_GONE, CHANGED / CANCELLED notes, the purge at P + 120, statuses to the SOT; `linked.js` ignores re-routes to a pickup field (`!route.pickup`) |
| Adoption at create | `plans/adopt.js` | a hand-made flight takes the free plan with its callsign whose field the hat's Facility receives, pickup fields included |
| Plan target | `plans/plan-link.js` `planTargetOf` → `lookups.planTarget` | the clearance issuer and the `plan` party while control is NONE; `null` for a pickup today |
| Clearance | `flight/facts/clearance.js` | at a field without an operating tower (or none known, Q13) `clear` must state `REL`, `HFR` or a release time (`RELEASE_NOT_STATED`); void time; `released` and `holdRelease` by the release owner; `voidPassed` by the world, on the ground only; airborne (4-2-8) no release at all |
| Release owner | `flight/writer-rules.js` `releaseOwner` | at an untowered or unknown field, the clearance issuer: the plan target or the control holder (H219) |
| Void on the clock | `flight-runtime/world-feed/clock-events.js` `voidInputs` | RELEASED, void time past, on the ground → `voidPassed` |
| Takeoff gate | `flight/effects/runway-checks.js` `NOT_RELEASED` | only for LC's `TO` at a towered field; a pickup has no takeoff clearance |
| Plan status | rows 10, 11 (`rows-clearance.js`), `store/status-moves.js` | the first IFR clearance makes the flight IFR and the plan ACTIVE; `active` goes to the SOT |
| Control | `flight/facts/control.js` | HELD from the create (S3); `take` is `PU` (H213), a different "pickup" (§5) |
| Cover | `flight-runtime/approach-cover.js` | an AP nobody staffs is covered by the Center whose area cuts it out: routes, release owner, airspace (H284) |
| Receivers | `flight/receivers.js` | an airborne departure's next owner along the course (S2) |
| Outside | control `outside` (H213) | not used by a pickup |
| Sections | `flight/sections.js` | a flight on the ground at a field the Position does not work, held by a Position that works none (a Center), is **transit** |
| Words | `flight/grammar/clearance.js`, `docs/strip-commands.md` | `C [REL [@t]\|HFR] [VOID t]`, `REL [@t] [VOID t]`, `VOID t`, `HFR <n>M` (only alone) |
| Suggestions | `flight/suggest/candidates.js` | offers `C`, `REL`, `REL @t`, `VOID t`, `HFR 5M` on the ground; `C` alone is refused at an untowered field, so nothing offers the pickup's one entry |
| Display | `panels/flight/fact-text.js`, `strip-marks.js` | `C … REL VOID 1245`, `HFR 10M`; HOLD_FOR_RELEASE and VOID_PASSED in the attn tone |
| Facility files | `config/efsp-facility-*.json` | ten Centers (one `CTR`-role Position each, no `fields`), Ankara alone `planFields: ["*"]`; Incirlik names only LTAG |

## 3. The FAA procedure

The FAA site refuses automated reads (403 again on 2026-12-21). The text below is the order's as the earlier reviews
and the code cite it; **sub-letters of 4-3-4 differ between the code (a, b, c, f) and DES-V26 (c2, f, f1, f2) and are
not settled**. This plan cites 4-3-4 by its subject, and §9 asks for one hand check.

- **JO 7110.65 4-3-4, lead text** (Departure release, hold for release, release times, departure restrictions and
  clearance void times): departures from an airport without an operating control tower must be issued a departure
  release (with a release time and/or void time if applicable), a hold for release, or a release time; JO 7110.65Z
  (2021) made "released for departure" or "hold for release" mandatory there. → `RELEASE_NOT_STATED`, built.
- **4-3-4, hold for release**: the clearance is not valid until released; "HOLD FOR RELEASE, EXPECT (time) DEPARTURE
  DELAY"; then "(ACID) RELEASED" as soon as conditions allow. → `C HFR 10M` (§4.4), later `REL`.
- **4-3-4, release times**: the earliest time the aircraft may depart; the issuing facility includes a time check;
  "RELEASED FOR DEPARTURE AT (time) … TIME (time)". → `C REL @1230`.
- **4-3-4, clearance void times**: with a void time at an airport not served by a tower, give alternative instructions
  to advise ATC of intentions no later than 30 min after the void time; the delivering facility gives a time check;
  "CLEARANCE VOID IF NOT OFF BY (time), IF NOT OFF BY (time), ADVISE (facility) NOT LATER THAN (time) OF INTENTIONS.
  TIME (time)". NOTE: an expired void time does not cancel the departure clearance or the IFR plan; it withdraws the
  pilot's authority to depart IFR until a new release or release time. → `C REL VOID 1245`, `VOID_PASSED`, `REL VOID t`.
- **4-2-8** (IFR-VFR and VFR-IFR flights): an IFR clearance to a VFR flight, on the ground or airborne; below the MIA
  the "able to maintain own terrain and obstruction clearance" question. → row 10, the airborne `clear` (no release).
- **4-2-1, 4-3-2, 3-9-3**: clearance items, departure frequency and code. Built.
- **10-3-1** (overdue aircraft): an aircraft is overdue when neither communications nor radar contact can be
  established and 30 min have passed since its clearance void time (also its ETA at a reporting point or clearance
  limit); the facility then starts the overdue procedures (INREQ/ALNOT, 10-3-2, 10-3-3). These are **controller
  actions**; no STARS, ERAM or ASDE-X function raises them (Q2).
- **AIM 5-2-6** (Departure Restrictions, Clearance Void Times, Hold for Release, and Release Times; 5-2-7 in older
  editions): the pilot not off by the void time advises ATC as soon as possible and no later than 30 min after it; the
  NOTE that other IFR traffic for the airport may be held until the pilot calls or 30 min after the void (or release)
  time is the **field blocked** rule, deferred (B9).
- **AIM 5-1-13** (change in proposed departure time): a pilot delayed an hour or more amends the plan; plans are
  removed 2 h after the proposed time. **AIM 5-1-15** (canceling IFR): the pilot may cancel at any time. **P/CG**
  HOLD FOR RELEASE, CLEARANCE VOID IF NOT OFF BY, RELEASE TIME.

## 4. The design

### 4.1 Who receives a pickup plan

`routing.js` `routeField(field)` answers in this order (each step's Facility receives the plan; never a first match):

1. **A file's `planFields` names the field** (explicit, unchanged). Its own towered field: the one CD (Q21, as built).
   Any other: a pickup to the Facility's **one AP, else its one CTR**. Start-up refuses a file that receives a non-own
   field (or `"*"`) with two APs, or with no AP and not exactly one CTR, so posting never chooses
   (`facility/checks.js`, beside `postingTargets`) **(my call: the H303/Q21 rule for CD, applied to the pickup)**.
2. **Recommended, Q1: the owner of the airspace over the field.** The field's position from the loaded mission
   (`missionData.airports`, `{ lat, lon, elev, icao }`, the list the airborne observer and the point index read); the
   airspace reader's `jurisdictionAt` at the field elevation, then every 1,000 ft up to 18,000 ft MSL (the floor of
   Class A, 14 CFR 71.33), the first answer that names owners (Class G is nobody's, AIM 3-3-1) **(my call, `local`:
   "the airspace an IFR departure climbs into")**. One owner Position: the pickup's target if its role is AP or CTR, else its Facility's one AP, else its one CTR (supervisor's review): an approach
   (AP) when the field is under its area, else the Center of the FIR. Several owners at that point: no target here,
   one log line, step 3. This is what 4-3-4 means by the IFR facility for the field, and it covers N Centers without a
   list: a field in Syria goes to `DAM`, in Cyprus to `NIC`.
   - Not known yet (no theater, the SOT areas `NONE`, the mission not loaded): **no answer, no post this tick** (wait);
     never the catch-all while loading.
   - A field the loaded mission does not have (ZZZZ, a ship, a typo): step 3.
3. **The `"*"` catch-all** (Ankara): its one AP, else its one CTR.

The answer keeps its shape, `{ facilityId, positionId, pickup, leadMin, purgeMin }`, now with `positionId` set for a
pickup too. `planTargetOf` then answers the pickup's target, so the clearance issuer and the `plan` party work
unchanged.

### 4.2 How it posts, and where it shows

- `post.js` drops the `route.pickup` gate. A pickup posts exactly like an own-field plan: same window (P − 45 to
  P + 120 on the wall clock), same `CALLSIGN_IN_USE` rule, IFR, beacon minted, plan FILED, **control HELD by the
  target** (S3). Z never, V never (B11).
- **An empty approach (H284):** when the target is an AP nobody staffs and exactly one Center covers it
  (`approach-cover.js coverOf`), the flight posts HELD by that Center. Decided **at post time** and kept: a later
  sign-on at the approach does not move it (the controllers hand it over by landline and `HO` once airborne, like any
  other strip) **(my call)**. `planTarget` stays the AP; the clearance issuer is "plan target or control holder", so
  both may clear it.
  - Considered: post with control NONE and let the issuer take control at the clearance. Cleaner on paper (nobody
    controls a flight on the ground at an uncontrolled field), but an effect input carries no hat, so `take` would need
    a new path, and `PU` by anyone could take it first. Rejected.
- **Section** (`flight/sections.js`): new step 2b, after step 2: **not arriving, on the ground, and the Position holds
  its control (or is its plan target while control is NONE): outbound** **(my call: a flight on the ground that a
  Position works and that is not coming in is leaving from it; DES §6.1 "computed from its facts")**. Today such a flight
  is transit at a Center and transit at AP for a satellite. Airborne, the existing steps place it (transit at a Center,
  the route flow at AP); B7 needs nothing more. Every Center file lists `outbound`; a Position that does not falls back to
  its first section (`works`, as built).
- **Strip:** nothing new. The filed block shows the departure field; the clearance field shows `C REL VOID 1245` or
  `C HFR 10M`; HOLD_FOR_RELEASE and VOID_PASSED are already amber (attn).

### 4.3 Hand-made pickups (as built, written down)

A Position on its Facility's `create` list makes a flight on the ground; `adopt.js` links the callsign's free plan whose
field its Facility receives (pickup fields included, step 2 of §4.1 included once built). The departure field then comes
from the plan, so `clear` asks for the release. With no plan, the field is unknown, which Q13 treats as untowered: a
Center's hand-made ground flight also needs `C REL`. **Known limit:** an AP whose Position works LTAG cannot hand-make a
satellite pickup without a plan (its one field is LTAG, so `clear` treats the flight as towered); the Center can, and a
filed plan fixes it. Adoption is made cover-aware: a hat that covers the route's AP counts as that Facility
(`adopt.js plansAt`) **(my call)**.

### 4.4 Clearance and release in one entry, and HOLD

| Pilot / controller | Typed | Result |
|---|---|---|
| "Cleared to LTAG as filed, released, void if not off by 1245, advise not later than 1315, time 1232" | `C REL VOID 1245` | clearance RELEASED, voidAt 1245; plan ACTIVE (`active` to the SOT) |
| "… released for departure at 1240 …" | `C REL @1240` (`VOID 1255` optional) | RELEASED, releaseAt 1240 |
| "… hold for release, expect 10 minutes" | `C HFR 10M` **(new: one entry)** | HOLD_FOR_RELEASE, expectedDelay 10 |
| Pilot calls back ready | `REL VOID 1300` | RELEASED (built: `released` from HOLD_FOR_RELEASE) |
| Void passed, pilot calls | `REL VOID 1330` | RELEASED again (built: from VOID_PASSED) |

- **New:** `C … HFR <n>M` in the grammar (`releaseWords`) and `expectedDelay` accepted by `clear` with HFR only
  (4-3-4 hold-for-release phraseology). `HFR <n>M` alone stays the release owner's later answer.
- **New:** the suggestions offer `C REL`, `C REL VOID <t>` and `C HFR 5M` on the ground (dry-run filtered, so they show
  only where the release is the clearance's: untowered or unknown fields). Without them the one entry B2 asks for is
  never offered.
- The time check is the topbar Zulu clock (seconds). No note, no prompt text **(my call: dark cockpit; the clock is the
  time check)**.
- The release request (row 12) never opens for a pickup: it needs a towered end. The tower's switch, standing release and
  LC's queue are untouched.

### 4.5 Void time and overdue

- At the void time, on the ground: `VOID_PASSED` (built), amber. A new `REL …` lifts it.
- At void + 30 with no call: 10-3-1 overdue, a controller action. **ADR 0186 allows only what STARS, ERAM or ASDE-X
  alert, and none of them alerts an overdue pickup.** So the "overdue alarm" of H193 has no FAA automation behind it:
  **Q2**. The design assumes Q2's recommendation: no alert, no new mark; the amber `VOID 1245` on the strip is the
  controller's cue, as the void time on a paper strip is.
- RELEASED with no void time never goes overdue: the AIM's "release + 30" is the field-blocked rule (B9, deferred).
- A HOLD never followed up stays HOLD_FOR_RELEASE, plan ACTIVE, until the controller ends it (FAA-correct; no purge:
  the purge is for FILED plans).

### 4.6 Departure, airborne pickup by radar, departing without a release

- **Departure:** the beacon minted at post is the code the pilot sets; the track binds by code (H242) or by hand
  (`flight-bind`), and the world's `airborne` moves surface to AIRBORNE from any ground state. `RC` identifies. At a
  Center control stays (B7); at AP, `AP → next owner` along the course (S2) by the controller's `FC`/`HO`.
- **No bound track** (pilot squawks something else, or no radar at the field): today nobody may type `AB` at a field
  without a tower (`airborne`'s writer is the runway owner). A released pickup that left unseen then stays on the
  ground in the record and turns VOID_PASSED at its void time while it is flying. **Q3**: let the clearance issuer type `AB` (the pilot's "airborne"
  call) from a ground state at a field without an operating tower. Assumed built in the tasks.
- **Airborne pickup** (the pilot departs VFR and calls for the IFR clearance in the air): the posted pickup is bound to
  the track (by hand), world `airborne`, then `C` airborne: no release (4-3-4 binds departures only; built), plan
  ACTIVE. Below the MIA the 4-2-8 question is the controller's (DES §5.2 rules: a prompt, later; not in this plan).
  If a VFR record with that callsign existed before the post (so the post was blocked), its `C` or `IFR` adopts the plan:
  §4.8.
- **Departing without a release** (HOLD_FOR_RELEASE or VOID_PASSED, or before `REL @t`): the world `airborne` is a fact
  and is never refused. The strip then shows AIRBORNE with the clearance still `HFR` / `VOID` in amber: exactly what the
  controller must see to handle a pilot deviation. No alert (ADR 0186), no correction by the system.

### 4.7 The plan changed or cancelled on the website (`flight-plans.dd1801`)

| Change | Flight state | Result | Where |
|---|---|---|---|
| Any amend, same receiver | FILED, untouched | the filed block shows it; a new P-time re-arms the purge | built |
| Departure field moved to another receiver (Facility, or own field ↔ pickup field, or another target Position) | FILED, untouched | end REROUTED and post anew in one decision (B15) | `linked.js` **changed**: "moved" is the route's target no longer being the holder, nor the Center covering it; today it compares Facilities and skips pickups |
| Any amend | FILED, touched, or ACTIVE | CHANGED note | built |
| Deleted | FILED | end PLAN_GONE, even mid-edit (B13) | built |
| Deleted | ACTIVE (cleared) | CANCELLED note; the controller ends the strip | built |
| Not departed | FILED, P + 120 | end PURGED, `purged` to the SOT | built (the holder's Facility times; a covering Center's file is read, noted) |

### 4.8 The pilot's requests, walked

| Request | Model |
|---|---|
| **Another departure time**, before the clearance | on the website: amend (§4.7); by radio: the controller clears with `REL @t` or `HFR` |
| Another time, after the clearance | `REL @t` / `HFR <n>M` (release owner's), or a new void with `REL VOID t` |
| **Cancel**, on the website | §4.7 |
| **Cancel by radio, before the clearance** (plan FILED) | **new:** `X IFR` cancels a FILED plan too (`plan.cancel` from FILED, row 3 from FILED), `cancelled` to the SOT, so the website does not keep a live plan; then the controller ends the strip. Today `cancel` is refused from FILED and the plan stays submitted until the SOT expires it **(my call; AIM 5-1-15)** |
| Cancel by radio, after the clearance | `X IFR`: plan CANCELLED (built, row 3) |
| **Late arrival at the field** | within P + 120: the posted strip is there; after the purge, the pilot refiles or the controller hand-makes (the purged plan is no longer open, so nothing adopts it) |
| **Departs without a release** | §4.6 |
| **VFR → IFR** (in the air, or on the ground), no posted strip because a VFR record held the callsign | **new (H193, B12):** the first IFR clearance or `IFR` typed by a controller adopts the free I/Y/Z plan with the callsign that `adopt.js plansAt` finds for the hat's Facility inside its window: row 11 activates the plan **with** its planRef (`activate { planRef }` from NONE), and a new row 36 files it (`file { planRef }`) for `IFR` typed without a clearance. One item, undone together. Several plans or none: no adoption. The lookup is `lookups.adoptablePlan(flightId, hat)`, late-bound like `planTarget` |

### 4.9 Mission reset

As every posted flight (H243, H271): an ACTIVE pickup ends MISSION_RESET, its ACTIVE plan closes (`closed` to the
SOT) and never posts again; a FILED one stays FILED, its link goes with the reset, and it posts again while its window is
open. Void times and holds go with the record. Nothing pickup-specific.

## 5. Duplication check (searched in this worktree)

| New piece | Compared with | Verdict |
|---|---|---|
| Pickup posting | `post.js` own-field post | **reuse**: one path, the gate removed; no second poster, no pickup flag, no pickups Bay |
| Pickup target (AP else CTR) | `routing.js targetAt` (one CD), `checks.js postingTargets` | **extend** both with the same "exactly one, checked at start-up" rule |
| Owner of the airspace over a field (`plans/field-owner.js`) | `receivers.js nextOwners` (owners along a course), `lookups.js areasOf`, `approach-cover.js ownersAround` | **separate file, same reader**: the question differs (a field's point and height band, not a course or an exclude); it reads only `airspace/areas.js jurisdictionAt` (the one-reader guard holds). `nextOwners` could later take a point list and serve both; not now (one caller each) |
| Cover at post | `approach-cover.js coverOf`, `lookups.releaseOwner` | **reuse** `coverOf`; exposed from the lookups factory, no second cover rule |
| Release with the clearance | `clearance.js clear`, `released`, `holdRelease`; ADR 0174's release request | **reuse**: only `expectedDelay` on `clear`. The release request (row 12) stays the towered field's; a pickup never opens one |
| Void time and overdue | `clock-events.js voidInputs`, `VOID_PASSED` tone | **reuse**; nothing new under Q2's recommendation (the old `PICKUP_OVERDUE` is not brought back) |
| Suggestions `C REL`, `C HFR` | `candidates.js clearanceWords` | **extend** the list; dry-run already filters by field |
| `AB` at an untowered field | surface `airborne` (runway owner, world) | **extend** with one writer rule (`untoweredIssuer`): the release owner's untowered branch, kept as its own evaluator so it never lets AP write at LTAG |
| Section step 2b | `sections.js` steps 2 and 5 | **extend** one step; step 5 (a Position with fields, nothing readable) is kept: different case |
| VFR → IFR adoption | `adopt.js adoptCreate`/`plansAt`, plan-link `onRecord` linking | **reuse** `plansAt` for the scope; plan-link's link-on-create extended to link-on-plan-change; no second scope rule |
| Plan cancel from FILED | `plan.cancel`, row 3, `linked.js` PLAN_GONE | **extend** the from-states; PLAN_GONE stays the website's path |
| The word "pickup" | H213's `PU` / `control.take` ("a pickup" of an uncontrolled flight) | **two meanings, kept apart**: in `plans/` and this plan "pickup" is the departure from a field without a tower; `PU` stays control's. One line in `docs/glossary.md` |
| ADR 0191 | ADR 0175 §1, §8; ADR 0174 | 0191 amends 0175's "routed, not posted" and its re-route rule; 0174's request is unchanged |

## 6. Module layout

One job per file, every file under ~300 lines after the change (current sizes in brackets).

**New**
- `crc-sync/src/flight-runtime/plans/field-owner.js` (~70): `createFieldOwner({ fieldAt, jurisdictionAt, ready })` →
  `ownerOf(icao)`: `{ positionId }`, `{ several }`, `'unknown'` (not loaded) or `null` (no such field). Pure over its deps.
- `docs/adr/0191-pickups-at-fields-without-an-operating-tower.md`.
- Tests listed per task; one scenario file `crc-sync/tests/flight-scenarios/pickup-untowered.json`.

**Changed (crc-sync)**
- `flight-runtime/plans/routing.js` [63]: the three steps of §4.1, `positionId` for pickups.
- `flight-runtime/plans/post.js` [79]: no pickup gate; the holder through cover.
- `flight-runtime/plans/linked.js` [42]: "moved" by target (§4.7).
- `flight-runtime/plans/adopt.js` [66]: cover-aware Facility; `adoptableFor(flight, hat)` for row 11/36.
- `flight-runtime/plans/plan-link.js` [221]: link on a plan fact change that sets a planRef, unlink on its undo;
  `adoptablePlanOf`. Stays under 260.
- `flight-runtime/lookups.js` [~150]: `coverOf(pos)` and `adoptablePlan(id, hat)` exposed (late-bound like `planTarget`).
- `flight-runtime/index.js` [~100]: routing gets the field owner (mission airports, airspaces); plan link gets `coverOf`.
- `facility/checks.js`: pickup targets at start-up.
- `flight/sections.js` [~200]: step 2b.
- `flight/grammar/clearance.js` [~110]: `C … HFR <n>M`.
- `flight/facts/clearance.js` [~230]: `clear` takes `expectedDelay` with HFR.
- `flight/facts/surface.js`, `flight/writer-rules.js`: `airborne` by `untoweredIssuer` from a ground state (Q3).
- `flight/facts/plan.js`: `cancel` from FILED; `activate` and `file` take the adopted planRef.
- `flight/effects/rows-service.js` (row 3 from FILED), `rows-clearance.js` (row 11 with the adopted planRef, new row 36).
- `flight/suggest/candidates.js`: the three words.

**Changed (crc-desktop)**: `app/public/js/panels/flight/word-notes.js` (notes for `C REL`, `C HFR`, `AB` at the field);
nothing else (the client holds no rule; the words come from the server).

**Changed (docs)**: `docs/strip-commands.md` (`C HFR 10M`, `AB` at a field without a tower, `X IFR` before clearance),
`docs/adr/0175-…` (§1, §8, Consequences point to 0191), `docs/wip/DES-V26.md` §4 (rewritten to this design),
`docs/wip/DES-STATE-MODEL.md` §5.2 plan (adoption on VFR → IFR built; cancel from FILED), `docs/glossary.md`
("pickup"), `crc-desktop/build-assets/release-notes.md` (Unreleased).

**Shared with the parallel lanes**
- Weather (`../sourcedcs-v26-wx`, V26-PLAN-4A), already changed there: **`crc-desktop/.../panels/flight/word-notes.js`**;
  likely too: **`docs/strip-commands.md`** (their runway-use words), **`docs/efsp-usage-guide.md`** (I leave it alone;
  the release notes carry pickups), **`crc-desktop/build-assets/release-notes.md`**, **`docs/wip/DES-V26.md`** (§7 theirs,
  §4 mine). They also changed `flight/world-reads.js`, `facility/directory.js`, `grammar/index.js`, `refusal.js`:
  this plan needs none of those.
- PAR (`../sourcedcs-v26-par`, nothing written yet): possibly **`flight/sections.js`** (inbound/final placement) and
  **`flight/facts/surface.js`** (the landing-clearance relay, 5-10-13), and **`flight/writer-rules.js`** if a PAR writer
  is added. Each of my edits there is one small hunk.

## 7. Tasks

One builder. Implementers run only the named test files (`nice -n 19`); the supervisor runs the suites. One review after
Task 3, one at the end.

### Task 1: who receives a pickup (§4.1)
- Files: new `plans/field-owner.js`; `plans/routing.js`; `facility/checks.js`; `flight-runtime/index.js` (wiring).
- Tests (`crc-sync/tests/`): new `plan-field-owner.test.mjs` (field under an AP area → AP; under a Center only → that
  Center; Class G at the field, Class E at 1,200 ft → its owner; two owners → `several`; not loaded → `unknown`; unknown
  ICAO → null); extend `flight-plans-post.test.mjs` with routing (explicit satellite → AP; Ankara `"*"` for ZZZZ; a
  Syrian field → `DAM`; while unknown no route); extend `facility-load.test.mjs` (two APs receiving a non-own field
  refused; a catch-all file with no AP and two CTRs refused); `no-position-ids.test.mjs`.

### Task 2: pickups post, cover, re-route (§4.2, §4.7)
- Files: `plans/post.js`, `plans/linked.js`, `plans/plan-link.js` (cover dep), `flight-runtime/lookups.js` (`coverOf`).
- Tests: extend `flight-plans-post.test.mjs` (a pickup posts HELD by the Center with a beacon and plan FILED; an empty
  covered AP → HELD by the Center; a Z pickup never; LTAG → LTXS → LTAG as one end + one post each; LTXX at Ankara →
  a Syrian field reposts at `DAM`; touched → CHANGED); `approach-cover.test.mjs` (coverOf exposed).

### Task 3: the section (§4.2)
- Files: `flight/sections.js`.
- Tests: extend `flight-sections.test.mjs` (a FILED pickup on the ground: outbound at the Center and at AP; airborne at
  the Center: transit; a towered departure at CD, GC, LC unchanged; a landed arrival at an untowered field held by the
  Center not outbound).

**Mid review here** (Tasks 1-3).

### Task 4: one-entry release words (§4.4)
- Files: `flight/grammar/clearance.js`, `flight/facts/clearance.js`, `flight/suggest/candidates.js`,
  `crc-desktop/.../word-notes.js`, `docs/strip-commands.md`.
- Tests: extend `flight-clearance.test.mjs` (`C HFR 10M` → HOLD_FOR_RELEASE, 10; `C REL HFR` refused; expectedDelay
  with REL refused; at a towered field `C HFR 10M` refused as today), `flight-suggest.test.mjs` (`C REL`, `C REL VOID t`,
  `C HFR 5M` offered at an untowered field, not at LTAG), `strip-commands-doc.test.mjs`, and in crc-desktop
  `flight-client-no-rules.test.mjs`.

### Task 5: `AB` at a field without a tower (§4.6, Q3)
- Files: `flight/writer-rules.js` (`untoweredIssuer`), `flight/facts/surface.js`.
- Tests: extend `flight-surface-pattern.test.mjs` (the issuer's `AB` from PARKED at an untowered field → AIRBORNE; at
  LTAG refused for AP; another Position refused); `flight-suggest.test.mjs` (`AB` offered only untracked).

### Task 6: the plan's own changes: cancel from FILED, adoption on VFR → IFR (§4.8)
- Files: `flight/facts/plan.js`, `flight/effects/rows-service.js`, `flight/effects/rows-clearance.js` (row 11, row 36),
  `plans/adopt.js`, `plans/plan-link.js`, `flight-runtime/lookups.js` (`adoptablePlan`).
- Tests: extend `flight-rules-plan.test.mjs` (`X IFR` on a FILED pickup → CANCELLED, `cancelled` queued; on ACTIVE as
  today), `flight-plans-outbox.test.mjs`, new `plan-adopt-on-ifr.test.mjs` (a VFR VIPER11 airborne, an I plan VIPER11 at
  the hat's Facility in its window: `C` → plan ACTIVE with the planRef, linked, `active` queued; `IFR` typed → FILED with
  the planRef; two plans → none; another Facility's plan → none; undo of the `C` unlinks and the plan can post again).

### Task 7: the walk, the docs
- Files: `crc-sync/tests/flight-scenarios/pickup-untowered.json` (post at the Center, `C HFR 10M`, `REL VOID t`, void
  passes on the ground, `REL VOID t2`, airborne by track, Center keeps control; a second flight departing on HOLD shows
  AIRBORNE with HFR), the ADR 0191, ADR 0175 amendment, DES-V26 §4, DES-STATE-MODEL §5.2, glossary, release notes.
- Tests: `flight-scenarios.test.mjs`; then `npm run wire:record` to confirm no wire surface moved (none expected: no new
  message, op or frame key).

**Final review**, then the supervisor's suites (both, crc-sync and crc-desktop) and the Playwright strips specs.

## 8. Open questions

**Q1. Who receives a plan from a field no file names?**
1. **The owner of the airspace over the field (§4.1 step 2), the catch-all only for fields the mission does not know.**
   FAA-true (the facility with jurisdiction clears it), scales to N Centers and approaches, uses H284's cover. Cost:
   Task 1's field-owner (one small file, wiring, tests); a `local` height rule.
2. `planFields` lists per Center by hand. Correct where filled; ten lists to keep against the openAIP outlines; a field
   on a border is a guess. Cost: config only, ongoing upkeep.
3. Keep the catch-all alone (today). Every pickup outside Incirlik's list goes to Ankara, also a field in Jordan. Cost:
   none.
*Recommendation: 1.*

**Q2. The overdue alarm (H193 B10) against ADR 0186 ("exactly like the FAA").** No STARS, ERAM or ASDE-X function
alerts a departure not off by its void time; 10-3-1 makes overdue a controller action.
1. **No alert and no new mark**: the clearance field is already amber with `VOID 1245` from the void time on; void + 30
   is the controller's, as on a paper strip. Cost: none (the ADR says so).
2. A derived strip mark at void + 30 (e.g. the clearance field's tone rising, or `OVERDUE` after the void time). Not an
   FAA automation function, and a new strip mark the human did not ask for after ADR 0186. Cost: small (a wire value,
   a display map entry, a mockup).
3. A scope alert in `efsp-alerts`. Against ADR 0186 §1/§5. Cost: medium.
*Recommendation: 1; H193's "keep the overdue alarm" is then replaced by "the void time and its amber tone".*

**Q3. `AB` at a field without an operating tower.**
1. **The clearance issuer may type `AB` from a ground state there** (the pilot's "airborne" call). Without it an unseen
   or unbound departure turns VOID_PASSED while it is flying. Cost: Task 5 (a writer rule, a from-state, tests).
2. Only the bound track's world `airborne`, and hand binding. Cost: none; the false VOID_PASSED stays possible.
*Recommendation: 1.*

**Q4. VFR → IFR adoption (H193) in v2.6.0.**
1. **Build it now (Task 6)**: H193 bundled it into 1b, and without it a VFR flight that held the callsign blocks the post
   and then flies IFR with no plan link (no `active`, no CHANGED). Cost: one task, rows 11 and 36, a plan-link hook.
2. Defer: the hand-made adoption at create covers most cases. Cost: none now; the gap above stays.
*Recommendation: 1.*

**Q5. A plan from a ship (`CVN-72`, carrier off, H204).**
1. **Post it as an ordinary pickup at the catch-all** (the human's DES-V26 §3.2 ruling 4: "the Center gets it through
   the catch-all until FACSFAC"); the Center types `C REL`. A release means little for a carrier launch, but it is the
   one entry the model has and costs nothing. Cost: none.
2. Post nothing until the carrier returns. Cost: a ship test in routing; the plan is then never seen.
*Recommendation: 1, revisited with the carrier machine.*

## 9. To check by hand (no fetch possible)

- The current JO 7110.65 (BB) sub-letters of 4-3-4 (void times, hold for release, release times), so the code's cites
  (`clearance.js`: a, b, c, f) and DES-V26's (c2, f, f1, f2) agree once. The ADR cites by subject until then.
- AIM 5-2-6 vs 5-2-7 for "Departure Restrictions, Clearance Void Times, Hold for Release, and Release Times".

## 10. Rulings and assumptions for numbering (supervisor)

1. A pickup posts through the one posting path, HELD by its target, with a minted beacon; no pickup flag, no Bay.
2. The pickup target: the file's one AP, else one CTR, checked at start-up (§4.1 step 1, step 3).
3. Q1's answer (recommended: the owner of the airspace over the field, 1,000 ft steps to 18,000 ft MSL, `local`; wait
   while unknown).
4. An empty approach's pickup posts HELD by the one Center covering it, decided at post time (H284).
5. Section step 2b: on the ground, worked by the Position, not arriving → outbound.
6. `C … HFR <n>M` is one entry; the suggestions offer `C REL`, `C REL VOID t`, `C HFR 5M`.
7. The time check is the topbar clock; no prompt text.
8. Q2's answer (recommended: no overdue alert, no mark).
9. Q3's answer (recommended: `AB` by the clearance issuer at a field without an operating tower).
10. A departure without a release is shown as it is (AIRBORNE with HFR/VOID amber), never corrected.
11. `X IFR` cancels a FILED plan (`cancelled` to the SOT), AIM 5-1-15.
12. Q4's answer (recommended: adoption on the first IFR clearance or `IFR`, rows 11 and 36, one item).
13. Re-route "moved" = the route's target is neither the holder nor the Center covering it.
14. Q5's answer (recommended: ship plans post as pickups at the catch-all).

## 11. The human's answers (2026-12-21)

- **Q1: "as the FAA"**: option 1. The facility with jurisdiction over the airspace the departure enters gives the
  clearance; FAA adaptation assigns each uncontrolled airport to that facility/sector. Build §4.1 step 2. The 1,000 ft
  step search above Class G stays marked `local` in the ADR. Checked 2026-12-21: AIM 5-2-3 (IFR clearances off
  uncontrolled airports): the Chart Supplement names, per airport, the facility that gives the clearance; a file's
  `planFields` stays the explicit per-field entry (step 1), the airspace owner the default (step 2).
- **Q2: "always exactly as the FAA; change the ruling if necessary"**: option 1. No overdue alarm, no mark; H193's
  "1b keeps the overdue alarm" is replaced (10-3-1 is a controller action, no FAA automation raises it).
- **Q3: "if FAA-accurate, do it as the FAA"**: option 1. A controller enters the departure for a flight off an
  uncontrolled field that the radar has not picked up (the actual departure time on the strip, JO 7110.65 2-3; ERAM's
  departure message). Checked 2026-12-21: JO 7110.65 2-3 strip fields 14 and 18 ("actual departure time", "departure
  time (actual or assumed)") and 4-3-10 (forwarding departure times; departure messages between automated
  facilities). Cite these in the ADR.
- **Q4: A** (adopt the filed plan on the first IFR clearance or `IFR`).
- **Q5: deferred, FACSFAC's work**: a plan from a ship posts nowhere in v2.6.0 (one log line); it returns with the
  carrier machine. Not the catch-all.
- **§9's hand checks, done 2026-12-21:** the AIM paragraph is **5-2-7** (Departure Restrictions, Clearance Void Times,
  Hold for Release, and Release Times); 5-2-6 is the abbreviated clearance. faa.gov answers `curl` with a browser
  User-Agent (`-A "Mozilla/5.0 ..."`); read the current 4-3-4 lettering there before citing sub-letters.

## 12. Built (2026-12-21, branch `v26-pickups`)

Tasks 1 to 7 built; ADR 0191. Reviews: a mid review after Task 3 and a final review, both **self-reviews** (no
subagents in this lane). `npm run wire:record`: surface unchanged (protocol stays 11).

**The ship test (Q5).** Field 13 holds a location indicator of four letters at most (the website's form and the SOT
cut it to 4), and a ship has none, so a ship departure is filed `ZZZZ` with the ship in field 18 `DEP/` (ICAO Doc 4444
App 2, items 13 and 18). The narrowest reliable test is exactly that: field 13 `ZZZZ` **and** `DEP/` (up to the next
`XXX/` indicator) naming an aviation ship's hull number (`CV`, `CVN`, `LHA`, `LHD`, `LPH` and its number, `CVN-72`),
a naval type of `config/naval-types.json` (DCS type or name, with or without `USS`/`HMS`), or a ship unit of the
running mission (`UNION`). Spaces, hyphens, dots and underscores are ignored. `ZZZZ` with no `DEP/` or with an
unknown one is an unknown field and goes to the catch-all. Tests: `tests/plan-ship-departure.test.mjs`, and the
routing rows in `tests/flight-plans-post.test.mjs`.

Rulings and assumptions for H numbering (each with its cost if wrong):

1. ~~Step 2's owner may be any role~~ **Changed in the supervisor's review (2026-12-21):** an AP or CTR owner receives
   the pickup itself; any other owner (a tower's Position) hands it to its Facility's one AP, else its one CTR, else
   step 3. An IFR clearance off an uncontrolled field never comes from a tower (4-3-4, AIM 5-2-3). Test:
   `flight-plans-post.test.mjs` "an owner that gives no IFR clearance".
2. Nobody owning the airspace up to 18,000 ft (Class G all the way) answers the catch-all, like a field the mission
   does not have. Cost: such a pickup goes to the Center.
3. The ship test above; the carrier hull config is not read (carrier off, H204; reading it would add a start-up
   failure path). Cost: a `DEP/` with an unknown ship name goes to the catch-all.
4. A ship plan routes nowhere for adoption too. Cost: none in v2.6.0.
5. 4-3-4 lettering read 2026-12-21 (a Departure Release, b Hold for Release, c Release Times, d EDCT, e CFR, f Clearance
   Void Times); the code's cites (a, b, b 1, b 2, c, f, f note) agree with it. AIM 5-2-7 and 5-2-3 confirmed.
6. Re-route "moved" = the route's target is neither the holder nor a Center that takes that approach's airspace while
   it is empty, staffed or not (`approach-cover.js` `centersOf`, new); the literal "the Center covering it" would
   repost a covered pickup once the approach signs on. Cost: none known.
7. A FILED flight whose plan is amended to a ship departure stays as it is. Cost: a stale strip until ended or purged.
8. The cover reaches the plan link as `lookupsFor.cover`, not a second cover. Cost: none.
9. Section step 2b: an AP-held flight on the ground at another field bound for LTAG is outbound at AP (the old sortKey
   test changed). Cost: as the plan intends.
10. The field owner keeps its answers until the mission or the areas' version moves; minor, deferred: the areas'
    version is theater + count, so an edit that keeps the count does not refresh it (the point index has the same
    limit).
11. `C HFR` requires the expected delay (4-3-4 b 2 "include departure delay information"); the plan said "accepted".
    Cost: a controller with no delay types `C HFR 0M`.
12. `C HFR VOID t` is refused (4-3-4 b 1, f). Cost: none.
13. No word note for `AB` (it has one); `C REL`/`C HFR` notes are one new line at the end of the patterns.
14. The `AB` writer is `{ by: 'clearanceIssuer', untowered: true }`, an option on an existing rule, not a new rule
    name (a new name would touch `fact-kit.js` `WRITER_BYS`, a line the PAR lane changes). Cost: none.
15. A controller's `airborne` from a ground state is refused only at a towered field (the surface's field, else the
    filed departure, else the hat's). Cost: none.
16. Found building: a filed departure no file names was not seen by `clearance.js` `towered()`, so approach clearing a
    satellite pickup read as towered and needed no release. The plan's departure as filed now decides before the
    Position's own field (`surface-field.js` `filedDeparture`), in the clearance, the `airborne` check and the writer.
17. Undo of the adopting `C` stays refused once `active` went to the SOT (ADR 0175 R3a I1); undo of an adopting `IFR`
    unlinks and the plan posts once the callsign is free. Cost: none.
18. An adoption is linked `consumed: true`; a plan the same flight consumed (I6) is its own to adopt; undoing that
    `IFR` drops the link and does not restore the consumption. Cost: small (after the undo and a drop the plan may
    post).
19. "The hat's Facility" includes the Center covering an empty approach (only while empty) for every adoption. Cost:
    none known.
20. Row 36 fires only on a controller's `IFR`; the clearance's own IFR is row 11's. `X IFR` cancels a FILED plan only
    for the pilot's cancel, not at the initial point. Cost: none.
21. Final review (self-review): the `AB` writer at a field without a tower also reaches `airborne` from CLEARED_TO_LAND
    there (a missed approach the pilot reports), which before had no writer at such a field. Kept: the issuer records
    what the pilot reports (2-3). Cost: none known.
