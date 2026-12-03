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
