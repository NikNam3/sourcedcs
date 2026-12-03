# Roles slices 6 and 7: questions held for the human (2026-12-03)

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
