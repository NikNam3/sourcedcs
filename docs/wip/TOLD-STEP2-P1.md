# TOLD Step 2, Plan 1: Data and Figure Functions — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every figure of TOLD step 2 (Parts 3, 4 and 6) extracted into checked data or computed by formula, each with a figure function in `src/core/figures/` that reproduces the manual's sample problems and the hand-read checkpoints.

**Architecture:** As step 1: hand-written spec YAML → `perf/extraction/` (Python, run on this machine) → `perf/data/f16c-f110-129/` → `src/core/figures/` (pure TS, every rounding point through `ctx.read`). New: a **`grid` panel type** for the printed number tables (B4-3, B4-4, B4-5) with a multilinear reader `read/grid.ts` (ADR 0176), a **shared table layout** so the 50 cruise-table pages are declared once, **image-only specs** for the two formula figures (B4-2, B4-3 sheet 1), and a **`grid` path mark** for plan 3's figure view.

**Tech Stack:** unchanged (TypeScript via tsc, `node --test` on `.ts`, Ajv, json-schema-to-typescript, `yaml`; Python 3 with PyMuPDF, PyYAML, Pillow from `flake.nix`).

**Spec:** `docs/wip/TOLD.md` section **2.6** (this plan's spec), with 2.1 (inventory, page indexes, samples), 2.3 and 2.4 (rules), 5.1 and 5.2, and ADR 0176. The step 1 plan `docs/wip/TOLD-STEP1-P1.md` and the step 0 plan `TOLD-STEP0.md` hold the data contract, the spec format and rulings R1 to R14 and P1 to P16, all still in force.

## Global Constraints

- Every constraint of `TOLD-STEP0.md` and `TOLD-STEP1-P1.md` "Global Constraints" holds (`nice -n 19`, Node ≥ 22.18, the tsconfig and ESLint rules, `src/core/` purity, units in names, `OutOfChart` instead of throwing, `python3 -I` inside `nix develop`, `perf/data/` written only by the extractor, the commit trailer).
- Base branch `perf-step2`. Lane worktrees `../sourcedcs-told2-p1-t<N>` on `lane/told2-p1-t<N>` off `perf-step2`.
- `PERF_PDF=/home/nklx/dev/personal/sourcedcs-files/other/HAF-F16-Supplement.pdf`. An extraction lane runs `cd perf && nix develop .. -c python3 -I extraction/extract.py "$PERF_PDF" <its ids>`; the close-out runs it with no ids.
- Commit order per figure: spec, then the extractor run's data, then figure function and tests. A conflict in `manifest.json` is resolved by re-running the extractor on the merged tree, never by hand.
- `perf/extraction/checkpoints/*.yaml` are written by Task 2 only.
- New Python goes into new modules (`extraction/grid.py`, `extraction/layouts.py`); `panels.py` (868 lines) only gains the registration lines. No file above about 300 new lines.
- Chart units in data, pilot units at the function boundary (`grossWeightLb`, `altitudeFt`, `fuelLb`, `timeMin`, `distanceNm`, `trueAirspeedKt`, `fuelFlowLbPerHr`).
- One spec per page: B4-3's tables are its sheets 2 to 51 (`B4-3.sh2` … `B4-3.sh51`, as printed), not one spec per altitude (this plan's call; TOLD.md 2.6 is updated in Task 9).

## Review Focus

1. **GW beyond a table's last printed column between two DI tables** (sea level, DI 30, 35,000 lb: DI 0 ends at 34): reads, with `extrapolated: true`; 37,000 lb (past DI 0's next column, 36) is `OutOfChart` on `gross_weight`. Pinned in Task 1 (synthetic) and Task 3 (real data).
2. **A blank inside a row** (a KTAS below Vmin at a heavy GW) is `OutOfChart` on `true_airspeed`, never extrapolated, even when the GW is near the table's end. Pinned in Tasks 1 and 3.
3. **Temperature deviation:** 0 °C gives factor 1, −10 °C uses the −20 °C column at half, beyond ±20 °C is `OutOfChart` on `temperature_deviation` (no extrapolation; 5.1). Pinned in Task 3.
4. **Altitude between two tables where one lacks the DI** (38,000 ft, DI 300: 40,000 ft prints only up to 250) is `OutOfChart` on `drag_index`. Pinned in Task 3.
5. **Climb to ceiling vs to an altitude:** `toCeiling: true` reads the dashed ceiling lines and ignores `altitudeFt`; a typed altitude above the solid lines' drawn range is `OutOfChart` on `altitude`. Pinned in Task 6.

## Execution notes for the supervisor

- Waves (at most 4 agents at once, every subagent on Opus 5.5): **A** Task 0 (questioner), Tasks 1, 2 · **B** Task 1b (after the rulings), Task 5 · **C** Tasks 3, 4, 6 · **D** Tasks 7, 8 · **E** Task 9. Tasks 3 and 4 need 1 and 1b; 5 to 8 need 1 and the rulings; 5 and 6 need Task 2's checkpoints merged.
- `tests/helpers/sample-runners.ts` and the pinned id list in `tests/sample-problems.test.ts` take an entry from every figure task: append-only conflicts, keep both sides.
- Task 2's reader sees only page renders: not `perf/data/`, `perf/extraction/out/`, any step 2 spec, or PyMuPDF's vector data.
- One review mid-plan (after wave C) and one at the end, not per task.
- Known risk: samples near zero (B3-4 "fuel to 2,500 ft = 68 lb", time 0.4 min) cannot meet 2 %. Those samples carry `tolerance_abs` (Task 1), one minor grid division of the output axis, named in a spec comment. No other sample gets it.

## Questioner rulings

Task 0 fills this section before wave B. Each ruling: the page evidence (in `docs/wip/TOLD-STEP2-P1-EVIDENCE.md`), the decision, and which task it binds. Rulings override task text.

The evidence file has the coordinates. Its four supervisor questions (S1 to S4) have defaults, and these rulings
already apply them.

**Q1 Pages (Tasks 2-8, 9).**
- Chart and table indexes are as in TOLD.md 2.1.
- The text pages are one lower than written: Part 3 is 308-309 (ground operation fuel on 308), Part 4 is 318-321 and
  Part 6 is 381-382. Task 2 step 3 reads 308-309, and Task 9 corrects 2.1 (S3).
- Index 386 (B6-3) is 672 x 846 pt: its `image_clip` and frames come from that page, not from a 612 x 792 template.

**Q2 Quantity names and units (Tasks 3-8).** Data stays in chart units, and each quantity name has one unit across all
figures:

| Name | Unit | Used by |
| --- | --- | --- |
| `gross_weight` | 1000 lb | all |
| `altitude` | 1000 ft | B3-4, B3-5, B6-1, B6-2, B6-3 (SL is 0) |
| `pressure_altitude` | ft | B3-1, B3-2 temp param 0, 2000, …, 8000 |
| `temperature` | °C | |
| `temperature_deviation` | °C | |
| `drag_index` | "" | |
| `fuel` | lb | B3-4 and B3-5 sh1, B6-2, B4-4 descent fuel, B4-5 |
| `fuel_hundreds` | 100 lb | B3-1, B3-2, B6-1 sh2 (printed "100 POUNDS"); the figure multiplies by 100 |
| `time` | min | |
| `range` | nm | every chart distance in nm, B4-4's range cells |
| `descent_range` | nm | B4-4 and B4-5 descent columns |
| `total_range` | nm | B4-5 key |
| `optimum_altitude` | 1000 ft | B3-3, B4-1, B4-4 "K" cells |
| `cruise_ceiling` | 1000 ft | |
| `best_altitude` | ft | B4-5 |
| `specific_range` | nm/lb | |
| `mach` | "" | |
| `airspeed` | KIAS | B6-3 input, climb schedules, descent speed |
| `true_airspeed` | kt | |
| `fuel_flow` | lb/h | |
| `factor` | "" | |
| `fuel_on_board` | lb | B4-4 key |

- `distance` stays step 1's 1000 ft and is not used for nm.
- `bank_angle` (deg) exists only in `b4-3-bank.ts`.

**Q3 Guide lines that are not monotone (Task 1b; Task 5).** B3-1 and B3-2's DI guide lines run against their net
direction by up to 20.8 pt, but never cross.
- Task 1b adds the guideline direction `free`. It must be the only family. It skips `check_monotonic`, and it asserts
  instead that the lines keep their baseline order at 50 inputs evenly spaced across the panel, at least 1 pt apart.
- This is one of three allowed exceptions to "panels.py only gains the registration lines" (with Q4 and the
  `GUIDE_DIRECTIONS` constant). It is at most about 25 lines; the rest goes in `grid.py` or a new `extraction/guides.py`.
- Task 5 uses `families: {di: free}` on all nine DI panels. `count` is the number of lines that reach the baseline
  (evidence: 6/5/5, 6/6/6, 7/5/7), checked on the overlay.

**Q4 Curve order with one known inversion (Task 1b; Tasks 5, 7).** On B3-3's and B4-1's optimum altitude panels the
DI 100 curve lies below 150 and 200.
- `order` gains an optional `skip: [[100, 150]]`: pairs of consecutive param values that are not checked, each pair
  required to be consecutive in `values`.
- Task 5 uses it on B3-3's upper panel and Task 7 on B4-1's upper panel. Every other order check stays.

**Q5 Declared grids (Task 1b; Tasks 4-8).** Task 1b adds a spec panel `declared_grid` (in `grid.py`): `id`, `keys`,
`value`, `cells` written in the spec, and either `text:` (strings that must each appear in `page_text`, whitespace
collapsed) or `source:` (a comment naming the drawn labels it copies, with the render it was read from). Uses:
- B3-3's Mach table (text).
- B3-4 and B3-5's climb schedule, as two grids keyed `drag_index` [0, 50, 100, 150, 200, 300, 400] (`airspeed`,
  `mach`; text "470/0.90" and so on).
- B6-1's descent speed keyed [0, 50, 100, 200, 300, 400] (text).
- B4-1's Mach keyed `drag_index` [0, 50, …, 400] by 50, one value per DI line: .90 .90 .85 .82 .82 .77 .73 .70 .67
  (`source:`, drawn).
- B4-4's arrow Mach and footnote values (0-key grids, text such as "0.44M" and "* START DESCENT AT 9 NM. 41 LB FUEL
  USED IN DESCENT.").
- B4-4's SL footnote values 0 and 0 (`source:`: "SL blocks print no footnote: no descent").

**Q6 `grid_table` details (Task 1b; Tasks 3, 4).**
- **Blank markers:** a cell that is empty after `page_text`'s mapping, `---` or `----` is `null`. Any other
  non-number fails, naming the cell. B4-4's em dashes are already empty (`\t`).
- **Suffixes:** an optional per-grid `suffix:` is stripped before parsing ("K" for B4-4's altitude, "M" where needed).
- **Key scale:** an optional per-key `scale:` divides the printed key label (B4-5's "20,000" becomes `gross_weight`
  20).
- **Row keys:** a grid may take row keys from more than one printed column (B4-5: GW printed once per block of five
  range rows, then the range).
- **Factor columns:** columns map to key values by name, so B4-3's printed order (+20, then -20) is written ascending.
- **`rises_along`:** takes `tolerance:` in value units (B4-3 `fuel_flow`: 30 lb/h; the largest printed fall is
  25 lb/h).
- **Rules:** `l` pieces (B4-3) or filled `re` rectangles (B4-4, B4-5) both count.

**Q7 B4-3 layouts and keys (Tasks 1b, 3).**
- Layouts: `B4-3.yaml` holds `top` and `bottom` (the row bands of the evidence), and the columns are shared. Each grid
  declares its GW key from its own page header: variant A [20…42 by 2], B [20…38 by 2, 42, 46], C [22…40 by 2, 44, 48].
  This replaces the contract table's single "20-42 by 2".
- DI 400 pages and the five single-table cases have only `top`.
- 45,000 ft is sheets 50-51 (DI 0-150), 40,000 ft sheets 47-49 (DI 0-250).
- Row to id:
  - First MIL row: `vmin.fuel_flow` (and `vmin.fuel_flow_factor`).
  - VMIN: `vmin.true_airspeed` and its factor.
  - Second MIL row: `vmax.fuel_flow`.
  - VMAX: `vmax.true_airspeed`.
  - The MAX ENDURANCE and MAX RANGE pairs: `max_endurance.*` and `max_range.*`.
- A row with no number has `null` factors.
- The sea-level id is `alt0`.

**Q8 B4-3 extrapolation only at weight-limited ends (Task 3; S1's default).**
- `cruiseIndex` marks a table weight-limited when its last filled GW column equals the last filled column of the
  sea-level table with the same DI and is not its header's last column. Today that is DI 0 up to 40,000 ft and DI 50
  up to 35,000 ft, and each such end is followed by a 2,000 lb column.
- Only those reads get `extrapolateKey: 'gross_weight'`. Every other GW past a table's last filled column is
  `OutOfChart` on `gross_weight`, `drawnRange` [first, last filled].
- An exact DI 0 input is extrapolated the same way.
- A test pins one ceiling-limited case: 35,000 ft DI 200 at 33,000 lb is `OutOfChart`.

**Q9 B4-3 blank naming (Task 3).**
- A GW whose bracketing columns are blank in the whole table (leading columns, such as sea level DI 350 below 26) is
  `OutOfChart` on `gross_weight`, `drawnRange` [first filled, last filled]. The figure function checks this before
  `gridRead`.
- A blank inside a filled column (below Vmin, past MIL thrust) stays the reader's `true_airspeed` (Review Focus 2).
- A schedule blank (`---` Vmin) is `OutOfChart` on `gross_weight` from the reader.

**Q10 B4-3 temperature (Task 3).** The factor grids keep keys [-20, 20]. `b4-3.ts` uses `1 + (f(±20) - 1)·|dev|/20`
with the column of the deviation's sign. A deviation of 0 gives 1 without reading. Beyond ±20 is `OutOfChart` on
`temperature_deviation`. The factor is never interpolated across 0.

**Q11 B4-4 (Tasks 1b, 4).**
- **Blocks:** per sheet, three blocks of 7 rows. One `grid_table` per block, with a layout `B4-4.yaml` per sheet pair
  (1/3 and 2/4 share columns; block y from the evidence).
- **Grids per block:**
  - `at<ft>.range` (sheets 1-2) or `at<ft>.time` (sheets 3-4)
  - `at<ft>.optimum_altitude` (`suffix: K`) and `at<ft>.optimum_mach` (`cell_pair: '/'`)
  - `at<ft>.optimum_range` or `at<ft>.optimum_time`
  - `at<ft>.descent_range` and `at<ft>.descent_fuel`
  - all keyed `fuel_on_board` [200, 400, 600, 800, 1000, 1500, 2000]
- **0-key `declared_grid`s:** `at<ft>.remain_mach`, `at<ft>.remain_descent_range` and `at<ft>.remain_descent_fuel`
  (Q5; SL 0/0).
- **Blank rows** (200 lb loiter and divert 40k, 400 lb loiter 30k/40k) are `null`, so 200 lb there is `OutOfChart` on
  `fuel_on_board`, `drawnRange` [first filled, 2000].
- **No `rises_along`** (the optimum altitude is not monotone).
- **Bracketing the altitude blocks:** a block whose row is blank is `OutOfChart` on `fuel_on_board`.

**Q12 B4-5 (Tasks 1b, 4).**
- One `grid_table` per sheet with a filled-rectangle layout (evidence).
- Row keys `gross_weight` (`scale: 1000`) × `total_range`.
- `best_altitude` ft keyed by those.
- `fuel` and `descent_range` from `cell_pair: '/'` keyed by those × `drag_index` [0…250 by 50].
- Sheet 2's `must_contain` includes "0/215, 50/220, 100/230".

**Q13 B3-1 and B3-2 (Task 5).**
- **Per sheet seven panels:**
  - `temp`: `curve_family`, input `temperature` on y, param `pressure_altitude`, output `carry`.
  - Three GW `curve_family` panels: input `carry`, param `gross_weight` 16…48 by 4, output `fuel_hundreds`, `time`,
    `range` (top to bottom).
  - Three `guideline_panel`s (Q3, baseline DI 0).
- **Labels** are drawn, so anchors are page points read on the renders.
- **B3-1's GW panels** need `join: true, max_gap_pt: 12` (the 36 line's label gap).
- **B3-2 sh2's temp panel** needs `join: true`.
- **B3-1's heavy GW curves** (36-48) end inside the panel: a carried position past them is `OutOfChart` on
  `temperature` (Task 5's "names a pilot input").

**Q14 B3-3 (Task 5).**
- **Upper panel:** `optimum_altitude` with `param.shared` [0, 50] and `order: {output: falls, check_at: <a GW inside
  every curve, such as 32>, skip: [[100, 150]]}`.
- **Lower panel:** `cruise_ceiling` with DI [0, 100, 200, 300, 400], falling.
- **Mach:** Q5's declared grid.
- **DI 150 on the ceiling** interpolates 100-200, as the sample expects (36.24).

**Q15 B3-4 and B3-5 (Tasks 1b, 6).**
- **Top panel, two `curve_family` panels on the same frame:**
  - `altitude`: solid, `join: true, min_chain_pt: 30`, params as drawn: 314 and 316 5…50 by 5; 315 10…50 by 5; 317
    10, 20, 25, 30, 35, 40, 45, 50.
  - `ceiling`: dashed, `join: true, max_chain_pt: 14, min_span_pt: 30`, plus `max_gap_pt: 12` on 315, param
    `drag_index` 0, 50, 100, 150, 200, 300, 400.
- **SL is the top frame's left edge, not a line.** For altitudes below the lowest drawn line, `climb.ts` interpolates
  the carry linearly between the lower panel's common origin (every DI curve's first input; output 0) and the lowest
  line. That is how the "68 lb to 2,500 ft" sample is read on sh1.
- **Lower panel:** `curve_family` with `join: true`.
- **Temperature panel:**
  - `families: {inc: rises, dec: falls}`. A positive deviation reads `inc`, a negative one `dec`, and 0 skips the
    panel.
  - The input is |deviation|.
  - The clip excludes the 2000 lb line that misses the baseline by 0.04 °C. Its comment says fuel above the 1800 lb
    line at the baseline is out of chart on a non-zero deviation.
- **Deviation axes:** Task 1b adds an optional axis key `tick_lines: {value: page coordinate}` (`geom.fit_axis`;
  each coordinate must be a grid line within 0.05 pt, and each value's label must still be found in the band within
  4 pt). B3-4 and B3-5 use it for `temperature_deviation`, because the "±" glyph defeats snapping.
- **Review Focus 5:** a typed altitude whose bracketing solid line does not reach the GW is `OutOfChart` on
  `altitude`, `drawnRange` [0, the highest altitude whose line reaches that GW]. It is never the reader's
  `gross_weight`.
- **On B3-5,** `toCeiling` reads the combat ceiling lines (S4).

**Q16 B4-1 (Task 7).**
- **Upper panel:** `optimum_altitude`, with 0-50 shared and Q4's skip.
- **Lower panel:** `specific_range`, 9 curves, falling with DI (the lane checks this at one GW).
- **Mach:** Q5's declared grid keyed `drag_index` [0…400 by 50]. `optimumMach` reads it at the input DI, interpolated.
  It does not depend on GW.

**Q17 B4-2 and B4-3 sheet 1 (Task 7).**
- **Both are image-only.**
- **`fuelFlowConversion`:** `mach` within [0.3, 1.0] and `temperature` within [-80, 60] °C, else `OutOfChart` on that
  input. A KTAS beyond the drawn 700 kt axis is `OutOfChart` on `mach`, range up to the Mach that reaches 700 kt at
  the temperature (final review m4). The specific range is not bounded (a positive number).
- **`effectiveGrossWeight`:** bank within [0, 60]° (the drawn range), else `OutOfChart` on `bank_angle`, `drawnRange`
  [0, 60]. GW is not bounded.

**Q18 B6-1 (Task 8).**
- **Per sheet:**
  - The left `curve_family`: input `altitude`, param `drag_index` [0, 50, 100, 200, 300, 400], `join: true`, text
    label anchors. Its output is `range` on sh1 and, on sh2, `fuel_hundreds` (upper) and `time` (lower).
  - The GW block `curve_family`: input `gross_weight`, output `carry`, with `order.check_at` on one side of GW 28
    only, such as 40.
  - A `guideline_panel` with input `carry` and `baseline` the BASELINE x (413.01 on sh1, 414.99 on sh2), falling.
- **The sample's F = 164 lb** stands. `extraction/manual-errata.yaml` records the "165 - 33" line.

**Q19 B6-2 (Task 8).**
- **Per row:**
  - The left `curve_family` (`join: true`, text anchors). Its curves start at the origin (final review m3: the
    "about 500-2,000 ft" first written here was the page labels; DI 50's fuel and time curves had lost their shared
    first segment to the extractor's de-duplication), so every altitude from sea level reads.
  - A `guideline_panel`: input `gross_weight`, baseline 28, `families: {gw: rises}`, `filter.min_span_pt: 20` (drops
    the stub).
- **Rows:** fuel (`fuel` lb), distance (`range`), time.

**Q20 B6-3 (Task 8).**
- **Per output, two `curve_family` panels on the same frame:** `gw20` solid (`join, min_chain_pt: 30, min_span_pt:
  100, min_points: 3`; `min_points` drops the 10-minute EPU line) and `gw26` dashed (`join, max_chain_pt: 14,
  min_span_pt: 100`). Each has input `airspeed`, param `altitude` [5, 10, 20, 30, 40, 50], drawn anchors.
- **GW** interpolates linearly between the two in [20, 26]. Outside that range it is `OutOfChart` on `gross_weight`,
  `drawnRange` [20, 26].
- **Altitude** outside [5,000, 50,000] ft is the reader's `OutOfChart` on `altitude`.
- **The DI note** is a correction after the rounding point.

## Interface contract (read by every task)

**Schema (Task 1).** A new panel in `Panel`'s `oneOf`:

```ts
interface GridKey { name: string; unit: string; values: number[] }   // strictly ascending
interface Grid { id: string; type: 'grid';
  keys: GridKey[];                 // outer to inner; [] for a single printed value
  value: Quantity;                 // what the cells hold
  cells: (number | null)[] }       // row-major over keys, length = product of key lengths (1 for keys [])
```

`data:check` asserts the length and the ascending keys (Ajv cannot). An image-only spec (`axes: {}`, `panels: []`) is valid: it writes the page PNG for the figure view and a figure file with no panels.

**Reader (Task 1), `src/core/read/grid.ts`:**

```ts
export interface GridValue { readonly value: number; readonly extrapolated: boolean }
export function gridRead(g: Grid, figure: string, at: Readonly<Record<string, number>>,
  opts?: { readonly extrapolateKey?: string }): Read<GridValue>;
export function between(figure: string, input: string, x: number,
  lo: { readonly at: number; readonly read: Read<GridValue> },
  hi: { readonly at: number; readonly read: Read<GridValue> }): Read<GridValue>;
export function bracket(values: readonly number[], x: number): { lo: number; hi: number } | undefined;
```

- Multilinear over every key; a value on a key uses that key alone. An `at` without one of the grid's keys, or with a key the grid lacks, throws (a chain defect).
- Outside a key's printed range: `OutOfChart(figure, key.name, x, [first, last])`.
- A blank (null) corner: `OutOfChart(figure, keys[0].name, at[keys[0].name], null)`.
- `extrapolateKey` (ADR 0176): along that key only, the table-wide last filled index is the last index where any cell is filled. An input above that key value and at most the next printed key value is extrapolated linearly from the cells at the last two filled indexes (other keys interpolated as usual); either of those cells blank is `OutOfChart`. `extrapolated: true` then, `false` otherwise. Nothing past the last printed key value.
- `between`: linear between two reads at `lo.at` and `hi.at`; an `OutOfChart` on either side is returned as is; `extrapolated` is the OR.

**Path mark (Task 1),** `src/core/path/mark.ts` gains
`{ kind: 'grid'; figure; panel; at: Readonly<Record<string, number>>; extrapolated: boolean }`. Every figure function marks each grid it read, after the read, like the chart panels. The figure page ignores the kind until plan 3.

**Steps (Task 1),** added to `STEPS` in `src/core/ctx.ts`: `altitudeFt: 100`, `machNumber: 0.01`, `fuelLb: 10`, `fuelFlowLbPerHr: 10`, `specificRangeNmPerLb: 0.001`, `timeMin: 0.1`, `distanceNm: 0.1`, `bankDeg: 1`. Temperature deviation uses `temperatureC`, KTAS and KIAS `speedKt`. `OutputKind` and `WORSE` are plan 2's.

**Test formats (Task 1).** A sample problem may carry `tolerance_abs: {<expected key>: <absolute>}` (Execution notes); `sampleWithin(problem: SampleProblem, key: string, value: number): boolean` in `tests/helpers/specs.ts` is the one place that decides (2 %, or the absolute bound when the key has one), and `sample-problems.test.ts` calls it. A checkpoint carries exactly one of `tolerance_kias` (step 1 files, unchanged) or `tolerance` (absolute, in the expected key's unit).

**B4-3 panel ids,** per DI table on a sheet, `alt<ft>.di<n>.<name>` (`alt30000.di0.fuel_flow`):

| Name | Keys | Value |
| --- | --- | --- |
| `fuel_flow` | `true_airspeed` kt 180–660 by 30, `gross_weight` 1000 lb 20–42 by 2 | `fuel_flow` lb/h |
| `fuel_flow_factor` | `true_airspeed`, `temperature_deviation` °C [−20, 20] | `factor` "" |
| `<s>.true_airspeed`, `<s>.fuel_flow` | `gross_weight` | kt, lb/h |
| `<s>.true_airspeed_factor`, `<s>.fuel_flow_factor` | `temperature_deviation` [−20, 20] | `factor` |

with `<s>` in `vmin`, `vmax`, `max_endurance`, `max_range`. The extractor asserts the altitude in the id against the page title ("Subsonic Cruise — 30,000 Feet") and the DI against the table's "DRAG INDEX = n".

**Figure functions and runner keys** (every function `(ctx, fig…, i)`; rounding ids in read order; prefixes hard-coded per sheet as in step 1):

| File | Function → outputs (all `Read<number>`) | Rounding ids | Runner inputs → outputs |
| --- | --- | --- | --- |
| `figures/climbout.ts` | `climbout(ctx, fig, prefix, i: {tempC, altitudeFt, grossWeightLb, dragIndex})` → `{fuelLb, timeMin, distanceNm}` | `<p>.fuel.gw`, `<p>.fuel.di`, `<p>.time.gw`, `<p>.time.di`, `<p>.distance.gw`, `<p>.distance.di` | — |
| `figures/b3-1.ts`, `b3-2.ts` | `climboutMil`; `climboutMaxAbToMil` (sh1), `climboutMaxAbToAb` (sh2) | prefixes `b3-1`, `b3-2.sh1`, `b3-2.sh2` | `temp_c, altitude_ft, gross_weight_lb, drag_index` → `fuel_lb, time_min, distance_nm` |
| `figures/b3-3.ts` | `cruiseCeilings(ctx, fig, i: {grossWeightLb, dragIndex})` → `{optimumAltitudeFt, cruiseCeilingFt, serviceCeilingFt, optimumMach}` (service = ceiling + 650, a correction) | `b3-3.optimum`, `b3-3.ceiling`, `b3-3.mach` | `gross_weight_lb, drag_index` → `optimum_altitude_ft, cruise_ceiling_ft, service_ceiling_ft` |
| `figures/climb.ts` | `climbFuel(ctx, fig, prefix, i: ClimbInputs)` → `{fuelLb}`; `climbTimeDistance(ctx, fig, prefix, i)` → `{timeMin, distanceNm}`; `climbSchedule(ctx, fig, prefix, i: {dragIndex})` → `{kias, mach}`; `ClimbInputs = {grossWeightLb, altitudeFt, dragIndex, tempDeviationC, toCeiling: boolean}` | `<p>.di`, `<p>.temp` (sh2: `<p>.time.di`, `<p>.time.temp`, `<p>.distance.di`, `<p>.distance.temp`); `<p>.kias`, `<p>.mach` | — |
| `figures/b3-4.ts`, `b3-5.ts` | `milClimbFuel` / `milClimbTimeDistance` / `milClimbSchedule`; `maxAbClimb…` | prefixes `b3-4.sh1`, `b3-4.sh2`, `b3-5.sh1`, `b3-5.sh2` | `gross_weight_lb, altitude_ft, drag_index, temp_dev_c` (+ flag `to_ceiling`) → `fuel_lb` (sh1), `time_min, distance_nm` (sh2) |
| `figures/b4-1.ts` | `optimumCruise(ctx, fig, i: {grossWeightLb, dragIndex})` → `{optimumAltitudeFt, specificRangeNmPerLb, optimumMach}` | `b4-1.altitude`, `b4-1.specific_range`, `b4-1.mach` | `gross_weight_lb, drag_index` → `optimum_altitude_ft, specific_range_nm_per_lb, optimum_mach` |
| `figures/b4-2.ts` | `fuelFlowConversion(ctx, i: {mach, tempC, specificRangeNmPerLb})` → `{trueAirspeedKt, fuelFlowLbPerHr}` | `b4-2.ktas`, `b4-2.fuel_flow` | (test file, no spec sample) |
| `figures/b4-3-bank.ts` | `effectiveGrossWeight(ctx, i: {grossWeightLb, bankDeg})` → `{effectiveGrossWeightLb}` | `b4-3.bank` | (test file) |
| `figures/b4-3.ts` | `cruiseIndex(set: FigureSet): CruiseIndex`; `cruiseAtSpeed(ctx, idx, i: CruiseInputs & {trueAirspeedKt})` → `{fuelFlowLbPerHr; extrapolated: boolean}`; `cruiseSchedule(ctx, idx, schedule: 'vmin' \| 'vmax' \| 'max_endurance' \| 'max_range', i: CruiseInputs)` → `{trueAirspeedKt, fuelFlowLbPerHr; extrapolated: boolean}`; `CruiseInputs = {altitudeFt, dragIndex, grossWeightLb, tempDeviationC}` | `b4-3.fuel_flow`; `b4-3.<s>.ktas`, `b4-3.<s>.fuel_flow` (standard day; the temperature factor is a correction, not a rounding point) | sheet runners `B4-3.sh<N>`: `altitude_ft, drag_index, gross_weight_lb, temp_dev_c` (+ `true_airspeed_kt`) → `fuel_flow_lb_per_hr`, `max_range_ktas`, `max_range_fuel_flow_lb_per_hr`, … |
| `figures/b4-4.ts` | `divert(ctx, figs, i: {fuelLb, altitudeFt})` → `{remainRangeNm, remainMach, remainDescentNm, remainDescentFuelLb, optimumRangeNm, optimumAltitudeFt, optimumMach, optimumDescentNm, optimumDescentFuelLb}`; `loiter(…)` the same with `…TimeMin` | `b4-4.divert.<output>`, `b4-4.loiter.<output>` | `fuel_lb, altitude_ft` → snake_case outputs |
| `figures/b4-5.ts` | `shortRange(ctx, fig, prefix, i: {grossWeightLb, rangeNm, dragIndex})` → `{bestAltitudeFt, fuelLb, descentRangeNm}` | `<p>.altitude`, `<p>.fuel`, `<p>.descent` | `gross_weight_lb, range_nm, drag_index` → `best_altitude_ft, fuel_lb, descent_range_nm` |
| `figures/b6-1.ts` | `maxRangeDescentRange(ctx, fig, i: DescentInputs)` → `{rangeNm}`; `maxRangeDescentFuelTime` → `{fuelLb, timeMin}`; `maxRangeDescentSpeed` → `{kias}`; `DescentInputs = {altitudeFt, dragIndex, grossWeightLb}` | `b6-1.sh1.altitude`, `b6-1.sh1.gw`, `b6-1.sh1.kias`; sh2 `…fuel.altitude`, `…fuel.gw`, `…time.altitude`, `…time.gw` | `altitude_ft, drag_index, gross_weight_lb` → `range_nm`; `fuel_lb, time_min` |
| `figures/b6-2.ts` | `penetrationDescent(ctx, fig, i: DescentInputs)` → `{fuelLb, rangeNm, timeMin}` | `b6-2.<out>.di`, `b6-2.<out>.gw` for fuel, range, time | same → `fuel_lb, range_nm, time_min` |
| `figures/b6-3.ts` | `engineOutDescent(ctx, fig, i: {kias, altitudeFt, grossWeightLb, dragIndex})` → `{timeMin, distanceNm}` (−1 % per 10 DI, a correction) | `b6-3.time`, `b6-3.distance` | `kias, altitude_ft, gross_weight_lb, drag_index` → `time_min, distance_nm` |

A "difference" (climb from a higher altitude, descent to a level above sea level) is plan 2's: each figure reads one altitude.

---

### Task 0: Questioner — page evidence and rulings

**Files:** Create `docs/wip/TOLD-STEP2-P1-EVIDENCE.md`; modify this plan's "Questioner rulings".

- [ ] **Step 1: Read every plan 1 page** (indexes 309–386 in TOLD.md 2.1) at 300 dpi and through PyMuPDF's drawings and words, with scratch scripts in the scratchpad only.
- [ ] **Step 2: Answer per chart,** with page coordinates: the panels in reading order and which axes are scaled or carried; where curve labels sit (text layer or drawn) and how `labels` will name them; line styles (B3-4/B3-5 solid vs dashed); B4-1's Mach labels (one per DI line or varying, so a `grid` keyed `drag_index` or `[drag_index, gross_weight]`, values declared in the spec); B6-3's curve parameters (one GW per altitude, or GW and altitude both, and the GW rule that follows); B3-2's and B3-5's shape against B3-1's and B3-4's.
- [ ] **Step 3: Answer per table:** B4-3's header and row variants across sheets 2–51 (column x ranges, which rows exist, the 40,000 and 45,000 ft pages), the blank markers used; B4-4's "ALT/MACH" cells, the arrow-column Mach, the footnotes (and the sea-level block, which has none: 0 nm, 0 lb declared in the spec with a comment, unless the page says otherwise); B4-5's "fuel/descent" cell pairs.
- [ ] **Step 4: Write the rulings** into this plan, numbered Q1…, each naming the task it binds. Commit `docs(perf): step 2 plan 1 evidence and questioner rulings`.

### Task 1: Grid type, reader, steps, marks and test formats

**Files:**
- Modify: `perf/schema/charts.schema.json`, `perf/src/core/data/types.ts` (generated), `perf/src/core/ctx.ts`, `perf/src/core/path/mark.ts`, `perf/tests/helpers/specs.ts`, `perf/tests/helpers/checkpoints.ts`, `perf/tests/sample-problems.test.ts`, `perf/tests/checkpoints.test.ts`, `perf/tests/data-check.test.ts`, `perf/scripts/data-check.ts`
- Create: `perf/src/core/read/grid.ts`, `perf/tests/read-grid.test.ts`, `perf/tests/fixtures/data-ok-grid/` (`X1-5.json` with one 2-key grid and one 0-key grid, page PNG, manifest)

**Interfaces:** Produces the schema, reader, mark, steps and test formats of the contract.

- [ ] **Step 1: Write the failing tests** in `read-grid.test.ts` on a synthetic grid, keys `true_airspeed` [180, 210, 240] × `gross_weight` [20, 22, 24, 26], cells with row 180 filled only at 20–22 (a Vmin blank) and the whole table's last filled GW column 24 (26 blank everywhere):
  - on a key: `(210, 22)` → the cell; between: `(225, 23)` → the bilinear mean of the four cells;
  - `(170, 22)` → `OutOfChart` `true_airspeed`, `drawnRange [180, 240]`; `(210, 28)` → `gross_weight`, `[20, 26]`;
  - `(180, 23)` → `OutOfChart` on `true_airspeed`, `drawnRange null` (blank inside the row; Review Focus 2), also with `extrapolateKey: 'gross_weight'`;
  - `(210, 25)` without the option → `OutOfChart`; with `extrapolateKey: 'gross_weight'` → `c(24) + 0.5·(c(24) − c(22))` (half a step), `extrapolated: true` (Review Focus 1); `(210, 26)` → `2·c(24) − c(22)` (a full step), still `true`; `(210, 26.5)` → `OutOfChart` `gross_weight`;
  - a 0-key grid reads its one cell for `{}`; an `at` missing a key throws;
  - `between` at the midpoint averages and ORs `extrapolated`; an `OutOfChart` on either side passes through;
  - `data-check.test.ts`: `data-ok-grid` passes; a copy with one cell too many, and one with a descending key, fail naming the file;
  - `sampleWithin`: expected 0.4 with value 0.5 fails without `tolerance_abs` and passes with `tolerance_abs: {time_min: 0.1}`; expected 1,000 with 1,019 passes and 1,021 fails (2 %); `checkpoints.test.ts`: a checkpoint with both `tolerance` and `tolerance_kias`, or neither, throws naming the file; one with `tolerance` is checked against it.
- [ ] **Step 2: Run** `cd perf && nice -n 19 node --test tests/read-grid.test.ts tests/data-check.test.ts tests/checkpoints.test.ts tests/sample-problems.test.ts`. Expected: FAIL (`gridRead` and `sampleWithin` not defined, `grid` unknown to the schema).
- [ ] **Step 3: Schema** (`Grid`, `GridKey`), `npm run types:gen`; the length and ascending checks in the data-check script.
- [ ] **Step 4: `read/grid.ts`** per the contract (corner enumeration over the bracketing indexes; the extrapolation branch only on `extrapolateKey`).
- [ ] **Step 5: STEPS, the `grid` mark, `tolerance_abs` in `specs.ts` and the sample test, `tolerance` in the checkpoint loader.**
- [ ] **Step 6: Run** the four test files, then `npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 7: Commit** `feat(perf): grid panel type and reader (ADR 0176), step 2 steps, grid mark, absolute tolerances`.

### Task 1b: Extractor — grid tables, shared layouts, image-only specs

**Files:**
- Create: `perf/extraction/grid.py` (the `grid_table` spec panel → `grid` data panels), `perf/extraction/layouts.py` (`layout:` resolution), `perf/extraction/layouts/` (empty until Task 3)
- Modify: `perf/extraction/panels.py` (register `grid_table` in `TYPES` and `KEYS` only), `perf/extraction/extract.py` (image-only spec; `summary` and `tables_text` for grids), `perf/extraction/output.py` (figure JSON with no panels), `perf/README.md` (the new spec keys)

**Interfaces:**
- Consumes: Task 1's schema; Task 0's rulings on the table variants.
- Produces: spec panel `grid_table` — one printed table read like `table` (column x ranges, row band, row labels) and written as the `grid` panels its spec names, each with the key values the spec declares and the extractor asserts against the printed header and row labels; `null` for the page's blank markers; thousands separators parsed; an optional `cell_pair: '/'` splitting one printed cell into two grids (B4-5 "fuel/descent"); an optional per-grid `rises_along: <key>` assert (filled cells strictly rising along that key). A panel key `layout: <file>.<name>` merges `extraction/layouts/<file>.yaml`'s mapping `<name>` under the panel's own keys (the panel's keys win); the extractor asserts the page's table rules lie within 1 pt of the layout's column edges, so a page that differs fails naming the column.

- [ ] **Step 1: Implement** `grid.py` and `layouts.py` on `panels.table`'s word clustering (import, do not copy); image-only specs skip `fit_axis`, `check_titles` and the overlay.
- [ ] **Step 2: Prove it** with uncommitted scratch specs: B4-3 sheet 2 (both tables), sheet 50 (45,000 ft), B4-4 sheet 1 (one altitude block), B4-5 sheet 1 (`cell_pair`), and an image-only B4-2. Record the counts in the report.
- [ ] **Step 3: Regression.** No-id extraction: exit 0, `git status --short perf/data` empty.
- [ ] **Step 4: Commit** `feat(perf): grid tables, shared table layouts and image-only specs in the extractor`.

### Task 2: Hand-read checkpoints

**Files:** Create `perf/extraction/checkpoints/B3-2.sh1.yaml`, `B3-2.sh2.yaml`, `B3-5.sh1.yaml`, `B3-5.sh2.yaml`

**Interfaces:** Consumes the runner keys and the `tolerance` format of the contract. Produces 12 checkpoints, 3 per sheet.

- [ ] **Step 1: Render** page indexes 311, 312, 316, 317 at 300 dpi (`get_pixmap(dpi=300)` only).
- [ ] **Step 2: Choose inputs** on printed grid lines where possible, inside every panel; across the set at least one hot (+20 °C or 40 °C) and one cold case, one heavy and one light GW, one DI of 300 or more; on B3-5 one `to_ceiling` case.
- [ ] **Step 3: Read** each value along the manual's procedure (Part 3 text, page 309–310), measuring pixel positions against the grid.
- [ ] **Step 4: Write** the four files: `tolerance` one minor grid division of the output axis (fuel, time or distance), `source: hand`, `read_by: step 2 plan 1 task 2 reviewer`, `date`.
- [ ] **Step 5: Verify** `nice -n 19 node --test tests/checkpoints.test.ts`. Expected: PASS, the 12 new cases todo "not extracted yet".
- [ ] **Step 6: Commit** `test(perf): 12 hand-read climbout and MAX AB climb checkpoints`.

### Task 3: Figure B4-3, subsonic cruise tables

**Files:**
- Create: `perf/extraction/layouts/B4-3.yaml`, `perf/extraction/specs/B4-3.sh2.yaml` … `B4-3.sh51.yaml` (50), `perf/src/core/figures/b4-3.ts`, `perf/tests/figure-b4-3.test.ts`, `perf/tests/b4-3-data.test.ts`, data (extractor)
- Modify: `perf/tests/helpers/sample-runners.ts`, `perf/tests/sample-problems.test.ts`

**Interfaces:** Consumes `gridRead`, `between`, `bracket`, `extrapolateKey`. Produces `cruiseIndex`, `cruiseAtSpeed`, `cruiseSchedule`, `CruiseIndex`, `CruiseInputs`.

- [ ] **Step 1: Layout and specs.** One layout per table position and variant (Task 0's rulings); each sheet spec names its page, title (`must_contain` with the altitude and both DI lines) and two `grid_table` panels (one on 45,000 ft's last page if so printed) with `layout:` and its ids. `rises_along: gross_weight` on `fuel_flow`. The 30,000 ft DI 0 sheet (`B4-3.sh37`, index 360; sheet = index − 323) carries the samples: `{altitude_ft: 30000, drag_index: 0, gross_weight_lb: 20000, true_airspeed_kt: 360, temp_dev_c: 0}` → `{fuel_flow_lb_per_hr: 1785}`, the same with `temp_dev_c: 10` → `1850`, and `{…, temp_dev_c: 10}` without a KTAS → `{max_range_ktas: 425, max_range_fuel_flow_lb_per_hr: 2036}` (the manual's T and U), and at `temp_dev_c: 0` → `416`, `1990`.
- [ ] **Step 2: Extract** `B4-3.sh2` … `B4-3.sh51`. Expected: exit 0, 91 DI tables. A reviewer agent compares `extraction/out/B4-3-tables.txt` with the page renders: per sheet three KTAS rows and every schedule row, and every cell of the 30,000 ft DI 0 table. Differences go to the supervisor, never into an edited data file.
- [ ] **Step 3: Write the failing tests.** `b4-3-data.test.ts`: every altitude × DI of TOLD.md 2.1 present once (91), fuel flow at a fixed KTAS and GW non-decreasing with DI where both cells are filled. `figure-b4-3.test.ts`: rounding ids `['b4-3.fuel_flow']` and `['b4-3.max_range.ktas', 'b4-3.max_range.fuel_flow']`; Review Focus 1 to 4 on real data (sea level DI 30 at 35,000 lb extrapolated, at 37,000 lb `OutOfChart`; 180 KTAS at 40,000 lb sea level `OutOfChart` `true_airspeed`; −10 °C at half the −20 °C factor, +25 °C `OutOfChart` `temperature_deviation`; 38,000 ft DI 300 `OutOfChart` `drag_index`); altitude 32,000 ft lies between the 30,000 and 35,000 ft results; altitude below sea level and above 45,000 ft `OutOfChart` `altitude`; one `grid` mark per grid read.
- [ ] **Step 4: Run** `nice -n 19 node --test tests/figure-b4-3.test.ts tests/b4-3-data.test.ts`. Expected: FAIL.
- [ ] **Step 5: Implement** `b4-3.ts`: `cruiseIndex` parses the panel ids of figures `B4-3.sh2`…`sh51` (a duplicate altitude × DI throws); reads bracket altitude, then DI, then the grid with `extrapolateKey: 'gross_weight'`; factor `1 + (f − 1)·|dev|/20` from the column of the deviation's sign. Add the runner for the samples' sheet and pin it.
- [ ] **Step 6: Run** the two test files and `tests/sample-problems.test.ts`. Expected: PASS.
- [ ] **Step 7: Commit** layout and specs, data, then code and tests.

### Task 4: Figures B4-4 and B4-5, diversion and short range

**Files:**
- Create: `perf/extraction/specs/B4-4.sh1.yaml` … `sh4.yaml`, `B4-5.sh1.yaml`, `B4-5.sh2.yaml`, `perf/src/core/figures/b4-4.ts`, `b4-5.ts`, `perf/tests/figure-b4-4.test.ts`, `figure-b4-5.test.ts`, data (extractor)
- Modify: `sample-runners.ts`, `sample-problems.test.ts`

**Interfaces:** Consumes Task 1b's `grid_table` (`cell_pair` on B4-5). Produces `divert`, `loiter`, `shortRange`.

- [ ] **Step 1: Specs.** B4-4 (indexes 375–378): per altitude block `at<ft>.<name>` grids keyed `fuel_on_board` lb [200, 400, 600, 800, 1000, 1500, 2000]; "ALT/MACH" split into two grids; the arrow Mach and the footnote values as 0-key grids. Samples: sh1 `{fuel_lb: 600, altitude_ft: 5000}` → `{remain_range_nm: 68, remain_mach: 0.46, remain_descent_nm: 9, remain_descent_fuel_lb: 41, optimum_range_nm: 93, optimum_altitude_ft: 30000, optimum_mach: 0.70, optimum_descent_nm: 53, optimum_descent_fuel_lb: 184}`; sh3 → `{remain_time_min: 15.0, remain_mach: 0.35, remain_descent_nm: 7, remain_descent_fuel_lb: 34, optimum_time_min: 16, optimum_altitude_ft: 20000, optimum_mach: 0.46, optimum_descent_nm: 30, optimum_descent_fuel_lb: 116}`. B4-5 (379, 380): `best_altitude` keyed `gross_weight` [20, 24, 28, 32, 36, 40] × `total_range` nm [50 … 250]; `fuel` and `descent_range` keyed those × `drag_index` [0 … 250 by 50]. Sample sh1 `{gross_weight_lb: 28000, range_nm: 150, drag_index: 200}` → `{best_altitude_ft: 30900, fuel_lb: 1499, descent_range_nm: 17.4}`.
- [ ] **Step 2: Extract** the six specs. Expected: exit 0. The reviewer agent compares every cell of the six sheets' printed-back text with the renders.
- [ ] **Step 3: Write the failing tests:** ids per function in read order; fuel 700 lb at 7,500 ft interpolates in both keys; fuel 150 and 2,100 lb `OutOfChart` `fuel_on_board`; altitude 45,000 ft `OutOfChart` `altitude`; B4-5 range 300 nm and GW 44,000 lb `OutOfChart`; DI 275 `OutOfChart` `drag_index`.
- [ ] **Step 4: Run** `nice -n 19 node --test tests/figure-b4-4.test.ts tests/figure-b4-5.test.ts`. Expected: FAIL.
- [ ] **Step 5: Implement** `b4-4.ts` (bracket the altitude blocks across sheets 1–2 or 3–4) and `b4-5.ts`; runners; pin `B4-4.sh1`, `B4-4.sh3`, `B4-5.sh1`.
- [ ] **Step 6: Run** the two files and `sample-problems.test.ts`. Expected: PASS.
- [ ] **Step 7: Commit** specs, data, then code and tests.

### Task 5: Figures B3-1, B3-2 and B3-3, climbout and ceilings

**Files:**
- Create: `perf/extraction/specs/B3-1.yaml`, `B3-2.sh1.yaml`, `B3-2.sh2.yaml`, `B3-3.yaml`, `perf/src/core/figures/climbout.ts`, `b3-1.ts`, `b3-2.ts`, `b3-3.ts`, `perf/tests/figure-climbout.test.ts`, `figure-b3-3.test.ts`, data (extractor)
- Modify: `sample-runners.ts`, `sample-problems.test.ts`

**Interfaces:** Consumes STEPS, the rulings; Task 2's B3-2 checkpoints. Produces `climbout`, `climboutMil`, `climboutMaxAbToMil`, `climboutMaxAbToAb`, `cruiseCeilings`.

- [ ] **Step 1: Specs** (indexes 310, 311, 312, 313), panels per Task 0's rulings. Samples: B3-1 `{temp_c: 40, altitude_ft: 2000, gross_weight_lb: 33000, drag_index: 150}` → `{fuel_lb: 358, time_min: 2.1, distance_nm: 8.9}`; B3-3 `{gross_weight_lb: 33000, drag_index: 150}` → `{optimum_altitude_ft: 34900, cruise_ceiling_ft: 36200, service_ceiling_ft: 36850}`. B3-3's optimum Mach table as a `grid` keyed `drag_index` [0, 50, 100, 150, 200, 300, 400].
- [ ] **Step 2: Extract.** Expected: exit 0; overlays on the printed lines.
- [ ] **Step 3: Write the failing tests:** ids exactly as the contract per function; temperature, altitude, GW and DI each below and above their drawn ranges give `OutOfChart` naming them; a carried position the GW panel does not draw names a pilot input, never a carried axis; service ceiling = cruise ceiling + 650 in `runExact`; optimum Mach at DI 250 between 0.82 and 0.73.
- [ ] **Step 4: Run** `nice -n 19 node --test tests/figure-climbout.test.ts tests/figure-b3-3.test.ts`. Expected: FAIL.
- [ ] **Step 5: Implement** the four files on `curveFamily` and `guidelinePanel` (pattern of `b2-3.ts` and `refusal-speed.ts`); runners; pin `B3-1`, `B3-3`.
- [ ] **Step 6: Run** the two files, `sample-problems.test.ts`, `checkpoints.test.ts`. Expected: PASS; B3-2's six checkpoints within tolerance (a failing one goes to the supervisor with both page positions).
- [ ] **Step 7: Commit** specs, data, then code and tests.

### Task 6: Figures B3-4 and B3-5, climb

**Files:**
- Create: `perf/extraction/specs/B3-4.sh1.yaml`, `B3-4.sh2.yaml`, `B3-5.sh1.yaml`, `B3-5.sh2.yaml`, `perf/src/core/figures/climb.ts`, `b3-4.ts`, `b3-5.ts`, `perf/tests/figure-climb.test.ts`, data (extractor)
- Modify: `sample-runners.ts`, `sample-problems.test.ts`

**Interfaces:** Consumes the rulings (solid and dashed families), Task 2's B3-5 checkpoints. Produces `climbFuel`, `climbTimeDistance`, `climbSchedule` and the six sheet functions.

- [ ] **Step 1: Specs** (indexes 314–317): the top panel's solid `altitude` family (param altitude) and dashed `ceiling` family (param drag index), the DI family, the temperature deviation guideline panel, the climb schedule as `grid`s keyed `drag_index` (KIAS, Mach). Samples on B3-4 sh1: `{gross_weight_lb: 33000, altitude_ft: 34900, drag_index: 150, temp_dev_c: 10}` → `{fuel_lb: 1087}`; `altitude_ft: 2500` → `{fuel_lb: 68}` with `tolerance_abs`; `altitude_ft: 35550` → `{fuel_lb: 1142}`. On sh2: `altitude_ft: 35550` → `{distance_nm: 75, time_min: 9.6}`; `altitude_ft: 2500` → `{distance_nm: 3, time_min: 0.4}` with `tolerance_abs`. Schedule DI 150 → 390 KIAS, M 0.82.
- [ ] **Step 2: Extract.** Expected: exit 0; the overlay shows the dashed family apart from the solid one.
- [ ] **Step 3: Write the failing tests:** ids per function; Review Focus 5 (`toCeiling` ignores `altitudeFt` and differs from a typed altitude; an altitude above the solid lines' range `OutOfChart` `altitude`); temperature deviation ±25 °C `OutOfChart`; schedule DI 175 between DI 150 and 200.
- [ ] **Step 4: Run** `nice -n 19 node --test tests/figure-climb.test.ts`. Expected: FAIL.
- [ ] **Step 5: Implement** `climb.ts`, `b3-4.ts`, `b3-5.ts`; runners; pin `B3-4.sh1`, `B3-4.sh2`.
- [ ] **Step 6: Run** the file, `sample-problems.test.ts`, `checkpoints.test.ts`. Expected: PASS, B3-5's six checkpoints within tolerance.
- [ ] **Step 7: Commit** specs, data, then code and tests.

### Task 7: Figures B4-1, B4-2 and B4-3 sheet 1

**Files:**
- Create: `perf/extraction/specs/B4-1.yaml`, `B4-2.yaml` (image-only), `B4-3.sh1.yaml` (image-only), `perf/src/core/figures/b4-1.ts`, `b4-2.ts`, `b4-3-bank.ts`, `perf/tests/figure-cruise-charts.test.ts`, data (extractor)
- Modify: `sample-runners.ts`, `sample-problems.test.ts`

**Interfaces:** Produces `optimumCruise`, `fuelFlowConversion`, `effectiveGrossWeight`.

- [ ] **Step 1: Specs.** B4-1 (index 322): two curve families over `gross_weight` (optimum altitude, specific range; param drag index) and the Mach labels in the form Task 0 ruled. Sample `{gross_weight_lb: 28000, drag_index: 0}` → `{optimum_altitude_ft: 39100, specific_range_nm_per_lb: 0.199, optimum_mach: 0.90}`. B4-2 (323) and B4-3 sheet 1 (324) image-only, `must_contain` their titles.
- [ ] **Step 2: Extract** `B4-1 B4-2 B4-3.sh1`. Expected: exit 0; two figure files with no panels.
- [ ] **Step 3: Write the failing tests:** B4-1 ids and `OutOfChart` on GW and DI; `fuelFlowConversion` at M 0.90, −56.5 °C, 0.199 nm/lb within 2 % of 516 KTAS and 2,590 lb/h, ids `['b4-2.ktas', 'b4-2.fuel_flow']`; `effectiveGrossWeight` 20,000 lb at 30° within 2 % of 23,100, 0° unchanged, bank 90° or more `OutOfChart` on `bank_angle` (the page's drawn range sets the upper bound; Task 0 reads it).
- [ ] **Step 4: Run** `nice -n 19 node --test tests/figure-cruise-charts.test.ts`. Expected: FAIL.
- [ ] **Step 5: Implement.** `b4-2.ts`: KTAS = M × 38.967854 × √(T + 273.15) (speed of sound in kt), fuel flow = KTAS / specific range. `b4-3-bank.ts`: GW / cos(bank). Runner `B4-1`, pinned.
- [ ] **Step 6: Run** the file and `sample-problems.test.ts`. Expected: PASS.
- [ ] **Step 7: Commit** specs, data, then code and tests.

### Task 8: Figures B6-1, B6-2 and B6-3, descents

**Files:**
- Create: `perf/extraction/specs/B6-1.sh1.yaml`, `B6-1.sh2.yaml`, `B6-2.yaml`, `B6-3.yaml`, `perf/src/core/figures/b6-1.ts`, `b6-2.ts`, `b6-3.ts`, `perf/tests/figure-descent.test.ts`, data (extractor)
- Modify: `sample-runners.ts`, `sample-problems.test.ts`

**Interfaces:** Produces `maxRangeDescentRange`, `maxRangeDescentFuelTime`, `maxRangeDescentSpeed`, `penetrationDescent`, `engineOutDescent`.

- [ ] **Step 1: Specs** (indexes 383–386), panels per the rulings; descent speed table as a `grid` keyed `drag_index`. Samples: B6-1 sh1 `{altitude_ft: 30000, drag_index: 50, gross_weight_lb: 30000}` → `{range_nm: 46}` and `altitude_ft: 5000` → `{range_nm: 7}`; sh2 → `{fuel_lb: 164, time_min: 10.0}` and `{fuel_lb: 33, time_min: 1.8}`; B6-2 `{altitude_ft: 30000, drag_index: 100, gross_weight_lb: 24000}` → `{fuel_lb: 57, range_nm: 18, time_min: 3.0}` and at 5,000 ft `{fuel_lb: 9, range_nm: 3, time_min: 0.5}`; B6-3 `{kias: 250, altitude_ft: 30000, gross_weight_lb: 20000, drag_index: 0}` → `{time_min: 8.0, distance_nm: 40.9}` and at 5,000 ft `{time_min: 1.5, distance_nm: 6.6}`. The small values carry `tolerance_abs` as needed.
- [ ] **Step 2: Extract.** Expected: exit 0.
- [ ] **Step 3: Write the failing tests:** ids per function; altitude, DI, GW and KIAS below and above their drawn ranges `OutOfChart` naming them; B6-3 DI 50 gives 95 % of DI 0; descent speed DI 0 215, DI 50 220 KIAS.
- [ ] **Step 4: Run** `nice -n 19 node --test tests/figure-descent.test.ts`. Expected: FAIL.
- [ ] **Step 5: Implement** the three files; runners; pin `B6-1.sh1`, `B6-1.sh2`, `B6-2`, `B6-3`.
- [ ] **Step 6: Run** the file and `sample-problems.test.ts`. Expected: PASS.
- [ ] **Step 7: Commit** specs, data, then code and tests.

### Task 9: Plan 1 close-out

**Files:** Modify `docs/wip/TOLD.md` (2.1 status, 2.6: one spec per sheet for B4-3, checkpoint list), `perf/README.md` (grid, layouts, image-only specs, `tolerance_abs`, `tolerance`), `docs/wip/TOLD-HANDOFF.md`

- [ ] **Step 1: Re-extract everything** (no ids). Expected: exit 0, `git status --short perf/data` empty.
- [ ] **Step 2: Gates** in `perf/`, each `nice -n 19`: `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run types:check`, `npm run data:check`, `npm run build`. Expected: all pass, line coverage on `src/core/` ≥ 90 %.
- [ ] **Step 3: Docs.** TOLD.md 2.1: each row's status ("Extracted, sample passes" / "checkpoints pass" / "Computed, sample passes"); 2.5's first two boxes ticked; README and handoff (state, next: plan 2's design).
- [ ] **Step 4: Commit** `docs(perf): step 2 plan 1 done`; the PR `perf-step2` → `main` waits for the human.
