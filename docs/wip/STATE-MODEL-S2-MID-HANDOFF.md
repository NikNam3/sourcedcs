# State model stage 2: handoff at the mid-way review (2026-12-07)

> **Superseded (2026-12-08) by `STATE-MODEL-S3-HANDOFF.md`**: stage 2 is built; start there.

Start here when the human says to continue. Plan: `docs/wip/STATE-MODEL-PLAN-S2.md`. Worktree
`/home/nklx/dev/personal/sourcedcs-sm2`, branch `sm-s2` at `0d2653f8` (nothing pushed, nothing merged to main). Lane
worktrees `../sourcedcs-sm2-{a,b,c,d}` (branches `sm-s2-{a..d}`), all merged into sm-s2 and idle; fast-forward a lane
to sm-s2 before reuse.

The working folder is `.superpowers/sdd/STATE-MODEL-PLAN-S2/` (git-ignored):
- `progress.md`: the ledger, with every ruling (S13, P1–P6 and the lane rulings).
- `common.md`: the brief every lane reads.
- `questions.md`: Q1–Q42, all ruled and binding.
- `task-N-brief.md`, `task-N-report.md` for every task.
- `mid-review-r1.md`, `mid-review-r2.md`: the two halves of the mid-way review.
- The probes that reproduce the findings: `r1-probes/` and `probe-*.test.mjs`.

## Done

Tasks 1–9 are merged:
- 1: the stage-1 leftovers;
- 2: create and end;
- 3: the facility format;
- 4: the SOT per-operation senders, the status op, amend only while submitted, no delete while active;
- 5: visibility and sections;
- 6: the field descriptions;
- 7: the cross-Facility receivers;
- 8: the real lookups;
- 9: the flight store.

Tests: `flight-*`, `facility-*`, `no-*` and `airborne*` pass 478/478; the SOT suite passes 281/281.

## Next, in order

1. **Rule and fix the mid-review findings** (none fixed yet). There are 7 Important ones:
   - R1 I1: the standing release is not tied to its runway end, so a CTO at a REQUIRED end gets through (4-3-4 b, H202).
   - R1 I2: the S11 field check misses taxiing and parked flights.
   - R1 I3: an out-and-back sortie stays outbound through `departedFrom` (DES §6.1).
   - R1 I4: a split element copies the lead's beacon code and can share a callsign with another flight (2-1-13 b).
   - R1 I5: an ended record leaves its plan ACTIVE, which matters for Task 11.
   - R2: ids are reused after a crash between the history write and the world write.
   - R2: undo of an end can give two ACTIVE flights the same code.

   Then decide the 18 Minors, which are listed in the two review files. Fix them in lanes (at most 4 agents, all on
   Opus), then run the tests above.
2. **Wave 4:** Tasks 10 (world feed), 11 (plans), 12 (wire) and 13 (adapters). Their briefs are extracted. Each
   dispatch points at `common.md`, the brief, and the matching rulings in `questions.md` (Q36–Q41). The ledger has
   these notes for them:
   - Task 11 fixes the outbox entry shape and keeps `planId` on it.
   - Task 14 restores the code allocator before `createFlightStore`.
   - Task 10 calls the track view's `forget` and feeds the clock.
3. **Wave 5 and 6, as in the plan:** 14, then 15, then 16 and 17 together, then 18, then the end review.
