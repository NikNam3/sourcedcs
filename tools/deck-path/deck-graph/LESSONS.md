# Tow planner: lessons

## 2027-01-02

### How we work on it
1. **Something tried and not working: stop and say so.** No second idea built on top. I did it twice that day (the single chain of blockers, and two changes nobody asked for).
2. **Build what was described, name what was not.** The human listed the places of the hangar net; I added the rounds from the old net without a word. Everything extra is named before it is built.
3. **Old rules come back in through the side door.** "In place" and "not in place" were still two groups, a leftover of "jets in place cannot move", which was out long before.
4. **Look whether a file is there before writing it.** `build.mjs` and `page.html` of the graph page were overwritten; they could be restored from the session's record.
5. A page where the human fires the net by hand finds mistakes in a minute that no number showed (302 at the stern waiting for jets at the bow).

### The line
6. A line that is there costs 0.2 to 0.3 ms. What is slow is a line that is **not** there: all corners tried farther out (about 8 ms), and then narrower jets (10 to 35 ms), which the planner throws away. `isWide` in `way-line.js` leaves the narrower ones out. Uncommitted, worktree `sourcedcs-crew`.
7. The corners farther out are needed: 15 real lines on two decks come from them, without them 600 and 602 never get off elevator 4.
8. The full path finder gets out where the line does not (405, 407 behind 403 and 410). The two do not always agree.
9. Where the line gives up it says who is in the way: whose corner it is, and who the corner was pushed into ("403 or 410"). Right in all 22 cases where one jet alone opens the way. It names too many in a long row, and nobody where the corners go round in circles (22 of 91 closed ways on the first line, 31 with those that come later). That circling is an open fault of the line finder.
10. Looking for blockers at all was the wrong question for the preparation: take away who gets out, draw the next ones past the rest.

### Rounds and after (from the end position generator)
11. `round`: who gets out when. Counting it takes 0.5 to 1.1 s (full path finder), so it is saved with the deck (`starts[].round`, written by `rounds.mjs`).
12. `after`: which places have to be filled first. Partly tested, partly the old rule "the deepest of those side by side first". A finished plan filled places 11 and 12 before those they should have waited for: too strict.
13. The two know nothing of each other: a place can still be taken by a jet that gets out later.
14. **Waiting for a whole round is too coarse.** It stops jets that nobody is in the way of. Full net, Recovery to Both: 8:00 when everybody waits for those in place too, 6:27 without.

### The small net
15. Times multiply: the Hornets in four groups by round gave 1,698 ways to share them out, in one group 1. Put only what matters into the groups.
16. Order comes from the net, not from sorting: a tow fires when what stops it is empty and the load before is full. No check for "waits for itself" is needed then.
17. One jet at a time makes in-between states that end the same (Launch to Both 12 to 111 ms). Known in the literature as stubborn sets or partial order reduction; not read or built yet.
18. The sum of the tug work cannot tell two orders of the same tows apart. Its time is that of the best order, it does not say which one that is. Going back through the finished plan (slack) would.
19. The fastest jet's time for a whole group is too good: merging in place with the others gave 6:00 instead of 6:27, about all of it from that. The average is the proposal, not built.
20. **The small net was too simple.** It is there to forget which Hornet goes to which spot, nothing else. Plans it put at 5:32 and 7:04 took 11:38 and 11:49 in the end.

### The hangar on its own
21. The human's cut: first who goes below and when, then the rest, which all stay on deck. Two nets, put together at the end.
22. Tried out with real jets (5 Hornets, 2 elevators, rough assumptions): 4:58 and 5:42 with the next ones waiting beside the elevator, 5:17 and 6:25 without.
23. What makes it fast: two trips on one elevator and one on the other; the next ones already beside it; who stands on it goes down with it at 0:00 while the tugs are still driving, and comes up last; the nearest jets to each elevator.
24. The lazy search of the first hangar net (33 places, about 140 tows) did not finish in 35 s: its guess of the time left was too low (4:02), and it made tows that help nobody.

### Where it stands
- The human's net: hangar, both spots of each elevator, standby spots (2 x elevators for each type, fewer if fewer jets move), the starting places of all others; the rest by lazy search. **No rounds.**
- Asked, not answered: is a line drawn only when the search wants the tow, past whoever stands there then, what "lazy" means? Do the 6 tugs stay a place?
- To do in `hangar/net.mjs`: take the rounds out; both E-2 standby spots at elevator 4 (one is at the bow).
- Files: `hangar/` (net, search, page), `small-page/` (small net before merging), `giveup/` (where the line gives up), `prep.mjs`, `rounds.mjs`, `small.mjs`. Earlier versions in `tried/`.
