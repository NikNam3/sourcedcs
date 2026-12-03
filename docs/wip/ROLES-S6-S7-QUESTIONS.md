# Roles slices 6 and 7: questions held for the human (2026-12-03)

## Status when the human returns (2026-12-03, supervisor)

- **Slices 6 and 7 are built on `roles-s7`** (= `roles-s6` [server + client] + `roles-s7-proof` + the finishing lane +
  the e2e fixes), 36+ commits on top of local `main`. **Nothing is merged into main, nothing pushed.** Branches:
  `roles-s6-server`, `roles-s6-client`, `roles-s6`, `roles-s7-proof`, `roles-s7`, each in a worktree `../sourcedcs-<branch>`.
- **R1 gates on `roles-s7`, all green:** crc-sync 3442/0, crc-desktop 2082/0, freeze 59/59 (re-recorded once in slice 6,
  snapshot keys only), walk depth 4, soak:selfcheck, property tests at 200 runs, no `todo:` in the proof files,
  `wire:record` no change (protocol 10, v2.4.0 shipped 9), sharded Playwright 313/316 (3 skipped = two-towers without
  its fixtures), two-towers with `E2E_FACILITY_FIXTURES` 3/3.
- **19 e2e tests failed on local `main` too** (stale since slices 1-5 and DES-RELEASE-2/the RADIO removal, never run);
  fixed on `roles-s7` as spec changes only, no app regression found.
- **R2 (prod `state/`, read only):** no facility, carrier or airspace copy, no `efsp-frequencies.json`, no
  `CRCSYNC_EFSP_FACILITY_CONFIG_PATH*` (count 0). `efsp-board.json` is there (the release deletes it, RUNBOOK).
  `origin/main` has not moved; local `main` is 146 ahead.
- **Waiting on you:** the questions below (defaults taken everywhere); the merge `roles-s7` -> `main`; R3 (option a or b,
  question 3); R4 (push, Board backup/deletion, the `crc-desktop-v2.5.0` tag, question 4), each step with your go.

## The human's rulings (2026-12-03, back)

Every question below not listed here keeps its default (done). Built on `roles-s7` unless it says v2.6.0 or later.

- **Scope letters (1):** every Position has a letter in its facility file (start-up refuses a missing one); unique
  within a Facility by convention, not checked, not across Facilities. The scope no longer makes one up. Built.
- **Fallback (2):** stays one `fallbackFacility` (`"CENTER"`) for now. The **openAIP round** after roles gives each
  Center its own stacked areas, one Center Facility per FIR on the map, limits in feet or FL, everything taken from
  openAIP as it comes and then edited by hand (a re-import keeps hand edits); outside every area is then nobody's
  (Class G) and `fallbackFacility` goes.
- **R3 (3):** (b) a throwaway container of the branch's image on the server, built there from a git bundle; with the
  human's go at the time.
- **Release number (4):** `crc-desktop-v2.5.0`.
- **Filed-plan queue (5):** v2.5.0 ships it unchanged (one field). **v2.6.0** replaces it: a filed plan posts itself
  as a proposed DEPARTURE Strip 45 min before its proposed time (at once when filed later), in the Bay of the Facility
  the files name for the departure field; at military fields to OPS (which hands through, changes or makes new ones);
  no OPS: CD; uncontrolled field: approach or Center as a pickup clearance.
- **Dark cockpit at N Facilities (6):** v2.6.0, (b): the held Facilities, others only when not normal, a grey count.
- **v2.6.0 also:** the airport panel rework (scope to come).
- **Tower as HANDOFF receiver (proof lane 2):** LC accepts CTR's ARRIVAL where its `arrivalFrom` names CTR (FAA: the
  Center gives approach control at a field without one, transfer per LOA). Built. **v2.6.0:** on an IFR go-around the
  tower hands the arrival back to its `arrivalFrom` sender (Center or AP); the climb-out names the frequency.
- **ADR 0132 vs 0162 (proof lane 1):** (a) ADR 0162 wins; ADR 0132's row amended.
- **Carrier Board deltas (proof lane 3):** (a) as ADR 0080.
- **Two held TAC_C2 (s6-client 2):** (a) a known limit, nothing offered.
- **Filed-plan card with no OPS held (s6-client 5):** (a) refuse, until v2.6.0 replaces the card.
- **Rack check (s6-server 6):** (a) keep refusing; the client's hard-coded Rack `main` goes in this release.
- **Mark Cleared's "ALT not filed" (e2e fix lane 1):** CRUS ALT (Block 7) on CD's face with the non-CRAFT items. Built.
- **Found while building:** the offer ignored a missing Coordination Bay (§4.2a); fixed in this release.

The human is away; each question carries the default the lanes go on with. Nothing is merged into main or pushed
until the human reports back.

1. **Scope letters that repeat across Facilities** (P = PAR and CV_PRIFLY, D = CD and CV_DEP; §8b says add the
   Facility when two held Positions share a label, but a scope letter is one character).
   a. (default) leave the letters as the files give them: facility data the squadron can change.
   b. show the Position id in the data block on a collision.
   c. refuse such letters at start-up.
   Note (S6 design review): the letter is the owning Position's letter on *every* controller's scope (ADR 0088),
   not only for a controller holding two, and a Konya copy repeats all six of Incirlik's (O D G T A P). It leans to
   (c) across Facilities (FAA: sector symbols unique on one display). But the shipped files already share P (PAR,
   CV_PRIFLY) and D (CD, CV_DEP), so (c) also means changing shipped letters. Slice 6 goes on with (a) and records
   it as a known limit.
2. **The airspace jurisdiction fallback's shape** (slice 6 S1).
   a. (default) one `fallbackFacility` in `efsp-airspaces.json` (`"CENTER"`, may be `null`).
   b. a per-theater map (a theater with no entry is nobody's, so control never settles at its boundary).
   Note (S6 design review): one value is right for Konya (same theater) and wrong the day another theater has its
   own Center (Facilities load for every theater); moving to a map later is another strict key change.
5. **The filed-plan queue shows every filed plan** (`/api/flight-plan-list` is unfiltered): two OPS at two fields
   both see, and can both create, the same plan.
   a. (default) a known limit until the filed-plan Bay plan.
   b. filter by departure ICAO now.
6. **Dark cockpit at N Facilities:** runway status and frequencies show a section per Facility, so ten fields are
   ten sections.
   a. (default) unchanged in slice 6 (shipped behaviour), a known limit.
   b. the held Facilities, plus another only when something is not normal (a closed runway).
3. **Release check R3: booting crc-sync against prod's `state/`** (it holds callsigns in the Mutation log).
   a. (default) copy it here, boot, delete the copy.
   b. a throwaway container on the server.
4. **Release number** for the crc-desktop tag carrying protocol 10.
   a. (default) `crc-desktop-v2.5.0`.
   b. `crc-desktop-v3.0.0`.

Note on 3: the S7 design review leans to (b): a throwaway container of the real image on the server also checks the
image's own `config/` and avoids copying callsigns here.

## Settled by the supervisor (reversible, say if you disagree)

- Property tests use **fast-check** as a crc-sync devDependency (shrinking, replay by seed and path), per
  "green-field: take the step".
- A proof defect parked as `{ todo }` **blocks the push**: R1 checks none is left; any that remain come to you first.

## From lane roles-s6-server

1. **The scan's `airspace/jurisdiction.js` PENDING line went in S1, not S5.** S1b removes the last hit, and the scan
   fails on a clean pending file, so keeping every commit green meant dropping it in the S1 commit.
   a. (default, done) drop it in S1; S5's commit says so. b. keep it to S5 and accept one red commit.
2. **Fallback owners: a role list, not a class predicate.** No class predicate gives `[CTR]` (CIVIL_ATC also holds the
   field's AP), so `authority/fallback-owners.js` has `FALLBACK_OWNER_ROLES = [ROLES.CTR]`. `jurisdictionAt` outside
   every area now names only the fallback's CTR-role Positions (it named every CENTER Position: the same for the shipped
   file). a. (default, done) role list. b. a new class predicate.
3. **Where the snapshot carries the fallback.** The snapshot's `airspaces` is an array, so `fallbackFacility` is a
   top-level key of `efsp-snapshot` (beside `facilityTopology`), read from the airspace store. C5 reads
   `snapshot.fallbackFacility`. `wire:record -- --bump` reports the surface unchanged (the snapshot's fixed keys are not
   scanned), so S8 had nothing to commit. a. (default, done) top level. b. inside an airspace object (a shape change).
4. **StartFlightFollowing also tests `isComponentView`** (not in the plan's list): giving `ops-filed` a view would
   otherwise refuse tagging a track into it ("a VFR strip does not go in"). Kept today's answer. a. (default, done).
5. **`transferTargets` edge cases** (S4): the owner holding the role gives `[owner]`; the carrier's `alternate` lanes give
   `[]` (stack-fed, not an NLA receiver). The NLA status monitor's change key does not include it (it moves only with a
   config change, i.e. a restart). a. (default, done). b. name the alternate lanes too.
6. **S6, the Rack check, and the client's Rack `'main'`** (known limit): a client CreateStrip/MoveStrip/TransferStrip
   naming a Rack its Bay lacks is now refused. Every shipped create origin has Rack `main`, so nothing shipped changes,
   but a client create into `lc-runway-queue` or `ap-sfa` with `'main'` is refused (it used to file an invisible Strip).
   A Board whose rules describe no Bay (unit-test stubs) is not checked. a. (default, done). b. refuse only a non-empty
   unknown Rack (let an absent one through).
7. **S7 stop condition, read as met.** Besides `facility-bays.js`, `bay-kinds.js`, the facility files and tests, S7
   touched `facility-schema-bays.js` (the view list gains `coordination`, and at most one per Position, so
   `coordinationBayFor` never first-picks) and four test fixtures/one config test. Judged part of "the files" (the view
   vocabulary S2 made). a. (default) keep S7 in slice 6. b. move it to slice 7.
8. **S and C must merge together.** Until C2/C8 land, the client's `bayHasComponentView` (`view && view !== 'final'`)
   and `create-strip-origins.js` (`!b.view`) treat `ops-filed` and every Coordination Bay as view Bays.

## From lane roles-s6-client

1. **Where the snapshot carries `fallbackFacility`** (C5). The airspace slice of the snapshot is a bare array, so the
   client reads a top-level `msg.fallbackFacility` of the full snapshot (`efsp-state.js` → `jurisdiction-fallback.js`).
   a. (default) a top-level snapshot key; b. inside an airspace-family object. If S1c chose (b), the one read in
   `applyEfspSnapshot` moves. Absent, the section names nobody's owner ("Outside every area it is unclassified, …"),
   never CENTER.
2. **Two held `use` Positions, deciders or holders of one flight** (C4b): `usingPositionFor`, the using-agency entry
   choices and `transitRowOffer` now offer that side nothing when two are held (never the first), instead of a picker.
   a. (default) nothing offered (shipped files give one each; "two TAC_C2 at once" is the known limit);
   b. a picker per action (a later slice).
3. **Undo whose action names no Position** (C4a): refused with "Not undone: the action names no Position" rather than
   sent as a held Position. a. (default) refuse; b. the acting pick.
4. **`authorityFor`'s order** (edit/delete as several held Positions with ALL, e.g. CV_PRIFLY and CV_MARSHAL on a hull
   circle) still takes the first in held order; the plan did not list it. a. (default) left; b. the acting pick.
5. **The filed-plan card with no Bay Position held** (C2): the card refuses ("not held as OPS") instead of falling back
   to the one held OPS. a. (default) refuse; b. fall back.
6. **C9 not done in the lane**: emptying PENDING and adding the Bay ids to the scan fails on this branch until S5
   (jurisdiction.js) and S2/S7 (server Bay ids) merge; docs need the merged state. Left for the supervisor after the merge.

## From lane roles-s7-proof

1. **ADR 0132 row "LC + CTR: still needs both presses" vs ADR 0162's auto-accept** (P3 row 1). Today, one controller
   Primary at TF_LC and CTR gets the DEPARTED press's HANDOFF accepted in the same Mutation (ADR 0162: the sender holds
   the receiver), so CTR's ACCEPT is not owed; CHECKED_IN still is.
   a. (default, pinned in `efsp-holding-walk.test.mjs`) ADR 0162 wins: the row's text is stale; amend ADR 0132's table.
   b. ADR 0132 wins: no auto-accept across Facilities; a src change and the pin flips.
2. **A tower as a HANDOFF receiver** (P2's todo in `efsp-holdings-property.test.mjs`). A no-AP field whose file names
   CTR in `arrivalFrom` for its LC, with a Bay for the replica, is offered to CTR (`handoffTargets`, the snapshot's
   `receives` ARRIVAL), but the PROPOSE refuses "LC does not take a HANDOFF" (the LC grant has no HANDOFF ACCEPT).
   Offer and PROPOSE disagree, and a field without AP can take no arrival from CTR (FAA: Center hands to the tower
   at a field with no approach control).
   a. (default) a defect, parked as the todo: the supervisor decides the fix (LC takes a HANDOFF, or `handoffTargets`
      also asks the receiver's grant so LC is never offered).
   b. a known limit: arrivals at a no-AP field are out of slice 7; drop the todo, keep the generated fields without
      `arrivalFrom` (as now).
   **Ruled 2026-12-03 (the human): (c) yes, LC takes the Center's ARRIVAL HANDOFF (the supervisor's option b below);
   built on `roles-s7`** (`civil-atc.js` LC HANDOFF narrowed to ACCEPT/REJECT/CHECKED_IN + ControlRelease REQUEST, replica
   at HANDED_TO_TOWER; `tests/efsp-tower-arrival-handoff.test.mjs`; generated no-AP fields name CTR in LC's `arrivalFrom`).
3. **P3b "CARRIER2's board deltas reach no session holding only CARRIER Positions"**. Carrier Positions read ALL, and
   ADR 0080/H58 send an ALL session every Board's deltas (the client shows each Facility's own); only an OWNED
   session (JTAC) is filtered. Directed frames already go only to the session signed on to the Position, and the
   carrier delta carries every hull, each with its `facilityId`.
   a. (default, pinned in `efsp-two-carriers-delivery.test.mjs`) as ADR 0080 says: the plan's line is read as "never
      under the wrong Facility", which holds.
   b. scope Board deltas to the held Facilities: a src and wire change (and a client one), not slice 7's.
4. **P2's seed walk runs on the Board directly** (`boardStore.applyMutation`, as handleMessage calls it), not over
   handleMessage: over fifty fields the wire's per-message persist and hat-offer compare made one world cost ~12 s.
   The properties themselves run over handleMessage.
   a. (default) keep it.
   b. seed over handleMessage and lower the runs.
5. **No-AP fields in P2 carry no arrivals** (the plan seeds LANDED and INBOUND per field): an INBOUND belongs to AP or
   CTR, and CTR cannot hand one to an LC (question 2). AP fields carry both.
   a. (default) as is until question 2 is settled.

### Supervisor on the proof lane's question 2 (the tower as HANDOFF receiver)

Re-run by the supervisor: 36 pass, 1 todo (the defect). The topology offers a target that the rules then refuse, which
is the one thing §4.2a must not do. Options:
a. (supervisor's default, to build on `roles-s7` unless you say otherwise) start-up refuses a facility file whose
   `arrivalFrom`/`departureHandoff`/`tofiPartners` names a Position whose role has no HANDOFF ACCEPT for a strip type that
   handoff carries: the topology can then never offer an impossible target. No shipped behaviour changes.
b. LC gets HANDOFF ACCEPT on ARRIVAL, so a tower-only field takes arrivals straight from Center (FAA practice at fields
   without approach control; a rule change, yours to rule, with the FAA paragraph). (a) stays useful beside it.

## From lane roles-s7

1. **What the topology-grants check covers** (task 2, the supervisor's default (a)). Only `departureHandoff` and
   `arrivalFrom`: they are the keys `handoffTargetsFor` reads. `tofiPartners` offers a TOFI, not a HANDOFF, and is
   already checked against `TOFI_COUNTERPARTS`; `consolidation` hands a hat. An entry is refused only when the target
   could hold the replica of a strip type that direction carries (`canReceive`, what `handoffTargets` actually offers)
   and its grant has no HANDOFF ACCEPT; an entry naming a tower with no Bay for the replica starts, since nothing is
   ever offered there. a. (default, done) as described. b. refuse any such entry, offered or not.
2. **The client's `coordination-bays.mjs` went, but its job stayed** (task 1): one reachability test needs the shipped
   Coordination Bays as snapshot descriptors. They now come from the server's own `getAllBays` (`shippedCoordinationBays`
   in `tests/helpers/topology-fixture.mjs`), not a file read with a suffix rule. a. (default, done). b. keep the file.
3. **The KONYA fixture is a written-out file** (`crc-desktop/e2e/fixtures/facilities/efsp-facility-konya.json`), made
   once from `airfieldFacility('KONYA', 'KONYA', 100, 'LTAN')` with GC split into KONYA_GC1/KONYA_GC2 (letters G and H),
   `receivers` for KONYA_CD, KONYA_LC and KONYA_PAR to GC, KONYA_AP's consolidation `['CTR']`, and Incirlik's `_comment`
   keys stripped. It does not follow later changes to the shipped Incirlik; `crc-sync/tests/e2e-facility-fixtures.test.mjs`
   fails when it no longer starts. a. (default) a file, as the plan says. b. generate it at harness start.
4. **The worktree had no `sot/node_modules`**, so the harness SOT could not start; I linked it to main's (untracked,
   ignored), like the other links. Nothing committed. Say if it should be removed.
5. **`CLAUDE.md` edited twice**: the airspace list's `fallbackFacility` (slice 6) and the id scan's widened roots plus
   the topology-grants refusal (slice 7). a. (default, done). b. leave CLAUDE.md to the supervisor.
6. **The scan's scheme words**: `'ATC'` is no Position, role or Facility id, so it is not a hit and not listed; the
   list is the five files the widened scan actually hit, each word pinned to still occur there.

## From the e2e fix lane

1. **"ALT not filed" names a Block CD's face no longer shows.** Since aa4de7ab (CRAFT rows, human 2026-12-02) CD's
   DEPARTURE face carries ALT = Block 21, the assigned altitude, and not Block 7 (CRUS ALT, the filed cruise altitude).
   Mark Cleared still needs Block 7, and its refusal reads `flight plan incomplete — ALT, DEP, DEST, RTE not filed`
   (`CLEARANCE_BLOCK_LABELS` in `crc-sync/src/efsp/authority/strip-types/departure.js` labels `requestedAltitude` "ALT").
   A CD controller who fills the ALT on the face does not clear the refusal; the cruise altitude is only in the ▼ view.
   Found by `l1-nla-clearance-chain.spec.js` (now fills Block 7 from the expanded view). a. (default, nothing changed)
   leave it: a filed plan carries its altitude. b. the refusal names it CRUS ALT. c. CD's face shows CRUS ALT while it is
   empty (a WHEN_SET-style "when missing" rule).
