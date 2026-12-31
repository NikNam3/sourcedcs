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
- `deck-steps.html` (`steps.html`, `steps-core.cjs`, `build-steps.mjs`): how one way is found, step by step, written down by the real way finder. A separate agent does planner steps 1-5 in `../deck-plan` (2026-12-31); its `way-finder.diff` is to be merged here.
- In pieces (`crc/.../way-split.js`, the human's idea, 2026-12-31; before it: `old/crc-2`): both corners are searched only a little way out; the middle is plain curves, split at the bends of the rough map's shortest way where a curve gets stuck, several places and headings at each split, the cheapest row wins; no split nearer than 30 m to an end. 8 of the 10 hard ways go through in `hard.cjs` (9 on the page, where Launch to Recovery 11 does too); the rest fall back to the hybrid; none has more metres or turning, 5: 490 -> 224 degrees, 7: 251 -> 141, 14: 302 -> 203. Not quicker: 2.7 s for all ten against 2.3 s, most of it lost where the pieces fail first (Launch to Both 10, Launch to Recovery 11).
- Nearest ends first (the human's idea, 2026-12-31; before it: `old/crc-3`): the 40 nearest pairs of ends are tried with one curve, then it is split at once where they got stuck; a way that is dear (1.2 times what it would cost on an empty deck) is only the best so far while splits, and the rows with fewer splits, are looked at too. Moving the middle of the line between the ends to the sides was tried and left out: it found a way for 1 of 7, since what is in the way is seldom half way. Over 79 hard ways of 16 plans about a fifth less time, 0.3 % more metres, 2 % more turning, 8 a little worse. `cmp-plans.py`, `one.cjs`, `cnt14.cjs`, `where-time.cjs` measure it.
- Searched outwards from where the curves got stuck, to both sides (the human's third part): tried and left out, it joined nothing on any of 79 ways, and cost time. What the failing ones lacked was a finer choice of places to leave a corner by: as the last try 40 places a corner, one per 2 m and 15 degrees (before: 14, per 5 m and 45). 3 of 79 better, none worse, no more time; Launch to Both 10: 235 -> 150 degrees. Before it: `old/crc-4`.
- Measuring on the home PC: `sh home.sh 14 <old> <new> "A=1;A=2" <plans> | python3 -I cmp-bench.py` (14 threads, low priority, the home folder, deck-bench): all 16 plans about 20 s a variant.
- Out of the corner is where it can go straight on (the human's, 2026-12-31): the search stops at a place from which 8 steps straight ahead are free AND bring it nearer (0.7 of their length), such places are where curves begin. As the second try only, where the first finds nothing: as the first it is worse on 9 of 79. In that try the places at a split may have the tail ahead too (before, a way pushed far could not go through a split). 73 of 79 in pieces, 2 better, 1 worse (R-5 13), no more time; Launch to Recovery 11: 353 -> 269 degrees, pushed 137 -> 5 m. Before it: `old/crc-5`.
- The human's line (`way-line.js`: straight, as wide as the jet and a metre more, a corner per jet in the way, moved out to the nearer side): 73 of 79 too with no map at all, but 5 better and 6 worse than the rough map, each corner picks its side alone; the map is only 4 % of the time. On the page for comparison, not used.

## The line (2026-12-31), `crc4/`, not adopted yet
The user's idea: draw the line from start to goal, put a corner on every jet it crosses, from both ends inwards move each one out until there is room. `way-line.js`, one line about 40 ms.
- Jets the towed one does not fit between are one block, passed on one side (not where start or goal lie between them). Steep pieces: moved square to the piece.
- Straight out of a narrow place by nose or tail; wide by the TRUE outline (`trueFrom`): `fromOutline` is the box round the jet from 2 m on, far too wide beside a nose.
- `way-bend.js`: searches follow the line out of the place and into the other until they can go on along it (whichever way about); corners are arcs. A line of 80 m or less that gives no way is searched once from end to end: both ends need the same deck.
- Pushed counts 1.2 (the user's word), was 1.6.
- `who.cjs`: who stands there for one tow; plans B-1 and B-3 of `t8/` really put 101 where 304 still stands, left out.
- Pages: `deck-lines.html` (`lines.cjs`, `build-lines-view.mjs`). Checks: `alone.cjs`, `check-ways.cjs`. Older steps in `old/line-1/`.
- `lineWay` tries a plain curve first (236 of 311 tows), else the line. The line was 60 to 78 ms a tow and is about 10: it goes on by as much as is free instead of metre by metre, the deck's edge is worked out from numbers made once, a piece is looked at once.
- `linesOf` is exact now (`spanOf`: from where to where a straight line is too near an outline), no sampling: about 0.15 ms a tow for all its lines. 9 of 311 tows have no way since: a corner 1 m farther on decides it, see `deck-vertex.html` (`build-vertex.mjs`, `vertex.html`, `vertex-core.cjs`, `vertex-asks.json`: the 75 hard tows): drag a corner, a map of where it works, and each search with its reason. The search tells it only with `q.log`; `q.lines` gives it a line by hand.
- Found with it (B-1 tow 8, 306): the search round the corner came back on to the line 2 m before the goal's own piece begins, the next search aims at 5 m ahead or more: it cannot succeed, and looks at 300 places.
- Fixed: a search at a corner has to come out behind it (`past`), and may aim at the goal's piece itself (`end`). 307 of 311 have a way. `fragile.cjs` moves the corners by up to 1.5 m: 10 of the 75 hard tows were found only sometimes, now 3. How far before the corner it starts (8, 16, 24 m) makes no difference; 16 is the quickest. No way: L-1, L-3, L-6 Hornet 304 (into the goal between 302 and its neighbour, only one line, from one side), L-3 Tomcat 102. L-2 tow 20 comes within 0.41 m of 304.
- Seen by the human: the line to Hornet 304 (L-1, L-3, L-6) came in from below, where it clips 306. Two bugs: the piece straight out of a place was looked at with 1.5 m and not at all for its first 8 m; and the rebuilt line left the gap after 0.5 m, still between the two, and could not turn off there. Now: straight out nobody may come nearer than the jet's own half width, or than he is at the place already (`isOutOf`); and where no line begins at the first point with room, it begins 18 m out. 310 of 311 have a way, only L-3 Tomcat 102 none.
- A search no longer comes on to the line exactly at a corner (`isCorner`): it stood there the old way and nothing could go on from it (B-2 tow 18 was pushed 181 m for it). The page shows pushed dashed, with arrows, metres and the old way.
- Later, a problem of its own (human): finding the turn point. A tow that comes out pulled and goes in pushed takes the first that works and may be pushed all the way (R-4 tow 11, R-2 tow 8, B-2 tow 9, B-6 tow 10): compare turning at the start, on the way and at the goal.
- Settled (human): B-6 tow 14 goes round, that is fine: the shorter way is a very tight gap between 307 and the deck edge, not worth any compute. L-3 tow 23 (no way) is not a fault of the line. No more work on the line for these two.
- `deck-line-steps.html` (`line-steps.cjs`, `build-line-steps.mjs`, `line-steps.html`): the line step by step, with work and time of each. Fresh layouts, warmed up, mean of the 75 hard tows 226 us: preparing the deck 81 (outlines, blocks), out of start and goal 36 (mostly the 18 m in reserve), which side 39, moving 24 (4 each), checking 20, dropping 11. Before the code is compiled about twice to three times that.
- The other sides are drawn only when no first line gives a way (`linesOf` is lazy, `byLine` stops at the first way; `AL=1` is the old behaviour): as many ways, as good.
