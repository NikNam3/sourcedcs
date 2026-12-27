# 0222: FACSFAC, Nicosia's sectors, and a ship's own area

**Status.** Accepted (2026-12-26, built on `carrier-airspace`; nothing of it ships yet). Design
`docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md` §4 and §6, plan
`docs/superpowers/plans/2026-12-26-carrier-backend-5-airspace.md`. **Amends** [0185](0185-a-center-per-fir-from-openaip-and-the-aips.md) (Nicosia is
no longer one area), [0191](0191-pickups-at-fields-without-an-operating-tower.md) §8 (a plan from a ship posts). Replaces H144's "the carrier area wins".

## Decision

**FACSFAC and Nicosia** (`tools/fir_outlines/nicosia.py`, build option `--nicosia`)

1. FACSFAC has Nicosia's sector East Low, surface to FL305, with the part Ercan had of it. Nicosia is five Positions (`LCCCWL`, `LCCCW`,
   `LCCCS1`, `LCCCS2`, `LCCCE`), named by the FIR's code as Ankara's are to be. FACSFAC has one Position, role `CTR`
   and a Facility of its own ([0226](0226-the-ships-panels-and-her-facility-file.md) point 1).
2. FACSFAC is Class E below FL195 (as Ankara, H308) and Class C above (the published Nicosia CTA). Below FL195 the rest of Nicosia stays nobody's.
3. Larnaca approach's air is left out of FACSFAC's below FL205: nobody's to FL195, West Low's from there. No area is made for Larnaca:
   it has no Position.
4. Above FL305 each keeps what it had: Nicosia East its own, Ercan its own (H308).
5. **The sector lines are not in the repo.** They come from VATGlasses' file, which is CC BY-NC-SA 4.0 (credit, no
   commercial use, same licence) while this repo is MIT. The human allowed their use (2026-12-27): they reach production through the
   SOT's import, with the credit in each record's `sourceText`. The tool reads the file where it
   lies, as it reads openAIP's, and the built file stays outside git. FACSFAC's facility file is shipped, Nicosia's (no coordinates of it) is a test
   fixture, `crc-sync/tests/fixtures/facility-facsfac/`. Without `--nicosia` the build gives today's records.

**The ship's area** (`crc-sync/src/airspace/ship-areas.js`)

6. The one airspace reader answers it in `jurisdictionAt`, over the fixed areas, so receivers, the automatic Center, `inAirspace` and
   the traffic see it with no case of their own. It is worked out at each question from where she is; never stored, never in the SOT.
7. It is hers within `radiusNm`, only inside the areas `within` names, at every height those have. The point has to be in one of them, so
   she takes nothing from a Center by sailing north, and what they cut out stays cut out.
8. It exists while one of its `owners` is staffed (covering counts), and names only the staffed ones. Else, or while nobody
   measures her, the area under it answers.
9. Between two ships the nearer has the point.
10. A field keeps its fixed owner while a ship passes (`plans/field-owner.js` reads `under`): else an airfield's plans would go to her.
11. An area in `within` the SOT does not have is logged at every answer of the definitions.

**Plans from a ship** (`plans/{ship-departure,routing,post}.js`)

12. A plan posts at the ship it names, by hull number or by a name of her DCS type, when a facility file has that ship. The target is her
    one departure controller (`CV_DEP`): squadrons file their DD1801 with CATCC (CV NATOPS 3.4), and the departure controller is CATCC's
    Position for a flight going out. Where none works her, her one Air Boss.
13. A ship no file has, or a plan that gives only a mission unit's name, posts nowhere and is logged once, never at the catch-all.
14. Posting makes a flight record and nothing else; no ship aircraft (human: a ship aircraft is a real aircraft).

## What her facility file must say

- `owners`: every Position that may send a flight out of her area (those with an `outbound` half). One missing would be
  offered her own area instead of FACSFAC.
- `inbound`: only for the Position a flight is to be given to from outside. Two of them, and FACSFAC has to choose at each handoff.
- `consolidation` lists do not chain: STRIKE covered by MARSHAL alone is empty when only PRIFLY is there. Name PRIFLY behind MARSHAL.

## Not taken

- A SOT record moved each second: the SOT would refuse it (shared volume), and every reader would re-read all areas.
- The approach cover (H284) for her empty area: it works on areas that `exclude` each other, and hers is not one.
- One FACSFAC area from the surface to FL305: it would lose the published Class C.
- A `LARNACA` area with no owner: the SOT takes that for Class G only, which its upper part is not.

## Consequences

- Nobody sees a change: no ship and no FACSFAC in `crc-sync/config/`. The areas' answers keep their keys where there is no ship.
- To ship it: import the built file (93 areas, `LCCC-C` goes, 10 come, 9 change), put frequencies, replace `NIC`'s
  facility file and add FACSFAC's, with no open strip held by `NIC` (as "Ankara's sectors" in the RUNBOOK).
- Backend 3 gives the lookups `shipPositionOf`; the area then works with nothing else to bind.

## Amendment 2026-12-27: FACSFAC is shown the ship

The Position an area of `within` belongs to is shown the ship herself: her place with the plan, and her picture without her jets and her deck (`flight-runtime/wire/ship-view.js` `shipsAround`, `ships/picture-wire.js`). Before, only
her own Facility was, and FACSFAC's map had nothing of her. No facility file names FACSFAC for it: it follows from who owns the area. Its Center map draws her as every radar map does; of her panels it has AIR PLAN, which it can only read.
