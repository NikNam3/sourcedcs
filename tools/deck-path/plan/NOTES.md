# Deck movement, worked out step by step with the human (from 2026-12-30)

One step at a time: I show an editor or something to click, the human says what looks wrong, then the next one.
1. Areas: they draw where jets may stand (`deck-areas.html`, saved as ~/Downloads/deck-areas.json). Done 2026-12-30 for all three: `areas.json`.
2. End state: I show who stands where, filled by the algorithm from the areas (`fill.cjs`, `suggest.cjs`, `build-end.mjs` -> `deck-end.html`; their answer: ~/Downloads/deck-endstate.json).  <- here
3. Tow order: I show which jet goes when.
4. Tugs and people: next tugs already on their way, people in position before the tug.

Rulings
- The launch deck they drew is an example of good parking, not a list of places.
- Who gets which place, and the tow order, are decided beforehand. The plan says what comes after what, not at what time.
- Filled back to front, the shortest ways first, everything always moving.
- 1A: when a player and a tow meet, the player always goes first.
- 2B: a player who wants to taxi during a respot waits until the plan reaches him; a director holds him.

From the session on branch `event-carrier-fixes` (not merged)
- Landing area: nose, tail corner or wingtip over a painted foul line fouls, no margin (`geometry.endsOf`, `isInLandingArea`). Catapults: `catapultFoul` for 1 and 2, 12.3 m either side of the track for 3 and 4.
  To check: the end states for Recovery and Both against these. In Both the human's green port area lies over catapult 4.
- The tanker that taxies into a player belongs to this rebuild; that session has a small fix in `to-catapult.js`, the human has not said whether it stays.

How the human parks (deck-endstate(1).json, kept as `old/their-endstate-1.json`; examples, not places), built into `fill.cjs` 2026-12-31
- Elevator: one or two jets, straight, all wheels on it, nobody half on one. Straight side: straight jets.
- Middle: one parallel row, noses at the outer row, tails to the lane. Bow's tip: two turned towards each other (theirs; the filler rarely finds it).
- Mine as well: nobody stands where he never gets out; nobody over a foul line in Recovery and Both.

2026-12-31: Recovery B/C and Both A/B/C approved (kept in `approved/`, with the `fill.cjs` that made them). All three Launch decks refused.
- Since then: jets in the middle stand only in whole parallel rows (slanted where the strip is narrow); alone only who would go below otherwise. Tried with 11, 19, 22 and 26 jets (`suggest.cjs` last argument).
- Open: Both now gets 18 or 19 on deck with the changed filler, 19 when approved; check it still gives decks like the approved ones.
- Open for crc-sync: costs per elevator number and the ways out per set are still written in the scripts, not in the ship's data; takes ~20 s of search; does not yet look at where the jets stand now.
- Launch areas changed by the human: deck-areas(8).json = `areas.json`. The filler uses green edges next to yellow too. With it Both gets 19 on deck again, Recovery 26, none on yellow in Recovery. Launch waits for the human's answer (`deck-end.html`, C is 22 jets).
- Marks of 00:11 (`old/their-endstate-2.json`), now rules: room for a tug on the bar before the nose, else he leaves later (`hasTugRoom`, the tow's own rule); beside each other in the middle all look one way; the middle stands nose to nose with the outer row, not sideways. New Launch A/B/C wait for the answer. The numbers in the approved Recovery and Both decks are from before the tug rule.
- Launch A (with 26) approved 00:15: `approved/LAUNCH-1.json`. Step 2 done.
Step 3, tow order: `order.cjs` (who gets which place, what each place waits for, four tugs, elevators), `plan-order.cjs` (tries many, keeps the quickest), `build-order.mjs` -> `deck-order.html`; the human's answer comes as ~/Downloads/deck-order.json.
- `event-carrier-fixes` is in `main` since 2026-12-31 (PR #222), with crc-desktop-v2.16.0 and a new DCS hook: merge main into `deck-crew` before going on there.
- The human, 2026-12-31: as long as jets have to go below, every jet that stands on an elevator rides down at once, on all elevators; the freed ones are for those that go below first. Tugs must not go in waves.
- In `order.cjs`: a tug goes to its next jet while the one in the way still leaves; the bar is put on by people who went ahead (45 s from the call, then 15 s); what a place waits for is found by the way INTO it. Launch to Both 15.5 min, Launch to Recovery 27.2, Recovery to Launch 34.7 (first: 34, never, never). One try takes 15 to 60 s: too slow for crc-sync as it is.
- The human's strategy: middle first, then fill hangar, deck edge, rows last; but nothing is fixed before it can go (rows strictly last made a circle: 18 against 14 min). End state from where the jets stand (`fill` with `start`, `below`), who is on an elevator rides down first.
- Asked by the human: are fewest tows the shortest time? No (`trial.cjs`, 2026-12-31, small sample, 6 end states that could be planned): two with 13 tows on deck took 9.9 and 15.4 min; metres towed ranked the times right in every case. So choose the end state by metres, not by tows.
- `bound.cjs`: longest chain and the tugs' work shared by four, against the plan. The tugs' work is the limit, a third of it is driving empty.
- Open: some end states cannot be planned at all yet (4 of 8 for Both, 1 of 3 for Recovery, four more ran out of time).
- Clipping (the human saw it): `clip.cjs` measures it. Now a tug needs room on its whole way (`hasTugRoom`), drives round the jets without one (`road.cjs`), and what rolls is compared second by second. No jet touches another in the plans of the page; tugs still come within 1.2 m at a few spots. Honest times with 4 tugs: 10.5, 23.8, 26.7 min.
- Tugs: no source gives the number aboard a carrier (NATOPS form, slashgear, NAVAIR and others looked at). A study models 2 to 5. Tried: Both 10.1 (4), 10.4 (6), 10.6 (8); Launch to Recovery 23.8 (4), 15.4 (6). Few tries each.
- 7 tugs, 6 of them tow (the human, 2026-12-31, "for now").
- Way finder in a copy, `crc/` (not yet in the worktree): pushed back in curves; turning counts (0.15 m a degree); searched ways are straightened (`shortened`). Tugs are 3.0 x 1.8 m (weak source), each of them checked against all jets and tugs; tugs that stand about drive aside; who waited 20 s goes first; the bar's angle is planned for the whole way.
- Compute: about 10 s of one core an attempt for the small respot; 89 % are ways, two thirds of all the grid search (some 170 ms each, up to 1.3 s).
- DCS's boxes (`local-stack/tower-trial/boxes.js`, read only): the F-14's point is 2.05 m behind its middle, the S-3's about 1.3 m ahead (its tail boom is in the box); Hornet exact. To do when the plan goes into crc-sync. The outlines' corners are still by eye.
- Now looking at the way finder alone: `deck-path.html` (`path.html`, `path-core.cjs`, `build-path.mjs`), Save -> `~/Downloads/deck-path.json`.
- Zigzags: not from others rolling (`still.cjs`: 36 of 36 tows have the same way with nobody rolling); the grid search made them.
- Hybrid (the human's idea): searched from the start and from the goal only until a plain curve does the rest (`hybridWay` in `crc/`, `hard.cjs` compares; before it: `old/crc-1`). The 10 hard ways: 7.1 -> about 2 s; three of them turn more than before. One attempt at Launch to Recovery about 60 s instead of 170 to 370.
- OPEN: with the tugs' true shape the big respots plan badly (26 to 46 min, up to 36 tows given up): jets are hooked up that then cannot go.

## 2026-12-31, the five steps (plan agent)
- `best/` holds the quickest checked plan of each respot; `s14/` all 72 of the last run (24 seeds each), `rank.cjs s14 B|R|L` sorts them.
- `way-finder.diff` (way.js, outline.js, crew-near.js), `planner.diff` (order, road, bar, plan-order, batch, the three `orders/after-*`), `two-bend.diff` (step 4, not in use) are against deck-areas; way.js there has moved on since.
- `same.cjs` old checks against the quick ones · `use.cjs` what the tugs spend their time on · `one.cjs` one tow's way place by place.
