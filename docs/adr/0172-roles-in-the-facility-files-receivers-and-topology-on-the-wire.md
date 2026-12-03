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

### 4. Topology, and it is on the wire (0132 §5; slice 4, built)

`departureHandoff` (a Position id or a list), `arrivalFrom`, cross-Facility `consolidation` and **`tofiPartners`**
(replacing the TOFI role search) are Position ids in the facility files, sent to the client in the snapshot. The
client's coordination target comes from them; several candidates give a picker. The server refuses a HANDOFF to a
Position the topology does not list for that direction (a new refusal code); POINT_OUT, TRAFFIC and OPERATIONAL_REQUEST
stay free.

**Built in slice 4** (`docs/wip/ROLES-PLAN-S4.md`). The keys, each keyed by a Position of the file:

| key | shape | names | shipped |
|---|---|---|---|
| `departureHandoff` | `{ <own>: id \| id[] }` | another Facility's Positions: where a departure leaving this Position goes | INCIRLIK `{ "AP": "CTR" }` |
| `arrivalFrom` | `{ <own>: id[] }` | another Facility's Positions: who may hand this Position an arrival | INCIRLIK `{ "AP": ["CTR"] }`; CENTER `{ "CTR": ["AP"] }`; CARRIER `{ "CV_MARSHAL": ["CTR", "AP"] }` |
| `tofiPartners` | `{ <own>: id[] }` | another Facility's Positions, of a role `TOFI_COUNTERPARTS` pairs with | CENTER `{ "CTR": ["TAC_C2", "GCI"] }`; TACTICAL `{ "TAC_C2": ["CTR"], "GCI": ["CTR"] }` |
| `consolidation` | `{ <own>: id[] }` (existing) | any Facility's Positions, never itself: who is offered the hat | unchanged |

`facility-schema-topology.js` checks the shape per file and the names across the loaded files: a key is a Position of
its file; a name is a Position some Facility has, not a range Position, not twice in one list, and of another Facility
(`consolidation` excepted). The first failure stops start-up. `topology.js` answers from the checked files.

- **Direction by strip type.** Each strip-type family names `handoffDirection`, a rule, not config: DEPARTURE
  `'DEPARTURE'`, ARRIVAL `'ARRIVAL'`, OVERFLIGHT `'BOTH'`, every other family `null` (not coordinated). The targets of
  a HANDOFF by the acting Position: `'DEPARTURE'` its `departureHandoff`; `'ARRIVAL'` every Position whose
  `arrivalFrom` names it, in Facility display order, then file order; `'BOTH'` the union, departure targets first. A
  target is offered (and accepted) for a strip type only if that Position can take one: a Bay that holds the type or
  implies the state its replica is minted at, after its role's receipt mapping (`replicaOnReceipt`; `receipt-bay.js`,
  read by `facility-rules.js`'s `handoffTargets`). So CTR's ARRIVAL goes to AP or CV_MARSHAL, its OVERFLIGHT only to
  AP: the Marshal holds an ARRIVAL, not an OVERFLIGHT. The client filters by each Position's `receives` (below).
- **`NOT_IN_TOPOLOGY`.** A HANDOFF PROPOSE to any other Position is refused, detail `<to> is not where <acting> hands a
  <stripType>` ("an" before a vowel: "an ARRIVAL"), also when the controller holds both ends (ADR 0162). A handoff goes to the controller whose airspace the aircraft enters next, in either direction, as a letter of agreement sets per pair
  of Facilities (FAA 7110.65 ¶5-4-5): so CENTER's `arrivalFrom` names AP, and AP hands an ARRIVAL back to CTR (a divert
  to another field, a return to hold at a Center fix). CTR's ARRIVAL has two targets (AP, CV_MARSHAL), and so has
  AP's (CTR, CV_MARSHAL): the client shows the picker.
- **A field with no approach.** In a Facility with no AP, LC's DEPARTED press hands the departure straight to its
  `departureHandoff` Position in another Facility: HANDED_OFF plus a HANDOFF PROPOSE in one Mutation, as the owner
  (`nla-handoff.js`; LC's HANDOFF grant is a receiver's, with no PROPOSE: amended below). Only targets present in their own Facility count (staffed, or
  consolidated at a staffed Position). With none present the press is inhibited, not refused on press. Several are
  `transferChoices`. The status names the targets (`handoffTo: [{ facilityId, positionId }]`), which the client labels
  "Hand Off to <id>", or "Hand Off…" with the picker for several. It runs the PROPOSE's own offer checks
  (`handoff-offer.js`: track degradation, the ADR 0122 guards), so a press the PROPOSE would refuse is inhibited with
  that reason. Known limit: the press carries no note, so with a degraded track the departure is handed verbally and
  the Strip dropped. A staffing change in the other Facility re-sends the Strips whose status it moved. Shipped
  INCIRLIK is unchanged: LC still transfers to AP.
- **Cross-Facility hat.** `consolidation` may name another Facility's Position: a list naming CTR offers CTR the hat
  when no earlier member is staffed. Each Facility's Position store asks the other Facility's store about a Position it
  does not hold, so a Position covered from another Facility (its hat taker staffed there) counts as present, for a
  transfer to it and for the cross-Facility DEPARTED handoff. Every hat offer carries its `facilityId`, and the client
  signs on to the offered Position with it (`combination-rules.js` `hatRows`). An offer without one is a wire error:
  it is refused locally, never signed on at the taker's own Facility. A sign-on that moves another Facility's offers
  sends that Facility's Positions again. Cross-Facility cover never auto-accepts: a controller covering another
  Facility's Position still sees the proposal, since ADR 0162's at-once accept is within one Facility (`self-held.js`
  asks the receiving Facility's store, which holds no Primary of another Facility's Position).
- **The picker.** When a HANDOFF, a TOFI or a transfer (`transferChoices`, §3) has several receivers, the controller
  picks a Facility first. That select shows only when the receivers span more than one Facility, with nothing
  preselected. Then the controller picks a Position, or sees the one receiver as text; Send stays disabled until the
  receiver is known. `bay/target-picker.js` (pure) and `bay/target-picker-view.js`, reused by
  `bay/popovers/receiver-pick.js`. Listing the destination Facility first and marking an unstaffed receiver come later:
  they need cross-Facility staffing on the client.
- **On the wire (protocol 10).** The snapshot carries `facilityTopology`: every Facility in display order, RANGES last
  with `displayOrder: null`, each `{ facilityId, displayOrder, positions: [{ positionId, role, receives }],
  departureHandoff, arrivalFrom, tofiPartners, consolidation, receivers }` (`departureHandoff` values always lists).
  Every `positions` entry carries `role` (`RANGE` for a range Position). A `facilityTopology` position also carries
  `receives`: the strip types it can take as a HANDOFF receipt (`receipt-bay.js`'s `receivedStripTypes`, in the
  authority's strip-type order; `[]` for none). The client offers a HANDOFF target only for a strip type its `receives`
  names; a position without `receives` is a wire error and is offered no HANDOFF, with no fallback. The client keeps no static Facility table: before the first
  snapshot every answer is empty and the panels say CONNECTING (`panels/efsp/facility-topology.js`). The client's rule
  mirrors are keyed by role (`panels/efsp/roles.js`).
- **The scan.** `tests/no-position-ids.test.mjs` also walks crc-desktop's `panels/efsp/**`, allowing only
  `panels/efsp/roles.js`. Its pending list keeps the carrier Facility and lane literals (slice 5) and `RANGES` (slice 6).

### 5. Facility kinds, not Facility literals (slice 5 and 6)

Code that asks "is this the carrier / tactical / center Facility" asks a property: the roles it holds
(`hasRole(facility, ROLES.CV_MARSHAL)`) or a facility-file key. The airspace jurisdiction fallback names its Facility in
the airspace config: `efsp-airspaces.json`'s top-level `fallbackFacility` (required, an id or `null`), owned by that
Facility's `CTR`-role Positions; the snapshot carries it. Carrier state, hull binding, the carrier wire family and the
ATO import work per Facility, for any number of carrier and tactical Facilities (DES-ROLES §4.3a).

A Bay's job is its `view` (`filed-plans`, `coordination`, `final`, `sfa-freqs`), never its id; Bay ids are unique across
files and never end `-search` or `-with`. The derived Facility (RANGES) is `derived: true` on its `facilityTopology`
entry. An inhibited NLA status carries `transferTargets`, the Positions it would go to, so the client names the
receiver on the button (slice 6).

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

- Adding an airfield is a facility file (in `config/`, or in the facility directory on a running server) with its
  topology keys, and no client release (since slice 4).
- A facility file without `positionRoles` or `displayOrder` stops start-up; there is no migration (prod had no
  facility-directory copy on 2026-12-02).
- The freeze golden that hashes each facility file changed once in slice 1 (the two keys); the Facility order, and so
  every snapshot golden, did not.

## Amendment (2026-12-03): the tower receives the Center's arrival

The human's ruling (`docs/wip/ROLES-S6-S7-QUESTIONS.md`, proof lane item 2): at a field with a tower and no approach
control, the Center provides approach control and hands the ARRIVAL to the tower (FAA JO 7110.65 / JO 7210.3; the
transfer point is in the letter of agreement, which `arrivalFrom` stands for). LC now holds a HANDOFF narrowed to the
receiver's actions (ACCEPT, REJECT, CHECKED_IN) and ControlRelease REQUEST (`authority/positions/civil-atc.js`
COORDINATION_ACTIONS, the carrier Marshal's pattern); it still PROPOSEs and CANCELs none, and its DEPARTED press still
runs its PROPOSE past the grant. The replica is minted at HANDED_TO_TOWER, LC's own state (`replicaOnReceipt`), and
control settles at the tower's jurisdiction area as for any not-released handoff. `topology-grants.js` stays, and also
refuses a topology target whose role does not work the state its replica lands in. No shipped file names a tower in
`arrivalFrom`; no wire change (WIRE_PROTOCOL stays 10).
