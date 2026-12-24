# 0210: A map from its own Position's view, top down

**Status.** Accepted (2026-12-24, human). Amends [0201](0201-maps-follow-the-positions-and-a-ground-map.md) §1 (the highest map cannot be closed) and the colours of 0200.
The rule is `crc-desktop/app/public/js/maps/top-down.js`.

## Context

One controller often holds several Positions. Every map drew every flight of theirs in the same cyan with a full label, so a Center map showed an Approach's
flight as a Center's own, and the same flight stood in full on three maps.

## Decision

1. **A flight is worked on its own Position's map**: the airfield's Ground map, its approach control's Approach map, the Center map (one for all sectors).
   **While that map cannot be seen, the next higher one that can takes it over**, and only that one. Closed and behind another tab are the same. Never a lower
   map, and never another Facility's.
2. **The map of the highest Position held stays**: it opens with the Position, its tab has no close button and its row in PANELS cannot be switched off (one of
   several copies can go). Two approaches without a Center each keep theirs. Behind a tab, that tab turns orange while a handoff or point-out waits unseen.
3. **Colours on a Center or Approach map**: cyan is the map's own Position's; teal is another of my Positions', in full where this map has taken it over and
   short where it has not; grey is somebody else's. Ground and tactical maps draw every flight of mine alike, as before.
4. **An offer shows on the map its receiver is worked on**, and on no other. Between two of my own Positions there is none to show: the server grants it at
   once (DES-STATE-MODEL §11), so the flight turns cyan on the one map and teal on the other.
5. **The ground, taken over, is the Ground map**: from zoom 13, with an airfield in sight whose ground traffic it works, a Center or Approach map is drawn by the
   Ground map's own code. Further out aircraft on the ground are strips only.
   **An Approach map, taken over, brings its picture** (amended 2026-12-24, human): with its radar in sight and zoomed in
   at least to the Approach map's own furthest view (`zoom-limits.js`), the Center map also draws the
   airspace, minimum altitudes, points and final that the Approach map's switches have on (`approach-look.js`). Its runway box shows at every zoom.
6. **`V` behind the callsign** of a flight under VFR or special VFR; IFR has no mark.
7. **A route is asked for per aircraft and per map**: a right click on the target or label shows or hides it, a right click beside every contact clears that
   map's. It starts at the aircraft, shows only what is left to fly, in the label's colour, each fix with its time and the miles to it. Selecting a strip draws
   no route any more. It replaces the purple line, which stood on every map (human).
8. **A selected strip is unselected** by a second click on it, or a click on the map beside every contact. Esc in the empty command line still does it.
9. **The runway box is away while it is empty**, but for its `ARR ON` key while the arrival alerts are off.

## Does this duplicate an existing system?

| New | Exists | Why |
|---|---|---|
| `top-down.js` | `position-maps.js` says which maps a Position works on, `map-types.js` which types there are | reads both; the order is one number in the type table |
| `ground-look.js` | the Ground map (`ground-map.js`, `ground-layers.js`, `ground-traffic.js`) | holds no drawing of its own: it switches the view to those |
| `map-tabs.js` | nothing marks a tab | what waits is `atc-relation.js`'s |
| state `ASIDE` | `contact-state.js` | one row of its table |
| the route | `route-times.js`, the line of the selected strip | the first is reused, the second removed (`routeLine`, `selectedRoute`) |

## Consequences

- Nothing on the wire changes: which maps are visible is the client's own.
- A Position with several airfields hands over all its flights while one of their Ground maps cannot be seen: the server does not say per flight which field.
