# weather

Plans the weather of the coming missions and its forecast. The design is
`docs/superpowers/specs/2026-12-22-dynamic-weather-design.md` (§4 to §7), the decision `docs/adr/0192`.

It reads `weather.request`, `weather.start`, `weather.cloud-presets`, `sim.weather` and `sim.time` from the SOT and writes
`weather.plan`, `weather.forecast` and `weather.package`. It has no database, no port and no other address. While it is
down, restarts go on with the package the SOT (or the DCS machine) holds; after the last planned day, that day repeats.

| File                                     | What it does                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------ |
| `src/climate.ts`                         | **The tuning file**: patterns, winds, clouds, fog, the forecast's errors       |
| `src/time.ts`, `src/sun.ts`              | The mission day and the in-game clock (sunset at 00:00Z real)                  |
| `src/day.ts`                             | One day's weather from its seed                                                |
| `src/plan.ts`                            | Today and the next three days, the admin's request, whether DCS flies the plan |
| `src/forecast.ts`                        | The plan with errors, issued at 00, 06, 12 and 18Z in-game                     |
| `src/mission-table.ts`, `src/package.ts` | What the DCS machine puts into the mission                                     |
| `src/service.ts`                         | The loop: read, work out, send what changed                                    |

| Env                                    | Meaning                                        |
| -------------------------------------- | ---------------------------------------------- |
| `SOURCEDCS_SOT_URL`, `SOT_KEY_WEATHER` | The SOT and this app's key                     |
| `RESTART_HOUR_Z`                       | The hour of the daily restart, Zulu, default 6 |

`npm test` (it needs `npm ci` in `sot/` too: the tests run against the SOT's own parser and items). To tune:
`SHOW_CLIMATE=1 node --test tests/climate.test.ts` prints how often it is VFR, MVFR, IFR and LIFR by month.
