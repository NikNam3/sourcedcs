# 0183: One airspace system

**Status.** Accepted (2026-12-16, built on `sm-s3`). [FAA-DERIVED]: JO 7110.65BB, JO 7610.14A, JO 7400.2R, 14 CFR 71, 73, 91.
Rulings H291 to H300 (`docs/parallel/decisions.md`). Design `docs/wip/DES-AIRSPACE.md`, plan `docs/wip/AIRSPACE-PLAN.md`. This is
crc-sync's and crc-desktop's half; the SOT's and the website's is [0182](0182-airspace-lives-in-the-sot.md). Both ship in v2.6.0.
**Supersedes** [0098](0098-airspace-registry.md) and
[0144](0144-transit-complete-by-hand-faa-sua-types-only-and-a-prohibited-area-always-in-force.md) (kept of 0144: a prohibited
area is always in force, and there is no danger area).
**Amends** [0177](0177-flight-strips-are-faa-facts-on-one-flight-record.md): the place fact `suaStatus`, the relation
`airspaceParticipation`, the lateral state `IN_AREA` and the services `CLASS_B` and `CLASS_C` go; the relation `airspaceEntry` comes.

## Context

Whether an area was hot had three answers: the old store's SCHEDULED to RETURNED, a place fact and the booking calendar.
Whether a flight may enter had four: transits, a participation relation, `IN` and `CLB`/`CLC`. Nothing kept them
in step. The human ruled: one airspace system, never several state machines for one thing (H297).

## Decision

### 1. One owner per question

| Question | Owner |
|---|---|
| What is this area? | its definition in the SOT (`airspaces.all`) |
| Is it hot? | a booking of it in the SOT (`bookings.airspace`) is running now. No field, no state machine. A prohibited area is always hot |
| May this flight enter? | the relation `airspaceEntry` on the flight's record |
| Is the flight inside? | its radar position against the area's shape |

`crc-sync/src/airspace/` is the only reader of the two SOT items; `tests/one-airspace-system.test.mjs` fails on a second one, on a
name that went, and on a stored hot or cold.

### 2. Hot and cold

- Only the booked block is hot (H291). Two blocks of one area may be hot at once. Bookings run on real time; what is
  shown and typed is mission time.
- The **using** and the **controlling** Position of the area, each also through whoever covers it, change everything about
  it: hot, cold, block, times, callsigns (H298; 14 CFR 73.15, 73.17). Who asked whom is landline talk and is
  nowhere in the system (H294).
- Typed area first (`MOAE HOT 090B180 COLD @2000`, `MOAE COLD`, `MOAE 050B100`) or changed in the panel's row. Nothing shows as done before
  the SOT answered. A clash names the booking in the way.

### 3. `ENT`

- One word for every kind (H295, H296): `ENT MOAE`, `ENT P-7`, `ENT IR-107`, `ENT B` (VFR). It says the flight may enter,
  not that it is inside.
- The area's own Positions give it (H302): the using one (14 CFR 73.15 (c)) and the controlling one; a prohibited area is the
  using agency's alone to permit (73.83). Class B and IR routes are the control holder's. An altitude behind it needs a
  Position that also controls the flight.
- Who gives it is the Position the area names, never one by its role (H306; `flight/airspace-reads.js` `agenciesOf`, one table for the
  typed word and the panel). A prohibited area's row is always in its using Position's AIRSPACE list, so a using Position
  without strips can let a flight in there too (H307).
- It ends with its booking; without one, when the flight was inside and has left; with the flight; or by `X ENT`.
- A booking's callsigns only create permissions, once per booking and flight (H292), so `X ENT` stays, also after a restart.

### 4. What went

Ranges and the RANGES Facility (H293), the standing list `config/efsp-airspaces.json`, editing and drawing areas in CRC (H300),
the website's service token, the synced-store machinery that only airspace still used, and the words `IN`, `PART`, `CLB`, `CLC`.

## Considered

- **Permissions in the booking's callsign list.** Class B, a prohibited area and an IR route have no booking, so they would
  need a second place.
- **A store of its own for permissions.** A fifth mechanism beside the engine, which already has history, undo and
  hand-over.
- **A hot/cold state beside the booking.** Two things to keep in step, which is what this replaces.

## Consequences

- Without an SOT answer since its start, crc-sync knows no area: no jurisdiction, so a hand-off between Facilities finds no
  receiver. With an old answer everything known goes on, marked OLD, and no area can be changed.
- An area can go hot only if it is in the SOT as a MOA, restricted, warning or ATCAA area. **Production has none yet**: an admin
  makes them on the website.
- Nothing alerts on an aircraft inside without `ENT`. All alerts come together later (H299).
