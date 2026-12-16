<!-- Step 2 plan 1 questioner's page evidence (6 Dec 2026). Page indexes are 0-based, coordinates PDF points (y down). Read against lane/told2-p1-t0 at ac4658ef (step 1 extractor, no step 2 code yet). Measured with PyMuPDF vector and text data, 150-300 dpi renders, and what-if runs of the repo's own extractor functions (geom.chains, panels.joined_lines, guideline_panel, fit_axis), monkeypatched in the scratchpad only; nothing in the repo was changed. All 91 B4-3 tables were parsed from the text layer and checked by script (headers, rows, blanks, factors, monotonicity). The rulings are Q1-Q20 in docs/wip/TOLD-STEP2-P1.md ("Questioner rulings"). The scratchpad scripts and renders are not kept. -->

# TOLD step 2 plan 1: page evidence and questions (questioner, 2026-12-06)

## Questions for the supervisor

Each has a default that the rulings already apply, so no lane waits.

**S1. Which B4-3 table ends does ADR 0176 extrapolate?** (ADR 0176 decision 2, TOLD.md 2.4.) The data shows two
kinds of early end (B4-3 section below):

- **Weight-limited:** DI 0 ends at 34,000 lb at every altitude up to 40,000 ft, and DI 50 ends at 40,000 lb up to
  35,000 ft. These are the ADR's own example ("heavy, low drag"). The next printed column is always 2,000 lb on.
- **Ceiling-limited:** above about 25,000 ft every heavier DI ends earlier, at a GW that falls with altitude. For
  example, 35,000 ft DI 200 ends at 32 and DI 350 at 26, and every 45,000 ft table ends early. Here Vmin and Vmax
  close in on each other (35,000 ft DI 400 at 26: 362 and 394 KTAS, one KTAS row). Extrapolating would give a cruise
  fuel flow at a weight the aircraft cannot hold at that altitude. On the B and C header variants the next printed
  column is 4,000 lb away (38 to 42, 40 to 44, 44 to 48), against the ADR's "2,000 lb".

The contract's `extrapolateKey` (table-wide last filled index, then up to the next printed key) would extrapolate at
both kinds, by up to 4,000 lb. **Default (Q8):** Task 3 passes `extrapolateKey` only to weight-limited tables, which
gives the ADR's 2,000 lb step everywhere. Every other end is `OutOfChart` on `gross_weight`, which matches the ADR's
"an altitude the table does not fill". If you want ceiling-limited ends extrapolated too, `gridRead` needs a cap
(`maxStep`) and Task 1 changes.

**S2. B4-4's loiter sheets print different notes from the divert sheets** (TOLD.md 2.4 lists the divert notes
only):

- Sheets 3 and 4 say "ADD 0.4 MIN TO LOITER TIME FOR EACH 1000 FT OF DESTINATION ELEVATION" and "SUBTRACT 1.7 NM FROM
  DESCENT DISTANCE FOR EACH 1000 FT".
- They define loiter as a "10 NM HOLDING PATTERN WITH 30-DEGREE BANK TURNS".

Plan 1 returns the raw table values (the contract has no correction outputs), so plan 1 is not affected. **Default:**
plan 2's design adds the loiter notes to 2.4.

**S3. TOLD.md 2.1's text page indexes are one too high.** Ground operation fuel ("An average of 25 pounds per
minute") is on index 308, not 309. The Part 3 text is 308-309, the Part 4 text 318-321 and the Part 6 text 381-382.
Every chart and table index in 2.1 is right. **Default:** Task 9 corrects 2.1, and Task 2 reads 308-309 (Q1).

**S4. B3-5's dashed lines are "COMBAT CEILING (500 FPM CLIMB POTENTIAL)"** (legend on both sheets), not a cruise
ceiling. Part 3's text sends combat ceilings to Part 8. TOLD.md 2.4 ("'ceiling' reads the dashed ceiling lines") holds,
but for MAX AB the UI must call the target "combat ceiling". **Default:** plan 1 reads them as `toCeiling` (the
contract), and plan 2's UI names them.

## Common facts

- **Pages** (0-based; chart and table indexes as in TOLD.md 2.1): B3-1 310; B3-2 311-312; B3-3 313; B3-4 314-315;
  B3-5 316-317; B4-1 322; B4-2 323; B4-3 sh1 324; B4-3 sh2-51 325-374 (sheet = index - 323); B4-4 375-378;
  B4-5 379-380; B6-1 383-384; B6-2 385; B6-3 386. Text pages: 308-309 (Part 3), 318-321 (Part 4), 381-382 (Part 6).
  **Index 386 is 672 x 846 pt** (a striped border); every other page is 612 x 792.
- **Pens.** As in step 1: curves, guide lines and frames are 0.737; DEFAULT_WIDTH keeps only them. B6-3's EPU hatching
  is 0.227 and drops out. B4-4 and B4-5 draw their table rules as filled rectangles (`re`), not lines. B4-3 draws them
  as `l` lines in pieces (each within ±0.6 pt of its column edge).
- **Text layer.** `page_text` maps `\x06` to `-` and `\x05`, `\x03`, `\t` to a space. The em dash is not in the text
  layer: B4-4's em-dash blank cells come out as `\t`, so they read empty. Title em dashes become spaces ("Subsonic
  Cruise   30,000 Feet"). "±" is not in the text either: B3-4 and B3-5's deviation tick labels read "20", "10", "0".
- **Curve labels are drawn, not text,** on every chart except B6-1 (DI labels are text with leaders) and B6-2 (DI
  labels are text with leaders). Tick numbers, axis titles, notes and the small tables (B3-3 Mach, the climb schedules,
  B6-1 descent speed) are text.
- **Units printed on the axes:** B3-1 and B3-2 "FUEL CONSUMED — 100 POUNDS", "TIME — MINUTES", "DISTANCE — NM". B3-4
  and B3-5 "FUEL CONSUMED — POUNDS". B6-1 sh2 "FUEL — 100 POUNDS". B6-2 "FUEL CONSUMED — POUNDS". B6-3 "TIME TO
  DESCEND TO SEA LEVEL — MINUTES" and "DISTANCE ... — NM". B3-3 and B4-1 altitudes are 1000 ft and GW 1000 lb.
  `distance` is already 1000 ft (step 1) and `fuel` in 100 lb would clash with lb, hence Q2's names.

## Charts

### B3-1 (310), B3-2 sh1 (311), B3-2 sh2 (312): same shape on all three

Panels in reading order:

1. **`temp`** (top left): input `temperature` on the right-hand page-y scale (-20 to 60 °C), param
   `pressure_altitude` (SL, 2000, 4000, 6000, 8000 ft; drawn labels at the lines' lower ends, "ALTITUDE — FEET"),
   output carry x (unscaled). Five lines, rising to the right.
2. **Three GW panels** (fuel, time, distance, top to bottom): input carry x, param `gross_weight` 16 to 48 by 4 (drawn
   labels at the right ends, "GW — 1000 POUNDS"), output on the DI panel's right-hand scale (the y frames are equal).
3. **Three DI guideline panels** to the right: input `drag_index` 0-400 on x, baseline 0 at the left frame ("BASELINE"
   drawn vertically), the same output.

| Page | temp frame y | GW/DI panel y (fuel; time; distance) | GW x | DI x |
| --- | --- | --- | --- | --- |
| 310 | [189.41, 261.47] | [279.50, 423.55]; [441.58, 549.64]; [567.67, 675.72] | [57.43, 309.54] | [359.66, 503.72] |
| 311 | [167.81, 239.87] | [257.90, 401.95]; [419.98, 528.04]; [546.07, 675.72] | [57.43, 309.54] | [367.20, 511.26] |
| 312 | [131.30, 203.36] | [216.91, 397.02]; [414.99, 523.05]; [541.08, 685.19] | [57.43, 309.54] | [363.57, 507.68] |

- **The heavy GW curves on B3-1 end inside the panel:** 48 at x 169, 44 at 200, 40 at 242 and 36 at 268, in every
  output panel. A carried position past their end is the "hot and high" out of chart that Task 5 names on a pilot
  input.
- **On B3-1 the 36 line is broken by its label:** pieces (70.0 to 169.2) and (179.8 to 268.4), a 10.6 pt gap along x,
  in each panel. With the default join (9 pt) there are 10 chains, with `max_gap_pt: 12` there are 9.
- B3-2's GW panels give 9 clean lines each.
- **B3-2 sh2's temp lines 4000, 6000 and 8000 are broken at labels set on leaders.** The gaps along the input (page y)
  are 1.9 and 8.6 pt, so `join: true` with the default 9 pt joins them.
- **The DI guide lines are not monotone in output** (render 310: shallow U shapes; the fuel panel's top line drops
  then rises steeply after DI 300). The biggest wrong-way run is 20.8 pt (B3-1's top line in the distance panel), and
  about 5 pt on B3-2. Step 1's `check_monotonic` rejects them.
- **The DI guide lines never cross:** minimum vertical gap 7.3 to 17.4 pt, no order flips at any sampled DI.
- Lines reaching the baseline per DI panel: B3-1 6/5/5, B3-2 sh1 6/6/6, B3-2 sh2 7/5/7 (fuel/time/distance; some
  upper lines leave the top frame).
- Sample (B3-1, text): 40 °C, 2,000 ft, 33,000 lb, DI 150 gives 358 lb, 2.1 min, 8.9 nm.

### B3-3 (313)

- **GW axis:** x 121.04 = 20, x 518.12 = 48.
- **Upper panel** (optimum cruise altitude, 1000 ft): y 395.26 = 20, y 168.32 = 60.
- **Lower panel** (MIL cruise ceiling, 1000 ft): y 682.75 = 20, y 455.87 = 60.
- **Upper curves** (drawn labels), each with its drawn GW range:

  | DI | 0-50 (shared, one curve) | 100 | 150 | 200 | 300 | 400 |
  | --- | --- | --- | --- | --- | --- | --- |
  | GW drawn | 20-36 | 20-40 | 22-44 | 24-44 | 28-46 | 30-46 |

- **DI 100 lies below 150 and 200 everywhere.** At GW 33: 0-50 35.709, 100 34.130, 150 34.911, 200 34.475,
  300 31.228, 400 28.780. The sample (DI 150, 34,900 ft) confirms the labels. Only the pair (100, 150) breaks the
  falling order.
- **Lower curves:** DI 0 (GW 20-32), 100 (20-40), 200 (24-44), 300 (28-46), 400 (30-46); no 50 or 150, ordered.
- **The lower DI 200, 300 and 400 curves are the upper ones shifted** by 287.5 pt.
- Ceiling at DI 150, GW 33, interpolated: 36.24 (sample 36,200).
- **Mach table (text):** DI 0, 50, 100, 150, 200, 300, 400 give 0.90, 0.90, 0.85, 0.82, 0.82, 0.73, 0.67.
- **Notes:** "FOR MIL SERVICE CEILING (100 FPM) INCREASE ALTITUDE 650 FEET"; the effect of ±20 °C is negligible.

### B3-4 sh1 (314), sh2 (315), B3-5 sh1 (316), sh2 (317)

Panels in reading order:

1. **Top:** input initial GW on page y (20-48, labels at x 145-156), two families, output carry x.
   - Solid altitude lines, param altitude in 1000 ft, drawn labels.
   - Dashed ceiling lines, param DI 0, 50, 100, 150, 200, 300, 400, drawn labels.
2. **Lower:** input carry x, DI curves all starting at one origin, output fuel (sh1) or distance and time (sh2) on y.
3. **Temperature deviation guideline panel** at the lower panel's left: input |deviation| 0-20 on x, reversed (0 at the
   right edge, which is the baseline), and the same output.

| Page | top x; y | lower y | temp x |
| --- | --- | --- | --- |
| 314 | [161.86, 530.59]; [157.72, 356.26] | fuel [387.10, 670.73] | [105.11, 161.86] |
| 315 | [162.03, 530.76]; [173.71, 372.30] | distance [400.65, 570.84]; time [585.01, 670.11] | [105.28, about 164.98] |
| 316 | [163.56, 532.23]; [216.11, 414.65] | fuel [443.17, 670.00] | [106.75, 163.56] |
| 317 | [175.80, 516.19]; [142.24, 340.78] | [363.52, 533.65]; [556.33, 669.83] | [119.11, 175.80] |

- **SL is not a drawn line: it is the top panel's left frame edge.** The "SL" label sits on the frame (render 314).
  Climbing from SL to SL costs nothing, and every lower-panel DI curve starts at that edge's carry, at output 0.
- **Solid altitude lines** (`join: true, min_chain_pt: 30`, labels read on the renders):
  - 314: 10 lines, 5, 10, 15, ..., 50
  - 315: 9 lines, 10, 15, ..., 50 (no 5)
  - 316: 10 lines, 5, 10, ..., 50
  - 317: 8 lines, 10, 20, 25, 30, 35, 40, 45, 50 (no 5, no 15)
- **On B3-4 the solid lines 30 to 50 end on the dashed DI 0 line** (sh1: 35 at GW 46, 40 at 36.2, 45 at about 28.5,
  50 at about 22.5). The lower altitudes reach GW 48. On B3-5 the 45 and 50 lines run past the DI 0 dashed line.
- **Dashed ceiling lines** (`join: true, max_chain_pt: 14, min_span_pt: 30`; dashes about 12.3 pt, gaps about
  3.5 pt):
  - 314, 316 and 317 give 7 lines.
  - 315 gives 8, because its DI 0 line is broken at y 279.1 to 288.2 (9.1 pt along the input) by the "DRAG INDEX"
    label. `max_gap_pt: 12` joins it.
  - B3-5 sh2's DI 300 and 400 lines bend ("(" shape) but stay single-valued in GW.
- **Lower DI curves:** all start at the origin (161.9, 670.7) on 314. Without `join` the shared origin pairs them (4
  chains); `join: true` gives 7.
- **Temperature panel (314, what-if `guideline_panel`):** dashed lines rise ("AIR TEMP INC") and solid lines fall
  ("AIR TEMP DEC"). With `families: {inc: rises, dec: falls}` the counts are 10 and 9.
  - The dec lines cross the baseline at 200, 400, ..., 1800 lb.
  - The inc lines cross at 0.11, 200, ..., 1800 lb.
  - Every line is monotone.
  - The top line (from page (105.1, 391.0), the 2000 lb line) misses the baseline by 0.04 °C. Clipping the panel at
    y 391.5 drops it.
- **The deviation axis fails `fit_axis`.** The "±" glyph shifts the "20" and "10" labels right: label centres are
  107.95, 135.85 and 161.85 against grid lines at 105.11, 133.51 and 161.86. "20" sits 2.84 pt from 105.11 and
  2.83 pt from the minor line at 110.78, so snapping picks the wrong line. The residual is 0.93 pt with snapping and
  0.66 without, both over the 0.6 limit. Declaring the tick lines (0: 161.86, 10: 133.51, 20: 105.11) fits with
  residual 0.017.
- **Climb schedule** (text, "KIAS/MACH" cells), by DI 0, 50, 100, 150, 200, 300, 400:

  | Figure | KIAS/MACH |
  | --- | --- |
  | B3-4 | 470/0.90, 435/0.90, 410/0.85, 390/0.82, 365/0.82, 340/0.73, 320/0.67 |
  | B3-5 | 590/0.95, 580/0.92, 580/0.90, 565/0.90, 550/0.90, 515/0.88, 480/0.85 |

- **Part 3 text (309):**
  - "To obtain data for climb to cruise ceiling, use the dashed cruise ceiling drag index lines."
  - Sample: 1087, then 68 lb to 2,500 ft, gives 1019. Revised to 35,550 ft: 1142 - 68 = 1074; distance 75 - 3 = 72 nm;
    time 9.6 - 0.4 = 9.2 min; climb speed 390 KIAS / M 0.82.
- **Review Focus 5's corner.** Take a typed altitude between two solid lines where the higher line does not reach the
  GW (B3-4 sh1, 47,000 ft at GW 40: the 45 line reaches it, the 50 line does not). `curveFamily` then returns
  `OutOfChart` on its input `gross_weight`, not on `altitude`.

### B4-1 (322)

- **GW axis:** tick centres 20 at x 107.55, 48 at x 504.55. The frame runs to x 532.97 (GW 50).
- **Upper panel** (cruise altitude, 1000 ft): y 307.67 = 20, y 137.48 = 50.
- **Lower panel** (specific range, nm/lb): y 672.89 = 0.04, y 332.56 = 0.28.
- **Upper curves:** 0-50 shared, 100, 150, 200, 250, 300, 350, 400 (8 drawn). The 100 below 150 and 200 inversion is
  the same as on B3-3, and the upper curves match B3-3's.
- **Lower curves:** 9 curves, one per DI, with drawn GW ranges:

  | DI | 0 | 50 | 100 | 150 | 200 | 250 | 300 | 350 | 400 |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | GW drawn | 20-32 | 20-36 | 20-40 | 22-44 | 24-44 | 26-46 | 28-46 | 28-46 | 30-46 |

- **Mach labels: one per DI line,** drawn (not text) at each line's right end. They are constant along a line:

  | DI | 0 | 50 | 100 | 150 | 200 | 250 | 300 | 350 | 400 |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | Mach | .90 | .90 | .85 | .82 | .82 | .77 | .73 | .70 | .67 |

  They agree with B3-3's table at its seven DIs.
- Sample: GW 28, DI 0 gives SR 0.199 and altitude 39.1 (measured 39.115).

### B4-2 (323) and B4-3 sh1 (324)

- **B4-2:**
  - Axes: Mach 0.3 to 1.0, ambient temperature lines -80 to +60 °C (8 lines), SR lines 0.01 to 0.35, KTAS 100 to 700,
    fuel flow 0 to 16 (1000 lb/h).
  - Formula check: 0.9 × 38.967854 × √216.65 = 516.2 KTAS (the sample's 516).
- **B4-3 sh1:**
  - Bank angle 0 to 60° (the drawn range), GW axis 15 to 40, with curves from 15, 20, 25, 30, 35.
  - Sample: 20,000 lb at 30° gives 23,094 (printed 23,100).

### B6-1 sh1 (383), sh2 (384)

Panels:

1. **Lower left:** input `altitude` on x (0-50, 1000 ft), DI curves from the origin, output on y. DI labels are text:
   "DRAG INDEX 0 50 100 200 300 400". `join: true` gives 6 curves.
   - sh1: range 0-160 nm.
   - sh2: fuel "100 POUNDS" 0-5 (upper) and time 0-30 min (lower).
2. **Upper right GW block:** input GW on y (20-44), 6 straight DI lines, output carry x. The lines all meet at GW 28,
   so their order flips there.
3. **Lower right guideline panel:** input carry x, baseline at the vertical BASELINE line, the same output. 10 lines on
   sh1, every one monotone (falls), minimum gap 7.43 pt, no crossing.

| Page | left x; y | GW block x; y | guide x; baseline x |
| --- | --- | --- | --- |
| 383 | [58.45, 342.08]; [425.14, 652.03] | [356.32, 526.51]; [198.20, 368.39] | [356.26, 526.51]; 413.01 |
| 384 | [60.38, 344.01]; fuel [348.38, 490.22], time [507.23, 677.37] | [358.19, 528.38]; [149.90, 320.03] | [358.19, 528.38]; 414.99 |

- **Descent speed table (text):** DI 0, 50, 100, 200, 300, 400 give 215, 220, 230, 230, 230, 230 KIAS.
- **Erratum (text, 382):** the sample's answer is F = 164 lb, but the "stopped at 5,000 ft" difference line says
  "165 - 33 = 132".

### B6-2 (385)

- **Three rows,** top to bottom fuel (0-160 lb), distance (0-60 nm), time (0-10 min): y [172.06, 285.56],
  [300.30, 470.49], [485.29, 627.08].
- **Left panel:** x [56.52, 340.16], input initial altitude 0-50 (1000 ft), DI curves (text labels with leaders; DI 400
  crosses others at high altitude). `join: true` gives 6 per row. **They do not all start at the origin:** starts at
  x 59.3, 59.3, 65.0, 65.8, 67.1, 67.7, about 0.5 to 2.0 (1000 ft).
- **Right guideline panels:** x [355.24, 525.43], input GW 20-44 on x, baseline GW 28 at the vertical line x 411.99.
  - 10 rising lines per row, plus one short stub per row (span about 15 pt, 3-4 points) that does not reach the
    baseline.
  - Minimum gaps 4.31, 7.2 and 5.22 pt; no crossing.
- Sample (382): 30,000 ft, DI 100, 24,000 lb gives 57 lb, 18 nm, 3.0 min; at 5,000 ft 9 lb, 3 nm, 0.5 min.

### B6-3 (386, 672 x 846 pt)

- **Two panels** over `airspeed` KIAS 150-300 on x [137.37, 562.85]:
  - time (0-18 min): y [204.35, 459.58]
  - distance (0-80 nm): y [481.18, 708.07]
- **Each panel holds 12 curves:** initial altitudes 5,000, 10,000, 20,000, 30,000, 40,000 and 50,000 ft (drawn labels),
  each for GW 20,000 lb (solid) and 26,000 lb (dashed). The "GW — 1000 POUNDS 26 / 20" label is on the 50,000 ft pair
  only.
  - Solid filter `join, min_chain_pt: 30, min_span_pt: 100`: 6 curves per panel (16 points each), plus, on the time
    panel, a 2-point full-width line at y 317.79.
  - Dashed filter `join, max_chain_pt: 14, min_span_pt: 100`: 6 per panel.
- **The y 317.79 line is the 10-minute mark:** (459.58 - 317.79) / 14.18 pt per minute = 10.0. It belongs to the
  "MINIMUM EPU OPERATING TIME" hatching (0.227 hatch, 0.737 line). It is not data.
- **Notes:** "REDUCE TIME AND DISTANCE 1% FOR EACH 10-UNIT INCREASE IN DRAG INDEX". Configuration DI 0, windmilling or
  locked rotor, no wind.

## Tables

### B4-3 sheets 2-51 (325-374), the subsonic cruise tables

- **Titles:** "Subsonic Cruise — Sea Level", "... — 4000 Feet", "... — 12,000 Feet"; in text the em dash is spaces.
  Each page also carries "Figure B4-3. (Sheet N)". The DI is vertical text "DRAG INDEX = n" per table, with the lower
  DI in the top table.
- **Sheets per altitude:** 0, 4000, 8000, 12000, 16000, 20000, 25000, 30000 and 35000 ft take 5 sheets each. Their
  DI pairs are 0/50, 100/150, 200/250, 300/350 and 400 alone (sheets 2-46).
  - 40,000 ft is sheets 47 (0/50), 48 (100/150) and 49 (200/250).
  - 45,000 ft is sheets 50 (0/50) and 51 (100/150).
  - In all, 50 sheets and 91 tables.
- **One table on DI 400 pages** (sheets 6, 11, 16, 21, 26, 31, 36, 41, 46), at the top position. Every other page has
  two.
- **Three GW header variants,** one header per page, shared by both tables:

  | Variant | Pages | GW columns (1000 lb) |
  | --- | --- | --- |
  | A | DI 0/50 | 20-42 by 2 |
  | B | DI 100/150 | 20-38 by 2, then 42, 46 |
  | C | DI 200/250, 300/350, 400 | 22-40 by 2, then 44, 48 |

  The reviewer's claim (22-40 by 2, then 44, 48) holds for variant C, and B is a third variant. **The contract's B4-3
  key (20-42 by 2) is right only for variant A.**
- **The header x centres are the same on every page:** 148.9, 178.7, 206.5, 237.3, 267.0, 296.9, 326.6, 357.3, 387.1,
  416.0, 447.7, 477.4.
- **Column rules** (`l` pieces, ±0.6 pt):
  - GW columns: 132.3, 162.2, 192.2, 222.0, 251.8, 281.7, 311.5, 341.3, 371.7, 401.5, 431.4, 461.2.
  - Factor columns: 492.4-526.5 (+20 °C) and 526.5 to about 560 (-20 °C). The page prints +20 first.
- **Outer rectangles:** top table [53.8, 168.0, 557.1, 430.2] and [78.8, 137.4, 557.1, 430.2]; bottom table
  [54.0, 448.2, 557.3, 711.4] and [79.0, 448.2, 557.3, 711.4].
- **Horizontal rules:** header 127.6 and 159.3; top-table rows 177.6 to 419.6; bottom-table rows 458.8 to 700.8. They
  are the same on every two-table page, and "VMIN" sits at x 97-117 (y 179-186 top, 460-467 bottom).
- **Rows, the same in all 91 tables:**
  - MIL (fuel flow at Vmin), VMIN
  - KTAS 180 to 660 by 30 (17 rows)
  - MIL (fuel flow at Vmax), VMAX
  - MAX ENDURANCE KTAS, MAX ENDURANCE FUEL FLOW, MAX RANGE KTAS, MAX RANGE FUEL FLOW (each label spans its two rows)
  - Footer: "*TEMPERATURE DEVIATION FROM STANDARD DAY." and "— — — VMIN LESS THAN 180 KTAS."
- **Blank markers:**
  - `---` in VMIN cells and `----` in the top MIL row's cells, where Vmin is under 180 KTAS. Dashes only ever lead
    a row; a mixed row (4,000 ft DI 100: dashes, then a number at 46) has factors.
  - An empty cell where no value is printed.
  - A row of only dashes or only empty cells has no factors. Every row holding a number has both factors.
- **No holes inside a row.** Rows start late (below Vmin) and end early (past MIL thrust) at the heavy GWs. For example,
  30,000 ft DI 0: row 210 is filled only at GW 20, row 600 only at 20-26.
- **Leading all-blank GW columns:** at sea level DI 300 starts at 24 and DI 350/400 at 26, on variant C (first column
  22).
- **Last filled GW per table:**
  - DI 0 ends at 34 at every altitude up to 40,000 ft (next column 36), and at 28 at 45,000 ft.
  - DI 50 ends at 40 up to 35,000 ft (next 42), at 34 at 40,000 ft and at 26 at 45,000 ft.
  - The ceiling-limited ends:

    | Altitude | Last filled GW by DI | Next printed column |
    | --- | --- | --- |
    | 25,000 ft | DI 300 44; DI 350 and 400 40 | 48; 44 |
    | 30,000 ft | DI 200 40, 250 38, 300 36, 350 34, 400 32 | |
    | 35,000 ft | DI 100 38, 150 36, 200 32, 250 30, 300 28, 350 and 400 26 | DI 100 42 |
    | 40,000 ft | DI 100 30, 150 28, 200 26, 250 24 | |
    | 45,000 ft | DI 0 28, 50 26, 100 24, 150 22 | |

  - Every other B/C table ends at its header's last column (46 or 48).
- **Sample (30,000 ft DI 0, sheet 37, index 360):**
  - 360 KTAS, GW 20 gives 1785 lb/h; the +20 factor is 1.073.
  - Max range: 416 KTAS, 1990 lb/h; factors 1.043 and 1.046.
- **Fuel flow along GW is not strictly rising.** 34 KTAS rows fall somewhere (low altitude, high KTAS, high DI). The
  largest single step down is 25 lb/h (sea level DI 300, 540 KTAS).
- **Fuel flow against DI** at a fixed altitude, KTAS and GW never falls: 7,921 pairs checked, 0 violations.
- **Max range KTAS is not monotone in GW.** Sea level DI 0 goes 320 then 317; the same happens at 16,000 ft DI 100 and
  DI 250.

### B4-4 sh1-4 (375-378), diversion

- **Sheets:** 1 divert SL/5,000/10,000 ft, 2 divert 20,000/30,000/40,000, 3 loiter SL/5k/10k, 4 loiter 20k/30k/40k.
  Fuel on board: 200, 400, 600, 800, 1000, 1500 and 2000 lb (7 rows per block).
- **Column rules** are filled rectangles, the same on all four sheets: x 53.8, 116.9, 220.6, 295.3, 399.0, 473.8,
  558.5.
  - Fuel [53.8, 116.9].
  - Remain at the present altitude [116.9, 220.6]: range nm (sheets 1-2) or time min (3-4) at x about 151-160. An
    arrow sub-column holds one Mach for the block ("0.44M" at x 181.9-202.7 on the 800 row; a vertical arrow at
    x 191.7 spans the 200 to 2000 rows).
  - ALT/MACH [220.6, 295.3]: "10.0K/0.50".
  - Optimum range or time [295.3, 399.0].
  - Descent from the optimum altitude, nm [399.0, 473.8].
  - Fuel used in descent, lb [473.8, 558.5].
- **Block rows:** block 1 is rows 231.3-304.8 on every sheet. Blocks 2 and 3 sit at different y on sheets 1 and 3;
  sheets 2 and 4 match.
- **Footnote per non-SL block,** in text: "* START DESCENT AT 9 NM. 41 LB FUEL USED IN DESCENT."

  | Block | divert (nm/lb) | loiter (nm/lb) |
  | --- | --- | --- |
  | 5k | 9/41 | 7/34 |
  | 10k | 16/70 | 14/63 |
  | 20k | 33/126 | 30/116 |
  | 30k | 53/183 | 49/175 |
  | 40k | 83/265 | 75/244 |

  **The SL blocks have no footnote and no asterisk** (the page says nothing else), so 0 nm and 0 lb.
- **Arrow Mach:** divert SL .44, 5k .46, 10k .50, 20k .60, 30k .70, 40k .90; loiter SL .32, 5k .35, 10k .39,
  20k .47, 30k .59, 40k .73.
- **Blank rows** (em dash, read empty): the 200 lb row of every loiter block and of divert 40k; the 400 lb row of
  loiter 30k and 40k.
- **Loiter SL 400 lb row** prints "0.0K/0.31", 9, 0, 0: the optimum is sea level.
- **The optimum altitude is not monotone in fuel** (10k divert: 1500 lb 45.0K, 2000 lb 40.0K).
- **Header text is printed twice** ("AT 10 000 FT" and "AT 10,000 FT").
- **Divert notes:** 4.0 % per 10 kt tailwind, 2.5 % per 10 kt headwind, -2.0 nm per 1000 ft elevation. The loiter notes
  differ (S2).
- The samples (321) were checked against the cells.

### B4-5 sh1-2 (379-380), short range

- **Rules** are filled rectangles, the same on both sheets.
  - x: 53.8, 125.6, 187.4, 252.2, 303.2, 354.3, 405.4, 456.4, 507.5, 558.5. Columns: GW "20,000" [53.8, 125.6], range
    nm [125.6, 187.4], best altitude "24,200" ft [187.4, 252.2], then DI 0, 50, 100, 150, 200, 250, one column each.
  - y: 212.5, 236.1, 250.6, 268.8 (header), then six GW blocks 268.8-328.1, ..., 565.5-624.2, each with the ranges
    50, 100, 150, 200, 250 nm (30 rows).
- **DI cells are "fuel/descent" pairs.**
- **Printed key values:** GW is in lb ("20,000", 20,000 to 40,000 by 4,000) and the range in nm.
- **Footnotes:** "*CLIMB BEGINS AT SL." and "**CLIMB/CRUISE/DESCENT.".
- **Sheet 2's condition line:** "DRAG INDEX/DESCENT SPEED KIAS = 0/215, 50/220, 100/230".
- Sample (sh1): 28,000 lb, 150 nm, DI 200 gives 30,900 ft, 1499 lb, 17.4 nm.
