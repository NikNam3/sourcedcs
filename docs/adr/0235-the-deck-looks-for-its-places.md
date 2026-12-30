# ADR 0235: The deck looks for its places itself

Date: 2026-12-28 · Status: proposed, waits for the human's look at the pictures · amends ADR 0227 (the flight deck) and 0232 (on deck or below), builds on 0233

## Context

Cold jets were parked from fixed lists of places, one for each thing the deck can be set for. A list knows nothing of a broken jet, a player on an elevator or a jet HANDLER parked, and the launch list was loose at the stern. The human
wants no saved layouts and no fixed "never" rules: the deck is to work out what is best from what is there, with about 25 aircraft on it and the rest below.

## Decision

1. **There is no list of places.** `ship/deck/layout.js` looks over the deck metre by metre. The ship's plan says only on which parts jets are packed for each setting, on which headings and from which end (`packs`). The names (`BS1`, `F3`) stay for
   HANDLER's words and for the drag in the panel.
2. **What is used stays clear** (`ship/deck/keep-clear.js`), worked out from the drawing: the catapults in use, the landing area with a lane beside it from the wires, the places after landing for each pilot and two more, the spots kept for players and
   one working elevator, both with the ground before them, and the rescue helicopter's spot. An elevator with a kept spot, or somebody on it, is not the working one. Which one works changes with
   everybody who taxis over it, so no parked jet is moved for the ground before it; it only gets no new one.
3. **A jet that stands where it may stay is not moved.** One goes when it is in the way, or when it shuts in one that is. A broken jet moves nobody; it goes below when it has to move anyway, or in quiet time when it gets out (ADR 0232).
4. **For a launch those needed last go deepest**: Hawkeyes, the Viking, Tomcats, Hornets. The plan orders the tows; which place each gets is settled when its tow begins, the best one it can reach then. So a deck set after another is less neatly sorted
   than the one a mission begins with.
5. **At most 25 aircraft and kept spots.** What finds no place goes below, and so does a helicopter.
6. **What HANDLER parked stands**, through every respot of AUTO, also for something else, and the others are parked round it. His own RESPOT lets go of it, also
   for what the deck is set for already, and takes back the tows he ordered that have not begun. This changes ADR 0232, decision 3, for jets on deck.
7. **There is always a next move** (`ship/deck/stuck.js`): when nothing rolls and nobody finds a way for some seconds, each is tried in full, then one that finds no place, with every place searched in full, goes below, then a parked jet goes elsewhere
   that shuts one in, alone or with others: the fewest of them, one after the other, and whoever shuts those in before them. If none of it helps, the panel says NO WAY and names who is in the way, or those round it where nobody alone is. Nobody is sent below for a
   catapult that launches or a landing area that is READY: that opens again, and until then places in it are left out.
8. **The search runs in a thread of its own** (`flight-runtime/ships/deck/thinker.js`), one question of a kind for each ship at a time. An answer counts only for the deck it was asked for. If the thread ends, it is started again with the next question.
9. **Ways are checked every half metre** before they are taken; every two metres let a tail come to 0.4 m of another in a turn. Parked jets are at least 0.6 m apart by their outlines.
10. **A pilot always has a way out** (`ship/deck/way-out.js`). From every pilot's aircraft on deck, and from every spot kept for players, a way to each catapult in use stays free; while nobody is launched it leads to the open deck beside the
    landing area. This is a condition, not a cost: no place on such a way is ever chosen. It is a searched way, not a box: forwards only, on a curve of 10 m of the aircraft's middle, a metre clear of everything, as wide as a Hornet with its wings
    open. An F-14 with its wings swept back fits in that; with its wings spread it does not. The way keeps to ground that is clear anyway where it can. One that is not there on an empty deck either cannot be kept: from elevator 1 no such curve
    leads to catapults 3 and 4. A jet that HANDLER parked on a way stays, and another way is looked for round it. A jet that already stands there when a pilot comes to stand behind it moves with the next respot, not by itself.
11. **So has crc-sync's own tanker**, on the way DCS takes it: from the first free spot kept for players, where DCS puts it, to the catapult of that spot (`catapultOf`), and from where it stands. From spot 5 that is the way measured on the ship
    on 2026-12-28 (`taxi` in the plan); from another spot it is a searched one, which DCS need not follow. By its true outline, a metre from every jet: the wings folded while it taxies, and open for the last 30 m, where it swings in. DCS opens them
    at the catapult (ADR 0234). Open all the way they would cost a deck set for launch and recovery at once one more jet.
12. **Every jet that has a clear way rolls** (human, 2026-12-28: the deck is not limited by tugs). There is no limit of four and no pause between two starts. Neither was needed for safety: a way is only taken when it keeps 22 m from every tow
    under way at every moment, each tow counted on to roll at 2 m/s, and what differs from that is caught by the hold of ADR 0233. That hold now asks where the other tow will be when this one gets
    there, not where it is now: with many under way they held each other for nothing, and seven tows were broken off in one respot. One tow begins with each answer of the search. Ways are searched in full also while others roll.
13. **Jets set off for an elevator before it is up**, when it comes back empty, and wait before the hole. A tow is held 4 m before any part of it, its nose too, would come over an elevator that is not up, wherever it goes. One that waits for its own elevator does not count
    as blocked: no other way is looked for and its tow is not broken off. If a player gets there first, or HANDLER stops it, the rules for any other tow apply.
14. **Nobody is towed round in a circle**: no curve over 200 degrees, and no more than 300 one way round in all.
15. **One question to the search has an upper limit** (150,000 places looked at, some tenths of a second), because a tow begins only when its answer is there. What was not found is remembered with those that were in the way, and stands while they
    stand there, whoever else comes or goes; so the next question gets farther. Where the search
    gives up, a way over the open deck in the middle is tried. A way the search found that would meet a tow is kept and tried again. The deck and what stands on it are worked out once for each cell of two metres (`cells.js`).
16. **A place after landing is proposed only where a Hornet touches nobody**, by true outlines. It is a proposal in the panel; DCS leads no pilot there.
17. **Jets come up while others roll** (human, 2026-12-29). An elevator takes two at a time and goes down again as soon as no tow is on it or has still to roll over it, whether or not those it brought have reached their places; the ones nearest
    to it in the hangar come first, and several roll there at once when they keep clear of each other. While four or more are to come up for a launch a second elevator works too, and its ground is kept clear like the first one's; for the last
    ones it is parked on. The elevator with the next player's spot carries nothing (19). A broken jet still goes below only when nothing rolls. Nothing comes up shortly before a window, in one, or while a respot is being worked out.
18. **Nothing is over an elevator's opening when it moves** (human, 2026-12-29). Its `opening` is in the ship's plan, and `ship/deck/opening.js` says who reaches over it by the true outlines, with 0.6 m to spare: cold jets, players, the rescue
    helicopter. It goes down, and comes up from the hangar, loaded or empty, only when nobody stands there but those that ride, and no tow is over it or could no longer stop before it; the panel names them while it waits below. A tow that is held
    counts only when it is truly over it, so the two never wait for each other. No jet is sent up or down by an elevator that is blocked: another one is taken, or those on it are moved first. AUTO moves a jet it finds over an elevator that is
    away; one HANDLER put there stays. An elevator already on its way up is not stopped: nobody is towed over it, but a player may taxi there.
19. **Every elevator that is free works, but the one with the next player's spot** (human, 2026-12-29); one at the landing area's edge only while that area is closed. Which spot DCS gives the next player is worked out each second, in its order,
    without those that are taken or blocked (`nextSpot`), for a Hornet and for a Tomcat, which needs the spot beside it too: nobody knows what the next player flies. Until tested: nobody knows whether DCS looks for a lowered elevator when it puts a player there. An elevator one of those spots is on takes no new job, down or up; what it has begun it finishes. Nor does one take jets below if the next
    player would then get the spot they leave, over the hole. With every spot taken any elevator may work. The rescue helicopter's spot is on elevator 4 of this ship: while it stands there that one stays up. One that goes below takes the elevator
    nearest to it. Keeping an elevator clear of parked jets while others still go below by it was tried and took longer.
20. **One that can go nowhere stays**, if it is in nobody's way: before, it would have waited for ever. In the way is who keeps a catapult, the landing area, a player's way or an elevator from its use, or stands where nobody is parked as the deck
    is set; not who only stands nearer to the edge than any is parked now, as jets of the old layouts do.
21. **A respot always ends.** With the next player's spots counted for two types, one elevator may be all that is left, and jets were parked over it while others waited to go below: two of 24 random decks never ended. So
    (`ship/deck/lift-open.js`): none is parked over the last elevator that can carry while others wait to go below; where none can carry, one that waits gets a place on deck after all, or else those over an elevator leave it, for a
    place that keeps it open, if need be aside for a while where the deck is parked on for the other use; and one that finds no place on deck goes below by an elevator that can be opened that way. What moves least is tried first. Those over an
    elevator only leave it when every one of them has somewhere to go, and one that waits to go below takes no place on deck while another waits for one: otherwise two took turns for ever. No safety rule
    is given up for it: nothing moves under an aircraft, and the elevator with the next player's spot stays up. Where nothing helps, the panel says NO WAY and why: who stands over the elevators (`316`), and which wait for the next player (`EL 1`).
    The next player's spot is worked out from where each jet stands: a spot somebody is only planned for or towed to is free when a player comes, and DCS would give it out.

## Consequences

- No change of the wire protocol: `zones` in the ship's plan are drawn from `packs`.
- A respot is quicker, the time the search needs for its answers counted in (production's air wing of 27, in a replay, not yet in DCS): for a recovery 7.7 minutes, for a launch after it 7.3, for launch and recovery at once 11.5. For both at
  once the elevators set the time: those that find no place go below, two at a time, and the view's estimate counts them so.
- AUTO fills the deck for a launch after both at once in 6 minutes with elevator 4, in 9 to 10 while the rescue helicopter stands on it; with one elevator that waited for each jet to reach its place it took 30.
- For launch and recovery at once 11 jets of that wing stay on deck and 16 are below. It depends on the order they get away in: that each goes to the place planned for it was tried, and over three wings no more stayed on deck.
- One question for the next tow takes less than 0.25 seconds as a rule and 1 to 2.5 at the most, in the other thread. What was found is remembered as well as what was not, and which places are clear of whom. The 25 orders HANDLER gave on 2026-12-28, which had ended with nothing moving, were given again: every jet got away, the longest wait was four
  minutes, and a RESPOT and AUTO filled the deck to 21 again.
- When HANDLER orders a jet out of the stack, one that shuts it in may be sent below, because nobody else is to park on the bow or the angle while the deck is set for a launch. AUTO brings it up again, HANDLER by RAISE.
- The numbers (lane 13 m, ground before a spot 24 m, 0.6 m, 25 aircraft) are ours. Nothing of it was tried in DCS; its shapes are not measured.

## Does this duplicate anything?

Searched in `crc-sync/src`:

- **Places**: the lists `order`, `zones`, `R1`-`R6` and `P1`, `P2` are gone; `layout.js` is the only code that chooses a place, for AUTO, for a tow whose place is taken and for one that comes up.
- **Who is over an elevator**: `opening.js` asks `outline.js` for the shapes. It replaces the circle of 14 m round an elevator's middle (`isOverHole`), which was too small at the corners and looked at an aircraft's middle only; the circle of
  12 m in `lifts.js` stays for another question, who rides on it. crc-desktop draws the same outlines; a test there keeps the two equal.
- **Which elevator could be cleared**: `liftsToClear` in `lifts.js` answers it for RAISE and for the panel, as the deck stands. `overOne` in `lift-open.js` asks more: whether some elevator carries once those have gone, for the next
  player's spot can move with them. Both ask `standingOver` and `isKept`.
- **What stays clear**: `catapult-area.js` (ADR 0233) is used, not repeated. `isAllowed` in `geometry.js` is gone.
- **Ways, tows, elevators, hangar, outlines**: `way.js`, `tows.js`, `hangar.js` and `outline.js` do it as before. `lifts.js` is the elevators' part of `tows.js`, moved out of it.
- **What is remembered**: `no-way.js` (ADR 0233) had it for one deck as a whole; it now keeps who was in the way, and the ways found. There is no second memory. `cells.js` replaces the table of deck cells in `way-room.js`.
- **Quiet time**: `stock.js` still says what is worth its place; `stuck.js` acts only when jets wait and none can go.
- **A thread**: there was none in crc-sync (`worker_threads` is used nowhere else in `src/`).

## Amendment, 2026-12-30: drawn places where somebody drew them

Decision 1 no longer holds for a launch on the Nimitz ships. The human drew that deck in the deck editor: angled rows round its edges, lanes free along its middle. The search packed jets so tightly that nobody could walk between them.

- **A pack may hold `rows`**: drawn places `[type, f, r, h, rank]` (`plans/*.js`; rules in `ship/deck/rows.js`). For that setting nobody parks anywhere else. A pack without rows is searched as before; RECOVERY and BOTH still are, until they are drawn too.
- **Each place is for one type.** Another type may have it only when there are not enough of its own on the ship. **A place of a higher rank is filled after one of a lower rank near it**, for it stands before it. The ranks come from the search for ways: which place can be reached last, with all others full.
- **At least 1.2 m between any two parked jets**, everywhere: somebody walks between them (human).
- **For a launch only spots 5 and 6 are kept free**, no longer 7 and 8. The elevator that works is 3 (`liftFirst`), whoever stands on it for a while, because the rows leave it free.
- **The rescue helicopter stands on DCS's helicopter spot 8** while the deck is set for a launch, for jets stand on 7; else on 7 as before (ADR 0230).
- Moved from the drawing: 104, 107, 204 and 314 stood in the areas of catapults 1 and 4; 721 stood in the middle lane; one of the two aft corner places could not be reached.
- Respots take longer: about 27 minutes to BOTH and 17 to LAUNCH with 25 jets and no teams, 26 and 13 before.
- **While a player sits on spot 5 or 6 and jets stand on elevators 1 and 4, no elevator moves**: DCS would put the next Tomcat on spot 9, on elevator 3, and nobody may appear over a hole. It moves again once he has left.
- **A search that gave up proves nothing** (`no-way.js`): it looks at 12,000 places at the most. That there was no way was remembered for good, and a jet could wait for ever for one that had opened. It is searched for again when one of the others has left and nothing rolls, or when more than four have.
- BOTH holds fewer jets with that distance between them, 9 of 20 in the test: until it is drawn.
- **In quiet time a broken jet goes below before any ready one comes up** (`stock.js`): a ready one took the place that had just been cleared for it, for ever. Nobody is sent off an elevator who cannot get away himself.
- **Two that go below together no longer wait for each other** (`lifts.js`): both stood over the opening of one elevator, one of them with its middle more than 12 m off, and neither counted as standing on it. Whoever reaches over the opening stands on it (`standsOn`), and one that goes below too joins the other.
