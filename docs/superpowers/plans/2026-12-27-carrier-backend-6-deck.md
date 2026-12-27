# Carrier step 6: the deck, with FLIGHT DECK

> Built by the supervisor itself, test first, one fresh review at the end (superpowers:executing-plans).

**Goal:** the cold jets on the ship's deck are worked from CRC: towed, respotted, taken below, spots kept free for players; by HANDLER or, as is usual, by the system.

**Spec:** the approved mockup `specs/2026-12-24-ship-panel-mockup/` (`deck-*.js`, `flightdeck.js`), the state page's machines J, B, P, X, E (`specs/2026-12-26-carrier-state-machines/flightdeck.py`), what DCS allows: `CARRIER-HANDOFF.md`.

## Decisions

1. **A cold jet is a display object** (a DCS static tied to the ship). It never moves in small steps: it is gone when its tow begins and stands in its new place when the tow is over (seen by the human: anything else flickers and the
   ship jumps). The smooth movement of branch `arrivals-path` replaces the sender (`flight-runtime/ships/deck/dcs-deck.js`) alone, later.
2. **Two facts of the ship.** `deckJets { setFor, jets, lifts }`: every jet of the wing with its state (STANDING, TOWED, RIDING, HANGAR, OUT: a player has it) and every elevator with its own (AT_DECK, GOING_DOWN, AT_HANGAR,
   GOING_UP). They are one fact, because a ride changes a jet and an elevator together. `deckCrew` AUTO (usual) or MANUAL.
3. **The respot has no state of its own**: it runs while jets are to be towed, and is stopped while the next one's way crosses what is in use. Worked out, not stored, as are the players' spots and the room on catapults and landing area.
4. **The deck's geometry is data of its own**, `src/flight/ship/deck/plans/nimitz.js`, by a plan's name (NIMITZ), so another ship is another file. The ship's file says `deckPlan { orders, plan, airWing }`.
5. **The clock and AUTO are world inputs** made by one pure function (`flight/ship/deck-due.js`) asked once a second, as the windows are (`due.js`).
6. **Words** on the ship: `TOW 403 B3` · `TOW 403 122/15/229` · `TOWSTOP 403` · `TURN 403 090` · `LOWER 403` · `RAISE 403` · `SPARE 403` · `DOWN 403` (each with `X`) · `OPEN 403` · `RESPOT LAUNCH|RECOVERY|BOTH` · `DECK AUTO|HAND`.

## Does this duplicate any existing or new system?

No (searched 2026-12-27 in crc-sync, crc-desktop, sot, weather and on `arrivals-path`). Nothing places or moves static objects. Used as they are: the queue for orders (`dcs-orders.js`), the measured jets (`ships/jets.js`), the launch
list (`launch`), windows, the strips' words, the ship panels' frame. `arrivals-path` `src/ground/mover.js` drives aircraft of players and AI over a field's fixed network: another object, another map; what both could share is the hook. The
tanker stands on a spot by its own code (`tanker/on-deck.js`): it is an aircraft, not a display object, and counts here as a player's jet.

## Tasks

- [ ] 1. The plan NIMITZ, its check, `deckPlan` in the ship's file, `directory.deckPlanOf`.
- [ ] 2. Pure geometry and rules, `src/flight/ship/deck/`: room, ways, tow times, what a respot moves, spots, blocked.
- [ ] 3. The facts `deckJets` and `deckCrew`, their words, options, refusals; READY refused with a jet in the landing area.
- [ ] 4. The clock and AUTO: `deck-due.js`; players appear and leave; the launch list.
- [ ] 5. DCS: the Lua, one change every ten seconds, the elevators by the mod BAC when it is there, found again after a restart.
- [ ] 6. What her Positions are sent: the plan with the topology, the readings in `ship-picture`.
- [ ] 7. FLIGHT DECK in crc-desktop.
- [ ] 8. The shipped file, ADR 0227, RUNBOOK, the try-out, both whole suites, review.
