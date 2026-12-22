# V26-PLAN-4A: mission weather in the SOT, runway in use, and the automatic ATIS (DES-V26 §7.2, §7.3)

Base: a new worktree `v26-wx` off `sm-s3` (v2.6.0 ships from it). In scope: the weather, the runway in use and the ATIS. Out of scope (their own plans): the rest of the airport panel (NAVAIDS, FIELD), §7.4 (NOTAMs, bird watch) and stage 4's runway change procedure.

## Steps
1. **SOT `sim.weather` (ADR 0188).** `sot/src/sim/weather/`: `mission-weather-lua.ts` reads `env.mission.weather` through the Eval the DCS link already runs, plus `GetAirbases` for each field's position and elevation, once per mission load. `observe.ts` works out each field's values: wind at the ground (true, from) with gusts, visibility from fog, dust or the cloud base, sky layers, temperature at field elevation, QNH (inHg and hPa) and QFE. No answer is `NONE` with a reason.
2. **Cloud presets: an SOT reference domain** `weather.cloud-presets` built on `record-ops.ts` like `units` and `weapons`. Keyed by preset name, the only sender is `admin`, and you send the records with `tools/send.ts`. A mission whose preset has no record gets the sky as `NONE` "no preset record <name>", so the ATIS stays off the air rather than guess. Missions with the older non-preset clouds work without records. Tests use fixture presets.
3. **crc-sync follows `sim.weather`**: `src/sim/weather-follower.js`, which answers `fieldWeather(icao)`. Wind is converted to magnetic with `theaterContext.windFrom` (H76).
   - Removed: `app/airport-weather.js`, its ticker, `/api/apt-weather`, `getAptWeather` (its last reader, `ship-wind.js`, is already gone on sm-s3), and the topbar's weather fetch in `airport-selector.js`.
   - When the carrier and the PAR come back they read `fieldWeather`, or the mission wind for the deck.
4. **Runway in use**: the design is in the next section.
5. **ATIS text** (`crc-sync/src/atis/text.js`): FAA order per ¶2-9-3. It reads the field's runway-use ends and their approaches. No dew point, no transition altitude. The slots for NOTAMs and bird watch stay empty until §7.4 fills them.
6. **ATIS letter**: a new `atis` fact on the field place (field places exist with no facts yet). States `OFF_AIR`/`ON_AIR`; values: letter, observation time and the inputs it was made from. Writer `world` (the rule already exists).
   - The pure `atis/letter.js` decides a new letter on: a new hourly observation (`atisObservationMin` per field in the facility file, 60 by default), a mission load, or a change of `runwayUse`.
   - It wraps A-Z and goes back to A after more than 12 h off the air.
7. **ATIS loop** (`atis/loop.js`): one per field that has an `<ICAO>/ATIS` record and an OK weather answer, staffed or not (the human, 2026-12-21; first planned only for a staffed Facility).
   - It sends through `atis-transmit.js`'s sender, which becomes internal.
   - Removed: `/api/atis-transmit`, `AtisStore` and `apt-config.js` (runway, letter, manual weather).
8. **Wire**: the place facts already travel to the clients; this step only adds the ATIS text beside them. `npm run wire:record` bumps the protocol.
9. **crc-desktop**: `panels/airport/` with the RUNWAY (in-use part only), WEATHER and ATIS sections from the mockup.
   - APRT loses its ATIS build, loop, transmit button and manual weather; `aprtAtisInfo` and `aptConfigSet` are removed.
   - The ATIS code on the strips reads the `atis` fact.
10. **ADR 0189** "the runway in use and the automatic ATIS" (amends ADR 0158 §5). Updates to the usage guide, the RUNBOOK (sending the presets; a leftover `state/apt-config.json` is ignored with one warning) and CLAUDE.md.

## Runway in use: built into the place structure that exists
- **A fact per runway end**, `runwayUse`, on the `runwayEnd` place beside `releaseSwitch`. It follows the same pattern: `defineFact`, writer `runwayOwner`, cites, persist.
  - States: `NONE`, `ARRIVALS`, `DEPARTURES`, `BOTH`.
  - Values: `approach`, one of `lateral-args.js`'s `APPROACH_TYPES`, or null.
- Why per end and not one field-level fact: the places already model pavement (status) and end (release). One fact per end handles any number of runways, parallels and split arrival/departure ends without a second list of ends.
- No migration: `mergePlaces` adds a new fact to stored places at its initial (`NONE`).
- **Kinds:**
  - `set`, by the runway owner;
  - `fromWind`, by `world`, which replaces H22: at a mission load, at fields with no end in use, it picks the end most into the wind. This is the deleted `active-runway.js` math, comparing true wind with the directory's `headingTrue`, moved to the pure `flight/suggest/into-wind.js`;
  - `clear`, by `world`, at a mission reset.
- **Rules across places** in `flight/effects/runway-use-checks.js`, called from `engine/apply.js` beside `checkRunway`:
  - an end goes in use only on an `OPEN` runway (it reuses `checkOpen`/`runwayStatusOf`);
  - an end cannot be in use while the other end of the same pavement is (`lookups.runwayEnds`).
- **One read**: `world-reads.js` gains `runwayUseOf(world, end)` and `endsInUse(world, field)`. The ATIS, the panel and stage 4 all read through them.
- **What stage 4 builds on top**: the runway change is the existing `runwayStatus` edge OPEN→SUSPENDED_INSPECTION followed by `runwayUse.set` on the new end. That composes two existing facts, with no new machine. The ARV and ASDE-X alerts read `endsInUse`.
- FAA walk before building: ¶3-5-1 (selection of runways), ¶2-9-3 (runway and approach in use on the ATIS), and who may set the approach in use: the runway owner only, or the approach Position too.

## Checks
- An FAA walk of ¶2-9-1/2/3 and ¶3-5-1 against the generated text and the `runwayUse` rules.
- A hand check with you: one mission's briefing screen against `sim.weather` (wind from or to, QNH, fog, clouds).
- Tests:
  - unit tests for observe, letter, text, into-wind, the `runwayUse` fact (with `defineFact`'s load checks), runway-use-checks and the loop;
  - follower and `mergePlaces` tests;
  - a domain test for the presets;
  - Playwright tests for RUNWAY and ATIS in the try-out.

## Duplication check (searched in sm-s3)
- Weather: `airport-weather.js` and `getAptWeather` are replaced, not kept beside the new reader. Nothing else reads the DCS weather.
- Presets: they reuse `record-ops.ts` and the admin path; no new storage pattern.
- Field positions: crc-sync reads airbases itself (`grpc-client` mission data). The SOT reading them too is a second read, because the SOT works out the observation per field; crc-sync could read the SOT's copy later.
- Magnetic wind: reuses `theaterContext.windFrom`; the SOT stays true.
- Runway in use: reuses places, `defineFact`, the `runwayOwner`/`world` writers, `checkOpen`, `runwayEnds`, `headingTrue` and `APPROACH_TYPES`.
  - Only the per-end fact, one checks file, two reads and the into-wind function are new.
  - The old model's `activeRunway` field per Facility is not brought back.
- ATIS: reuses `atis-transmit.js`, `atis-frequencies.js` and the place-fact wire; `AtisStore` and `apt-config.js` go.

## Module layout
SOT: `sim/weather/{mission-weather-lua,observe,weather-domain}.ts`, `domains/weather/{domain,validate}.ts`.
crc-sync:
- `sim/weather-follower.js`;
- `flight/facts/place/{runway-use,atis}.js`;
- `flight/effects/runway-use-checks.js`;
- `flight/suggest/into-wind.js`;
- `atis/{text,letter,loop,on-air}.js`.

crc-desktop: `panels/airport/{index,runway-section,weather-section,atis-section}.js`. Each file under 300 lines.

## Open points
None for you. The FAA walk settles who may set the approach in use, and its finding goes into the plan before the go.
