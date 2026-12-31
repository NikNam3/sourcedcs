# ADR 0239: The deck chief schedules the work, and each job runs by itself

Date: 2026-12-30 · Status: proposed · replaces points 2, 3, 4, 7, 8 and 9 of ADR 0237 and point 1 of 0238 · the rest of both stays: ways, room, the walk with a tow, the signs

## Context

The order of the work was fixed in three modules, each with its own numbers for how many people stay free. A new kind of job meant a change in all of them, one kind could keep the others waiting without end, and a pilot who did nothing kept his people.
The human (2026-12-30): each person and thing on its own state, a proper scheduler against starvation, all 50 people, and a design for the dumbest possible pilot.

## Decision

1. **What a job does is data**: `src/flight/ship/deck/crew/flows.json`, sixteen small flows of the same few steps (go, work, signal, hand, assign; call, ask, wait). The state machine pages draw the same file. A new kind is a flow, a row in `kinds.js` and where
   its people stand (`places.js`).
2. **One scheduler, the deck chief** (`schedule.js`). Two queues: NOW by rank (a crash, the crews of launch and landing, a rolling jet, one in the wires, a pilot who waits), then PLANNED by the latest moment a job can still begin. That moment never
   moves, so whatever waits long comes first: nothing starves.
3. **A job gets all its people and tools at once, or none.** The first that finds too few keeps those it will have; a smaller one may take them only if it is done before. What stands in the way of a job is as urgent as that job.
4. **A few stay out of the NOW queue** while planned work waits: one yellow shirt, three others. One tractor stays free or on standby for a landing (CV NATOPS 7.4.6); the standby team goes to whatever is urgent.
5. **Every wait has an end.** For a pilot: its own limit in the flow. For one of ours: 3 minutes for a step, 8 for a pull. Then that job alone is broken off, what hangs on the jet comes off first, its people are free, and it is tried again after 1, 2, 4 … 10 minutes;
   from the third time on HANDLER sees it (`NOT DONE: TOW 316`, `deckView.troubled`). He may put a jet first and call a FOD walk (the fact `deckFirst`).
6. **A pilot is held at STOP** until his chocks are off, and while anybody stands or walks on his next metres.
7. **All 50 people** are there: the 24 of the catapults and 26 more. **What they do while nobody needs them are jobs too** (human, 2026-12-30: "make idling a job with its own control flow"), seven kinds with a flow each: a break, a talk, looking a jet over, checking its chains, fetching something, looking out over the edge, waiting by a tractor (`pastimes.js`). They are the lane `IDLE`, below `PLANNED`: whoever is in one counts as free, a real job takes him at once and without a word, and the others in a talk go on while two are left (`leaving.js`). The chief begins one a second at the most, of the kind there are too few of, so there is always a mix. **A place is always beside something** (the island, a cold jet, a cart, a tractor, the deck's edge), worked out of the deck as it is (`lee.js`); on open deck one only walks, and to somewhere. Nobody is there for his pleasure where an aircraft goes, or beside a jet a team is called for. **No place is made for tugs**: each is parked beside something near where it was needed last, before no jet's nose. **When every tow team stands at its jet and finds no way**, it is asked who makes room, as it is while no team is out (`isAllWaiting` in `drive.js`); before, they waited for ever.
8. **The fact `deckTeams` has one kind for all of it, `change`**: a second of the deck is one change. Its values are the jobs', and `viewOf` (`state.js`) makes the picture that everything about room and ways reads.
9. **A player who stands still where he has to move** is warned on his screen after 10 and 14 minutes and removed after 15, while nobody works HANDLER (`flight-runtime/ships/deck/left-standing.js`). His time stands still while what he waits for is ours: chocks, a director's STOP, PRIFLY's
   HOLD, a catapult that does not launch, no place to park. DCS itself checks before it removes: a player, on deck, not rolling. On a ship whose file names no teams nothing of it happens.
10. **A walk under way is looked at again each second**: an aircraft that appears across it is gone round, and who stands under one gets out by the shortest way.
11. **Loudspeaker calls** belong to changes of the deck (`calls.js`), one at a time, urgent ones first. DCS's own announcements are to be off (human).

## Does this duplicate any existing or new system?

Searched in the code. `teams.js`, `services.js` and the calling of directors in `directing.js` did the same and are gone. `movers.js`, `crew-room.js`, `foot-way.js`, `tow-track.js`, `walks.js` and the signs stay and are used as they are. The jets' own machine
(`deckJets`) and the search for the next tow (`tows.js`) stay: the deck chief only decides who does it. The launch list keeps ready, catapult and "told to taxi"; nothing of it is stored again.

Two wing watchers go to the place of a towed jet that is to stand nearer than 1.5 m to another one (CV NATOPS 7.4.3).

## Not built yet

The crash crew comes when DCS says an aircraft on deck has crashed, and stays until DCS shows it no more; how long that is was not measured. `calls.js` is tested but connected to nothing: sound is DCS's half. Nothing of it was tried in DCS.
