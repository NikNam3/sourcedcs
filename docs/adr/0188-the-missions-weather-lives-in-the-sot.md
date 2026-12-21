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
- Every field it reads is required. A mission without one answers NONE, `WEATHER_UNREADABLE`, and the log names the field.
- It is stored with the mission it belongs to (`weather-store.ts`), so a load of another mission never answers the old weather.
- The answer is `OK` with the weather and its resolved sky, or `NONE` with `NO_MISSION`, `NO_WEATHER` or `WEATHER_UNREADABLE`.
  Readers follow the topic `sim.weather`.
- DCS's dynamic weather is not modelled. The static briefing weather is the observation.
- The SOT stays true and per mission. What the weather means at a field (temperature at its elevation, fog against its
  height, the ceiling above it, magnetic wind) is crc-sync's (§3): the SOT has no field elevations.

### 2. `weather.cloud-presets`: what a preset puts in the sky

- A reference domain on `record-ops.ts`, like `units` and `weapons`. It is keyed by the preset's name as the mission
  names it (`Preset7`, `RainyPreset1`); the only sender is `admin`.
- A record is `{layers: [{cover, baseOffsetM, thicknessM}], precipitation}`: each layer relative to the mission's cloud
  base, at most six layers, covers FEW/SCT/BKN/OVC (`domains/weather/validate.ts`).
- A mission whose preset has no record answers its sky as UNKNOWN, `NO_PRESET_RECORD`. The rest of the weather still
  answers, but nothing is made up for the sky.
- A mission with the older, non-preset clouds needs no record.
- A change to a preset announces a `sim.weather` change, so readers follow one topic.

### 3. crc-sync reads it per field

- `src/sim/weather-follower.js` follows `sim.weather`.
- `src/sim/field-weather.js` (pure) works out one field's observation:
  - wind: magnetic, calm under 3 kt, a gust only at 10 kt or more above the mean;
  - visibility: reportable values, "less than 1/4" inside a BKN or OVC layer;
  - present weather;
  - sky: layers above the field at reportable heights, and the ceiling;
  - temperature at the field;
  - altimeter: inches truncated to hundredths, QNH and QFE in hPa.

  Each rule cites FMH-1. The magnetic wind is null while the variation is unknown, never the true wind in its place.
- `src/sim/field-observations.js` gives each mission airport's observation by ICAO. It is the one reader for the ATIS,
  the airport panel and the map popup.
- `getAptWeather`, `app/airport-weather.js`, its ticker and `GET /api/apt-weather` are removed.

## Hand checks (open)

Three readings of the mission format are DCS's and are checked by hand against one mission's briefing screen:
- `wind.atGround.dir` is read as the direction the wind blows **to** (from = dir + 180);
- `groundTurbulence` is read as m/s added to the wind for its peak;
- only the older fog (`enable_fog`, `fog`) is read, not `fog2`; the fog's thickness is read as a height above sea level.

## Consequences

- Every reader agrees on one weather, and the ATIS (ADR 0189) needs no client.
- A preset sky waits for its record. Until the human sends one (`infra/RUNBOOK.md`, "Cloud presets"), the ATIS of a
  preset mission stays off the air with `NO_PRESET_RECORD`.
- A wrong reading of the mission format is wrong everywhere at once, and is fixed in one place.
- The weather does not change inside a mission. A dynamic-weather mission shows its briefing weather.
