# Dynamic Weather Build Plan (steps 2 to 5)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. The human asked for one plan for all remaining
> steps, built in one go by one agent, with the tests run once at the end (2026-12-22).

**Goal:** The mission's weather changes with every restart, pilots read METAR, TAF and ATIS on the website, and an admin
can set the next weather.

**Architecture:** The SOT is the hub. The new service `weather` plans the days and writes plan, forecast and package.
crc-sync turns the forecast into reports per airport. The website shows them and hands the package to a script on the DCS
machine, which writes the mission file before DCS starts.

**Tech stack:** `weather/`: TypeScript with Node type stripping, `sot-client`. SOT: TypeScript, Postgres. crc-sync, web:
JavaScript. DCS machine: Windows PowerShell 5.1.

**Spec:** `docs/superpowers/specs/2026-12-22-dynamic-weather-design.md`, §4 to §8, §10, §11 steps 2 to 5.

## Global constraints

- No service calls another; each has one address, the SOT's. Every item has one writer.
- Restarts work for ever without the weather service: after the last planned day, that day repeats.
- Both pages: fields, codes and values, never sentences. The weather page says nothing of DCS, a server or a restart.
- The public API gives out `weather.fields` and nothing of the plan.
- DCS runs the mission file as code: the tool refuses anything but a plain table of numbers, texts and true/false.
- Nothing is deployed, and nothing changes on the DCS machine, without the human's approval.

## Does this duplicate any existing or new system?

The design's §2 holds. What the build adds to it:

| Piece | Verdict |
| --- | --- |
| Clouds to layers | One place, the SOT's `sky.ts`. `weather.plan` and `weather.forecast` store the preset and its base, and the SOT answers them with the layers and the rain's visibility, as `sim.weather`. |
| Single-value items | New `document-item.ts` in the SOT: `record-ops.ts` is for lists of records by key. All six items use the one. |
| Sun times | Copied into `weather/` with a parity test against crc-sync's. The page gets night and day from crc-sync. |
| Flight category | crc-sync's `category.js` for the page. The climate test counts its own days with the same limits, in the test only. |
| The fog in the package | Once, on the in-game clock. The first design had 24 finished sets a day, by hour of start; the tool subtracts its start time instead, which is exact and also fits an admin's own start time. |
| The tool's rule for "which day" | Only in `prepare-mission.ps1`, since it must work alone. The service never works it out again; it reads the start report. |

## The items (Task 1 fixes them, all later tasks use them)

All instants are Zulu epoch ms. `Weather` =
`{ wind: { fromDegTrue, speedMps, turbulenceMps }, aloft: { at2000, at8000: { fromDegTrue, speedMps } }, visibilityM,
fog: { keys: [{ atZuluMs, visibilityM, thicknessM }] } | null, clouds: { preset, baseM } | null, temperatureSeaLevelC,
qnhHpa }`. The SOT answers it with `sky` and without `clouds`' record lookup left to anybody.

| Item | Value |
| --- | --- |
| `weather.request` | `{ id, kind: 'SET' \| 'REROLL' \| 'AUTO', weather?: RequestWeather, start?: { date, localTime } }`, stamped `at`, `by` |
| `weather.plan` | `{ restartHourZ, days: [Day], next: Day \| null, usedRequestId, running: 'AS_PLANNED' \| 'OTHER' \| 'UNKNOWN' }` |
| `weather.forecast` | `{ issuedAtZuluMs, amendedAtZuluMs, offsetMs, untilZuluMs, segments: [{ fromZuluMs, weather }], chances: [{ kind, fromZuluMs, untilZuluMs, visibilityM, thicknessM }], basis }` |
| `weather.package` | `{ version: 1, restartHourZ, utcOffsetHours, sunset: { 'MM-DD': seconds }, days: [{ date, requestId, anchor, table, fog }], request: { id, date, startZuluS, table, fog } \| null }`, with `theater` and `fog: [{ zuluS, visibilityM, thicknessM }]` |
| `weather.start` | `{ at, date, requestId, requestAt, mode: 'PACKAGE' \| 'SAVED' \| 'FALLBACK', detail }` |
| `weather.fields` | `{ offsetMs, atZuluMs, fields: { ICAO: Report }, area }` |

`Day` = `{ date, seed, pattern, source: 'AUTO' | 'REROLL' | 'ADMIN', requestId, by, at, anchor, weather }`.
`RequestWeather` = `{ wind, clouds, visibilityM, fog: { fromZ, untilZ, visibilityM } | null, temperatureSeaLevelC, qnhHpa }`.
`requestId` in `weather.start` is the last request the tool ever used, so one is never used twice.

## Tasks

Each: write the code with its tests, commit by path at the end. The tests run once, after Task 7.

### Task 1: The SOT stores the six items
- Create `sot/src/domains/document-item.ts` (`createDocumentItem({ item, sender, validate, rules?, stamp?, view? })`),
  `sot/src/domains/weather/{documents,weather-value}.ts`, `sot/migrations/weather/0002_documents.sql`.
- Modify `weather/domain.ts`, `mission-weather.ts` (winds at 2,000 and 8,000 m), `weather-tracker.ts`.
- Tests: the one sender per item; a request outside the preset's base is 400 with the allowed range; stamps; plan and
  forecast answered with sky and rain visibility; nothing stored is NONE.

### Task 2: The `weather` service
- `time.ts` (sun, mission day, in-game offset), `random.ts`, `climate.ts` (the one tuning file), `day.ts`,
  `request.ts`, `plan.ts`, `forecast.ts`, `mission-table.ts`, `package.ts`, `service.ts`, `config.ts`, `server.ts`.
- Tests: sun parity with crc-sync; §4's table of starts; ten years at LTAG within 3 points of 80/12/6/2, more in winter;
  a seed repeats its day; bases inside the preset's range; a table read back by the SOT's own parser; fog keys count
  from the start and slide; a used request becomes that day and is not used again; the forecast's errors shrink and an
  amended one says so; the service names no address but the SOT's.

### Task 3: Image, compose, deploy
- `weather/Dockerfile`, `.github/workflows/weather-docker.yml`, compose service with `SOT_KEY_WEATHER`, `DCS_HOST_TOKEN`
  for main-website, `deploy.yml` (listen and pull), RUNBOOK "first deploy", `infra/tests`.

### Task 4: The tool on the DCS machine
- `tools/dcs-host/prepare-mission.ps1`, called by `start-dcs.ps1`; `install.ps1` adds it and the 05:45Z renewal.
- `sourcedcs-web/routes/dcs-host.js`: `GET /api/dcs-host/mission`, `POST /api/dcs-host/start`, bearer `DCS_HOST_TOKEN`.
- Tests: the routes in Node. The script on the DCS machine, in a temporary folder, on copies, with `-DryRun` and without
  touching DCS or its settings: with an answer, without, with a hostile table, with a day long past.

### Task 5: METAR, TAF and the fields' reports in crc-sync
- Create `crc-sync/src/reports/{category,wind-components,metar,taf,field-report,area,send}.js`,
  `crc-sync/src/app/reports-wiring.js`. The facility file's field gains `approaches`.
- Tests: METAR and TAF texts for fog lifting, a front, PROB30, an amended one, one cut at a changed clock; categories at
  their limits; perf's wind component values; hours without a forecast stay empty; a report is sent only when it changed.

### Task 6: The weather page
- `routes/weather.js` (`GET /api/weather`), `public/weather.html`, `css/weather.css`, `js/weather/{flight,draw,page}.js`,
  the link in the site's navigation.
- Tests: the route gives out `weather.fields` only; the departure and arrival rows; ALTN, APCH, ARR PROB30.

### Task 7: The admin page
- `GET /api/weather/admin`, `POST /api/weather/request`, `public/weather-admin.html`, `js/weather/{form,admin}.js`.
- Tests: admins only; the form's values and ranges both ways; `PENDING` until the package holds the request.

### Then
Run every suite (SOT, weather, crc-sync, crc-desktop, web, infra), look at both pages in a browser in both themes and at
phone width, review the branch against the design and the two review goals, open one pull request.
**With the human's approval only:** merge, the two new keys in `infra/.env`, the deploy, the script on the DCS machine.
