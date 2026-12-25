# 0212: Konya, and a field without a clearance delivery position

**Status.** Accepted (2026-12-24, the human: tower, ground, its own approach and OPS; built on `konya`). [FAA-DERIVED]: JO 7110.65 3-5-1 (runway
selection), JO 7210.3 2-6-5 (combined positions). **Amends** [0175](0175-filed-plans-post-by-adaptation.md) §1 (who gets a field's plans) and
[0189](0189-the-runway-in-use-and-the-automatic-atis.md) (the runway into the wind).

## Decision

1. **Facility `KONYA`** (`crc-sync/config/efsp-facility-konya.json`): `KY_OPS`, `KY_GC`, `KY_LC`, `KY_AP` at LTAN. No PAR, no single frequency
   approach. An unstaffed Position is covered by the next up to `KY_AP`; an empty approach by the Center round it, as Incirlik's (ADR 0185 §5).
2. **A towered field's plans go to the one CD working it, else to its one GC** (`src/facility/posting-target.js`, read by the file check and by the
   posting). Two of the role that counts still stop start-up.
3. **Parallel runways are into the wind together**: 01L and 01R both come into use at the mission's start, where a tie used to pick none. Two
   *directions* equally aligned is still no pick.
   **Amended 2026-12-25** (human): one lands and the other departs. An end's `windUse` (`ARRIVALS` or `DEPARTURES`; none is both) says how the wind pick
   uses it; the file check wants both among parallel ends. Konya lands on 01L/19R, 01L having the only ILS, and departs 01R/19L; its calm-wind
   end is 01L, which brings 01R with it. The tower changes it by hand as before.
4. **Its airspace is Incirlik's pattern**: `KONYA-CTR` (the published circle, class D) and `KONYA-MTMA` (the published outline, its floor lowered from
   6,500 ft to the surface, the zone cut out). With the published floor an aircraft on final outside the zone would be the Center's. Both are cut out of the
   Center sector round them. `tools/fir_outlines/own_areas.py` reads them from the AIP's text; no number is in the repo (ADR 0193 §6).
5. **Konya's and Incirlik's approach share 362.3**, as published: in reality one controller is said to work both (human, 2026-12-25). `KY_AP` stays a Position
   of Konya's (human); one controller may sign on to both, and nobody is offered Konya's approach at Incirlik (a Facility's consolidation names its own Positions).
   With two controllers each hears the other's traffic on 362.3, and links on both sides join into one network (ADR 0160).
   Ground and tower share their pair, as published.

## Consequences

- The runway thresholds are the AIP's, not yet compared with DCS's map; if DCS's runways lie elsewhere, "on the runway" and "on final" are off.
- Glidepath and approaches in use are the published ones; `luaw` holds no local rule yet.
- No taxiways and no minimum vectoring altitudes yet: no taxiway-landing alert, and no altitudes on the Approach map.
- The areas and frequencies go in by hand (`infra/RUNBOOK.md`, "Konya").
