# Published Points Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The waypoints of the real AIRAC cycle are in the SOT, usable in routes, and a switchable layer on the CRC map.

**Architecture:** AIP PDF -> hand-run reader -> JSON file (outside the repo) -> hand-run sender -> SOT `points.published`
-> crc-sync's follower -> the one point index -> routes, and a frame for the map. crc-sync decides which point a name
means; the client only draws what it is sent.

**Tech Stack:** Reader: Python 3 with PyMuPDF (`nix develop`), pytest. SOT: TypeScript with type stripping, PGlite tests.
crc-sync: CommonJS, `node:test`. crc-desktop: ES modules, `node:test`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-published-points-design.md`

## Does this duplicate any existing or new system?

The spec's §7 has the search. What the plan adds to it:

| Piece | Verdict |
| --- | --- |
| `tools/airac_points/` (Python) | Reads PDF tables, which only PyMuPDF does well and which `perf/extraction` also uses, for charts. Nothing to share. Stands beside `tools/fir_outlines/`. |
| `points/compare.ts` | New. `record-import.ts` fills an empty item only. `sot-http.ts` is reused for every read and send. |
| `points/published-points.js` | A follower on `followCollection`, like `stereo-routes.js`. Holds the answer, no rule. |
| `point-index.js` | Extended. The only place that decides what a name means. |
| `published-points` frame | Not in `init`: `init` is the mission, and its names make the mission fingerprint. |
| The **Points** switch | One more key in the layer menu's stored `layers`, not a new setting. |

## Global Constraints

- "Published data in the public repo" is an anti-goal: no real AIP row in code, tests, fixtures or commit messages. Tests
  use invented names and places. (Names already in the repo, such as `MANAZ`, may be used with invented positions.)
- `missionData.waypoints` is never changed: "a merge there would look like a new mission at every cycle."
- Key: "2 to 5 capital letters or digits, a letter first." Record: `{ lat, lon, boundary, entry, exit, source, cycle }`.
- The switch is "off by default, remembered per user". No explanation text in the UI.
- Files stay under about 300 lines, one job each. `ws-hub.js` is over that already: it only gets the frame's sending.
- Tests run with `nice -n 19`, only the named files; both unit suites once, in Task 6.
- Nothing is deployed, and nothing is sent to the live SOT, without the human's approval.
- Commit by path. Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. A squadron route fix and a published point share a name but not a place: the map and the routes use the same place
   (Task 3).
2. Two different mission points share a name, far apart: both stay on the map, as today (Task 5).
3. A neighbour's list has a boundary point Turkey's list already holds: the stored one stays, and the tool says so (Task 2).
4. The SOT goes away while the layer is on: the points stay (Task 3).
5. The mission changes while the layer is on: the points are worked out again against the new mission (Tasks 3, 4).

---

### Task 1: The SOT keeps published points

**Files:**
- Create: `sot/migrations/points/0001_points_published.sql`, `sot/src/domains/points/domain.ts`,
  `sot/src/domains/points/validate.ts`
- Modify: `sot/src/domains/served.ts` (after routes, and its head comment)
- Test: `sot/tests/points-published.test.ts`; the lists in `sot/tests/migrate.test.ts` and `sot/tests/p05-e2e.test.ts`

**Interfaces:**
- Produces: domain `points`, item `published`; `createPointsDomain(): Domain`;
  `validatePublishedPoint(key: string, record: Record<string, unknown>)`, returning what `validateStereoRoute` returns.

- [ ] **Step 1: Write the failing test**, in the shape of `routes-stereo.test.ts` (`withDb`, `send`, `detail`):

```ts
const P = { lat: 37.5, lon: 35.25, boundary: true, entry: 'ODD', exit: null, source: 'AIP-TR', cycle: '2026-11-26' };

test('the domain is points, item published, sent by admin only');            // senders deepEqual ['admin']; crc-sync gets 403
test('a put is stored and read back sorted by key, and a delete removes it'); // as in routes-stereo
test('the key is 2 to 5 capital letters or digits, a letter first');
//   ok: 'AA', 'AAAAA', 'A1234'; refused with /key must be/: 'A', 'AAAAAA', '1AAAA', 'aaaaa', 'AA AA'
test('a record has exactly its seven fields');
//   refused, detail names the field: lat 90.1, lat '37', lon -180.1, boundary 'yes', entry 'BOTH', exit undefined,
//   source '', source 'aip tr', cycle '26-11-26', cycle '2026-13-01'; { ...P, remarks: 'x' } -> /unknown key remarks/
test('entry and exit are null, ODD, EVEN or ANY');                            // each accepted in both fields
```

- [ ] **Step 2:** `cd sot && npm ci && nice -n 19 node --test tests/points-published.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Schema `sot_points`, table `published (key text primary key, record jsonb not null)`. The item
  is a `createRecordItem` as in `routes/domain.ts`, with `notFound: 'Published point not found'` and
  `exists: 'Published point already exists'`. `source` matches `/^[A-Z][A-Z0-9-]{1,19}$/`; `cycle` is a real date.
- [ ] **Step 4:** add the migration and the domain to the two lists, then
  `nice -n 19 node --test tests/points-published.test.ts tests/migrate.test.ts tests/p05-e2e.test.ts && npm run typecheck && npm run lint && npm run format:check`.
  Expected: all pass.
- [ ] **Step 5:** Commit: `feat(sot): published points, a record per waypoint name`.

### Task 2: From the AIP to the SOT

**Files:**
- Create: `tools/airac_points/__init__.py`, `tools/airac_points/rows.py` (pure: cells to points),
  `tools/airac_points/read.py` (PDF to cells, the command line)
- Create: `sot/tools/points/compare.ts` (pure), `sot/tools/import-points.ts` (the command line, beside the other imports)
- Test: `tools/tests/test_airac_points.py`, `sot/tests/import-points.test.ts`

**Interfaces:**
- Consumes: Task 1's item; `readConnection`, `readItem`, `sendChange`, `describeRefusal`, `UsageError` (`sot-http.ts`).
- Produces:
  - `rows.points_of(rows: list[list[str]]) -> dict[str, dict]`, raising `ReadError` that names the row
  - `python3 -I tools/airac_points/read.py <pdf> <out.json>`; the file is `{ "source": "AIP-TR", "cycle": "2026-11-26",
    "points": { NAME: { lat, lon, boundary, entry, exit } } }`
  - `compare(file: PointsFile, stored: StoredPoint[]): { added, moved, changed, removed, heldElsewhere }`, `moved` with `nm`
  - `node tools/import-points.ts <file> [--go] [--allow-removals]`

The PDF is read as a table (`page.find_tables()`), not as text: wrapped remarks in the text layout end up beside the
wrong name. Checked on the current document: 620 rows, four cells each.

- [ ] **Step 1: Write the failing reader test** with invented rows (`[name, coordinates, routes, remarks]`):

```python
def one(remarks, routes='FIR BDRY, UX1'): return points_of([['QQAAA', '373000N-0351500E', routes, remarks]])['QQAAA']

def test_a_row():            # one('') == {'lat': 37.5, 'lon': 35.25, 'boundary': True, 'entry': None, 'exit': None}
def test_boundary():         # 'FIR BDRY, UX1' and the misprint 'FIR BDR, UX1' are True; 'UX1' is False
@pytest.mark.parametrize('remarks,entry,exit', [
    ('FRA (I)', None, None),
    ('FRA (I) FRA (AD): LTXX, LTXY FRA (D): LTXZ', None, None),
    ('FRA (E): ODD FL', 'ODD', None),
    ('FRA (E): ODD FL for entering aircraft', 'ODD', None),
    ('FRA (X): EVEN FL', None, 'EVEN'),
    ('FRA(X): EVEN FL', None, 'EVEN'),
    ('FRA (EX): EVEN FL for entering aircraft, ODD FL for exiting aircraft', 'EVEN', 'ODD'),
    ('FRA (EX): ODD FL for entering aircraft EVEN FL for exiting aircraft', 'ODD', 'EVEN'),
    ('FRA (EX)', 'ANY', 'ANY'),
])
@pytest.mark.parametrize('row,says', [   # ReadError, its message holds the name and `says`
    # an unknown letter 'FRA (Q)'; 'FRA (E): FL 300'; coordinates '37N'; a latitude of 12 or a longitude of 60
    # (outside 34..44 N, 24..46 E); minutes 61; the same name twice; a name 'qqaaa'; three cells
])
def test_newest_date():      # newest_date(['11 JUN 26', '26 NOV 26', '25 DEC 25']) == '2026-11-26'
```

- [ ] **Step 2:** `nix develop -c nice -n 19 python3 -m pytest tools/tests/test_airac_points.py`. Expected: FAIL, no module.
- [ ] **Step 3: Implement** `rows.py` (`points_of`, `newest_date`) and `read.py`. A table's header rows (the names row and
  the `1 2 3 4` row) are skipped; every other row goes to `points_of`. The cycle is the newest page date in the document. `read.py`
  refuses an output path inside the repo, and prints the count, the boundary count and the cycle. No row at all is an error.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5: Write the failing sender test**, with `withToolSot` as in `import-cloud-presets.test.ts`:

```ts
test('without --go it prints the difference and sends nothing');
test('a first import puts every point');                          // stored count = file count, source and cycle on each
test('a second cycle: one moved, one new, one changed, one removed');
//   prints 'moved  QQAAA 3.0 NM'; the untouched record keeps its old cycle and is not sent again
test('removing more than a fifth stops, and --allow-removals lets it through');   // 10 stored: 2 gone passes, 3 stops (exit 2)
test("another source's points are never removed or replaced");
//   a name the other source holds is printed as 'held by AIP-XX' and not sent
test('the first refusal stops it with exit 1, and a second run sends the rest');
```

- [ ] **Step 6:** `cd sot && nice -n 19 node --test tests/import-points.test.ts`. Expected: FAIL, no such tool.
- [ ] **Step 7: Implement.** A record that differs only in `cycle` is unchanged, so `cycle` says when a point last changed.
  Puts go first, then deletes, each in name order. `compare.ts` has its own distance function only if `sot/src` has none.
- [ ] **Step 8:** Run Step 6's command, then `npm run typecheck && npm run lint && npm run format:check`. Expected: pass.
- [ ] **Step 9: Try the real document**, output to the scratchpad. Expected: `620 points, 56 on a boundary, cycle 2026-11-26`.
- [ ] **Step 10:** Commit: `feat: read the AIP's waypoints and send a cycle to the SOT`.

### Task 3: crc-sync knows the names

**Files:**
- Create: `crc-sync/src/points/published-points.js`
- Modify: `crc-sync/src/airspace/geometry/point-index.js`, `crc-sync/src/flight-runtime/track-geometry.js` (`fixAt`),
  `crc-sync/src/flight-runtime/index.js` (`pointIndexOf`; the index on the runtime's result), `crc-sync/src/app.js`
- Test: `crc-sync/tests/published-points.test.mjs`; more cases in `tests/airspace-geometry.test.mjs`

**Interfaces:**
- Produces:
  - `createPublishedPoints({ onChange }): { start(sot), stop(), all(): {name, lat, lon, boundary}[], version(): number }`.
    `version()` rises only when the points differ. Its `start`/`stop` go into `app.js`'s `followers`.
  - `buildPointIndex(missionData, routeFixes, published = [])`: today's three maps plus
    `published: Map<NAME, { lat, lon, boundary }>` and `apart: { name, nm }[]`
  - `flight.pointIndex(): object|null`, for Task 4

- [ ] **Step 1: Write the failing tests:**

```js
// airspace-geometry.test.mjs: buildPointIndex and fixAt
test('a name in both lists is the mission\'s point, and is not in `published`');       // mission 'manaz', published 'MANAZ'
test('a squadron route fix gives a published name its place');                          // published.get(n) has the fix's lat/lon
test('fixAt finds a name only the published list has, in any letter case');
test('more than 1 NM apart is reported once');   // 1.2 NM -> apart [{ name: 'QQAAA', nm: 1.2 }]; 0.8 NM -> []
// published-points.test.mjs: the follower, with fakeSot
test('no SOT, or no answer: no points');
test('an old answer still serves');
test('the same answer again does not raise the version');
test('a new cycle leaves the mission fingerprint as it was');  // missionFingerprint(md) before and after, md deepEqual
```

- [ ] **Step 2:** `cd crc-sync && nice -n 19 node --test tests/airspace-geometry.test.mjs tests/published-points.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** The rule for a published name: the mission has it, leave it out; else a route fix has it, take the
  fix's place; else its own. `fixAt`'s order stays mission, route fix, published. `pointIndexOf` also rebuilds when
  `version()` moves, and logs `apart` once per mission load, as one line with a count and the names.
- [ ] **Step 4:** Run Step 2's command with `tests/flight-runtime-track-view.test.mjs tests/flight-runtime-lookups.test.mjs`
  added. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(crc-sync): published points count as fixes`.

### Task 4: The points on the wire

**Files:**
- Create: `crc-sync/src/points/points-frame.js`
- Modify: `crc-sync/src/ws-hub.js`, `crc-sync/src/app.js`, `crc-sync/tools/wire-surface.js` (only if the scan misses the
  frame); `tests/fixtures/wire-surface.json` and both `wire-protocol.js` files through `npm run wire:record`
- Test: `crc-sync/tests/points-frame.test.mjs`

**Interfaces:**
- Consumes: `flight.pointIndex()` (Task 3).
- Produces: `{ version: 1, type: 'published-points', points: [{ name, lat, lon, boundary }] }`, sorted by name;
  `pointsFrame(index: object|null)`; the hub's dep `publishedPoints: () => frame` and `sendPublishedPoints()`.

- [ ] **Step 1: Write the failing test:**

```js
test('the frame holds the index\'s published points, by name');   // a mission name is absent; keys exactly name, lat, lon, boundary
test('no mission: an empty list');
test('a new connection gets it right after init');
test('a new mission is followed by a new frame');                 // init, then published-points without the new mission's names
test('it is sent when the points or the route fixes change, and not when they are the same');
```

- [ ] **Step 2:** `cd crc-sync && nice -n 19 node --test tests/points-frame.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** `sendPublishedPoints()` compares with the last frame sent, as `_airportStateMsg`'s sender does;
  `setMissionData` always sends. `app.js` calls it from the follower's `onChange` and from `airspace.areas.onChange`.
- [ ] **Step 4:** `npm run wire:record`, then
  `nice -n 19 node --test tests/points-frame.test.mjs tests/wire-protocol.test.mjs tests/ws-hub-wire-strictness.test.mjs`.
  Expected: PASS; `WIRE_PROTOCOL` is 12 in both files (11 shipped with v2.6.0).
- [ ] **Step 5:** Commit: `feat(crc-sync): send the published points to the map`.

### Task 5: The layer on the CRC map

**Files:**
- Create: `crc-desktop/app/public/js/published-points.js` (keeps the frame's points, builds the GeoJSON; imports nothing)
- Modify: `app.js` (the frame), `map-layers-overlays.js` (source and layers), `map-setup.js`, `airspace-layer-menu.js`,
  `airspace-layer.js` (applies the switch), `route-line.js`, `geojson.js`, all in `crc-desktop/app/public/js/`
- Test: `crc-desktop/tests/published-points.test.mjs`, more cases in `tests/airspace-layer-menu.test.mjs` and
  `tests/route-line.test.mjs`, `crc-desktop/e2e/published-points.spec.js`

**Interfaces:**
- Consumes: Task 4's frame.
- Produces: `setPublishedPoints(points)`, `publishedPoints()`, `publishedPointsGeoJson(points)`;
  `oncePerName(waypoints)`; `routeLine(names, mission, published = [])`.

- [ ] **Step 1: Write the failing unit tests:**

```js
// airspace-layer-menu.test.mjs
test('Points is a layer, off by default');       // MENU_LAYERS ends in 'points', label 'Points', defaultMenu().layers.points === false
test('a menu stored before Points existed has it off');
test('Points shows or hides no airspace');       // shown(setLayer(D, 'points', true)) deepEquals shown(D)
// route-line.test.mjs
test('a published point is found, and the mission\'s place wins');
test('a name twice in the mission: the first one, as on the server');
// published-points.test.mjs
test('a feature carries its name and whether it is on a boundary');
test('the two coalitions\' copies of a point are one; same-named points more than 1 NM apart are both kept');   // oncePerName
```

- [ ] **Step 2:** `cd crc-desktop && nice -n 19 node --test tests/published-points.test.mjs tests/airspace-layer-menu.test.mjs tests/route-line.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Source `published-points`; layers `pubpt-icons`, `pubpt-names-boundary` (every zoom) and
  `pubpt-names` (`minzoom` 7), all under the mission's navpoint layers, with their icon, font and colour. Names do not overlap.
  The switch sets the three layers' `visibility`. The menu's title becomes `ON THE MAP`. `buildNavpoints` uses
  `oncePerName`, before its declutter filters.
- [ ] **Step 4:** Run Step 2's command with `tests/module-graph.test.mjs tests/no-window-globals.test.mjs` added. Expected: PASS.
- [ ] **Step 5: Write the Playwright spec**, seeding with `seedSot('points', 'published', { op: 'put', key, record })`:

```js
test('the Points switch draws the published points, and a name the mission has too is drawn once');
// off: queryRenderedFeatures on the pubpt layers is empty, the mission's point is there
// on: the published-only point is there; the shared name is one feature over navpt-icons and pubpt-icons together
// after a reload the switch is still on
```

- [ ] **Step 6:** Run that one spec with the e2e harness (`crc-desktop/README.md`), `nice -n 19`. Expected: PASS. Look at a
  screenshot and compare it with the mockup.
- [ ] **Step 7:** Commit: `feat(crc-desktop): a Points layer on the map`.

### Task 6: Papers and the whole check

**Files:**
- Create: `docs/adr/0192-published-points.md`
- Modify: `infra/RUNBOOK.md` ("The published points": a new cycle, step by step), `CLAUDE.md` (sot, crc-sync, crc-desktop)

- [ ] **Step 1:** Write the ADR (one index, who wins a name, why not in `init`, why the data is not in the repo) and the
  RUNBOOK section: download ENR 4.4, read, copy the file into the container, compare, `--go`.
- [ ] **Step 2:** Run each once with `nice -n 19`: `npm test` in `sot`, `crc-sync`, `crc-desktop`; the reader's pytest.
  Expected: all pass.
- [ ] **Step 3:** `git diff origin/main --stat`, and search the diff for names from the real list. Expected: none that were not
  in the repo before.
- [ ] **Step 4:** One review of the whole branch against the spec and the Review Focus. Fix, and run the affected files again.
- [ ] **Step 5:** Commit: `docs: published points, ADR 0192 and the runbook`. Then stop: pushing, releasing and the import into the
  live SOT are the human's to approve.
