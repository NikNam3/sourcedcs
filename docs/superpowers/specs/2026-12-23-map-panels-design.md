# Several maps, a real Center look and an own ground map

**Status.** Approved 2026-12-23. Built: parts 1 to 3 (ADR 0199 to 0202). Not built: part 4 (the traced LTAG ground chart and drawing an AIRFIELD chart), and the COLOURS tab as a registered one. The published files are kept outside the repo, not in it (ADR 0202 §5). The look was approved on the mockup
(https://claude.ai/artifact/NwgrMy2gfbxzNk5Sv1DC2U, private; source `/home/nklx/dev/personal/scratch/map-mockup/`).
"**(human)**" was decided by the human, "**(my call)**" is proposed here.

## 1. Intent

A controller who holds Incirlik ground and Ankara Center zooms in and out all day, because CRC has one map. That map also
draws a Center like an approach scope, shows OpenStreetMap as the airfield, and leaves out most of the airspace.

**Goals**
1. The map is a normal panel: it can be closed, and several can be open at once **(human)**.
2. Four map types: **Center** (EuroScope look), **Approach** (STARS, as today), **Ground** (one airfield), **Tactical** (today's map).
3. The published airspace is there: TMAs, control zones, P, R and D areas, training areas, airways, navaids **(human)**.
4. Incirlik's ground map is traced from DCS itself, in a format that takes any other airfield or traced data **(human)**.
5. Each map remembers its own view; the settings menu holds the defaults per map type **(human)**.

**Non-goals**: settings stored with the account on the server (later; per PC for now); stand assignment; SIDs and STARs; minimum
vectoring altitudes; pop-out windows on a second screen; a light theme for the new types.

**Anti-goals**: a second connection or a second picture per map; map code that names a Position or an airfield; two records of one area;
a controller finding a different map after the update than before it.

## 2. Approaches

**Several maps**
- **A (picked, my call): one picture, many views.** Socket, contacts, selection and settings stay single. Everything that touches MapLibre
  becomes a view, made once per panel. Cost: about 20 files that today share one global `map` change.
- B: each map is a page of its own (iframe). Little change inside, but every map opens its own `/feed` session, and a selection in
  one is unknown in the other.
- C: today's map stays, with a small separate ground panel beside it. Cheapest, but Center plus Approach stays impossible.

**Where the traced and published lines live**
- **A (picked, human): the SOT, one GeoJSON record each.** A correction needs no CRC release.
- B: files inside crc-desktop. Simple, but every correction is a release, and crc-sync's taxiway alert cannot read them.

## 3. Behaviour

### 3.1 Maps as panels
- `+ Map` in the top bar offers the four types, and Ground once per airfield that has a chart. Every map has a normal close button.
- With no map open the dock works on; `+ Map` brings one back.
- The selected aircraft is the same on every map. Zoom, centre, label positions, measuring and the switches belong to one map.
- The sign-on map lies over the map panel today. It moves over the whole dock **(my call)**, so that signing on works with no map open.
- At most 8 maps **(my call)**: the browser engine starts dropping graphics contexts at about 16.
- **After the update the saved layout's map opens as Tactical, drawn exactly as today.** Nobody has to do anything.

### 3.2 What each type draws
crc-sync still decides per contact whether it is drawn as ATC or tactical (`scheme`). The type only chooses how an ATC contact looks.

| | Center | Approach | Ground | Tactical |
|---|---|---|---|---|
| ATC contact | diamond, vector, dots, EuroScope label | STARS disc and data block | aircraft shape turned to its heading, trail | as today |
| Background | own airspace black, the rest tinted | the same | black, traced airfield | basemap, as today |
| Mine / others | cyan / grey | white / green | by departure or arrival | as today |

**Center label.** Others: callsign, level. Mine: callsign, sector, type; level with trend, next point, speed, destination; assigned levels.
An offered handoff is orange.

### 3.3 Colours: one rule each **(human)**
- Aircraft and labels are in full colour. The map behind them is muted.
- A colour says what kind of line it is: grey sectors, dashed grey control zones, olive TMAs, purple P/R/D and training areas, blue water.
- A shape is an outline **or** a fill, never both. Hot is filled, soon hot is dashed, permanent is outlined.
- The own sector's boundary is drawn like every other sector's, never brighter.
- All lines have one width. Borders are off by default.
- Names are off by default. A tooltip gives name and limits **near an area's border only**, and at a fix or navaid.
- Red stays for emergencies and alerts.

### 3.4 Ground
Pavement, runways, taxiway centrelines, holding positions, buildings, names; stands with DCS's parking numbers. Blue label: departure.
Brown: arrival. The aircraft are those crc-sync already sends; the map adds no knowledge of its own.

### 3.5 Settings
- A map's own view (type, airfield, centre, zoom, switches, vector, history, altitude filter) is saved in the dock layout, per panel.
- The settings menu gets a MAPS tab with the defaults per type; "Save as default" on a map copies its view there.
- The settings registry learns a colour field, so the hand-built COLOURS tab becomes a registered one.
- Today's airspace menu choices move into the first map; there is no second place for them.

## 4. Data

### 4.1 A new SOT domain `charts`
`charts.all`, one record per chart, key `<theater>/<name>` (`Syria/LTAG`), sender `admin`:
`{ kind, source, cycle, geojson }`. `kind` is `AIRFIELD`, `AIRSPACE` or `AIRWAYS`; new kinds are added there. `geojson` is a plain
FeatureCollection. Each feature has `type`, `name` and its own `source`, since one airfield mixes DCS, OSM and hand-traced shapes.
Airfield feature types use the names of the aerodrome mapping standard (AMDB): `RunwayElement`, `TaxiwayElement`, `ApronElement`,
`TaxiwayGuidanceLine`, `TaxiwayHoldingPosition`, `ParkingStandLocation`, `VerticalPolygonalStructure`.

The files are kept in the repo (`sot/tools/charts/`) and put by a hand-run import. crc-sync reads them at start and at mission load
and serves them over HTTP after login, as it does the terrain grid. No chart: the Ground type is not offered for that field.

### 4.2 What goes where

| Data | Home | Why |
|---|---|---|
| P, R, D and training areas | `airspaces.all` (exists) | they must become hot by a booking, and prohibited ones already warn on the strip |
| TMA or control zone with a Position | `airspaces.all`, `JURISDICTION` (exists) | it decides who receives a handoff |
| TMA or control zone nobody can sign on to | `charts`, `AIRSPACE` | `airspaces` refuses one without an owner, and an invented owner would receive handoffs |
| Navaids | `points.all` (exists) with a new field `navaid` | they are names a route may use, like the waypoints |
| Airways | `charts`, `AIRWAYS` | only drawn; nothing reads them |

`airspaces` has no type for a danger area: `DANGER` is added, bookable **(my call)**. An airspace code needs a dash before a digit
(`LTD-13`); the maps show the published form.

### 4.3 The Incirlik trace
1. DCS's ground type every 5 m, its runway and its parking spots, from a small mission of its own
   (`/home/nklx/dev/personal/dcs-surface/mission/`).
2. DCS says only "paved", so runway, taxiways and aprons are drawn by hand over that picture. Names come from OSM and the AIP.
3. Check: every traced pavement edge within 10 m of DCS's, every parking spot on an apron.

## 5. Does this duplicate any existing or new system?

Searched in the code on 2026-12-23.

| New piece | What exists | Result |
|---|---|---|
| Map views | `map-handle.js`, one global `map`, read by 19 files | replaced, not kept beside it |
| Second MapLibre | `panels/sign-on/map.js` has its own | stays: it picks Positions and shows no traffic |
| `charts` airspace | `airspaces.all` | only what that refuses. A code in both is an import error |
| `charts` airways | `airspaces` `ROUTE`, `routes.stereo` | separate: those are military corridors and filed routes |
| Airfield chart | the facility file's `taxiways` (empty), read by the TWY LDG alert (ADR 0186) | the alert reads the chart; the `taxiways` key goes |
| Airfield chart | `airport-surface.js`, the basemap's airfield layers | stays for Tactical only |
| Sampling mission | `npm run terrain:surface` | same grid. The mission is a one-off for a PC without DCS-gRPC, and stays out of the repo |
| Settings per map | `settings.js`, `settings-registry.js`, dockview's saved layout | extended; `settings.airspaceMenu` goes |
| Layer switches | `airspace-layer-menu.js` | its pure rules are kept and get one menu state per map |

Between the new pieces: a chart is what is drawn, a map type is how, and a view's settings are which of it.

## 6. Module layout (crc-desktop `app/public/js/maps/`)

- `map-view.js`: one map in one container: creates, resizes, removes. `map-registry.js`: which are open.
- `map-types.js`: the four types as data: layers, switches, defaults. A fifth type is an entry here.
- `layers/`: one file per layer, each `create(view)` with `draw()` and `remove()`: sectors, airspace, points, airways, water, tracks, alerts.
- `symbols/{center,stars,ground,tactical}.js` and `labels/`: how a contact looks.
- `view-settings.js`: a view's saved state, checked on load. `map-toolbar.js`: the switches. `border-tooltip.js`.

`geojson.js` (865 lines) and `dock.js` (792) are split where this work touches them. The rules on import cycles and globals stay.

## 7. Order

Four plans, each usable by itself:
1. **Several maps.** Views, close button, `+ Map`, saved per panel, the sign-on map over the dock. Looks as today.
2. **Center look.** Type, symbols, labels, colours, settings tab, border tooltip.
3. **Airspace.** `charts`, `DANGER`, navaids, the Turkish data, the layers.
4. **Ground.** The LTAG trace, the Ground type, the taxiway alert's new source.

The trace needs no code and can happen at any time before 4.

## 8. Risks

- **Closing maps leaks memory** unless every listener goes with its view. Test: open and close 30 times, then count listeners and contexts.
- **Speed.** Contacts are redrawn twice a second per map. Measured with 3 maps and 200 contacts at the end of plan 1, before more is built.
- **Browser tests** reach the one map by name in about 9 files; they move to a helper in plan 1.
- **openAIP's licence** is non-commercial with a link; the link stays on every map that shows its data.

- **Size.** The SOT refuses a change over 100 KB (`express.json()` without a limit, `sot/src/routes/domains.ts`). The `charts` item gets a limit
  of its own, 2 MB **(my call)**; every other item keeps today's.

## 9. Testing

Unit tests for the pure parts (types, view settings, features, border distance, chart checks in the SOT). A Playwright spec for:
two maps with one selection; close and reopen; a layout saved before the update. Screenshots of each type against the mockup.

## 10. Open

A published R or D area that is always active is only outlined and gives no warning unless somebody books it; prohibited areas do warn.
Should permanent R and D areas warn too? Recommendation: yes, as a "permanent" mark on the area. Answer (human, 2026-12-23): no, this round is only the UI; they are drawn and nothing more.

**For later (human, 2026-12-23: "we might want to look at that later"): strip warnings for published areas.**
- Should R and D areas that are active at all times warn on the strip, as hot and prohibited areas do? Nobody can let a flight into one today
  (no using or controlling Position), so an allowed flight would keep the warning.
- A prohibited area warns at every altitude, not only between its limits (`crc-sync/src/alerts/airspace-probe.js` `activeAt`). With the real data
  `LTP-6` (Ankara, surface to 5,000 ft) would warn a flight at FL350.
