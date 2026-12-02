# 0172: Roles in the facility files, receivers by configuration, topology on the wire

**Status.** Accepted (2026-12-02). [SOURCE-DEFINED]: `docs/wip/DES-ROLES.md`, the redo of ADR 0132 on `main` in
slices, with the human's rulings of 2026-11-29 (cross-Facility handoffs follow the topology, DES-ROLES §4.2a; any
number of carrier and tactical Facilities, §4.3a). **Amends** [0132](0132-a-position-has-a-unique-id-and-a-role-rules-name-roles-never-ids-and-there-is-no-default-facility.md)
§2 (vocabulary), §3 (the singular lookup), §4 (`set-positions`), §5 (receivers, `tofiPartners`, topology on the wire)
and §6 (discovery). Everything else in 0132 stands. Each section says the slice that builds it; slice 1 (this ADR's
commit, `docs/wip/ROLES-PLAN-S1.md`) built §1 and §2.

## Context

ADR 0132's first build (lane U-ROLE-POSITIONS) was held and never merged: one long branch, a lookup that assumed one
Position per role, silent first picks, Facility literals left in place (DES-ROLES §3). The redo keeps 0132's design and
fixes the points where it let those failures in.

## Decision

### 1. Discovery and display order (0132 §6; slice 1, built)

Every `efsp-facility-<name>.json` (lower-case letters, digits, dashes) in `config/` and in the **facility directory**
is one Facility. The facility directory is `CRCSYNC_EFSP_FACILITY_DIR`, default `state/`; it replaces the per-file
`CRCSYNC_EFSP_FACILITY_CONFIG_PATH*` variables, and one of those still set stops start-up. Per file name the facility
directory's copy replaces the shipped file whole (ADR 0048), and writes go there. **A file only in the facility
directory adds a Facility** with no image rebuild. The Facility id is the file's `facility` key, never the file name.

Each file carries `displayOrder`, a positive integer unique across the files: it sets the order of `getFacilityIds()`,
the snapshot and the client's tabs. Shipped: INCIRLIK 1, CENTER 2, TACTICAL 3, CARRIER 4. RANGES, derived and without a
file, sorts last; a file claiming `RANGES` stops start-up. Start-up also stops on two files with one Facility id, one
Position id or one `displayOrder`, naming both files; and when no facility file exists at all.

### 2. The vocabulary and the lookups (0132 §2, §3; slice 1, built)

`authority/roles.js` holds the closed vocabulary: `OPS CD GC LC AP PAR CTR TAC_C2 AIC GCI JTAC CV_MARSHAL CV_PRIFLY
CV_APP CV_DEP RANGE` (`CV_DEP` is new since 0132; `RANGE` is derived and never valid in a file). Every Position has a
`positionRoles` entry. The carrier's `CV_APP1` and `CV_APP2` are both `CV_APP`; every other shipped role equals its id.

The facility config answers `roleOf(position)`, `facilityOf(position)`, `positionsWithRole(facility, role)` (a list) and
`hasRole(facility, role)`. **There is no singular `positionWithRole`**: 0132 §3's "it means `positionWithRole(...)`" is
replaced by §3 here. The crc-desktop mirror of the vocabulary arrives with the client rules (slice 4).

### 3. Rules name a receiving role; configuration names the receiving Position (slice 2)

A rule names the receiving **role** (`transferTo: ROLES.GC`). The receiving Position is `receiverFor(facility, from,
role)`: the one Position with that role in the Strip's Facility; with several, the facility file's `receivers`
(`{ <from>: { <role>: <position> | [positions] | { alternate: [positions] } } }`). A list is the controller's pick (the
server refuses a Position outside it); `alternate` is a declared rotation (the carrier lanes, push ordinal modulo its
length). Start-up refuses a file where a role some rule transfers to has several Positions and no entry. Never the first
found.

**Built in slice 2** (`docs/wip/ROLES-PLAN-S2.md`). The authority tables are keyed by role; `createPermission({ classOf,
directory })` answers for a Position (there are no module-level predicates). Every transfer a rule can make is listed in
`authority/transfers.js`, and the start-up check (`facility-schema-receivers.js`) reads it; a Position that already has
the receiving role is not a sender (it keeps the Strip). The NLA returns `transferChoices` for a list; an InvokeNla (or
final call) without `toPositionId` is `RECEIVER_REQUIRED`, one outside the list `NOT_A_RECEIVER`. `alternate` is allowed
only on an ordered transfer (the carrier's TO_APPROACH), must be one list for every sender in the Facility (the push
order is the ship's), and is read as `feedOrder(facility, role)`. A drag onto another Position's Bay stays the
controller's explicit choice. LC owns DEPARTURE `HANDED_OFF` (DES-ROLES §4.6). `tests/no-position-ids.test.mjs` keeps
Position ids and role strings out of `crc-sync/src/efsp/**`, with a shrinking list of Facility literals left to
slices 3, 5 and 6.

### 4. Topology, and it is on the wire (0132 §5; slice 4)

`departureHandoff` (a Position id or a list), `arrivalFrom`, cross-Facility `consolidation` and **`tofiPartners`**
(replacing the TOFI role search) are Position ids in the facility files, sent to the client in the snapshot. The
client's coordination target comes from them; several candidates give a picker. The server refuses a HANDOFF to a
Position the topology does not list for that direction (a new refusal code); POINT_OUT, TRAFFIC and OPERATIONAL_REQUEST
stay free.

### 5. Facility kinds, not Facility literals (slice 5 and 6)

Code that asks "is this the carrier / tactical / center Facility" asks a property: the roles it holds
(`hasRole(facility, ROLES.CV_MARSHAL)`) or a facility-file key. The airspace jurisdiction fallback names its Facility in
the airspace config. Carrier state, hull binding, the carrier wire family and the ATO import work per Facility, for
any number of carrier and tactical Facilities (DES-ROLES §4.3a).

### 6. `set-positions` names its Facility (0132 §4; slice 3)

`set-positions` carries its Facility explicitly; a message without one is refused, never given "its first Position's
Facility". A mismatch is `FACILITY_MISMATCH`.

Built in slice 3 (`docs/wip/ROLES-PLAN-S3.md`), with three calls. A message with an acting Position is for that
Position's Facility (`wire/message-facility.js`), so `facilityId` on a mutation stays optional: named and different is
`FACILITY_MISMATCH`, an acting Position of no Facility `VALIDATION_ERROR`. In `set-positions` only a Position of
*another* Facility refuses the message (whole); an id of no Facility (a range since deleted) is still dropped, as the
Position store always did. `efsp-resync` naming no Facility is answered with the full snapshot, never one Board's delta.
`DEFAULT_FACILITY_ID` is gone on both sides (`tests/no-default-facility.test.mjs` scans for it).

## Consequences

- Adding an airfield is a facility file (in `config/`, or in the facility directory on a running server) and, from
  slice 4 on, no client release.
- A facility file without `positionRoles` or `displayOrder` stops start-up; there is no migration (prod had no
  facility-directory copy on 2026-12-02).
- The freeze golden that hashes each facility file changed once in slice 1 (the two keys); the Facility order, and so
  every snapshot golden, did not.
