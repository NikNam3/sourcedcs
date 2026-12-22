# Handoff: finish stage 3 of the state-model rework (2026-12-15)

> **Superseded (2026-12-15) by `STATE-MODEL-S4-HANDOFF.md`**: stage 3 is built; start there.

Start here. Plan: `STATE-MODEL-PLAN-S3.md` (Tasks 14 and 15 are left). Design: `DES-STATE-MODEL.md`. Rulings:
`../parallel/decisions.md`, newest H286.

## Where it stands

- Worktree `/home/nklx/dev/personal/sourcedcs-sm3`, branch `sm-s3`. Local commits only, nothing pushed, not merged. `main` has moved
  on since the branch point (SSOT phase 6 step 0).
- Tasks 1 to 13 are done. **The human tried it on 2026-12-15 and said it looks good**: Tasks 14 and 15 may start.
- The human's rule for this work: no subagents; the final review is a self-review, and the final message says so.
- Ledger: `.superpowers/sdd/STATE-MODEL-PLAN-S3/progress.md` (git-ignored, this worktree only). Every `Ruling:` and
  `minor (deferred)` line goes into the final message; only then is that directory deleted.
- Last test runs: the strip tests of crc-sync (472) and crc-desktop (81) pass. All 17 Playwright `strips-` specs passed on
  the new grammar; after the `SID`/`STAR` rename only the 5 command-line and popup ones ran again, and pass. The full
  suites have not run since the grammar change: that is Task 15.

## What the try-out changed

- **The command grammar (H285)**: five rules, `docs/strip-commands.md` (a test runs every example in it). Server:
  `crc-sync/src/flight/grammar/`, `suggest/`. Client: `command-line-model.js`, `strip-actions.js`, `word-notes.js`,
  `fact-text.js` under `crc-desktop/app/public/js/panels/flight/`.
- **`SID` and `STAR` replace `CVIA` and `DVIA` (H286)**: the human does not want words that differ only by a space.
- Also H282 (an empty OPS goes up the ladder), H283 (no jump between own positions), H284 (Center covers an empty
  approach's airspace only, with the openAIP round).

## Changes to the plan's text

- Task 14 step 1's exceptions use the old words: `CLR ` and `RTE ` are now `C VIA ` and `VIA ` (`field-editor.js`).
- Task 14's documents describe the new grammar; `docs/efsp-usage-guide.md` can link `strip-commands.md`.

## Not answered by the human yet

1. `TA 05` (TACAN approach) looks like `T A 05` (taxi via A). Proposed: `TAC 05`.
2. `L 05` (cleared to land) looks like `L050` (turn left heading 050). Proposed: `LD 05`. The other way is `TL050`/`TR050`.
3. After LC's handoff to AP is agreed, LC's altitude change needs `CW AP`, also when one controller holds both.
   Proposed: the server accepts it when the approval would come from the same session's other position.

## Wanted later, not started

- **Several actions on one line**, all or nothing: `V11 L090 060 S210`. Promised as the step after the new words.
- **Drag as a handoff** ("keep it as a note"): a strip dropped on another own position's section is that position's word
  (a CD strip on GC = `GC`). Only offered targets light up, the strip lands where its facts put it, and a strip with no
  target cannot be lifted. Today a drag only reorders inside one section.
- `E ILS` (expect an approach) needs a new kind in the engine.

## Explained to the human, no change wanted

A departure handed to AP on the ground stands in LC and AP until it is airborne: the LC to AP route moves control at
`AIRBORNE`. Until then AP cannot write to it (`NOT_WRITER`).
