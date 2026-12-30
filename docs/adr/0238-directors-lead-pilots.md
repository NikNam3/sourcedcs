# 0238 — Directors lead pilots over the flight deck

- Status: accepted for the simulator, 2026-12-30; nothing of it is shown in DCS yet
- Builds on 0237 (tugs and people), 0235 (ways of pilots), 0225 (launch list)
- Source: CV NATOPS 7.4.4 (directors), 7.4.4.3 (a director does not move and direct at once)

## Context

DCS has directors for players, but they are faulty in multiplayer and off on the server. The people on our deck have the gestures (taxi ahead, left, right, brakes, launch bar). Whether players see a gesture the server sets is not tested yet.

## Decision

1. A pilot who was told to taxi (`launch.told`) is led to his catapult; one who has landed is led to the first place of the plan's `landing` list he can get to, on whatever heading he arrives there.
2. His way is the one `way-out.js` finds, looked for beside the server's work (question `guide`).
3. **One director for each stretch of the way**, some 38 m. Each stands still: beyond the end of his stretch, where the pilot sees him, clear of the aircraft all along. When the stretch is passed the next one has the pilot and the first is free. A director on foot is slower than a jet that taxies, so nobody walks along.
4. What is shown is worked out each second from where the aircraft is: AHEAD, LEFT, RIGHT, STOP. STOP too while a tow comes across.
5. At the catapult the last one holds him at STOP until he is launched, and shows him first to unfold the wings (not a Tomcat), then to lower the launch bar; at a place to park for eight seconds.
6. **Nobody crosses before a led pilot** where he could be by then, and whoever stands on his way steps aside.
7. A pilot who goes elsewhere is let go, and led anew from there. Nothing depends on him following.

The job is `GUIDE` in the fact `deckTeams`, with the way and the stretches in it.

## Does this duplicate any existing or new system?

- Ways: no second search; `wayOver` is `way-out.js`'s own with one goal. `to-catapult.js` only answers whether the tanker gets there, with `way.js`; it stays.
- Who goes to which catapult and when: `deck-launch.js`, unchanged.
- Where landed jets park: `room.js` `landingRoom`, unchanged.
- People, walking, keeping clear: 0237's. Only `pilot-way.js` is new: where a led pilot may be soon, used by all of them.

## Consequences

- Tested with a pilot who sees nothing but the signals (`tests/ship-deck-directors.test.mjs`), and in the deck simulator.
- Open: the gestures in DCS; a mark over the director's head for that pilot; one who lands while the deck is still packed for a launch may be led into the passage by the island (-63/18, -78/26), and no jet gets past while he sits there; steering a player who taxies much faster than 3 m/s.
