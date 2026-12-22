# Handoff: state model, stage 1 (start here in the next session)

Written 2026-12-06 at the end of the design session. The human relaunches to save cache; this file is all the next
session needs besides the files it names.

## Where things stand

- **Design approved** by the human 2026-12-06: `docs/wip/DES-STATE-MODEL.md`, rulings H193–H213 in
  `docs/parallel/decisions.md` ("State-model rework" section). Research and audits: `STATE-MODEL-RESEARCH.md`,
  `state-model-audit/` (faa, server, client, record, sua, fit-carrier-tactical).
- **Plan:** `docs/wip/STATE-MODEL-PLAN-S1.md` (17 tasks; pure `crc-sync/src/flight/`, nothing wired to the server).
- **Execution method chosen by the human: subagent-driven** (`superpowers:subagent-driven-development`).
- All of the above is committed on branch `v26-p1` (worktree `/home/nklx/dev/personal/sourcedcs-v26-p1`), last commit
  "docs(wip): STATE-MODEL-PLAN-S1 …" plus this file. Nothing pushed. Piece 1 (plans post by adaptation) is also on
  `v26-p1`, not merged; v2.6.0 waits for piece 1b, which is stage 6 of the rework.
- FAA texts read for H209–H213 (verbatim quotes): `state-model-audit/faa.md`, "Read 2026-12-06".
- Whiteboard artifact 1d3bd2d7 (the design as boxes; the human's sticky notes deleted at their request). Strip
  mockup a6481927 is concept only: never copy codes, widths or keys from it.

## First steps

1. Create the worktree: `git -C /home/nklx/dev/personal/sourcedcs-v26-p1 worktree add ../sourcedcs-sm1 -b sm-s1`.
   Run `npm ci` in `sourcedcs-sm1/crc-sync` (the agents need `node_modules`).
2. Load `superpowers:subagent-driven-development` and follow the plan task by task.
3. Order: Task 1 alone. Then Tasks 2–10 in parallel lanes (file-disjoint; registries `facts/index.js`,
   `relations/index.js` take both sides at merge), at most 4 agents at once. Then 11 → 12 → 13 → 14 → 15 → 16 → 17 in
   order (each needs the interfaces before it).

## The human's standing rules for this work (memory has the why)

- Every subagent on **Opus**; at most **4** at once; a **questioning agent** beside the lanes and this session as
  **supervisor**. Questions for the human go in plain chat text (lettered options, a recommendation), never the
  AskUserQuestion dialog.
- **Lanes run no gates**: a lane runs only the test file it is writing; the supervisor runs the wider tests and fixes
  failures itself. `nice -n 19` on every run.
- Small jobs: **one review mid-way** (after Task 10) **and one at the end** (after Task 17), not per task.
- FAA text first (7110.65BB, AIM, P/CG, 7210.3), then the human's rulings; old ADRs do not bind. Argue back with the
  text when a ruling looks wrong. faa.gov answers plain `curl` (no browser user agent).
- Cleanest decision, not cheapest. No god files (split before ~300 lines). No literal Position ids, roles or Facility
  ids in `src/**`.
- Commit per task on `sm-s1`; **never push, never merge** (a push to `main` deploys; the human merges and approves
  deploys).

## Open, for later stages (not stage 1)

- Stage 2: store and persistence, wire and option diffs, facility file format, crc-sync as a second sender of the
  SOT's `flight-plans.dd1801` (plan status only, H211).
- Three cites in the plan to confirm in 7110.65 while building (VFR climb/descent, 5-3-1 vs 5-3-7, lost-comms regained).
- The openAIP round delivers the jurisdiction areas cross-facility handoffs need (DES §6.5).
