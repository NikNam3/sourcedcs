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
6. **What HANDLER parked stands**, through every respot of AUTO, also for something else, and the others are parked round it. His own RESPOT lets go of it. This changes ADR 0232, decision 3, for jets on deck.
7. **There is always a next move** (`ship/deck/stuck.js`): when nothing rolls and nobody finds a way for half a minute, each is tried in full, then one that finds no place, with every place searched in full, goes below, then a parked jet that alone shuts
   one in goes elsewhere. If none of it helps, the panel says NO WAY, now also for one ordered below. Nobody is sent below for a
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
12. **A place after landing is proposed only where a Hornet touches nobody**, by true outlines. It is a proposal in the panel; DCS leads no pilot there.

## Consequences

- No change of the wire protocol: `zones` in the ship's plan are drawn from `packs`.
- A respot takes about as long as before, 12 to 15 minutes with 21 jets on deck; BOTH is slower when many go below, by the elevator's rides.
- The numbers (lane 13 m, ground before a spot 24 m, 0.6 m, 25 aircraft) are ours. Nothing of it was tried in DCS; its shapes are not measured.

## Does this duplicate anything?

Searched in `crc-sync/src`:

- **Places**: the lists `order`, `zones`, `R1`-`R6` and `P1`, `P2` are gone; `layout.js` is the only code that chooses a place, for AUTO, for a tow whose place is taken and for one that comes up.
- **What stays clear**: `catapult-area.js` (ADR 0233) is used, not repeated. `isAllowed` in `geometry.js` is gone.
- **Ways, tows, elevators, hangar, outlines**: `way.js`, `tows.js`, `hangar.js` and `outline.js` do it as before.
- **Quiet time**: `stock.js` still says what is worth its place; `stuck.js` acts only when jets wait and none can go.
- **A thread**: there was none in crc-sync (`worker_threads` is used nowhere else in `src/`).
