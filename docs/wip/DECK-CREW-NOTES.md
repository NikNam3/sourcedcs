# Deck crew: what is wrong in the simulator (2026-12-30)

What was seen while trying the simulator, and what was measured since. An entry goes when it is fixed and checked.

| # | Seen | Measured, cause |
|---|---|---|
| 1 | The FOD walk does not work, nobody walks abreast | Called off after 3 minutes in the line at the bow: somebody does not reach his exact place (`STUCK`). 16 people; on real decks a dense band, several deep, across the whole deck |
| 2 | After it a big perfect cluster in front of the island | 18 people never leave the 2 m grid they begin in: `idle.js` `isCrowded` counts only those within 2 m |
| 3 | People walk through each other, mostly beside a towed jet | Seen once a run: one of a tow (`T.pull`) and one with nothing to do, 0.19 to 0.26 m |
| 4 | Jets wait a lot for their wing walkers | See 5: `T.beside` is among the longest steps of a tow |
| 5 | The wing walkers walk to where the tug stood before it moved, and only then to the jet | Flow `T`, step `beside`: all walkers go beside the tractor first. Only the one who drives it has to; the others go straight to the jet |
| 6 | A group stands right of the island, too scared to step on the elevator, all jackets | Not looked into yet |
| 7 | Tugs do not respect the elevators, people neither | Seen: a tug and its team, towing 321, stood on elevator 1 while it came up (`GOING_UP`) |
| 8 | Jets are packed too tightly for people to work | All 20 jets nearer than 1.5 m to the next for LAUNCH and RECOVERY, median 0.8 and 1.05 m. Two aerial photos (no flight operations on either) show some 2.5 to 3 m, angled rows, one or two deep. Angled rows are wanted; the examples for LAUNCH, RECOVERY and BOTH come from the deck editor |
| 9 | A tug steps aside while it is on a jet's tow bar | `walk.js` moved every tug that stood in the way of a tow, connected or not. Being fixed: it stays, and other tows go round it |
| 10 | E-2 600 has a wheel at the very edge in our LAUNCH layout | Found by the deck editor, with wheels placed by eye. To be checked with the layout rework |
