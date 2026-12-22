# 0188: The mission's weather lives in the SOT

**Status.** Accepted (2026-12-21). [SOURCE-DEFINED]: `docs/wip/DES-V26.md` §7.2 and the plan `docs/wip/V26-PLAN-4A.md`
(steps 1-3), approved by the human ("go", 2026-12-21; "I'll grab the presets later, store them in the SOT I guess").
Built on branch `v26-wx`, ships with v2.6.0. ADR 0189 is the half that uses it: the runway in use and the automatic ATIS.

## Context

crc-sync asked DCS-gRPC for the weather at a point (`getAptWeather`), every few seconds, for the APRT panel and the map
popup. Each controller's client then built its own ATIS from it plus a runway, a letter and a sky typed by hand. Nobody
else could read the weather, a sky made from a DCS cloud preset was unknown (DCS-gRPC reports no cloud layers), and two
clients could tell pilots two different things.

## Decision

### 1. `sim.weather`: the briefing weather, once per mission load

- The SOT reads `env.mission.weather` in the same Eval as the mission fingerprint (`sot/src/sim/load-lua.ts`: one round
  trip per load). The weather is not part of the fingerprint.
- `sim/weather/mission-weather.ts` turns it into SI units: the ground wind (true, from) and its turbulence, the
  visibility, the fog, the dust, the clouds (a preset name and its base, or the older base, thickness, density and
  precipitation), the sea-level temperature and the QNH.
- **Amended 2026-12-22** (ADR 0197): `windsAloft`, the mission's winds at 2,000 and 8,000 m (true, from), for the simulated
  traffic. Null when the mission lacks one: the ground weather does not depend on them.
- Every other field it reads is required. A mission without one answers NONE, `WEATHER_UNREADABLE`, and the log names the field.
- It is stored with the mission it belongs to (`weather-store.ts`), so a load of another mission never answers the old weather.
- The answer is `OK` with the weather and its resolved sky, or `NONE` with `NO_MISSION`, `NO_WEATHER` or `WEATHER_UNREADABLE`.
  Readers follow the topic `sim.weather`.
- DCS's dynamic weather is not modelled. The static briefing weather is the observation.
- **The fog** (H314, 2026-12-21) is a list of keys, each with its time, visibility and thickness:
  - the mission editor's manual fog (`fog2`, mode 4): its keys, each `time` seconds after the mission's start;
  - else the older fog (`enable_fog`): one key at the start;
  - a `fog2` mode without keys (1 off, 2) is no fog: only numbers DCS gives are reported.

  The keys are stored in the theater's local time (the mission's `date` and `start_time`) and answered in Zulu
  (`atZuluMs`); with the theater's UTC offset unknown, a mission with fog answers NONE, `NO_UTC_OFFSET`.
- The SOT stays true and per mission. What the weather means at a field (temperature at its elevation, fog against its
  height, the ceiling above it, magnetic wind) is crc-sync's (§3): the SOT has no field elevations.

### 2. `weather.cloud-presets`: what a preset puts in the sky

- A reference domain on `record-ops.ts`, like `units` and `weapons`. It is keyed by the preset's name as the mission
  names it (`Preset7`, `RainyPreset1`); the only sender is `admin`.
- A record is `{layers: [{cover, baseOffsetM, thicknessM}], precipitation}`: each layer relative to the mission's cloud
  base, at most six layers, covers FEW/SCT/BKN/OVC (`domains/weather/validate.ts`).
- **Amended 2026-12-22.** Three optional fields, in metres: `visibilityM`, the visibility in the preset's rain, and
  `baseMinM`/`baseMaxM`, the cloud base DCS allows with the preset (`presetAltMin`/`Max`). `sim.weather` answers the
  worse of the mission's visibility and the preset's, so no reader needs a rule for it. The shipped `visibilityM` is the
  middle of DCS's own title ("VIS 3-5KM" is 4,000), and 5,000 for a rain preset whose title gives none.
- A mission whose preset has no record answers its sky as UNKNOWN, `NO_PRESET_RECORD`. The rest of the weather still
  answers, but nothing is made up for the sky.
- The 34 presets DCS offers are shipped (H314): `sot/tools/cloud-presets/` converts DCS's `Config/Effects/clouds.lua`
  into `shipped.json`, and `sot/tools/import-cloud-presets.ts` puts them (shared sending: `tools/record-import.ts`).
  - The mission's base is the bottom of the preset's first layer, the stack moving with it.
  - A layer with coverage 0 is no cloud; the cover is FEW below 0.40, SCT below 0.47, BKN below 0.65, else OVC.
  - `precipitationPower` above 0 is rain.
- A mission with the older, non-preset clouds needs no record.
- A change to a preset announces a `sim.weather` change, so readers follow one topic.

### 3. crc-sync reads it per field

- `src/sim/weather-follower.js` follows `sim.weather`.
- `src/sim/field-weather.js` (pure) works out one field's observation:
  - wind: magnetic, 001 to 360 (north is 360), calm under 3 kt, a gust only at 10 kt or more above the mean;
  - visibility: reportable values, "less than 1/4" inside a BKN or OVC layer; the fog is the one of the mission clock's
    moment, slid between its keys (`src/sim/fog-at.js`);
  - present weather: an obscuration (mist, fog, dust) only under 7 SM;
  - sky: layers above the field at reportable heights, and the ceiling;
  - temperature at the field;
  - altimeter: inches truncated to hundredths, QNH and QFE in hPa.

  Each rule cites FMH-1. The magnetic wind is null while the variation is unknown, never the true wind in its place.
- `src/sim/field-observations.js` gives each mission airport's observation by ICAO. It is the one reader for the ATIS,
  the airport panel and the map popup.
- `getAptWeather`, `app/airport-weather.js`, its ticker and `GET /api/apt-weather` are removed.

## Hand checks

Done on the server on 2026-12-21 (H314), with its mission `STT_v21.2.7_DAY_CAVOK`:
- `wind.atGround.dir` is the direction the wind blows **to** (from = dir + 180): `dir` 300 was seen from 120. Right.
- The manual fog follows its keys from the mission's start, sliding between them. Right.
- `Preset9` at base 2600 m: the reported layer starts at 8,500 ft; its visible bottom was near 9,500 ft. To refine
  later (DCS makes a layer denser from its bottom up).

Still open: `groundTurbulence` as m/s added to the wind for its peak; the fog's thickness as a height above sea level;
the rain presets' visibility, taken from DCS's titles and not yet compared with what is seen.

## Consequences

- Every reader agrees on one weather, and the ATIS (ADR 0189) needs no client.
- A preset sky waits for its record. Until the shipped presets are put (`infra/RUNBOOK.md`, "Cloud presets"), the
  ATIS of a preset mission stays off the air with `NO_PRESET_RECORD`.
- A wrong reading of the mission format is wrong everywhere at once, and is fixed in one place.
- **Two pressures, on purpose** (accepted by the human, 2026-12-22). The ATIS, the airport panel and the map popup give the briefing QNH.
  Mode C altitudes on the scope, and with them CA and MCI, are corrected with DCS's live sea-level pressure
  (`grpc-client.js`, once a minute at the mission's first airport, ISA until the first answer).
  - With static weather they are the same (1015.58 hPa both, on the server, 2026-12-21).
  - They can differ with DCS's dynamic weather, which §1 does not model, or while the live reading is missing.
  - Taking the scope's setting from the field's observation is the later step ADR 0189 names for the altimetry readout.
- The weather does not change inside a mission, but for the manual fog's timeline. A dynamic-weather mission shows its
  briefing weather.
