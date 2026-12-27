# ADR 0224: The ship is steered

Date: 2026-12-27 · Status: accepted (branch `carrier-facsfac`) · Design §5, 5a, 8a; state page machines H, S, F; builds on ADR 0221 (the route) and 0223 (what is measured)

## Decision

1. **A ship is steered only if her facility file has `steering`** (`crc-sync/src/facility/schema-ship-steering.js`), and DCS is told only with `"orders": true`.
   No shipped file has either. With `orders: false` everything is worked out and shown.
2. **A ship is ordered only while she is alone in her DCS group.** An order in DCS moves the whole group. The Lua checks it at every order; a ship that
   shares her group is left alone and the log says so once. So the squadron's present carrier group is never touched, and a mission for this needs each
   ship in a group of her own.
3. **One queue of orders to DCS** (`src/dcs-orders.js`), taken out of the traffic's code, for aircraft and ships: 3 open at most, and a ship leaves the last place free.
4. **What somebody ordered is a fact; the route is not.** `shipOrder`: who steers (`TRACK_CONTROL`, `MANUAL` with course, speed and why), formation, stations,
   plane guard. `ownFormations`: the ones BRIDGE keeps, which live on into the next mission. The route is worked out from the air plan and kept in
   `state/ship-routes.json`, only so that a restart does not change a final bearing that pilots were told. A file that cannot be used is ignored with a
   warning: nothing in it is anybody's decision. That is the one exception to the strict `state/` (ADR 0095).
5. **A new route only when something changed** (`ships/steering/route-keeper.js`): windows, wind, least wind, sea, who steers; or she is 0.5 NM off it. Lost or
   unfit while a window runs, the leg is the course she sails. So neither a restart nor a jump of the clock turns her under an open deck.
6. **Unknown stays unknown.** Without wind, terrain or airspace she keeps the route she has. Without a route she gets no order.
7. **The system takes and gives the helm** (H4, H5): a jet holds her within 15 minutes of the edge of her sea, or there is no track at all: MANUAL with the reason,
   course and speed as they are. Back by herself once BRIDGE is empty, no jet is coming, the deck is closed and there is a way.
8. **The final bearing comes from the plan** until she is on the leg, then from what she sails; by hand only from what she sails.

## Words

`HELM 020/18 [CFM]`, `X HELM`, `FORM`, `STN`, `GUARD`, `X GUARD`, `SAVE`, `X SAVE` (`docs/strip-commands.md`). Courses true, as in the approved mockups.

## Ours, without a source

- A course by hand ends five minutes after BRIDGE was left empty: else she would sail onto the coast. The state page has it for H4 only.
- By hand the escorts stay laid out on the course for flying of before.
- If crc-sync stops, the ships sail on for up to two hours; with the deck open straight on, to where the leg must end.

## Not done

Tested against a DCS that is made up (`tests/helpers/fake-dcs-ships.js`, after the measurements of 2026-12-25), not in DCS. Planning takes about 0.05 s on the event loop,
a new sea chart 0.3 s; what the radio relay hears of it is to be listened to before it goes live.

## After the review (2026-12-27)

- A running window alone no longer holds her on the course she happens to sail: she stays when that course gives the jets their wind, else she sails into the wind. So she comes back after HELM, and to a second leg when the first was too short for the window.
- A jet on its way down holds her on a leg, not on her way to it. A jet that comes down early met a ship that never turned into the wind.
- The leg locked before a recovery is remembered through a course by hand. Given back under a jet she sails straight on.
- MARSHAL gets a planned bearing, and the system takes or gives back the helm, only while DCS takes her orders. The route is still shown.
- Left: a ship without `orders` is planned again whenever she is off the route (18 times in an hour).
