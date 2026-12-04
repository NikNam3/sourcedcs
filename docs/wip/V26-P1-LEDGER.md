# SDD ledger — plan: /home/nklx/dev/personal/sourcedcs-v26-p1/docs/wip/V26-PLAN-1.md
Spec: docs/wip/DES-V26.md §3. Worktree ../sourcedcs-v26-p1, branch v26-p1 from main 771b9abe. Not to be merged or pushed without the human.

## Pre-flight scan
| Tasks | Shared | Finding |
|---|---|---|
| 2 / 2b | code-allocator.js | 2 produces random allocate + recentlyReleased; 2b adds CODE_IN_USE + NewCode using allocate. Consistent. |
| 2 / 4 | allocate | postPlan mints via the normal createFlightData path. Consistent. |
| 3 / 5 / 6 | routeField {facilityId, role, pickup, positionId, leadMin, purgeMin} | Consistent. |
| 1 / 3 / 5 | amend event, amendedAt | 1 produces amendedAt; 3 dates no-DOF plans from it; 5 compares plan content. Consistent. |
| 4 / 5 | posted[].lastControllerEditWall | 4 does not produce it. Ruling below. |
| 4 / 6 | postPlan signature, Bay choice | Consistent. |
| 4 / 9 | planNote, planRef.realDepUtc | Consistent. |
| 2b / 9 | wire protocol | 2b adds op NewCode (scanned). Ruling below. |
| 3 | fixtures | requiring "*" may break many fixtures. Ruling below. |
| each task self-consistent | — | yes otherwise |

Ruling: Task 4 also records `planRef.lastEditWall` (wall ms) where it sets `pinned`; Task 5 reads it as lastControllerEditWall — the purge-deferral needs a source — cost if wrong: a small rename.
Ruling: Task 2b runs `npm run wire:record` (bumps to the next protocol); Task 9 runs `npm run wire:record` again and uses `--bump` only if the number has not moved since the last crc-desktop tag — avoids a double bump — cost if wrong: one protocol number skipped.
Ruling: Task 3 fixes fixtures (centerFacility gets "*", fixture sets that receive plans get a "*" file); the rule itself is not weakened — the spec forbids plans vanishing — cost if wrong: more test edits in Task 3.
Ruling: implementers run only the test files their brief names, with nice -n 19; the supervisor runs wider gates (memory: lanes run no gates, keep CPU low).

## Tasks
Task 1: dispatched (BASE 771b9abe, implementer ad20b22564b24f902)
Task 1: review approved (no Critical/Important). Minor fix round sent (race comment, CANCEL AMEND clears, absent fields ''). 
Ruling: amended plans are not posted to Discord — not asked for; the original Discord post stays — cost if wrong: a small follow-up, flagged to the human.
Ruling: worldTour/liveStreaming reset by amend parked — nothing sets them today — cost if wrong: flags lost on amend once something sets them.
Task 1: complete (commits 771b9abe..883dea15, review clean; minor fix diff checked by controller)
Task 2: dispatched (BASE 883dea15, implementer a9d1c00a858c211a5)
Ruling: hub-order-keys golden changed beyond codes (order-key jitter shares the seeded Math.random with the code draw) — accepted; the draw legitimately consumes the stream — cost if wrong: one golden re-record.
Task 2: complete (commits 883dea15..14296d91, review clean)
Task 2b: dispatched (BASE 14296d91, implementer a7ffc7dc1a20f325d)
Task 2b: review approved. Minor fix round sent.
Ruling: the held-code exemption covers only shared codes (xx00, 1200, 1202, 1255, 1277, 4000); other US specials are refused when held — they are discrete — cost if wrong: a controller cannot type a duplicate DVFR/law-enforcement code (human may widen).
Ruling: NewCode refused server-side on VFR Strips — one path to a VFR code (StartFlightFollowing) — cost if wrong: a later VFR re-code feature needs it back.
Task 2b: complete (commits 14296d91..0f1cfcaf, review clean; fix diff checked by controller)
Task 3: dispatched (BASE 0f1cfcaf, implementer a9d0e0eabf8844d10)
Task 3: review approved; minor fix round (upper-case planFields, duplicate message names field).
Ruling: centerFacility "*" is opt-in ({catchAll:true}) — the shipped CENTER carries "*", a default would double it — cost if wrong: none to the rule.
Release note: prod state/ must hold no stale efsp-facility-*.json without "*" (Task 9 prod check). Playwright once before release.
Parked: impossible DOF (DOF/261341) overflows like the SOT's copy — faithful copy — cost: a wrong date on a malformed DOF.
Task 3: complete (commits 0f1cfcaf..d5fbed9d, review clean; fix diff checked by controller)
Task 4: dispatched (BASE d5fbed9d, implementer a1c2ac46f7e133900)
Controller: freeze-tables CENTER golden re-recorded (8334a5ab), freeze 59/59.
Task 4: review approved; minor fix round sent (reshift backstop after takeoff, postPlan Facility check, retire passthrough, amend audit values, tests, pinsPlan list in DES-V26 §3.3).
Carry to Task 5: postPlan does not check one-live-Strip-per-callsign — decide must; purge on a pinned plan keys on the Strip's shown P-time/EDCT, not planRef.realDepUtc.
Parked: board-store.js 571 lines (pre-existing size; post-v2 split candidate).
Ruling: postPlan's Facility check uses baysFor (no Bays here = refused) — a posted Strip must land in a Bay, so a Position without Bays cannot take one — cost if wrong: none observed.
Task 4: complete (commits d5fbed9d..56b16cc8, review clean; fix diff checked by controller)
Task 5: dispatched (BASE 56b16cc8, implementer a2db85646e9053ed7)
Task 5: review Needs fixes (3 Important). Fix round 1 sent.
Ruling: cross-Facility depAerodrome amend while PROPOSED/PENDING_CLEARANCE unpinned = cancel old Strip + post at new Facility; postedIds per Facility — §3.3 one Strip per plan at the right Board — cost if wrong: a re-post the controller did not expect.
Ruling: reshift through every state before DEPARTED (incl. LUAW) — §3.2 "departs in N min" stays true on the ground — cost: none.
Task 5: minor (deferred): refused setField values (over MAX_FREE_TEXT, bad type) re-amend every tick; type-only amend re-derives wake then amends back. Note to Task 6.
Task 5: minor (deferred/human): a pinned plan deleted while PROPOSED/PENDING_CLEARANCE is cancelled despite the 5-min edit grace.
Task 5: fix round 1/5 (4 addressed, 1 open — I3 re-route A→B→A cancels and never posts; commits 95bab228..849312e7)
Ruling: a re-route is a cancel+post pair, emitted only when the new post would be accepted (judged without the Strip being cancelled); a re-route drop does not count in postedIds; otherwise keep the Strip with the CHANGED note — no plan left without a Strip — cost: a refused re-route waits as a note.
Task 5: fix round 2 sent.
Task 5: fix round 2/5 (1 addressed, 1 open — inferred re-route drop also counts purges/resets, mission-clock order; commits 849312e7..1fa5260d)
Ruling: explicit marker — re-route cancel carries PLAN_REROUTED, retireForPlan stamps planRef.rerouted; posted = every planRef for the planId at any Facility except rerouted; a purged or reset plan never posts again anywhere — one Strip per plan, no inference — cost: a refile after purge needs a new plan (the pilot files anew).
Task 5: fix round 3 sent (touches Task 4's plan-system.js/plan-ref.js).
Ruling (corrects round-3 ruling, spec §3.3 wins): after a mission reset, plans in their window post again — Task 6/7 build "posted" only from the current mission session's Strips (drops before the reset do not count) — cost: none, matches the design.
Carry to Task 9: planRef gained `rerouted` (and lastEditWall); wire:record covers it there (--bump only if the number has not moved).
Task 5: fix round 3/5 (1 addressed, 0 open; commits 1fa5260d..f59b35b5)
Task 5: minor (deferred): board-store.js:546 doc comment does not name PLAN_REROUTED.
Task 5: complete (commits 56b16cc8..f59b35b5, review clean)
Task 6: dispatched (BASE f59b35b5, implementer ae09ec473718ee5d9)
Task 6: review approved; minor fix round sent.
Ruling: mission reset unlinks planRef.stripId on old-session DROPPED posted Strips (persisted) instead of an in-memory set — survives a restart, no new key — cost: none.
Carry to Task 7: call efsp.reconcilePlans(follower.last()) on the ticker and deliver its messages.
Task 6: complete (commits f59b35b5..b19fa7c7, review clean; fix diff checked by controller)
Task 7: dispatched (BASE b19fa7c7, implementer a11d9e34d6e5543ae)
Task 7: review Needs fixes (1 Important: restart test cannot detect a missing snapshot). Fix round 1 sent (+ minors a-c).
Task 7: fix round 1/5 (1 addressed, 0 open — re-review done by controller on the 30-line test/try-catch diff, test run 5/5; commits 7a98554f..143db1b4)
Task 7: complete (commits b19fa7c7..143db1b4, review clean)
Task 8: dispatched (BASE 143db1b4, implementer ad7c37bb96adcc36f)
Release check: prod state/ must hold no efsp-facility-*.json with view filed-plans, and no Strip in ops-filed in efsp-board.json (Task 9).
Ruling: Task 8 Important (release-notes.md:9 Unreleased bullet advertises the removed queue) routed to Task 9, which writes the v2.6.0 release notes — same file, same task that cuts the release text — cost: none if Task 9 does it (its dispatch names it).
Task 8: minor → Task 9: docs/efsp-briefing.md:1861 "filed-plan queue is unfiltered" limit removed, point at DES-V26 §3.
Task 8: minor (deferred): generic restore check "Strip in an unknown Bay stops start-up" — follow-up idea; Task 9's prod grep covers this release.
Task 8: complete (commits 143db1b4..5cffbf9a, review clean; 1 Important routed to Task 9)
Task 9: dispatched (BASE 5cffbf9a, implementer a33bb75c97b8339e1). Controller does the prod check.
Prod check 2026-12-03 (read-only): crc-sync state/ holds no efsp-facility-*.json copy; efsp-board.json has 0 Strips in ops-filed. Release unblocked on state.
Task 9: review Needs fixes (2 Important: release notes and ADR claim Center catch-all posts; pickups are not posted until 1b). Fix round 1 sent.
Human flag: with piece 1 alone only LTAG plans post; Center / other fields need plan 1b (pickups) — ask whether v2.6.0 ships before 1b.
Task 9: fix round 1/5 (2 addressed, 0 open; docs-only, checked by controller; commits a0fcf6f3..d700c2f4)
Task 9: complete (commits 5cffbf9a..d700c2f4, review clean)
Controller: full suites on d700c2f4 — crc-sync 3610/0, crc-desktop 2086/0, sot 255/0, sourcedcs-web 168/0. Playwright not run yet.
Final review: merge with fixes (6 Important). Rulings in final-fixes.md: I2 Block edit acknowledges plan version (planRef.acked); I3 skip mission-time purges on WALL; I5 no-DOF next occurrence w/ 30-min tolerance + web past-time confirm + log once; I6 hand-made DEPARTURE of the callsign created this session after filing consumes the plan — cost if wrong: I6 could suppress a legit plan when a controller hand-made a Strip for the same callsign by mistake.
Final fix wave re-review: all addressed (commits d700c2f4..d4313c9c), no new Critical/Important.
Final: minor (deferred): refused re-route cancel gives no CHANGED note; web past-time warning wording wrong for minutes-late plans; I6 handMadeDropped dated at WALL offset; late amend (>30 min after P-time) re-dates to tomorrow; plan-note.js CHANGED hover reason text still says "after cleared".
Human 2026-12-04: 1b Center-only field: Center keeps the departed pickup (it gave the clearance) — DEPARTED to its en-route Bay, dropped by the controller. Field blocked: deferred to piece 3, 1b keeps only the overdue alarm. Hand-made Strip + plan: ADOPT (the poster links the plan to an existing hand-made DEPARTURE of the callsign at the field; controller's entries stay; later amend/cancel shows the note; a Strip dropped before the plan came due links nothing). Cancel while editing: OK as built. No pre-merge browser try. Process: small jobs, one review in the middle and one at the end, not per task.
Human 2026-12-04: Z plans (VFR then IFR) do not post (like V). A Strip converted VFR→IFR (ChangeFlightRules) or made by hand adopts the callsign's filed plan (I/Y/Z) while the plan is in its window: planRef linked, the Strip's empty fields filled from the plan, nothing the controller typed overwritten; amends/cancel then show the note. Goes into 1b.
Open (human asked): a separate DEP role for land Facilities (today AP is approach + departure, as one RAPCON position).
Human 2026-12-04: no DEP role (my misread of a 'yes'); Task 7 removed from V26-PLAN-1B.
