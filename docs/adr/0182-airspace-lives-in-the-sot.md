# 0182: Airspace lives in the SOT

**Status.** Accepted (2026-12-16). [SOURCE-DEFINED]: `docs/wip/DES-SSOT-P05-AIRSPACE.md`, approved by the human on
2026-12-16; the plan is `docs/wip/SSOT-PLAN-P05-AIRSPACE.md`. Phase 5 step 3 of the SSOT effort (ADR 0170's list), built
on branch `ssot-p05-airspace`. This is the SOT's and the website's half. crc-sync's and crc-desktop's is ADR 0183
(`docs/wip/DES-AIRSPACE.md`, branch `sm-s3`); both ship together in v2.6.0. **Supersedes** the registry parts of
[0098](0098-airspace-registry.md): where the definitions live (§3, §5, §10) and the website's path to them (§9).
**Amends** [0169](0169-flight-plans-and-airspace-bookings-in-the-sot.md): the form of a booking and its conflict rule.

## Context

An area's definition lived in crc-sync's Board snapshot, together with its state. The website edited it through crc-sync
with a service token, and asked crc-sync for the limits before every booking. A booking was one altitude, 999 ft from
the next. Whether an area was hot was a third thing, set by hand.

## Decision

### 1. Two questions, two items

| Question | Answer |
|---|---|
| What is this area? | its record in `airspaces.all` |
| Is it hot? | a booking of it in `bookings.airspace` is running now |

"Is it hot" has no field anywhere, so it can never disagree with the bookings.

### 2. `airspaces.all`

- One versioned record per airspace, keyed `<theater>/<airspaceId>`. Senders `sourcedcs-web` and `admin`; crc-sync reads.
- `airspaceId` is the code a controller types: 2 to 16 characters, `^[A-Z]+(-[A-Z0-9]+)*$`. It never changes.
- `kind` is AREA (special use airspace and ATCAA), ROUTE (a training route) or JURISDICTION (whose airspace it is). Each
  kind has its own fields and its own file (`domains/airspaces/{area,route,jurisdiction}.ts`). It never changes either:
  another area's `excludes` could otherwise end up naming a route.
- A limit is `{value, unit}`, unit `MSL`, `AGL` or `FL`, or null (the surface, or unlimited). It is stored as typed.
  `domains/limits.ts` is the only file that compares two.
- An outline is a polygon, or a circle with an optional cut. A moving area (a carrier's) is not here.
- No Facility, no control frequency and no range Position: the SOT knows Position ids by their form only.
- The rules are checked in the change's transaction: the theater exists, a name is unique in it, `excludes` name existing
  JURISDICTION areas, and no two of those share volume.

### 3. `bookings.airspace` is a block

- `floor` and `ceiling` replace the altitude; null is the area's own limit, so both null book the whole area.
  `callsigns` is a list, possibly empty. The 999 ft rule is gone.
- Two bookings of one area clash when both their times and their blocks overlap. A shared altitude is an overlap, a
  shared time is not.
- Ops `book`, `change` (any of the times, the block and the callsigns) and `cancel`, from `sourcedcs-web` and `crc-sync`.
- Only a MOA, RESTRICTED, WARNING or ATCAA is booked. A booking that is over is history and stays as it is.

### 4. A booking holds its area

While a booking runs, the area's type, limits and outline are fixed and it cannot be deleted. While one is still to come,
the area must keep room for it. So nobody ever needs an older copy of a hot area. Both sides lock the area's row, the
booking `FOR KEY SHARE` and the change `FOR UPDATE`; `tests/pg-integration.test.ts` holds this on real Postgres.

### 5. A refusal names the booking in the way

A `DomainRefusal` may carry `conflict: {id, startUtc, endUtc, floor, ceiling, callsigns}`, sent beside `error` and handed on
by sot-client and the website. It holds no name and no account id.

### 6. The website

- `records/airspaces.js` reads and sends the definitions; `GET/POST /api/airspaces` and `PUT/DELETE
  /api/airspaces/:theater/:airspaceId`. A change needs the version it was made on: the second of two editors gets
  `Changed meanwhile` and reloads.
- The airspace page edits every kind (`public/js/airspace-admin/`). It reads what is typed and leaves every rule to the SOT.
- The booking page books a block with callsigns, and its owner or a booking admin can now change a booking.
- The website no longer calls crc-sync (`test/no-crc-sync.test.js`). Its `AIRSPACE_SERVICE_TOKEN` and
  `SOURCEDCS_CRCSYNC_URL` are gone.

### 7. The move

`sot/tools/import-airspaces.ts` moves the Board's areas once (`infra/RUNBOOK.md`, "Moving the airspaces"). `--list` suggests
a code for each and names everything that changes on the way; the maintainer's checked list is the codes file, and
whatever it leaves open stops the import before anything is sent. Feet at or above the theater's transition altitude
become a flight level, as they always meant (ADR 0098 §6). Bookings do not move: the old table is kept, unread, as
`sot_bookings.airspace_before_blocks`.

## Consequences

- SOT, website, crc-sync and crc-desktop go out together. An old website cannot write the new bookings. An old crc-sync
  shows them without their block, makes nothing hot by them and still works on its own copy of the areas.
- With no SOT answer the website shows the last list marked old, and changes nothing.
- An outline without any area (three points on one line) is still accepted, as before.
