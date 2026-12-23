# Several maps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (no subagents: the
> human's standing rule). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the map is a normal dock panel: closable, up to 8 open at once, each remembering its own place and zoom. It looks as today.

**Architecture:** a leaf registry (`maps/views.js`) holds the open map views. Drawing functions take a `view` or go over `readyViews()`;
the global `map` is gone. Change-bus subscriptions stay one per module, never one per map (the bus has no unsubscribe).

**Tech Stack:** native ES modules, MapLibre GL 3.6.2, dockview-core 5.1.0, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-map-panels-design.md` (§3.1, §6, §7 step 1, §8)

## Global Constraints

- At most 8 maps. The first map's panel id stays `map`; the next are `map-2` … `map-8`, the lowest free one.
- A layout saved before the update restores its map as it was, now with a close button.
- No import cycle (`LARGEST_CYCLE_MAX` 0), no `window.*` global, one job per file, under about 300 lines.
- No wire change, so no protocol bump. No map types yet: they are plan 2.

## Review Focus

1. The last map is closed, then data keeps arriving: nothing throws, and `+ Map` brings a map back with the current picture.
2. A map is closed while a label is dragged or a line is measured: the other maps work on.
3. A map opened long after login has the airports, drawings, airspaces and tracks at once, not only after the next message.
4. A saved view with nonsense in it (NaN, strings, zoom 99) falls back to the default view.
5. Signing on with no map open works, and opens no error.

---

### Task 1: The registry and what is saved

**Files:** Create `crc-desktop/app/public/js/maps/{views,saved-maps,zoom-limits}.js`; Test `crc-desktop/tests/map-views.test.mjs`

**Interfaces (produces):**
- `views.js`: `createView({ id, container, map }) -> view` with `{ id, container, map, ready:false, labelOffsets:Map, labelBoxes:Map,
  drag:null, measure:null }`; `addView(view)`, `removeView(view)`, `readyViews()`, `useView(view)`, `lastUsedView() -> view|null` (the last
  used ready one, else the first), `setSourceData(source, data)` (every ready view that has the source), `forgetLabel(trackId)`,
  `forgetLabels()`
- `saved-maps.js`: `MAX_MAPS = 8`, `isMapId(id)`, `nextMapId(openIds) -> id|null`, `mapTitle(id)` (`MAP`, `MAP 2`),
  `cleanPlace(raw) -> { center:[lon,lat], zoom }|null`, `migrateMapPanels(layout)` (drops `tabComponent: 'no-close'`, sets the title)
- `zoom-limits.js`: `updateZoomLimits(view)`

- [ ] Tests: ids fill the lowest gap and stop at 8; `cleanPlace` refuses NaN, strings, latitude 91, zoom 99; an old layout's map loses
  `no-close` and nothing else changes; `lastUsedView` after its view is removed is another ready one; `setSourceData` skips a view that is
  not ready
- [ ] Run, see them fail; write the three files; run, see them pass

### Task 2: Every drawing module takes a view

**Files:** Modify `map-setup.js`, `map-interactions.js`, `map-layers-{overlays,tracks,gestures}.js`, `map-style.js`, `icons.js`,
`elevation.js`, `alerts-layer.js`, `atpa-layer.js`, `airspace-layer.js`, `published-points-layer.js`, `atc-scope.js`, `geojson.js`, `app.js`,
`picture.js`, `panels/{topbar,settings-panel}.js`, `scope-lists/{index,list-frame}.js`; Delete `map-handle.js`

**Interfaces (produces):** `openMapView({ id, container, place, onPlace }) -> { resize(), close() }` in `map-setup.js`

- [ ] `buildLabels(view)`, `buildLeaders(view)` and the extended centreline are per view; every other builder runs once per redraw and
  goes to all views
- [ ] The existing unit tests that used `_setMap` use `addView(createView(...))`; all of `npm test` passes; the exports fixture is re-recorded

### Task 3: The dock

**Files:** Create `maps/map-panel.js`; Modify `dock.js`, `dock-handle.js`, `index.html`, `css/{layout,overlays,sign-on,topbar}.css`,
`panels/sign-on/start.js`; Test: Create `crc-desktop/e2e/several-maps.spec.js`

- [ ] `REQUIRED_PANELS`, the `no-close` tab and the hard-coded `referencePanel: 'map'` go; a panel is placed beside the first open map, or at
  the edge of the grid when there is none
- [ ] `+ MAP` in the top bar; disabled at 8
- [ ] The sign-on map is mounted in `#dock-root`, over every panel
- [ ] Playwright: open a second map, both show the track, one selection; close both, data arrives, reopen; reload restores two places; an
  old layout restores; 30 open/close rounds leave one WebGL context per open map

### Task 4: Check

- [ ] `npm test`, the e2e specs, crc-sync's parity tests; speed with 3 maps and 200 contacts; screenshots; ADR 0199; the README and CLAUDE.md
  lines that say the map cannot be closed or name `map-handle.js`
