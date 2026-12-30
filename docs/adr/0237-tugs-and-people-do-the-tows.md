# ADR 0237: Tugs and people do the tows of a flight deck

Date: 2026-12-30 · Status: proposed · builds on ADR 0227 (the flight deck), 0229 (cold jets roll), 0233 and 0235 (tows)

## Context

Jets of the air wing rolled by themselves, as many at once as had a way. On a carrier each tow takes a tractor and a team, and both are few (CV NATOPS 7.4.3, 7.4.6). The human wants a fixed number of tugs and people who have to get to the work
(2026-12-30): five tugs, one of them always standing by, teams formed as they are needed, everything with a state of its own. Nobody may go through anybody, or under a wing: DCS has no contact between them, a wing would go through him.

## Decision

1. **A ship's file may name `deckPlan.teams: { "tugs": 5 }`** (2 to what the deck plan has room for). Without it nothing changes: jets roll by themselves. No facility file names it yet.
2. **The people are those of her catapults**: 24, six for each, two yellow shirts, two white, two green. DCS makes no more that walk. A catapult that launches keeps its six; with all four launching no jet is towed.
3. **The fact `deckTeams`** (ship, written by the world) has each tug and person: where it is, its way and when it set out; and a job for each jet that is towed: `CALLED` → `ATTACHING` → `UNCHAINING` → `READY` → `TOWING` → `SECURING`, the order of NATOPS
   7.4.3. The jet's own states stay as they are; it starts only when its team is `READY`.
4. **Teams are dynamic**: the nearest tug that gets there, one yellow shirt who directs, two handlers. One tug stays free. A team is called only to a jet that has a way.
5. **Room is measured by the aircraft's true outlines**, wings and tail: 0.6 m from a person's middle, 1.9 m from a tug's. Ways are looked for with the time in them: where a tow will be, and the others. Who is come upon by a tow all the same gets
   another way. A tow waits for whoever is on its next metres, and does not begin over somebody at work.
6. **The team walks with the jet** on a track worked out once for each way: at walking pace, round the jet and round what stands there, never into a pocket between parked jets it could not leave.
7. **Who has nothing to do** waits by the last jet for 20 s, then goes to the shelter ahead of the island or behind it; tugs stand along the island.
8. **One that landed gets fuel, then weapons** (`needs` of the fact), where it stands, once no jet waits for a tow: two people beside it for the fuel; for the weapons two who push one of two carts to it and back. Never both at once. The times are
   ours. DCS arms and fuels a player's jet itself: this is what is seen on deck, and no jet waits for it.
9. **The deck never stops for want of a team**: where nobody gets to a jet for two minutes and nothing else moves, it is pushed by hand.
10. **While the landing area is not CLOSED** a yellow shirt and two hook runners stand outside the foul line and two LSOs on their platform. They go when it is prepared (FOUL): once it is READY nobody crosses it.
11. **A pilot who stays in the jet** where he was led gets fuel there with the engines on ("pump"), before any other jet; weapons wait until the engines are off. When he is told to taxi, or moves away, the people let go.
12. **The tug counts**: no way leads it into a parked jet, a tow that is held, or a weapons cart, but for the last 10 m at each end; a tow is held before its tug runs into another that is held. The ground of the carts is kept clear of parked
    jets, where the file names teams.
13. **No tow goes on for ever**: it is broken off after two minutes blocked, 200 s at one place, or 15 minutes to one goal however much it moves (two ways that are each blocked further on had made one go to and fro without end).

## Does this duplicate any existing or new system?

Searched in `crc-sync/src`. Jets' ways (`way.js`, `way-search.js`) have headings and curves and no time in them; people need the reverse, so `foot-way.js` is separate; both share `geometry.js` and `outline.js`. Holding a tow is still `rolling.js`
alone. There is no second list of tows: a job hangs on the jet of `deckJets`. DCS's own crew task for a launch stays DCS's.

## Consequences

- A respot takes longer than with unlimited tows. The time a respot is thought to take counts the tugs.
- No client is sent the fact (`isServerOnly`): it changes every second. What a panel shows of it comes with a view of its own, later.
- Teams, directors and those who fuel or arm are looked for in the thinker's thread (questions `team`, `guide`, `service`): in the server's own thread a respot takes some 10 ms a second (mean), seldom over 100. It had been 57, and the server relays the radio.
- A respot with five tugs takes about 35 to 50 minutes on the ship; with tows alone it was 7 to 8.
- A change of `deckTeams` alone is not kept for undo and not in the history, and is saved at most every 10 s or with the next other change: a restart may put people back by 10 s.
- Not in it yet: people on the ground in DCS (nothing is shown there). Directors for players are ADR 0238.
- The crew in the hangar has no limit. A tug on its bar may come nearer than 1.9 m to a parked jet for a moment in a tight turn.
