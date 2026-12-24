# 0211: One settings panel, in the controller's order

**Status.** Accepted (2026-12-24, human). The mockup is `docs/mockups/settings.html`. Amends [0201](0201-maps-follow-the-positions-and-a-ground-map.md) (the
maps' settings) and [0208](0208-one-stylesheet-for-the-colours.md) (the themes); replaces the airspace layer menu of 0183 and the black ATC scope's switch.

## Context

Settings stood in five places: the panel's tabs GENERAL, COLORS, RADAR and TOOLS, a menu `Airspaces` and a menu `Lists` on the map, SETUP in the RADIO panel.
The tactical map had settings code of its own beside the other maps'. Many switches changed something nobody changes, or the same thing twice.

## Decision

1. **A setting is in the SETTINGS panel and nowhere else** (human). The radio-only window has no such panel and keeps SETUP.
2. **Four tabs**: DISPLAY (MAPS, the panels' own such as PAR, THEME), RADIO, MISSION (the bullseyes), and SERVER apart, as nobody needs it in a session.
3. **The tactical map is a type of map like the others**: one table, a column per type, a row per setting. An empty cell means that type has no such setting; OFF
   is a button with an outline. A changed column gets a way back to what was delivered.
4. **A button says its value**; a click goes one on, a right click one back (`value-button.js`).
5. **One theme out of four** (Grey, Black, Light, White) instead of two switches. The IFF, emergency, fix and cursor colours are fixed (`colours.js`).
6. **Gone**: single airspaces switched on and off, the closest-point marker, the scope's own black switch, declutter limits, trail length, colours by coalition.
7. **The altitude calculator and RADIO ONLY are in PANELS**: neither is a setting.
8. **Saved settings are taken over once** (`settings-migrate.js`), and the old keys go.

## Consequences

- On the tactical map Fixes start OFF, and that hides the mission's points too; one switch for a fix, wherever it comes from. History is at most 5 dots, and
  there is no extended centreline.
- A cold restricted or danger area is on no map; `shownAs` (`maps/radar-features.js`) is the one rule for every type.
- An empty list on the scope is not drawn, so it can be placed only while it has a row.

## Does this duplicate an existing system?

| New | Exists | Why |
|---|---|---|
| `panels/settings/` | `settings-registry.js` | reads it; a panel still registers its own tab |
| the tactical column | `map-types.js`, `map-settings.js` | an entry there; `airspace-layer-menu.js` is removed |
| the RADIO tab | `radio/radio-setup.js` | the same setup, shown here |
| `value-button.js` | the `.toggle` switch | that one stays in PANELS, where a row opens a panel |
