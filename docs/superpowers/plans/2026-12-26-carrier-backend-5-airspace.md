# Carrier backend 5: airspace. Implementation Plan

**Goal:** FACSFAC and Nicosia's five sectors can be built as airspace records; a ship has an area of her own that moves with her; a filed
plan from a ship posts at her departure controller. Nothing of it ships: no facility file with a ship or FACSFAC in `crc-sync/config/`.

**Spec:** `docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md` §4, §6, §9 (step 5). Decisions: ADR 0222.

## Module layout

| File | Job |
|---|---|
| `tools/fir_outlines/nicosia.py` (new) | Nicosia's lines out of VATGlasses' file; cuts the FIR and Ercan's part along them; the stack of areas on the pieces |
| `tools/fir_outlines/facility_file.py` | also writes the files of Nicosia and FACSFAC |
| `tools/fir_outlines/build.py` | `--nicosia <lc.json>`; without it the build is the one of today |
| `tools/fir_outlines/test_nicosia.py` (new) | on invented lines and the two fixtures |
| `crc-sync/src/airspace/ship-areas.js` (new) | whose is a point over the fixed areas: a ship's, or nobody's |
| `crc-sync/src/airspace/{areas,index}.js`, `src/app.js` | asks it; two late-bound questions, `shipPosition` and `staffed` |
| `crc-sync/src/flight-runtime/lookups.js` | one line: `shipPosition` can be asked outside a world, as `cover` and `areas` |
| `crc-sync/src/flight-runtime/plans/{ship-departure,routing,post,plan-link,field-owner}.js` | which ship, her target, posting |
| `crc-sync/tests/fixtures/facility-facsfac/*.json` | what the tool writes for NICOSIA and FACSFAC |
| `crc-sync/tests/{ship-area,ship-area-handoffs,ship-area-app,ship-plan-posting}.test.mjs` | |

## Interfaces

- `createShipAreas({ directory, shipPosition, staffed }) -> { over(zone, point) -> null | { ship, positionIds } }`.
  `zone` is the fixed area holding the point. Hers when she is within `radiusNm`, `zone.airspaceId` is in her `within` and one of her
  `owners` is staffed. `positionIds` are her staffed owners. Of several ships the nearest.
- `areas.jurisdictionAt(point)` answers `{ airspaceId: null, name: <ship>, positionIds, airspaceClass, under: <the fixed area's answer> }` there. An answer with no ship has the same keys as before.
- `createAirspace({ …, shipPosition?, staffed? })`: both default to "not known", so no ship has an area.
- `createShipTest(...)(plan) -> null | { names: string[] }`: what the ship may be called, squashed.
- `routing.routePlan(plan)`: for a ship's plan her one departure controller (role CV_DEP), else (none works her) her one Air Boss; no
  such ship, or several of the role: null, and `postDecision` answers `ship`, logged once.

## Does this duplicate an existing or new system?

Searched in the code on 2026-12-26.

| New piece | Nearest existing | Decision |
|---|---|---|
| Her moving area | `airspace/geometry/jurisdiction.js`: fixed areas; `airspace/areas.js` the one reader | extends the one reader; distance is `geometry/containment.js` with a CIRCLE. Not a SOT record: it moves each second |
| Who is there when she is empty | `flight-runtime/approach-cover.js`: a Center covers an empty approach | not used: the area under hers simply answers again. The cover is for areas that stay |
| Is an owner there | `flight-runtime/staffing.js` `staffed` (consolidation included) | reused |
| Handoffs | `flight/receivers.js` over `lookups.areas` | unchanged |
| Nicosia's cut | `tools/fir_outlines/sectors.py`: `split`, `neighbours` | reused; only the reader of the lines is new (another source, another form) and the stack (Ankara's sectors keep one outline through all heights, East Low does not) |
| Putting the areas | `sot/tools/import-outlines.ts` | enough as it is |
| Which ship a plan names | `plans/ship-departure.js` | extended: says the names, not only yes |
| Posting target | `facility/posting-target.js` (CD, else GC, of a field) | same idea, another rule: a ship has neither. Kept in `routing.js`, `src/facility/` is not this step's |
| A jet at the ship | `flight/ship-aircraft/` | not touched: posting makes a flight record only |

The new pieces share nothing with each other but the directory's `ships`.

## Tests

1. **Area**: in and out of 50 NM; only in `within`; her owners only while staffed, by a covering Position too; position null, no area;
   the area moves with her; the nearest of two; a Class G area under stays nobody's; a world without ships answers the same keys.
2. **Handoffs** through the real lookups: Center to FACSFAC, FACSFAC to the ship, the ship's departure to FACSFAC; the ship empty.
3. **Plans**: hull number, name and DCS type find her; posts HELD by her departure controller, no ship aircraft made; an unknown ship posts
   nowhere, logged once; a field under her area still belongs to the fixed area's owner.
4. **Tool**: layers stand on each other without a gap or an overlap; the fixtures are what the tool writes.
5. **By hand**: the real build from the local caches, its records through the SOT's own `validateAirspace` and `findSharedVolume`.

## Order

Plan; tool with fixtures; moving area; plans; ADR 0222. A commit each.
