# SDD ledger — plan: /home/nklx/dev/personal/sourcedcs-sm1/docs/wip/STATE-MODEL-PLAN-S1.md

Spec: docs/wip/DES-STATE-MODEL.md (approved 2026-12-06). Branch sm-s1 from v26-p1 d1404dd0. Worktree ../sourcedcs-sm1.
Process (human's standing rules, override the skill): all subagents Opus; max 4 agents at once; questioning agent beside
lanes; lanes run no gates (supervisor tests); review mid-way after Task 10 and once at the end, not per task.
Lanes 2–10: three worktrees from sm-s1 after Task 1 — A: 2,3,6 · B: 4,5,7 · C: 8,9,10 — merged by the supervisor.
Common brief for every agent: common.md (global constraints, shared shapes, rulings R1–R9).

## Pre-flight scan
| tasks | shared file/interface | finding | ruling |
|---|---|---|---|
| 1 ↔ 14 | `emptyWorld()` | Task 1's fixtureCtx needs it, Task 14 creates world.js | R1 |
| 2–10 ↔ 15 | `grammar/index.js` | global constraints call it a registry each task edits; Task 15 creates it | R2 |
| 2–8 / 10 | `facts/index.js`, `relations/index.js` | parallel edits | R3 |
| 9 | `oldestFor` by id order | `x10` < `x2` as strings | R4 |
| 10 ↔ 12 | `{ by: 'party' }` | Task 12 lists no party evaluator | R5 |
| 2, 7 | three cites to confirm | plan says confirm | R6 |
| 2 ↔ 4 | `otp` reads rules fact | Task 2 tests with a fake world, no import of Task 4 | none needed |
| 6 ↔ 13 | surface values | consistent | — |
| 7 ↔ 12/13/14 | control values, triggerMet | consistent | — |
| 8 | runway-status copied from src/efsp (purity forbids require) | copy, cite | — |
| 13 | roles.js LOCAL_ASSIST | only allowed outside edit | — |
| 16 ↔ 15/14 | parseEntry, apply | consistent | — |
Per task self-consistency: 1–17 read, no internal contradiction found beyond the rows above.

## Progress
- Task 1 dispatched (base d1404dd0); questioning agent dispatched → questions-draft.md
- Task 1: complete (commits d1404dd..32b8bd6, supervisor ran 28/28; per-task review skipped per human rule, covered by mid review)
  Implementer rulings accepted: writeRecord → plain object; place facts not filled on read; newFlight takes optional `init: {[fact]: args}` (surface/control initial args); record fns take optional registry; purity guard also bans setImmediate, performance., import(. Note for later tasks: use refuse() always; fixtureCtx(over) replaces lookups whole.
- Lane worktrees created from 32b8bd6: ../sourcedcs-sm1-{a,b,c} on sm-s1-{a,b,c} (node_modules symlinked)
- Questioner done: 31 questions → questions.md, all recommendations ruled binding (notes at top); Q21 asked of the human, built as recommended meanwhile. R10 added to common.md.
- Task 1 amendment (kit additions from Q2/Q3/Q5/Q22/Q4 helper/Q1 readRecord) dispatched to the Task 1 implementer
- Q21 answered by the human → H214 (FC X along a route = offer only; frequency SENT at X's accept). questions.md updated; record H214 in decisions.md at Task 17.
- Task 1 amendment: complete (1d4119cc), supervisor ran flight-* + no-position-ids green. Lane worktrees fast-forwarded to 1d4119cc. flight-kit.test.mjs 396 lines: split at Task 17 (noted).
- Lanes dispatched from 1d4119cc: A (2,3,6) in sm1-a, B (4,5,7) in sm1-b, C (8,9,10) in sm1-c. Reports task-N-report.md.
- Tasks 4, 5, 7 (lane B): complete, ff-merged (a78304f0, 4944d30f, 2c94e027). Stage tests 74/74.
  Lane B notes: shared helpers values-check.js, grammar/words.js, grammar/handoff-words.js, tests/helpers/flight-grammar-table.mjs; 4-3-4 lettering corrected (a release, b HFR, c times, f void); clear refuses stated release at a towered field (H202); send/offer take optional `when`; agree optional `released`; STAYS → ON_FREQUENCY. Open: no typed token ends SVFR.
- Tasks 8, 9, 10 (lane C): complete, merged (ca91c0d7, f8ad2b13, a58d1e0b; merge commit). Stage tests 101/101.
  Lane C notes for later tasks: Task 14 must honour answerRequest's `rebase` (Q12 b) and call relation `requestFor` after a creating kind, ending the relation (notApproved / NOT_AUTHORISED) when its request closes without grant; Task 12 evaluates party/controlHolder for creating kinds over `initial`'s parties; extra grammar words VS <CS> T|P, PART PR|UA|JU, MT [<CS>].
- Tasks 2, 3, 6 (lane A): complete, merged (a71d82c0, 2d6de902, 772f2e9a; merge resolved facts/index.js both sides). Stage tests 115/115.
  Lane A notes: cite fixes verified by supervisor (4-2-7 is ALTRV → headings cite 5-6-1/5-6-2; AIM 4-3-23 is option approach → go-around cites P/CG GO AROUND, 3-8-1); DES §5.2/plan/Q15 carry the wrong cites → fix in Task 17's doc pass. Shared helpers: read-subject.js, grammar/parse-words.js, grammar/runway-token.js, tests/helpers/flight-parse-table.mjs — overlap with lane B's words.js/handoff-words.js/flight-grammar-table.mjs: consolidation is a mid-review item. `airborne` clears runwayEnd (ends CLEARED_TO_LAND on go-around).
- Mid review dispatched (3 reviewers): A = kit+lane A, B = lane B, C = lane C → mid-review-{A,B,C}.md
- Mid review results: A: T1 ✅/ok, T2 ✅/ok, T3 ✅/ok, T6 ✅/changes (2 Imp); B: T4 ✅/changes (cite), T5 ✅/ok, T7 ❌/changes (2 Imp + 1 spec gap); C: T8 ✅/ok, T9 ✅/ok, T10 ✅/changes (5 Imp, 3 are later-task interface).
  Rulings (supervisor):
  - Ruling M1 (C1 → Task 14): ENDED check only on the input's subjectId; other flight parties only checked by creating kinds — formation members are ENDED by design — wrong: splits refused.
  - Ruling M2 (C2 → Tasks 13/14): Task 14 ends a relation (notApproved / NOT_AUTHORISED) in the same item when its request closes without grant; Task 13 rows: control move → APPROVED point-outs end {handedOff}; suaStatus deactivate → participations end {COLD}. leftArea in stage 2.
  - Ruling M3 (C3 → Task 13): row 18 keys on relation to.state AUTHORISED and from not.
  - Ruling M4 (C4 → Task 12): creating kinds: may() evaluates over the parties createRelation produces; usingAgency on a relation reads its area party's place; party counts only ACTIVE flight parties.
  - Ruling M5 (C6, FAA 7400.2 23-1-5 a, 73.15): JOINT_USE authorisation requires suaStatus.releasedTo === controllingAgency; the jointUse flag alone is not enough — overrides Q25's "or" — cost if wrong: controllers need a release before transit authorisation.
  - Ruling M6 (B3 → Task 12): releaseOwner where towered(departureField) !== true resolves to the clearance issuer (planTarget ?? control holder) — 4-3-4 a/b: the IFR controller gives the release.
  - Ruling M7 (B2): route-pick with no plain candidate but 'when' candidates → CHOOSE with them; never pick, never fall to frequency-only. Overrides Q18's NO_ROUTE in that case.
  - Ruling M8 (A1): pattern 'enter' also from NONE.
  - Ruling M9 (A10): keep grammar/words.js, tests/helpers/flight-grammar-table.mjs (absorbs withFlight + one-token check), facts/values-check.js, read-subject.js; lane A drops its duplicates, lane B uses read-subject.js. Who upper-cases: the router (Task 15); modules may assume upper case.
  Fix round 1 dispatched to lanes A, B, C (lane worktrees ff'd to f66c487f).
- carry.md written: rulings for Tasks 12–14 to include in their dispatches
- Task 10: fix round 1/5 (lane C: 9de7abc1; findings 5, 6 + minors 7-10, 12-14 addressed; 11 is Task 14's). Ruling M10: a grammar never refuses on authority — FLW with no field leaves it out, writer rules decide. Follow-up sent to lane C.
- Task 7: fix round 1/5 (lane B: 10c79950; findings 1, 2 + minors 4, 5, 7, 8 addressed; 6 changed: squawk 7600 → BAD_ARGS; 10, 11 skipped with reason). Ruling M11: a 7600 squawk enters as world frequency.lost {cause:'7600'}; Task 13 drops row 9; walk 9 sends that event.
- Lane B + C fixes merged into sm-s1 (edd24539), stage tests 115/115. Task 11 dispatched in sm1 (base edd24539) while lane A finishes fixes.
- Task 6 (+2, 3, kit): fix round 1/5 (lane A: dbac83ba; findings 1, 2, 3 (note), 4, 6–10 addressed; 5 skipped: needs a stage-2 FAF lookup, gap noted in speed.js). Merge waits until Task 11 commits (same worktree).
- Ruling M12: no separate scoped re-reviews of the mid-review fix rounds — the human's rule is two reviews (mid + end); the final review gets the fix commits (9de7abc1, 0fdbfac8, 10c79950, dbac83ba) and the minor list explicitly — cost if wrong: a fix regression found at the end instead of now.
- Deferred minors for the final review: T7 minor 10 (GROUND list duplicated in clearance.js and surface.js), T7 minor 11 (FREQ_CHANGE_RESTRICTED keys on military only; needs aircraft category, stage 2), T2 minor 5 (SPEED_INSIDE_5NM ignores the FAF; stage-2 lookup), T10 minor 11 (rebase handling is Task 14's).
- Task 11: complete (3d85da1b). Rulings accepted: marsa/visualSep count only with another ACTIVE flight; visualSep counts for both flights; several visualSeps → Position over pilot, newest between Positions; pilot-applied → responsible null (the pilot).
  Ruling M13: visualSep apply {by:'tower'} records the acting Position as a party {role:'applier', positionId: ctx.hat} (7-2-1 a 1: the tower separates) — done with Task 12.
- Lane A fixes merged; stage tests 117/117. Task 12 dispatched (base f505ce07).
- Task 12: built (eb43da3b, fc08a04b M13). Rulings accepted: several possible writers → NOT_WRITER with candidates; a creating kind's own Position parties don't authorise it; outside receiver needs no approval; releaseOwner also reads clearance.values.runwayEnd.
  Ruling M14: 5-4-5 b (read on faa.gov 2026-12-06: "while the handoff is being initiated or after acceptance") → RECEIVER_APPROVAL_NEEDED also while an open control request from the holder is pending; overrides Q19's narrower reading. Fix sent to the Task 12 builder.
- Task 12: complete (eb43da3b..56a577a6; M14 fix 56a577a6). Stage tests green. Task 13 dispatched (base 56a577a6).
- Task 13: built (56a36f89 LOCAL_ASSIST, dc7e4652 effects; 25 rows, row 9 dropped, rows 21–26 added; Derived shapes input/open/replace/refuse/life/create documented in task-13-report.md; control.agree gained optional frequency {mode, at}).
  Ruling M15: row 26 (frequency send at the grant) does not fire while send would be FREQ_CHANGE_RESTRICTED; the accept applies agree only; the holder's later FC sends it (no approval, no new request). Fix sent.
  Deferred to stage 2 (final review list): a world `landed` without a landing clearance has no landing type, so 5-1-9 b / plan close rows don't fire; row 7 needs stage 2's `towered` to answer null for an unknown field.
- Task 13: complete (56a36f89..e1491c7b; M15 fix e1491c7b). Stage tests green. Task 14 dispatched (base e1491c7b).
- Task 14: built (48fc9dee; engine/{world,step,derive,ungranted,answer,settle,apply,undo}.js). Rulings accepted: an answer's item is undoable by its answerer; step 8 voids requests on a record ended in the same item; undo compares whole snapshots; ctx.nextId collision throws.
  Ruling M16: versions never go backwards — undo writes `from` content with version current+1 (else a reused version lets a stale entry pass).
  Ruling M17: one control offer at a time — opening a control handoff request withdraws other open control requests on that flight in the same item (5-4-5, H205).
  Ids used up on refusal: accepted (stage 2's store issues ids).
- Task 14: complete (48fc9dee..54605c11; M16/M17 fix 54605c11). Stage tests green. Task 15 dispatched (base 54605c11).
- Task 15: complete (1d91602f). Rulings accepted: answers.js separate; empty text BAD_ARGS; tokensFor throws on a non-fact. SB on a STANDING_BY request allowed (a new HOLD n updates the delay). Task 16 dispatched (base 1d91602f).
- Task 16: built (12ffce44 fix: typed HOLD n = the release request's stand-by via requests.answerFor; 7ac5bdcf walks + runner scenario/{run,expect,setup,clock}.js). 10/10 walks pass, 2 steps pending a ruling. Format additions accepted: expect `<F>.request[.<fact>]`, step `label`, required step `cite`, Q30 fixture overrides incl. night window.
  Ruling M18 (P/CG HOLD FOR RELEASE, 4-3-4 f): new refusal NOT_RELEASED — checkRunway refuses takeoff while clearance HOLD_FOR_RELEASE or VOID_PASSED.
  Ruling M19 (P/CG GO AROUND): go-around on an instrument approach (not VA) → lateral `missed`.
  Both sent to the Task 16 builder.
- Task 16: complete (12ffce44..094c1431; M18 1ea03b96, M19 094c1431; CT exempted from the missed-approach row with VA — contact approach has no published missed approach; accepted). 10/10 walks, none pending.
- Task 17 dispatched (base 094c1431).
- Task 17: complete (aef7b061, 4c7a1894). 228/228 on the stage command (229 earlier included efsp-roles). H214 + H215–H229 in decisions.md. Open: ADR 0176 collides with perf-step2's 0176 → renumber ours in the final fix wave; emergency.js header cite stale; H218 (joint use) and H229 (CT exempt) to the human.
- Final review dispatched: 3 reviewers over final-{1,2,3}.diff (facts+grammars+kit / requests+relations+authority+effects / engine+router+scenarios+docs) → final-review-{1,2,3}.md
- Final review: 1 ready-with-fixes (2 Imp, 11 Min), 2 ready-with-fixes (6 Imp, 10 Min), 3 ready-with-fixes (2 Imp, 7 Min). Review Focus 1–5 hold; walks checked on faa.gov.
  Ruling F1: one fix wave (one fixer, Opus) with all 10 Important + every minor a reviewer triaged fix-now; each FAA-based finding is verified against the text before the change (text disagrees → no change, reported) — cost if wrong: a reviewer's misreading built in.
  Ruling F2: ADR renumbered 0177 (0176 is perf-step2's); V26-PLAN-1B's planned 0176 → 0178 noted in the stage-2 handoff.
- Final fix wave dispatched (base 4c7a1894).
- Final fix wave: a937cb0d..40b82269 (7 commits). 10/10 Important fixed, 23 minors fixed, 1 not changed (R2 #8: 5-4-5 b binds the transferring controller), 14 to stage 2 (listed in the handoff). Stage command 233/233.
  Ruling F3: a system request addressed to a hat in the proposer's session is self-granted (ADR 0174 SELF, DES §11) — reverses Task 14's reading; recorded as H230.
  Ruling F4: CTO at a REQUIRED end needs a release even for a flight that reached the queue while the switch was unknown/untowered (H202 backstop) — cost if wrong: one extra release request in a rare case.
  Notes appended to H196/H228 moved to new lines H230/H231 (follow-up sent).
- H230/H231 follow-up e76297af. Stage 233/233. Scoped re-review of 4c7a1894..e76297af dispatched → final-re-review.md
