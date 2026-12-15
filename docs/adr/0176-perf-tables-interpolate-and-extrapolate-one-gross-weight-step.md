# 0176: perf tables interpolate, and extrapolate one gross weight step where a table stops early

**Status.** Accepted (TOLD step 2 design, 2026-12-06; the human chose the one-step extrapolation that day, against
"conservative only" and "strict"). Spec: `docs/wip/TOLD.md` 2.4. Amends section 5.1 ("Table: exact key match; no
interpolation unless the manual says so"), which was written for Fig. B1-1's store tables and still holds for them.

## Context

Step 2 reads printed number grids: the subsonic cruise tables (Fig. B4-3, 91 tables over altitude, drag index, gross
weight and KTAS), the diversion decision (B4-4) and the best cruise altitude for a short range (B4-5). A pilot
interpolates between the printed rows and columns; read only at printed keys, these tables would answer almost no
real input.

The tables also stop at different gross weights: at sea level the drag index 0 table ends at 34,000 lb, the drag index
50 table at 40,000 lb. A drag index between two tables at a gross weight only the higher one prints (a strike loadout
without tanks: heavy, low drag) has one blank neighbour. The manual says of these tables that some of their columns
exist "to give good results when extrapolation of the data is required" (p. B4-1). Every other read in perf never
extrapolates (5.1, ADR 0148).

## Decision

1. **Grid tables interpolate linearly between the printed neighbours in every key** (`read/grid.ts`).
2. **One gross weight step of extrapolation.** Where a neighbour table's printed gross weights end before the input,
   that table's value is extrapolated linearly from its last two printed cells along gross weight, by at most one
   printed step (2,000 lb in B4-3). Only along gross weight, only at the end of a table's printed range, never across
   a blank inside it.
   Only a **weight-limited** end is extrapolated: one where the table stops because that loadout cannot weigh more
   (in B4-3: DI 0 up to 40,000 ft and DI 50 up to 35,000 ft, each end followed by a 2,000 lb column). A table that
   stops early because the aircraft cannot cruise at that altitude and weight (a **ceiling-limited** end, every heavier
   DI above about 25,000 ft) is not extrapolated: past it lies flight the aircraft cannot make (supervisor ruling on
   the questioner's S1, 6 Dec 2026, step 2 plan 1 ruling Q8).
3. **Everything else outside the printed cells is `OutOfChart`**: beyond one step, a blank on any other key (a KTAS
   below Vmin or beyond MIL thrust, an altitude the table does not fill), or outside the printed key range.
4. Both the exact and the conservative pass use the same rule; the conservative pass rounds the inputs as for any
   read (ADR 0149).
5. The Limitations page states the rule and names the tables it applies to.

## Consequences

- Heavy, low-drag loadouts get a cruise answer, exact and conservative. Over one 2,000 lb step of a smooth curve the
  error is expected within 1–2 %; no manual value checks it.
- Rejected: **conservative only** (exact "—", conservative from the higher drag index table alone: safe but up to
  about 6–10 % high, and nothing for the speeds to fly, which are exact only) and **strict** (no answer for those
  loadouts at all).
- The grid reader carries an extrapolation flag in its result so the figure view can mark the extrapolated cell.
