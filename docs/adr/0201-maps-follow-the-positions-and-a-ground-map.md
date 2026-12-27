# 0201: The maps follow the Positions held, a Ground map, and a label with all its values

**Status.** Accepted (2026-12-23), after the human's second try-out of [0199](0199-several-maps-each-a-panel-of-its-own.md) and
[0200](0200-map-types-and-the-center-look.md). §1 amended by [0210](0210-a-map-from-its-own-position-top-down.md): the highest map cannot be closed. Amends 0199 §2 (which maps can be opened, and from where) and 0043 (Ground has a radar now).

## Decision

1. **A Position brings its maps** (human: "only the maps for the stations you own", and the first one opens by itself). crc-sync says which
   (`src/facility/position-maps.js`, one table by role, sent as `maps` in the Facility directory), because the client names no role: Center the
   CENTER map; Approach and PAR the APPROACH map; Local the field's GROUND map and APPROACH; Ground, Clearance Delivery and Operations the GROUND
   map; a tactical Position the TACTICAL map. The first in a Position's list opens when it is taken; a map no held Position works on closes when the
   Positions change. A map closed by hand stays closed. With no Position nothing changes. Only the PANELS panel opens a map:
   a row with a slider for each map the Positions work on, open or not (human, 2026-12-23).
   *Consequence:* no shipped Facility has a tactical Position (H204), so today nobody is offered the TACTICAL map or what only it has.
2. **The Ground map** is one airfield as EuroScope's surface radar shows it: pavement black on grey, no lines but the taxiways' centres, yellow
   aircraft turned the way they roll, a cyan trail, the label on blue for a departure and brown for an arrival. Contacts more than 3,500 ft above
   the field are not on it (2,500 ft until the control zone came, 6 below). It draws the basemap's airfield shapes until an airfield has a traced chart (0202).
3. **A surface radar** (ASDE; sensor kind `surface`, 4 NM, nothing airborne) for the Ground and Local Controller. Without it Ground's map
   would be empty: no Position on the field but Local could see a taxiing aircraft. Clearance Delivery and Operations get the map without aircraft.
4. **The Center label has what the mockup had**: the next sector and the next fix (`ahead` on each flight record, worked out by crc-sync from the
   same way ahead the automatic handoffs use), the crossing, and dashes where a value is missing when it is open. **A click on a level, heading,
   speed or fix in it opens that field where it stands**, the same editor as the Strip's. There is no exit level: an agreed exit level is an LOA's,
   and the system holds no such fact.
5. **The way on the map** (right button, added 2026-12-27): `ahead.way`, the same way ahead as places, so a direct off the route is drawn too, and an approach
   clearance as what is published: the arc, the fixes of its final, the runway, and going around the missed approach's fix. The next fix in the label is the
   approach's too, and the Strip's route line shows the approach alone. The client draws it and works out nothing. A client or a crc-sync without it goes on as before, so it is no
   new protocol.
6. **The control zone on the Ground map** (human, 2026-12-27: the tower has no map of its own). The dashed line of the radar maps, from the same
   airspaces and charts (`maps/ground-zones.js`), under the setting CTR of the Ground map. The map goes as far out as shows the zone round its airfield whole,
   whatever the panel's shape, and at least 6 NM each way; how far follows from the zone, not from a number.

## Does this duplicate an existing system?

Searched. The control zones come from the two builders the radar maps draw them with, and the zoom from the Approach map's own reckoning. The next fix and sector reuse `automation/way-ahead.js`; the editor is the Strip's `field-editor.js`; the surface radar is one more sensor
kind of `radars.js`; `map-setup.js` makes every map. `airport-surface.js` still draws the field on the other maps: there it is a small picture in a
big one, here the airfield is all there is, so the layers differ and only the basemap source is shared.
