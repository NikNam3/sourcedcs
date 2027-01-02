# Tow planner: one branch for each idea

All start from `deck-play-by-hand`, each only adds its own. Lessons: `LESSONS.md`. Scripts take the path of a checkout of `deck-crew` (`way-line.js` with `isWide`). `deck-flow` is a link to `flow`. Built pages and big results are not kept, each `build*.mjs` says how to make its page.

| Branch | Idea |
|---|---|
| `deck-play-by-hand` | play the planner by hand, cost model |
| `deck-net-order-graph` | who has to go before whom, read from a run played by hand |
| `deck-net-petri-proof` | Petri net of a small piece, search for the proven fastest plan |
| `deck-net-small-big` | small net of groups, big net of real jets, last step by the whole path finder |
| `deck-net-rounds` | the small net told by rounds; tows fire by the net itself |
| `deck-net-hangar` | who goes below first, on its own |
| `deck-line-who-blocks` | who is in the way, read from where the line gives up |
| `deck-rides-first` | whoever goes below rides first, in the planner of `deck-crew` |
