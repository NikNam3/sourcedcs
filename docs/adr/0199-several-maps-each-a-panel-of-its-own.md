# 0199: Several maps, each a panel of its own

**Status.** Accepted (2026-12-23), step 1 of 4 built. Design: `docs/superpowers/specs/2026-12-23-map-panels-design.md`.

## Context

CRC had one map that could not be closed. A controller holding Incirlik ground and Ankara Center had to zoom in and out all day. The one
map was a global (`map-handle.js`) read by 19 modules.

## Decision

1. **A map is a normal dock panel**, up to 8 at once (`maps/saved-maps.js` `MAX_MAPS`; the browser engine drops graphics contexts at about
   16). The PANELS panel opens one (which ones: ADR 0201). The first one's panel id stays `map`, so a layout saved before is restored as it was.
2. **One picture, many views.** Connection, contacts, selection and settings are single. What belongs to one map is its view
   (`maps/views.js`): the MapLibre map, label places, a drag, a measure line. `map-handle.js` is gone.
3. **Drawing goes over the open views.** What is the same on every map is built once and given to all (`setSourceData`); labels, leader
   lines and the extended centreline stand at a distance in pixels, so they are built per view.
4. **A module subscribes to the change bus once, never once per map**: the bus has no unsubscribe, and a closed map would stay on it.
5. **The place and zoom of a map are in its panel's parameters**, which the dock layout saves.
6. **The sign-on map lies over the whole dock**, so signing on needs no open map.

## Consequences

- With no map open everything else works; `lastUsedView()` is then null, and every caller must expect that.
- A new thing drawn on the map takes a `map` or `view` parameter. There is no "the map" to import.
- The scope lists, the airspace menu and the display settings are still shared by all maps. Step 2 gives each map its own.
