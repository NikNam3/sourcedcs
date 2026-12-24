# Minimum vectoring altitudes on the maps

**Status.** Step 1 built 2026-12-24 (ADR 0209). The chart turned out to have 16 sectors, not 17: no line is drawn on R-268 between 12 and 18 NM, so the two
`3000` are one. The map panels design had left MVAs out as a non-goal
(`docs/superpowers/specs/2026-12-23-map-panels-design.md` §1); the human now asked for them.

**In short.** Incirlik's real chart is published, and it fits DCS's terrain. Import it as a drawn chart (the SOT's `charts`, ADR 0202), show it
on Approach maps, and leave the low altitude alert on the terrain it uses now. A Center has no published chart that we found; its
minimum IFR altitudes (MIA) would have to be made from DCS's terrain, as a second step.

Marks: **[read]** the source itself was read for this document; **[second hand]** seen only in a search result or an index;
**[not verified]** believed, no source read.

## 1. What the rules say

### 1.1 Using it

| Rule | Source |
|---|---|
| MVA: the lowest MSL altitude at which an IFR aircraft is vectored by a radar controller, except as authorized for radar approaches, departures and missed approaches. May be below the MEA | P/CG, MINIMUM VECTORING ALTITUDE [read] |
| Vector IFR aircraft at or above the MVA **or the minimum IFR altitude (MIA)**. A VFR aircraft not at an altitude ATC assigned may be vectored at any altitude | JO 7110.65 5-6-1 [read] |
| Exceptions, terminal, as facility directives say: a departure or missed approach climbing past a prominent obstacle **shown on the scope**, 3 miles away; no prominent obstacle within 10 NM of the runway end and an uninterrupted climb to the MVA within 10 NM; a diverse vector area; a radar SID | 5-6-3 [read] |
| Without a published MOCA, an altitude below the MEA must be at or above the MVA or MIA | 4-5-6 [read] |
| The safety alert names it: "The MEA/MVA/MOCA/MIA in your area is (altitude)" | 2-1-6 [read] |
| A Center uses MIA charts. "Applicable portions of the facility's MIA chart must be displayed at each low altitude sector"; the manager decides how | JO 7210.37H j.1, j.2 [read; edition J of 2023 exists and was not read] |

So an MVA is for a terminal (approach) facility and an MIA for a Center. It is one idea with two charts, and the maps should not mix them.

### 1.2 Making the chart

| | FAA terminal (MVA) | FAA Center (MIA) | ICAO |
|---|---|---|---|
| Obstacle clearance | 1,000 ft; 2,000 ft in designated mountainous areas, reducible to not less than 1,000 with approval | the same; terrain reductions of 500 ft (eastern) or 300 ft (western mountains) | 300 m (984 ft) everywhere |
| Buffer round each sector | 3 NM within 40 NM of the antenna (60 NM with a reinforced MSSR), else 5 NM; multi-sensor 5 NM | 5 NM | 3 NM up to 20 NM from the antenna, 5 NM beyond |
| Terrain additive | 200 ft assumed obstacle (AAO), except round the airports and where the full 2,000 ft is used | the same | none stated there |
| Altitude | the 100 ft step that clears everything. Rounding down (xx49 or less) **not outside the contiguous US** | the same | corrected for cold temperature. The UK rounds up to 100 ft |
| Controlled airspace | at least 300 ft above its floor, never below the floor. A lower obstacle-only altitude may be added, marked `*` | the same, `90*70` | |
| Sector shape | free: bearings, arcs, lines. An obstacle may get a small sector of its own | free | free, "simplicity and safety" |
| Sources, all [read] | 8260.3G 11-3-1 to 11-3-6; JO 7210.3 3-8-1, 3-8-2; 8260.19K 2-11-5, 3-7 | JO 7210.37H 6 d to f | Doc 8168 Vol II (2020), Part II Section 2, 6.2.3; CAP 777 ch. 2 |

- Each sector counts the obstacles in its neighbours' edge, so the altitude at a point already covers everything within 3 or 5 NM of it.
- MVAs do not consider radar coverage (7210.3 3-8-2 note), and the chart must reach past the approach airspace by "an appropriate buffer" (3-8-1).
- **Which mountains are "designated"** is a US list (14 CFR 95 subpart B). ICAO's test can be computed: terrain changing by more than 900 m within 10 NM (Doc 8168 Vol II, definitions [read]).
- **Türkiye** follows ICAO: 1,000 ft above terrain within 3 NM of the aircraft up to 20 NM from the antenna, beyond that by the radar's performance; charted radar altitudes may replace the MEA (AIP ENR 1.6, 3 d and 9 [read]). In the Adana MTMA radar separation is 5 NM (4.2).
- **Cyprus**: its own criteria were not found. EU rules want the chart to be in the AIP where one is made [second hand].

## 2. What is published for our maps

| State | What there is | Form | Verified? |
|---|---|---|---|
| **Türkiye** | `Minimum Radar Vectoring Altitude Chart` for 22 aerodromes by ENR 1.6 §9. **LTAG has one.** LTAC, LTAN, LTAP, LTAT, LTAU and LTCC were downloaded too. LTAF, LTDA, LTAJ and LTDB have none: Incirlik's covers Adana and Çukurova | one page PDF, the drawing is a picture: **no text, no coordinates** | [read] |
| **Cyprus** | a chart index lists an `ATC Surveillance Minimum Altitude` chart for LCLK | not opened | [second hand] |
| **Israel** | the same index lists one for LLBG | not opened | [second hand] |
| **Jordan** | none in that index for OJAI; the AIP's server did not answer | | [second hand] |
| **Lebanon** | none: "Radar vectoring charts are not published" (AIP AD 2.22 of OLBA, a copy) | | [read, a copy] |
| **Georgia** (Caucasus) | the best: a country-wide **en-route** chart (ENR 6.15, flight levels per sector) and UGKO's with its **sector coordinates as a page** | PDF, vector text | [read: ENR 6.15 of 2024, UGKO's chart list] |
| Syria, Iraq, Greece | not looked for | | |

**Terms of use.** Türkiye's GEN 3.1 has no copyright or licence sentence; 3.8 says other parties pay for the publications, while the website gives them
away [read]. That is not a licence. Georgia's pages carry "© Sakaeronavigatsia". Cyprus's and Israel's terms were not read. The rule we
have already covers this: **no published data in the repo** (ADR 0193 §6, 0202 §5). The chart goes from the maintainer's machine into the SOT.

### 2.1 Incirlik's chart

AD 2 LTAG MRVC, 16 MAY 24 (AIRAC AMDT 04/24), "RAPCON", origin USAF June 2015. Source:
`https://dhmi.gov.tr/AIPDocuments/LT_AD_2_LTAG_MRVC_en.pdf`.

- 17 sectors out to 60 NM, from 2,200 ft (the plain and the sea to the south) to 14,400 ft (Aladağlar). The approach airspace is 50 NM, so 10 NM is the buffer.
- Every edge but three corners is an arc or a radial **with its number printed**, so the chart can be typed in exactly instead of traced.
- The radials are magnetic with the chart's own variation, **4.0° E of 2013**. Measured on the drawing, R-268 runs at 272° true. The variation of the mission's
  date must not be used on them.
- The centre is not printed. Fitted to the arcs and the edge ticks it is **37.00 N 035.41 E**, about 1 NM west of the aerodrome reference point (so not
  the TACAN), good to about 0.3 NM. The antenna's real position is worth asking for.
- The floor of 2,200 ft over open sea comes from the airspace: the Adana MTMA starts at 2,000 ft AMSL (ENR 2.1).

## 3. DCS's terrain

`crc-sync/data/terrain/Syria-500m.terrain.gz` (ADR 0133): DCS's own heights in whole metres, every 500 m, 1,319 × 2,397 points, **31.85–37.77 N, 29.27–42.38 E**.
Shipped in the image, read by crc-sync, served whole at `GET /api/terrain/grid`. There is no Caucasus file.

What it does not hold:
- **Obstacles.** The build asks `land.getHeight` (`crc-sync/tools/terrain/lua.js`), which gives the ground; buildings, masts and trees are not in it
  (DCS forum [second hand]). DCS can be searched for scenery objects, but their heights are not reliable [second hand]. The FAA's 200 ft
  assumed obstacle is the honest substitute. The AIP lists obstacles for LTAF as a file, for LTAG "NIL".
- **Peaks between two points.** A 500 m grid can miss a summit.
- **The north.** Ankara's sectors reach far past 37.77 N, and Incirlik's chart ends at 38.0 N. Baghdad and most of Athens are outside.

### 3.1 The published chart against DCS's terrain

Made once for this document from the chart read as in 2.1; the script is not kept. "Margin" is the published altitude minus DCS's highest ground.

| Sector | ground inside | margin inside | margin with 3 NM round it | margin with 5 NM |
|---|---|---|---|---|
| 2200 | 807 | 1,393 | **556** | -136 |
| 3000 (north) | 1,168 | 1,832 | 1,340 | 743 |
| 3000 (southwest) | 1,447 | 1,553 | **575** | -576 |
| 3800 | 2,336 | 1,464 | **703** | -695 |
| 4700 | 3,104 | 1,596 | **625** | -667 |
| 6100 | 2,500 | 3,600 | 1,271 | 962 |
| 7000 | 3,937 | 3,063 | 2,509 | 2,289 |
| 7900 | 4,957 | 2,943 | 2,943 | 2,250 |
| 8100 | 4,140 | 3,960 | 2,309 | 1,168 |
| 9400 | 7,205 | 2,195 | 2,195 | 2,195 |
| 9800 * | 7,028 | 2,772 | 2,772 | 2,772 |
| 9900 | 5,604 | 4,296 | 2,252 | 737 |
| 10000 | 7,697 | 2,303 | 2,067 | 2,067 |
| 12200 | 7,625 | 4,575 | 2,689 | 1,252 |
| 13300 * | 9,511 | 3,789 | 2,854 | 2,316 |
| 13600 | 11,243 | 2,357 | 2,357 | 2,357 |
| 14400 * | 11,686 | 2,714 | 2,714 | 2,714 |

\* partly north of the grid, so its real margin may be smaller.

- **Everywhere inside its sectors the chart clears DCS's ground by at least 1,393 ft**, and by 2,000 ft or more in the mountains. DCS's Syria map is
  close enough to the real country here for the real chart to be used.
- Four low sectors come under 1,000 ft when 3 NM beyond their edge is counted: hills just over the line. For 2200 and 3000 (southwest) this
  holds when the centre is moved by 0.3 NM; for 3800 and 4700 the margin then moves by up to 310 ft (3800 reaches 1,015), so those two may be my reading. An aircraft that keeps to its sector is safe; one 1 NM outside it at 2,200 ft may have only 556 ft. The real chart
  was made by other rules or with other data; we cannot tell which.

### 3.2 A computed chart

The rule can be computed exactly: at every point take the highest ground within 5 NM, add the clearance and 200 ft, round up. A trial on the Syria grid (1 km, 5 NM,
2,000 ft where ICAO's test says mountains, 18 % of the map; else 1,000 + 200):

- in 1,000 ft steps: **1,149 regions**, 227 of them over 50 sq NM. In 2,000 ft steps: 153 and 72.

So the numbers are easy and the picture is not. A usable chart needs few, simple sectors, and somebody must choose their edges. The FAA does it that way too: a facility
draws the sectors, SDAT computes their altitudes.

### 3.3 Published, computed or both

- **Published**: what a real controller at Incirlik has, 17 clean sectors, passes DCS's terrain. Exists only for some approaches.
- **Computed**: correct for DCS by construction, any place on the grid. But an invented chart, and wrong at the grid's edge.
- **Both, each where it is right**: published for an approach that has one; hand-drawn sectors with computed altitudes elsewhere. DCS's terrain checks each.
  This is the recommendation. Never both for one place.

## 4. How controllers see it

- **STARS**: the MVA chart must be in the site's adaptation (7210.3 3-8-1 [read]). It is a video map like any other: switched on by a map button or its number, in one of two
  brightness groups (`MPA`, `MPB`) for the whole group (vNAS's CRC manual [read]).
- **ERAM**: a GeoMap filter, switched in the toolbar, brightness by control group (vNAS's ERAM manual [read]).
- **Look**: thin lines, and one number in the middle of each sector, in **hundreds of feet** without a zero in front: "23-2,300 ft., 100-10,000 ft.", in the short list of what a display map
  may hold "to reduce scope clutter" (7210.3 3-7-3 [read]). The FAA's own plot (Asheville, 2020 [read]) and
  the example `90*70` in 7210.37H show it so. Türkiye prints whole feet.
- **EuroScope**: the altitudes are drawn as ordinary sector-file lines and texts [not verified]. Apart from that the `.ese` file has an `MSAW` list, areas with an altitude: an
  aircraft below it gets a yellow `MSAW` over its callsign ([read], euroscope.hu).

### 4.1 The low altitude alert

**It should stay on the terrain.** Real systems keep the two apart at an approach:
- STARS's general terrain monitor works on a terrain map of its own, certified with "the terrain elevations and the obstacle elevations" (7210.3 12-6-7, 12-6-10 [read]). Older FAA circulars (AC 90-72A/B)
  give 500 ft above the highest terrain or obstacle in each square and 30 s of look-ahead [second hand]. That is just what `low-altitude.js` does: `marginFt` 500, `lookAheadSec` 30.
- With the MVA as the floor, every lawful flight below it would alert: departures, the final, a visual approach, VFR, low level.
- ERAM differs: its E-MSAW polygons must agree with the MIA chart (7210.3 8-2-6 [read]). If Centers get MIAs one day, this can be asked again, for tracks of a Center only.

What the alert could gain is the number to say (2-1-6). With the chart on the map the controller reads it there.

**Found on the way, not part of this work:** 5-14-7 a says to inhibit MSAW for VFR aircraft, and `STATE-MODEL-S4-ALERTS-RESEARCH.md` said "IFR only". `low-altitude-kind.js` does not look
at the flight's rules, so a VFR flight with a strip alerts as well.

## 5. Options, best first

| | What | For | Against | Cost |
|---|---|---|---|---|
| **1** | **Published chart per approach (Incirlik now), then drawn sectors with computed altitudes for Centers that want one** | real where reality exists, honest where not, one way to store and draw | Centers wait for step two | first part: one kind in the SOT, one reader, one client file, one switch. Second part: drawing sectors for each Center by hand |
| 2 | Published charts only | least work, nothing invented | no Center map ever gets one | the first part of 1 |
| 3 | Everything computed on fixed squares (30 minutes, like a chart's grid altitudes) | whole map at once | not an MVA: Incirlik's plain would get the mountains' altitude; 312 numbers | small: one script |
| 4 | Everything computed, sectors by contour | the lowest correct altitudes | over a thousand shapes; needs a simplifier nobody can check by eye | large |
| 5 | The client colours the terrain grid live for a chosen altitude | needs no chart | a terrain warning, not a minimum; the client would hold an ATC rule | middle |

## 6. Recommended design

### 6.1 Data: a new kind of drawn chart

`charts.all` (ADR 0202), record `Syria/LTAG-MVA`:

```
{ kind: 'MINIMUM_ALTITUDES', source: 'AIP-TR', cycle: '2024-05-16', geojson: FeatureCollection }
feature: { properties: { type: 'MVA' | 'MIA', name: null, altitudeFt: 2200, labelAt: [35.35, 36.70] }, geometry: Polygon }
```

- `type` is what the map switches on: `MVA` for Approach maps, `MIA` for Center maps.
- `altitudeFt`: a whole number of feet, a multiple of 100, required for these types and refused for all others. A number, not text in `limits`: the import compares it with the terrain.
- `labelAt`: where the number stands, required, inside the sector. The middle of the bounding box, which `radar-charts.js` uses for a TMA, lies outside a sector that is an arc.
- An optional `obstacleFt` for the FAA's `90*70` is **left out** until a chart has one.
- `cycle` is the chart page's own date.

### 6.2 Making it

`tools/aip_charts/mva.py`, run by hand, output outside the repo, as `read.py`:
- **In**: a small file typed from the chart (also outside the repo): the centre, the chart's variation, and per sector its altitude, label point and ring as `[NM, radial]` corners, each joined to the next by a line or an arc.
  Arcs are cut at whole degrees, so that neighbours share their points and the double line lies on itself.
- **Checks**, stopping on a fault: every ring closed; no two sectors overlap; no hole inside the outer edge; the label inside.
- **Compares with DCS's terrain** and prints the table of 3.1. It warns and does not stop: a real chart may differ.
- **Out**: `mva.json` for `sot/tools/import-charts.ts`, unchanged except that it accepts the new kind.

A source with printed coordinates (Kutaisi) uses the same file with latitude and longitude corners. A Center's drawn sectors (step two) give no altitude, and the tool computes it: 5 NM, 1,000 + 200 ft or 2,000 ft in
mountains, up to the next 100 ft, at least 300 ft above the floor of controlled airspace. Outside the grid it refuses; it never guesses.

### 6.3 Serving it

Nothing to add: crc-sync hands every chart on at `GET /api/charts` without reading it. No wire message changes. A client that does not know the kind ignores it (`chartFeatures(kind)`).
Nothing in crc-sync reads an MVA, so ADR 0202's rule stands: a chart decides nothing.

### 6.4 Drawing it

- One pure file, `maps/radar-minimums.js`: from the sectors to lines and numbers. Not in `chartOutlines`: that ties the name to the Names switch and places it by bounding box.
- One source and two layers in `radar-layers.js`, under the airspace lines and the traffic. One thin solid line in a **new neutral grey between the airways' and the sectors'**, the number in the maps' text grey. No fill, no colours
  by altitude, never brighter near an aircraft.
- Numbers in hundreds of feet: `22`, `144`. They belong to the lines and show without the Names switch: a line without its number says nothing.
- The border tooltip leaves these lines out: at a border it could not say which side it means.
- **Approach map**: `MVA` sectors of each chart that has one of my approach radars inside its outer edge (the radars `zoom-limits.js` already picks). This names no field, and two neighbouring charts do not print over each other.
  With two approaches held, both are drawn.
- **Center map**: `MIA` sectors, nothing until a chart exists. A Center map never shows an approach's MVAs.
- **Switch**: one entry in `map-types.js` `SWITCHES`, `minimums`, label `MVA`, for Center and Approach, in SETTINGS, MAPS like the others.
- **Default: on for Approach, off for Center.** An approach controller needs the number before each descent he vectors, and it is 17 faint numbers in 60 NM. A Center controller seldom works that low.

### 6.5 Not proposed

- No warning when an assigned altitude is under the MVA, and no refusal: 5-6-3, visual approaches and VFR make it lawful, and it would tell the controller his job.
- No MVA on the Tactical, Ground or PAR views.
- No live fetch from an AIP. A new cycle is a hand-run import, as for the other charts.

## 7. Does this duplicate an existing or new system?

Searched in the code on 2026-12-23.

| New piece | What exists | Result |
|---|---|---|
| Kind `MINIMUM_ALTITUDES` | `charts` with `AIRSPACE`, `AIRWAYS`, `AIRFIELD` (`sot/src/domains/charts/validate.ts`) | **extend**: only drawn, same sender, same import |
| the same | `airspaces.all` | separate: those are owned or booked and decide who gets a handoff or what is hot. An MVA sector has no owner and no time |
| the same | an airspace's limits | separate: the floor of an airspace is not the lowest safe altitude in it |
| `tools/aip_charts/mva.py` | `read.py` | same folder, a file of its own: `read.py` reads text, this chart is a picture |
| the same | `tools/fir_outlines/` (shapely) | **reuse** the library through the same nix shell; its rules are about FIRs |
| Terrain in the tool | `crc-sync/src/terrain-grid.js`, `crc-desktop/.../terrain-grid.js` | a third small reader of the file format, in Python. Kept honest by a test that reads the shipped file's header |
| `maps/radar-minimums.js` | `radar-charts.js`, `radar-features.js` | separate file: numbers instead of names, other placing, other rule for which chart |
| Loading | `maps/charts.js` | **reuse** unchanged |
| Switch | `map-types.js`, `map-settings.js` | **extend** by one entry |
| Which approach | `zoom-limits.js` `approachRadars` | **reuse**: move it to a small shared file |
| The floor of the alert | `alerts/low-altitude.js` | separate on purpose, see 4.1 |
| Contour lines | `elevation.js` | separate: ground, not a minimum; switched off on radar maps |

The new pieces among themselves: the tool makes the chart, the SOT keeps it, one client file draws it. Published and computed charts differ only in where the altitude comes from.

## 8. Building it

**Step 1, Incirlik's MVA** (useful by itself)
1. SOT: the kind, its two types, `altitudeFt` and `labelAt` in `validate.ts`; `charts.test.ts`.
2. Tool: `mva.py` with its checks and the terrain comparison; tests with an invented chart, never the published one.
3. Client: `radar-minimums.js`, layers, colour, switch, default; `radar-charts`-style unit test, `map-types.test.mjs`, one Playwright case with an invented chart.
4. The maintainer types the chart in, compares the picture with the PDF, and imports it after the deploy. The SOT must be deployed first, or it refuses the kind. RUNBOOK "The charts" gets the step.
5. An ADR extending 0202.

**Step 2, MIAs for a Center** (only if wanted): the altitude computation in the tool; sectors drawn for one Center that lies on the grid (Beirut, Damascus or Tel Aviv); the human looks; then the others. Ankara
needs a longer terrain grid first, if DCS gives heights there at all. Caucasus: import Georgia's en-route chart once that map has a Center.

**Step 3, more approaches**: another chart is another typed file; no code.

## 9. Open questions

1. **Default on for Approach maps?** Recommended: yes, faint; it is one switch away from off.
2. **`22` or `2200`?** Recommended: `22`, as the FAA draws it and as the data blocks count.
3. **MIAs for the Centers at all?** Recommended: not now. Step 1 first; a Center that descends traffic into the mountains will ask for it.
4. **Four sectors have under 1,000 ft over DCS's hills within 3 NM of their edge. Raise them, or keep the real chart?** Recommended: keep the real one. The tool prints the margins, and the low altitude alert looks at DCS's
   ground anyway.
5. **Is importing published charts fine without a licence?** Recommended: as with the TMAs and airways: into the SOT, never into the repo, with the source named in the record.
6. **Should the low altitude alert stop for VFR flights (5-14-7 a)?** Recommended: yes, as a small fix of its own; the pilot may ask for it, so the per-track switch must then be able to turn it on.

## 10. Not verified

- What the chart's centre is (antenna or a survey point), and its position to better than 0.3 NM.
- The Cyprus and Israel charts themselves, their form and terms; Jordan's current AIP; Akrotiri's page in the UK military AIP.
- JO 7210.37J (the current edition), AC 90-72A/B (the server refused; the figures are from a search result), how EuroScope sector files usually draw MVAs.
- Whether `land.getHeight` leaves out every object: a hand check in DCS over a building would settle it.

## 11. Sources

- FAA JO 7110.65: https://www.faa.gov/air_traffic/publications/atpubs/atc_html/ (`chap2_section_1`, `chap4_section_5`, `chap5_section_6`, `chap5_section_14`)
- FAA JO 7210.3: https://www.faa.gov/air_traffic/publications/atpubs/foa_html/ (`chap3_section_7`, `chap3_section_8`, `chap8_section_2`, `chap12_section_6`)
- FAA Orders 8260.3G, 8260.19K, JO 7210.37H: https://www.faa.gov/documentLibrary/media/Order/
- FAA MVA plot, Asheville: https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/mva_mia/pdf/AVL_MVA_FUS3_2020.pdf
- ICAO Doc 8168 Vol II, 7th edition (copy at Latvia's CAA): https://www.caa.gov.lv/lv/media/1908/download
- UK CAA CAP 777: https://www.caa.co.uk/publication/download/20568
- AIP Türkiye ENR 1.6, GEN 3.1, AD 2 LTAG MRVC: https://dhmi.gov.tr/AIPDocuments/; ENR 2.1 and the AD 2 texts from the maintainer's extract
- AIP Georgia ENR 6.15 and AD 2.UGKO: https://airnav.ge/eaip/
- AIP Lebanon AD 2 OLBA (copy): https://lb.ivao.aero/wp-content/uploads/2023/12/LB-AD-2.OLBA-en-GB.pdf
- Chart index for LCLK, LLBG, OJAI: https://pilotnav.com/airport/LCLK (and the others)
- vNAS CRC manual: https://docs.virtualnas.net/crc/stars/, https://docs.virtualnas.net/crc/eram/
- EuroScope `.ese` files: https://www.euroscope.hu/wp/ese-files-description/
- FAA AC 90-72A/B [second hand]: https://rosap.ntl.bts.gov/view/dot/72178, https://rosap.ntl.bts.gov/view/dot/72179
