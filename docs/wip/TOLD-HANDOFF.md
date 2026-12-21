# TOLD: handoff (2026-12-07, step 2 plan 1 done)

Work in the worktree `/home/nklx/dev/personal/sourcedcs-perf`. Never switch the branch of the main checkout
`/home/nklx/dev/personal/sourcedcs` (a crc session works there on `main`).

## State

- **Step 0 (Foundations) and step 1 (TOLD)** are merged into `main` and deployed: `https://perf.sourcedcs.page/f16/`
  serves app version 0.1.0 with data version 8 (step 1 plan 4, PR #150, 96e8cc6a). The server's `infra/.env` carries
  `PERF_DOMAIN` (the human edits that file, never an agent).
- **Step 2 (performance)** is designed in `docs/wip/TOLD.md` 2.1 to 2.6 and ADR 0176 (tables interpolate, and
  extrapolate one gross weight step at a weight-limited end). It is cut into four plans (2.2).
- **Step 2 plan 1 (data and figure functions) is done** on the branch `perf-step2` (7 Dec 2026). The PR
  `perf-step2` → `main` waits for the human.
  - 71 new specs (91 in all): 13 charts, 56 tables (B4-3 one spec per sheet, `B4-3.sh2` to `.sh51`; B4-4 sheets 1 to
    4; B4-5 sheets 1 and 2) and 2 image-only specs (B4-2, B4-3 sheet 1, computed).
  - 1,764 grids (33,254 cells), every printed cell compared with the page by a reviewer, no difference. Data version
    15 (the final review's B6-2 fix), 182 files in the manifest.
  - 16 new hand-read checkpoints (31 in all). Every sample problem's chart reads pass.
  - 920 tests pass, line coverage on `src/core/` 99.92 %. All gates green (`test`, `typecheck`, `lint`,
    `format:check`, `types:check`, `data:check`, `build`).
  - The figures are in no page yet. 2.6 "As built" records what differs from the design text, 2.4 the rules the plan
    added (the B4-3 speed envelope, the climb-above-ceiling refusal, the guide-line entry rule).
- **Where things are:**
  - Spec: `docs/wip/TOLD.md` 2.1 (with each figure's status), 2.4, 2.6. Plan: `docs/wip/TOLD-STEP2-P1.md` (contract,
    rulings Q1 to Q20); page evidence `docs/wip/TOLD-STEP2-P1-EVIDENCE.md`. The ledger and lane reports are in
    `.superpowers/sdd/TOLD-STEP2-P1/` in the perf worktree.
  - Commands, layout and every spec key: `perf/README.md`.
- The manual PDF is at `/home/nklx/dev/personal/sourcedcs-files/other/HAF-F16-Supplement.pdf` (SHA-256 verified against the pin). Export it as
  `PERF_PDF`; Python runs inside `nix develop` from the worktree root.

## Next

1. **Plan 2's design (the core):** one chain per question of 2.3, the inputs, the conservative outputs. Start from
   the list "Open for plan 2's design" in `docs/wip/TOLD.md` 2.2: which GW each block starts from, section I shared or
   not, B4-4's loiter notes, the combat ceiling name, the heavy-weight to-ceiling refusal's wording, a conservative
   margin for the one-step extrapolation, the climb-above-ceiling refusal (show it to the human), B6-1 DI 0 at
   50,000 ft, the B4-3 `OutOfChart` figure id. The design gets the human's rulings before it is built, as 1.7 did.
2. **Plan 3 (UI) carries one item already:** step 2's charts join `src/web/figure/frames.ts`, and
   `tests/web-frames.test.ts` widens again to every chart spec (commit 1bbde139 narrowed it to B2 and B7).
3. **Still waiting on the human:** the 11° AOA final approach row (B7-1 is drawn for 13°, the squadron flies 11°; a
   derived factor of about 1.067 waits on DCS approach data from the human).
