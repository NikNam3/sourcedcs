# 0200: Map types, and a Center map that looks like EuroScope

**Status.** Accepted (2026-12-23), step 2 of 4 of `docs/superpowers/specs/2026-12-23-map-panels-design.md`; the look was approved by the human on
a mockup. Builds on [0199](0199-several-maps-each-a-panel-of-its-own.md) and [0088] (the server says per contact: ATC or tactical).

## Context

Every ATC contact was drawn as on a STARS scope, which is an approach scope. A Center works on another display.

## Decision

1. **A map has a type** (`maps/map-types.js`, data: a further type is an entry). TACTICAL is the map as it was, and what a layout from before
   becomes. CENTER draws ATC contacts as EuroScope does, APPROACH as STARS does on black. The type changes looks only, never what is shown to whom.
2. **The Center look is a palette and a text**, not a second scope: `ATC_PALETTES.CENTER` and `maps/center-label.js` on the views `atcView` already
   makes, so handoffs, point-outs, alerts and clicks are the same code. Mine is cyan (green means "another's" on STARS), another's grey, offered to
   me orange, red only for alerts and emergencies.
3. **The background is muted, the aircraft are not** (human). `maps/radar-colours.js`: a colour says what kind of line it is. A shape is an outline
   or a fill: hot is filled, hot within the hour dashed, always active outlined. My airspace is black, the rest tinted; my sector's line is no
   brighter than another's.
4. **Names are off; a tooltip gives name and limits near an area's border only**, and at a fix.
5. **A level filter never hides** my flights, what is offered to me, an alert, an emergency, an ident, or a contact without Mode C.
6. **Vector and levels are in the top bar, the other switches in the settings** (human, after the first try-out: a bar above each map was in the
   way). The top bar is EuroScope's: one row of flat cells, with the vector (0, 30, 60, 120 or 240 s of flight) and the level filter of the radar
   map last worked on, which that map keeps in its panel's parameters. The MAPS settings tab holds for every open map of a type at once. The
   airspace menu belongs to the tactical map it is opened on; its section in GENERAL is gone.
7. On a radar map a label keeps its distance from the target in pixels while zooming; on the tactical map its place on the ground, as before.
8. **A contact is one thing to the pointer** (human): a click does the same on its label and on its target, on every map, and on a Center map the
   pointer on either opens the label with all there is to read. The Approach map has the Center's colours for whose flight it is.

An area is a sector when its owner's Facility works no airport, else a control zone in class D and approach airspace otherwise: no Position is named.

[0088]: 0088-atc-scopes-draw-in-the-stars-scheme.md
