# Review: V26-PLAN-1B (pickups, Z plans, adoption), builder check + FAA walk

Read against the worktree at `73c1a551` (`crc-sync/src/efsp/` = `S/`). Task 7 (DEP role) is out of scope (removed).
FAA text from memory (the FAA site refuses fetches); where I am unsure of a sub-letter I say so.

## Critical

**C1. Adoption keyed on callsign alone takes the wrong flight.** The squadron reuses callsigns every sortie. With the
rule as written, a live hand-made ARRIVAL `VIPER11` at the Center (sortie 1 coming home) adopts `VIPER11`'s sortie-2
plan from LTAG: the plan then "counts as posted", so Incirlik CD never gets its departure, and the arrival gets sortie
2's route and altitude in its empty paths. Same for any Facility, since the rule names no Facility and no field. The
window "from the plan's `submittedAt`" also does not say whether that is the Strip's creation time or now.
*Fix:* scope it. A DEPARTURE adopts only at the Facility `routeField(plan.depAerodrome)` names, and only when its DEP is
empty or equals the plan's. An ARRIVAL or OVERFLIGHT adopts only when it was made or converted from VFR after the plan's
`submittedAt` (or `amendedAt`) and its typed DEP and DEST (where typed) match the plan's. Rule what happens with two
plans on one callsign (take the nearest P-time, or adopt none and log it) and with two live Strips (formation split:
adopt none). Add a Task 5 test: an ARRIVAL from an earlier sortie does not adopt the next sortie's plan.

**C2. A same-Facility re-route never moves** (Review Focus 2 is not met for it). `plan-decide.js:111-115` `reroutes`
compares only `route.facilityId !== entry.facilityId`. An Incirlik plan amended LTAG → LTXS (both in Incirlik's
`planFields`) stays a non-pickup CD Strip with DEP LTXS, which then runs the tower chain (GC/LC) for a field without a
tower. The reverse leaves an AP pickup at Incirlik's own tower field. Even with the comparison fixed, `postFor`'s
`leaving` exempts the leaving Strip only from `postedIds`. `livePosted` still holds its callsign at the same Facility
(`indexPosted`), so the post is refused and the Strip keeps a CHANGED note. The Task 1 test covers only the cross-Facility
case (LTAG → LTXX).
*Fix:* `reroutes` is true when the Facility **or** `route.pickup !== !!entry.pickup` differs. `entry.pickup` must be
added to `plan-inputs.js` `entryOf`. `postFor(…, leaving)` must also leave the leaving Strip's callsign out of
`livePosted` and `handMade`. Tests: LTAG → LTXS and back at one Facility, each one cancel+post pair.

## Important

**I1. A SetState or drag to DEPARTED of an unanswered or held pickup is refused** (this contradicts Review Focus 3).
`board/ops/set-state.js` `_setStateReleaseRefusal` runs `releaseRefusalFor` → `takeoffRefusal` on the release stamp.
Task 3's pickup branch makes that stamp `RELEASE_REQUIRED`/`PICKUP` (or HOLD), so a SetState is refused while the NLA
only warns. *Fix:* in Task 2/3, `_setStateReleaseRefusal` skips a pickup and returns the same `NOT_RELEASED` warning.
Test it on SetState as well as InvokeNla. Name the helper: `warn('NOT_RELEASED', …)` from `S/warnings.js`, set as
`result.warning` (`wire/skeleton.js:72,147` carries `warning` into the ack).

**I2. The Bay fallbacks will pick the pickups Bay for ordinary Strips.** A pickups Bay has no `impliesState` and no
`holdsStripType`, so:
- `placement.js:394-405` `bayForNewOwner` falls back to "first Bay implying none and holding no strip type", which is
  the pickups Bay or the coordination Bay, depending on the order in the file;
- `facility-bays.js:68-73` `bayForImpliedState` falls back to "first Bay without holdsStripType";
- `receipt-bay.js` `holdingBay` and `change-flight-rules.js` `_ifrTargetFor` know nothing of pickups.

So a transfer, a hat change or an accepted HANDOFF can file a non-pickup in `ctr-pickups`, which Task 1's placement rule
then refuses on the next drag. The other way, a pickup that changes owner lands outside its Bay.
*Fix:* add one rule in Task 1. Every fallback skips a pickups Bay for a non-pickup, and a pickup before HANDED_OFF
prefers its owner's pickups Bay (a `pickupsBayFor(positionId)` beside `vfrBayFor`). Say where the Bay goes in the JSON
(append it last). Say that a DEPARTED pickup stays in the pickups Bay: the Architecture says "before DEPARTED", but AP has
no DEPARTED Bay, and at CTR the Strip is DEPARTED until the next press.

**I3. A hand-made pickup can start in the wrong state or Bay.** The pickups Bay implies no state, so
`create-strip.js:155` gives `op.initialState || initialStateFor('DEPARTURE')`, which is PROPOSED when the client sends
none. A pickup has no PROPOSED owner, so the Strip is stuck. A client may also send CLEARED, or drop an AP/CTR DEPARTURE
into `ctr-departures` (implies HANDED_OFF). *Fix (Task 5):* for an AP/CTR DEPARTURE the server requires the pickups
Bay, forces PENDING_CLEARANCE and refuses any other `initialState`. Normalise DEP (trim, upper-case) before
`pickupFieldOf`: `routeField` compares exact strings, so `"ltag"` falls to the Center's catch-all today and becomes a
Center pickup.

**I4. VFR → IFR in the air is the common pickup, and the plan refuses it.** FAA practice (JO 7110.65 ¶4-2-8, IFR-VFR
and VFR-IFR flights; I am unsure of the sub-letter for the "able to maintain your own terrain and obstruction clearance
until reaching (altitude)" question): an aircraft departs VFR, at a towered field or not, and approach or Center gives
it an IFR clearance airborne. Task 5 allows VFR → DEPARTURE only "not yet airborne" with a pickup DEP field. A VFR strip
exists only from a tagged radar track (ADR 0146), so a VFR Strip on the ground at an uncontrolled field barely occurs,
and the airborne case is left with ARRIVAL or OVERFLIGHT. The code also conflicts:
- `_ifrTargetFor` skips every Bay with a `view`, so the pickup conversion cannot reach the pickups Bay.
- Once Task 5 gives AP and CTR DEPARTURE in `CREATE_STRIP_TYPE_PERMISSIONS`, `_ifrTargetFor` lands any VFR → DEPARTURE
  at AP in `ap-departures` (HANDED_OFF), because `canActOnState(AP, DEPARTURE, HANDED_OFF)` is true. That would be a
  fine airborne rule, but the plan does not say so.
- "Not yet airborne" names no signal.

*Fix:* rule both cases. Airborne (the bound track's debounced phase is AIRBORNE): a non-pickup DEPARTURE in HANDED_OFF,
owner-kept, any DEP, no release. On the ground: a pickup in the pickups Bay, with DEP a pickup field. Give
`_ifrTargetFor` the pickup branch and pin both cases in a test. Optionally show the terrain-clearance phrase as a
prompt below the MIA (later).

**I5. Adopted Strips meet plan rules that were written for posted ones.**
- `cancelOrNote` drops any PROPOSED or PENDING_CLEARANCE Strip on a plan cancel, "pinned or not". A pilot's web cancel
  would drop a CD-made Strip.
- `purgeDue` purges a pinned PENDING_CLEARANCE by its shown P-time. ADR 0175 §6 says "a hand-made Strip is never
  purged".
- `BEFORE_DEPARTURE` is `DEPARTURE_STATES`, so an adopted ARRIVAL or OVERFLIGHT never gets PLAN CHANGED or CANCELLED.
  Task 5's own test (a Z plan adopted on an ARRIVAL, then amended) fails Review Focus 5.

*Fix:* add `planRef.adopted: true`. An adopted Strip is never cancelled or purged, only noted. The note states come
from the Strip's own family: a strip-type-aware "before airborne/terminal" list, or for ARRIVAL/OVERFLIGHT, note until
HANDED_OFF or LANDED. Set `planRef.acked` to the plan version at adoption, so a difference the Strip already had does
not raise a note at once.

**I6. Adoption needs a writer that does not exist.**
- `flightDataStore.setPlanRef` (`flight-data-store.js:778`) refuses a flight data with no planRef, and planRef is
  accepted only through `createFlightData({system})`. Task 5 needs a named store method (e.g. `adoptPlanRef(fdId,
  planRef)`) that sets `planId`, `aircraftId`, `realDepUtc`, `stripId`, `pinned: true` and `acked`.
- A hand-made Strip has no `planNote` key (`create-strip.js:186` only on the system path), so the adopter must add
  `planNote: null`.
- The fill must write provenance as the poster's (not `CONTROLLER_ENTERED`), or later amendments never update the filled
  paths.

**I7. Removing `consumedByHand` and `handMade` reopens two holes.** Adoption runs only on a fresh SOT answer. A
hand-made DEPARTURE made and dropped while the answer was old or absent was never adopted. Once ruling I6 is gone, the
plan posts a second Strip for a flight that already left. A live hand-made Strip that fails the scoped adoption of C1
would no longer block the post either, so you get a duplicate. *Fix:* keep both checks as the fallback when adoption did
not happen, and change only their text.

**I8. Ship plans (`CVN-72`) as CTR pickups are untested ground with no ruling.** The survey's open question is
unanswered, yet Task 1 asserts the behaviour. A carrier departure is controlled by CATCC. It is not an uncontrolled-field
release, so a void time, HOLD and an overdue alarm make no sense there. *Fix:* ask the human. My recommendation: post it
at CTR as a pickup without the release prompt (CLR only), or post nothing until FACSFAC, and record the choice in ADR 0176.

**I9. Overdue citation and the void wording.**
- AIM 5-2-7 a (clearance void times): a pilot not off by the void time advises ATC as soon as possible, and no later
  than 30 min after. Failure to do so makes the aircraft overdue and starts search and rescue. That and JO 7110.65
  ¶10-3-1 (overdue: 30 min past the clearance void time, or past an ETA) back `VOID_TIME_EXPIRED`.
- **"Release + 30 with no void time"** comes from AIM 5-2-7's NOTE: other IFR traffic for the field is suspended until
  the aircraft calls, or 30 min after the void time, or 30 min after the release time when no void was given. That is
  the *field-blocked* rule (deferred to piece 3), not overdue. ¶10-3-1 has no release-time trigger.
- *Fix:* keep `PICKUP_OVERDUE`, but cite it as an adaptation from AIM 5-2-7's NOTE. Consider attn tone ("no departure
  report") rather than the SAR-grade OVERDUE.
- DES-V26 §4's "void expiry does not cancel the clearance" contradicts AIM 5-2-7. The clearance *is* void, and a pilot
  who departs after the void time is not given IFR separation. The model (Strip stays CLEARED, stamp VOID, a new
  release/clearance needed) is fine. Fix the sentence in Task 6's DES edit.
- The prompt should carry the full ¶4-3-4 phrase: "CLEARANCE VOID IF NOT OFF BY (time). IF NOT OFF BY (time), ADVISE
  (facility) NOT LATER THAN (time) OF INTENTIONS. TIME (time)." I am confident of the phrase, less of its lettering.

**I10. Time validation for the pickup answer.** `setDepartureRelease` → `normalizeTypedTime` makes a typed HHMM into the
next occurrence, so a void typed as 1430 at 1435 means tomorrow, and the overdue fires in 24 h. *Fix:* in
`answer-rules.js`, refuse a void time at or before now and a void time at or before the release time (RELEASE_TIME). Use
mission time (ADR 0079) for the time check text. Test both.

**I11. `NOT_RELEASED` misses the early departure.** A pilot given REL AT 1410 may not leave before 1410 (¶4-3-4,
AIM 5-2-7). *Fix:* the warning also fires on DEPARTED before `releaseTimeUtc`. Add the case to Task 2's test.

**I12. Split formation loses the flag.** `split-formation.js` builds a new Strip. Unless it copies `pickup`, the split
element sits in `ctr-pickups` with CD's owners, and CTR cannot act on it. *Fix:* the Task 2 file list gets
`split-formation.js` (copy `pickup`), with a test. Check `join-formation`, `divert` and `convert-to-arrival`, and keep or
drop the flag on purpose there (an ARRIVAL with `pickup: true` is harmless, but say so).

## Minor

- Task 1: `hasPassed` reads `POSTED_RULES` too. Take Z out of both, or Z plans are logged "skipped: passed". Keep a
  separate `ADOPTED_RULES = I, Y, Z`.
- Task 1: say that `strip.pickup` is written only when true (absent = false). That keeps snapshots and freeze goldens of
  ordinary Strips unchanged.
- Task 1: `ap-pickups` ships empty. With no satellite in Incirlik's `planFields`, AP can neither receive nor create a
  pickup, which makes it a dead Bay on AP's screen (dark cockpit). Ship it only with a `planFields` that names a
  satellite, or say why it is empty.
- Task 3: `OP_KINDS` lives in `S/authority/op-kinds.js`, not `board/ops/index.js` (that file is the op module list). Give
  ReleasePickup its owner gate (`authorize`), refuse it on a non-pickup or a pickup not in CLEARED, and give it an `undo`
  spec (`stripScope` includes the flight data, so the release fields come back).
- Task 3: `PICKUP_OVERDUE` also needs `S/../metrics.js:728` (the obligation types it counts), `MET_WHEN`, and on the
  client `strip-edge.js` and `strip-indicators.js` beside `control-release-rules.js`. Say it retracts on Drop.
- Task 3: name the release vocabulary once. The op uses `answer: RELEASED|RELEASE_TIME|HOLD`, the store uses
  `HOLD_FOR_RELEASE`, and Global Constraints mixes the two.
- Task 3: the pickup branch in `releaseFor` should still call `effectiveRelease` with `selfHeld: false`, `request: null`.
  Otherwise `modeFor` resolves LTAG's runway for an LTXS pickup at Incirlik. Decide whether CD-style EDCT applies to
  pickups (FAA: yes, a Center may give an EDCT with the release).
- Task 3/6: the release card's builders include HDG and ALT, but `op.release` has no heading or altitude. Either leave
  them out of the pickup popover or add them, written to the clearance cells as AnswerRelease does.
- Task 3: show no release stamp on a PENDING_CLEARANCE pickup. Otherwise every posted pickup carries an amber
  RELEASE_REQUIRED for 45 min before anyone has spoken to it (dark cockpit). Stamp only from CLEARED.
- Task 2: say that a SetState PENDING_CLEARANCE → CLEARED on a pickup without `op.release` is allowed and leaves it
  unanswered (effectively a hold), or refuse it. Today the plan only covers InvokeNla.
- Task 2: keep the `isFlightPlanValid` gate on the pickup's clearance? `departureAirport` with `ZZZZ` passes (non-empty),
  so yes. Say so.
- Task 6: `release-section.js` (the departure's request cards) also has to leave pickups out. The survey names it, the
  plan does not.
- Task 6 RUNBOOK: also say what happens to a snapshot that holds Strips in `ctr-pickups` when a later `state/` facility
  copy lacks that Bay (invisible Strips, or a start-up stop?).
- Routing: a field 20 nm from LTAG that nobody names in `planFields` goes to the Center's catch-all, though Incirlik
  approach would issue that pickup in FAA practice. This is adaptation, so a line in ADR 0176.
- Z plans (AIM 5-1-7): the FAA prints the IFR leg's strip for the sector of the clearance fix. "Do not post" is right for
  the departure field. Note in ADR 0176 that the Center gets nothing until a controller makes or converts a Strip, and
  that a post at the clearance fix is a later step.

## FAA walk (pickup at LTXX, Center)

1. The plan is filed. 45 min before P-time it posts at CTR as PENDING_CLEARANCE in `ctr-pickups`: right (strip printed
   ahead of time at the facility owning the airspace).
2. The pilot calls the Center (direct, RCO or via FSS) for the clearance. The controller presses CLR + REL and picks one
   of three answers, which matches ¶4-3-4:
   - "cleared … released for departure, clearance void if not off by 1430, if not off by 1430 advise not later than
     1500 of intentions, time 1412";
   - "… release time 1420, time 1412";
   - "… hold for release, expect 10 min delay".
   Missing: the intentions sentence in the prompt (I9) and the early-departure warning (I11).
3. HOLD: the pilot calls back, and ReleasePickup RELEASED is right. HOLD carries no void, which is right.
4. Off. Radar contact is the controller's DEPARTED, and the lift-off prompt only advises: right.
   - At CTR the Center keeps the flight: right.
   - At AP it hands off to the Center by `departureHandoff`: right.
5. Not off by void: the stamp shows VOID, and the controller needs a new clearance or release (I9 wording). Void + 30
   with no call: overdue, ¶10-3-1 and AIM 5-2-7: right.
6. Released with no void: AIM 5-2-7's NOTE blocks the field until release + 30. Calling that "overdue" is an adaptation
   (I9).
7. Field blocked (one IFR in or out at a time) is deferred. Until piece 3, nothing warns of a second release at the same
   field. Say so in the release notes.
8. VFR → IFR in the air: see I4. Z plan: see the Minor note above.

## Edge cases no test covers

- A void typed at or before now, or at or before the release time (I10).
- A departure before the REL AT time (I11).
- A split formation of a pickup, and a pickup converted to ARRIVAL (I12).
- A transfer, hat change or HANDOFF of a non-pickup, and of a pickup, to a Position that has a pickups Bay (I2).
- A hand-made pickup sent with no `initialState`, or with CLEARED (I3).
- A lowercase or padded DEP on a hand-made pickup (I3).
- An LTAG → LTXS re-route within one Facility, and back (C2).
- An earlier sortie's live ARRIVAL with the same callsign as a new plan (C1).
- Two plans on one callsign, and two live Strips on one callsign (C1).
- A web cancel or a purge on an adopted Strip (I5).
- A hand-made Strip made and dropped while the SOT answer was old (I7).
- A mission reset with a CLEARED, released pickup: do the release fields and `PICKUP_OVERDUE` clear?
- Undo of ReleasePickup, and undo of DEPARTED on a pickup at CTR. The NLA chain DEPARTED → HANDED_OFF is two presses:
  check that the 400 ms latch does not swallow the second.
- A CLEARED pickup correlating by code to a different aircraft on the ground at another field. Does the 5 km filter
  stop the hint, and is the wrong correlation itself visible?
- A HOLD that is never followed up: the Strip lives in CLEARED with no purge and no alarm (FAA-correct, but say so).
