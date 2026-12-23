# Dynamic weather: a new weather every restart, its forecast, and the weather page

**Status.** Approved by the human, 2026-12-22. Builds on ADR 0188 (the mission's weather in the SOT), ADR 0189
(the automatic ATIS) and pull request 160 (`tools/dcs-host`, the scripts that start DCS). "**(human)**" marks what the
human decided; "**(my call)**" what this document proposes.

## 1. Intent

The server flies the same weather every day. Each daily restart shall bring other weather, fog shall move during the
day, and pilots shall plan with a forecast that is good but not perfect: "more TAF work than METAR" **(human)**. The
website shows it to pilots, and lets admins set the next restart by hand.

**Goals**
1. Every restart starts a mission with new, plausible weather and the right time and date, with no hand work.
2. Fog that forms and clears during the mission.
3. A public page: current weather, TAF and ATIS of every airport a facility file has.
4. An admin panel for the weather, time and date of the next restart **(human)**.
5. An ATIS that stays right with moving fog.

**Non-goals**
- Real-world weather, and different weather per airport: DCS has one weather for the whole map.
- Wind, clouds, pressure or temperature that change during a mission: DCS has no known way. Only fog moves.
- Thunderstorms and snow: DCS's cloud presets have neither.
- Fields in the ten facility files without one. The page shows a field once its file has it; today that is LTAG.

**Anti-goals (it fails even if it works)**
- An outage of the website, the SOT or the weather service keeps DCS from starting.
- The ATIS says something the pilot does not see out of the window.
- The public page or its API gives away how the forecast will really turn out.
- The weather is bad so often that people stop flying.

## 2. What exists, and what is new

"Does this duplicate any existing or new system?", answered by searching the code:

| Piece | Verdict |
| --- | --- |
| `sim.weather` (SOT) | **Kept as it is**: what DCS is running, read from DCS. The plan is separate, "what comes next"; neither replaces the other (`docs/wip/SSOT.md` §4.3, intent and actual). |
| `parseMissionWeather`, `resolveSky` (SOT) | **Reused**: the plan has the `MissionWeather` shape plus the winds at 2,000 and 8,000 m, which the parser learns to read too. The mission writer (weather service) is tested by reading its output back with this parser. |
| `weather.cloud-presets` (SOT) | **Extended** with the visibility in rain and the allowed cloud base (§5). |
| `field-weather.js`, `fog-at.js` (crc-sync) | **Reused** for the TAF: a forecast for a field is the same observation, worked out for a later time. No second set of per-field rules. |
| `sun.js` (crc-sync) | **Copied** to the weather service, with a parity test: the two are separate images with no common library. |
| `into-wind.js` (crc-sync) | **Reused** for the runway of each forecast hour: the same rule that picks the runway in use. |
| `windComponents` (perf, TypeScript in the browser) | **Same formula, copied** into crc-sync with perf's test values, no call to perf: headwind from the steady wind, crosswind from the gust. perf is a static app nothing can import from. |
| Flight category (crc-desktop's panel tones, atobrief's decoder) | **Stays separate**: both colour their own text in the browser. The page's category is worked out once, in crc-sync. |
| Wind barbs, side view of the clouds | **New**: nothing in the repo draws them. |
| `weather-text.js` (crc-desktop) | **Stays separate**: the panel's short line, not a METAR. The METAR text is new and has one home, crc-sync. |
| atobrief's METAR/TAF decoder | **Not used**: it reads typed text. The page gets numbers and the finished text. |
| `tools/miztoyaml` | **Not used**: it only reads missions, in Python, and is ignored (ADR 0170). |
| `weather/`, the new service | **New**: nothing in the repo generates weather. `docs/wip/SSOT.md` §4.3 already planned a separate service for it. It talks to the SOT with `sot-client`, **reused**, and keeps nothing itself. |
| `tools/dcs-host/start-dcs.ps1` | **Extended**: the one place that runs before DCS. |
| `requireAdmin`, `requireServiceToken`, `sot.js` (web) | **Reused**. |

## 3. Approaches

**How the weather gets into DCS**
- **A (picked by the human): a small tool on the DCS machine fetches it before DCS starts.** Works with any restart;
  needs a script on the Windows machine.
- **B: DCS Real Weather fed with our weather.** Less writing code, but it has no fog timeline and no chosen start time,
  so our own step stays anyway.
- **C: push it through DCS-gRPC.** Nothing to install, but it makes the network's power to run code in DCS a feature,
  and has to change the mission file under a running DCS.

**Who plans it.** The SOT stores and checks, it does not plan **(human)**.
- **A (picked by the human): a new small service, `weather`.** Does nothing else, and restarts never need it to
  be up. One more container.
- **B: crc-sync.** Has the per-field rules, but reports what DCS does; planned and real weather would sit side by side.
- **C: sourcedcs-web.** Has the admin panel, but is no place for weather rules.

## 4. Time and date

- **In-game sunset at LTAG is at about 00:00Z real time (human), and the two clocks show the same minutes (human, after
  the first day): they are whole hours apart, so sunset is within 30 minutes of 00:00Z.** The date is today's **(human)**: the in-game date at that
  sunset is the real UTC date on which DCS started.
- So `in-game time = full hour nearest to sunset(today) - (next 00:00Z - now)`, worked out when DCS starts, not when it was planned. A late
  restart or a crash at 15:00Z changes nothing. The script adds the 100 s DCS takes to load.
- At the 06:00Z restart:

| Date | In-game start (local) | Sunrise, real time | Sunset, real time |
| --- | --- | --- | --- |
| 22 Dec | 23:00 the evening before | 14:48Z | 00:25Z |
| 21 Jun | 02:00 | 09:18Z | 00:01Z |

- One mission ends where the next begins, but for about six days a year when the clock moves by an hour, so the forecast runs on across the restart.
- An admin can set another start time and date for one restart (§8).
- This holds because the server never pauses when empty (`pause_without_clients = false`, read on the server
  2026-12-22). If someone pauses it, everything on the page still follows the in-game clock, and the next start puts it
  right.
- In-game local time is Zulu + 3 all year (the SOT's theater record), as today.

## 5. The weather plan (the `weather` service)

A new folder `weather/`: one TypeScript service built like the SOT's (Node type stripping, no framework needed), app id
`weather` at the SOT, only on the internal network, with no public route and no database. It reads its inputs from the
SOT, works out the plan, and sends it back. After a restart it carries on from what the SOT holds.

- **Days.** One plan per mission day, 06:00Z to 06:00Z real time. The service keeps today and the next two in the SOT,
  checks hourly and at start-up for a missing one, and changes a stored one only for an admin's change. The restart hour
  is one setting.
- **When no new day comes (human).** Restarts work for ever without the weather service; the weather just stops changing.
  The rule for every reader: after the last planned day, that day repeats, with the right date and sunset. When the
  service is back, it plans on from there.
- **How a day is made (my call).** Each day is in one of four patterns: settled, fair, unsettled, frontal. The next
  day's pattern depends on this one's and on the month, so weather lasts a few days and turns. Pattern and month give
  the ranges for wind (ground, 2,000 m, 8,000 m), gusts, pressure, temperature, cloud preset and base, haze and fog.
  The numbers are in one tuning file, for Syria only; another theater answers `NO_CLIMATE` and its mission keeps the
  weather it was built with.
- **How often it is bad (my call).** At LTAG, over a year, between 15:00Z and 03:00Z real time (when people fly): about
  80 % VFR, 12 % MVFR, 6 % IFR, 2 % LIFR, more in winter, almost none in summer. A test simulates ten years and checks
  it within 3 points.
- **Fog.** Keys on the in-game clock, up to 24 h, turned into seconds after the start when the mission is written.
  Radiation fog forms late at night in light wind and clear sky, and burns off one to four hours after sunrise. Mist of
  3 to 6 SM comes and goes on other days. All of it is DCS fog, so the ATIS says mist or fog with no new rule. In winter
  in-game sunrise is 14:48Z, so the fog lifts in the European afternoon.
- **What DCS can show.** The cloud base stays inside the range DCS allows for the preset (`presetAltMin`/`Max` in
  `clouds.lua`, added to the preset records). Only Preset17 to 20 may go below 1,000 ft above LTAG, so an IFR ceiling is
  one of those four, without rain; the rain presets start at 1,140 ft or higher. DCS shows 3 to 5 km in its rain presets
  while our ATIS would say 10 SM: the preset record gains `visibilityM`, and `sim.weather` applies it.
- **Chance.** The random numbers come from a seed stored with the day, so a test can repeat any day.

**Items of the SOT's `weather` domain.** The SOT checks shape and ranges and stores; every item has one writer.

| Item | Holds | Written by |
| --- | --- | --- |
| `weather.request` | the admin's change for the next restart: an id, the values, a re-roll or "back to automatic", who and when | sourcedcs-web |
| `weather.plan` | the days, and whether DCS runs what was planned | weather |
| `weather.forecast` | what a forecaster would believe now (§6) | weather |
| `weather.package` | what DCS needs to start at any time (§7), and the id of the request in it | weather |
| `weather.start` | the last start DCS reported: when, which package, which request | sourcedcs-web, for the DCS machine |
| `weather.fields` | per ICAO: observation, METAR, TAF, ATIS, the 24 forecast hours; and the area forecast (§8) | crc-sync |

A request is open until a `weather.start` names it; then it is used up and its weather is that day's plan. Nothing has to
be deleted, so no two writers can get in each other's way.

### Wiring: the SOT is the hub (human)

Every service reads from the SOT and writes to the SOT. **No service calls another service.**

| Who | Reads from the SOT | Writes to the SOT |
| --- | --- | --- |
| weather | `weather.request`, `weather.start`, `weather.cloud-presets`, `sim.weather`, `sim.time` | `weather.plan`, `weather.forecast`, `weather.package` |
| crc-sync | `sim.weather`, `weather.forecast` | `weather.fields` |
| sourcedcs-web | `weather.fields` (public page); `weather.plan`, `weather.package` (admin panel, DCS machine) | `weather.request`, `weather.start` |
| perf (the F-16 app) | nothing | nothing |

- The DCS machine talks to sourcedcs-web only, because the SOT is not reachable from outside. The website passes the
  package on as stored and works nothing out.
- The longest way is: weather writes the forecast, crc-sync reads it and writes the TAF, the page reads that. crc-sync is
  in it because it alone has the airports' rules and the ATIS; the other way would be a second copy of them.
- Every number is worked out in one place and stored once. A shared formula (wind components, sun times) is copied code,
  never a call.
- A test keeps it so: the weather service's only address is the SOT's, and neither it nor sourcedcs-web names another
  service's address, as `no-crc-sync.test.js` does for the website today.

## 6. The forecast

- **A good forecast, not a perfect one (human, 3A).** `weather.forecast` is the plan with errors added: fog up to 90
  minutes early or late, wind up to 20° and 4 kt off, cloud base up to 20 % off, and now and then a PROB30 or TEMPO
  group for fog that does not come. The errors shrink as the time comes nearer, and come from the day's seed.
- **crc-sync writes the TAFs**, one per field: `field-weather.js` over the forecast at each hour, changes put into
  FM, BECMG, TEMPO and PROB30 groups. Issued at 00, 06, 12 and 18Z in-game time, valid for 24 hours.
- An admin's change, or a mission that is not the planned one, gives an amended TAF (`TAF AMD`) at once.
- The daily restart is one FM group, since everything but fog changes there in one step.
- When an admin has set another start time or date, the in-game clock jumps at the restart. The TAF then ends there, and
  the page's hours after it stay empty until the new mission runs.
- Times are in-game Zulu, the clock pilots fly by. The page adds a row with the same hours on the pilot's own clock.

## 7. Getting it into DCS

- The PC reboots at 06:00Z (`shutdown.exe` as a scheduled task) and logs in by itself; `start-dcs.ps1` runs from the
  Startup folder. After a crash nothing restarts DCS by itself, as today: whoever starts it uses the same script.
- `GET /api/dcs-host/mission` (sourcedcs-web, bearer `DCS_HOST_TOKEN`) answers the **package**. The weather service
  writes it, the SOT stores it (`weather.package`), the website only hands it on. It never expires and holds:
  - for each planned day, its finished `["weather"]` table, and its fog keys on the in-game clock;
  - the sunset at LTAG for every day of the year, so the tool can work out time and date by itself (§4);
  - an open request, if there is one: the same, and its start time and date when the admin set them.
- New `tools/dcs-host/prepare-mission.ps1`, called by `start-dcs.ps1` between the repair and DCS:
  1. takes the newest `.miz` in `Missions\Template` as the original, which it never changes;
  2. asks for a new package, for at most 20 seconds, else uses the saved one, however old;
     takes today's table, after the last planned day that day's; works out start time and date for this minute, and
     counts the fog keys from there;
  3. refuses an answer that is anything but a plain table of numbers, texts and true/false: DCS runs this file as code;
  4. writes `Missions\Today\SOURCE_today.miz`: the original with `weather`, `start_time` and `date` replaced and
     nothing else, reads it back, and only then puts it in place of the old one;
  5. puts that file first in `serverSettings.lua` and makes it the one that starts;
  6. reports the start (`POST /api/dcs-host/start`, stored as `weather.start`).
- **No answer:** the saved package goes on for ever, first with the days it holds, then repeating the last one. A
  scheduled task renews it at 05:45Z. If there never was one, or anything else fails, DCS starts with the file of the
  last start, or the original. A report that could not be sent goes with the next one. Every case is logged.
- **An admin's change** is taken by the next start, planned or not, and then becomes that day's plan. **Any other
  unplanned restart** keeps the day's plan, an admin's included, with the clock and the fog where they should be by now.
  The tool remembers which request it used, so this also holds while the service is down, and none is used for a second
  day.
- **To fly a new mission version**, drop it into `Missions\Template`. A mission picked by hand in the server's own list
  runs as it is until the next restart, which goes back to `SOURCE_today.miz` **(my call)**.
- **Did it arrive?** The weather service compares `sim.weather` with `weather.start`. A difference shows on the admin
  panel.

## 8. The website

The human approved the look of both pages on 2026-12-22. The pictures in `2026-12-22-dynamic-weather-mockups/` are the
reference for layout, wording and colours, in the site's PROF and MFD themes; their weather and frequencies are made up.

**Rules for both pages (human)**
- They read like a real aviation weather product: **fields, codes and values, never sentences**. What a page says, the
  system can fill in by itself (`APCH VISUAL RWY 05`, not "expect a visual approach").
- The weather page says nothing of DCS, a server or a restart. New weather after a restart is a front in the TAF.
- Every table has a header row that stands out, and ruled columns.
- Colour marks what limits a pilot, and only that: blue MVFR (ceiling 1,000 to 3,000 ft or 3 to 5 SM), red IFR (below
  1,000 ft or 3 SM), purple, in MFD pink, LIFR (below 500 ft or 1 SM). VFR has none. The legend is on the page.

**`/weather.html`, public, no login (my call).** One airport at a time, with a picker once there is more than one. The
question it answers: can I take off, and can I get back in?
1. **Now.** A compass with the airport's runways to true heading and a wind barb on the rim, with an arrowhead that
   points the way the wind blows; wind, runway in use, head and crosswind. Category, time of the observation, next
   change. Visibility, ceiling, altimeter, temperature. The METAR.
   **The current ATIS in full (human)**: letter, frequencies and the text as broadcast, without a click.
2. **Departure and arrival.** The pilot picks ETD and ETA, any two hours of the next 24; the page gives the ETE. One row
   each: time, category, wind, runway, headwind, crosswind, visibility, weather, sky, altimeter, day or night. Below:
   - `ALTN REQUIRED` when, from an hour before the ETA to an hour after, the ceiling is below 2,000 ft or the visibility
     below 3 SM, PROB30 and TEMPO groups included;
   - `APCH VISUAL` when the arrival is VFR, else the airport's instrument approaches. The facility file gains a list of
     them, as today it holds only PAR data **(my call)**;
   - `ARR PROB30`, or NIL.
3. **The next 24 hours.** A side view from the ground to 30,000 ft: cloud layers with their tops, fog, rain, night, wind
   barbs at two heights, the flight marked on it. Under it, in the same columns, a table by the hour: UTC, the pilot's
   own time, ceiling, visibility, weather, wind, runway, crosswind. A click on an hour sets the ETD.
4. **Area forecast** (one for the map): wind at FL260 and 6,500 ft, the heights DCS has, cloud tops and bases, at four
   valid times. **TAF** in full.

- crc-sync works out every number, the page only arranges them. The browser does what depends on the pilot's choice: the
  two rows, the ETE and the three lines under them, in one module with its own tests.
- All of it is the forecast of §6, never the plan. The API gives out `weather.fields` and nothing else.
- With no answer, or an old one, the page says so and gives the time of the last. Off the air, the ATIS says so. It
  never shows a default.
- On a phone the boxes stack, and the wide tables scroll sideways in their box.

**`/weather-admin.html`, for the site's `admin` role.**
- On top: the next restart in real time, the time left, and whether the active mission is as planned.
- **Next restart**: source (`AUTO`, `RE-ROLL` or `ADMIN` with the time; who, on the same line), the weather as a table,
  start time and date, the TAF. **Re-roll** makes other weather, **Clear override** goes back to automatic.
- **Outlook**: the two days after.
- **Override**: a ready-made start (clear, scattered, low overcast, rain, morning fog), then any value: wind, gusts, cloud
  preset and base, visibility and fog times, temperature, altimeter, start time and date.
- An override counts for one restart, then all is automatic again.
- Cloud heights on this page are above sea level, as DCS takes them; the reports' are above the field.
- Values DCS cannot show are refused with the allowed range, by the SOT; the form checks the same range first.
- Until the weather service has worked a change into the package, the panel says `PENDING`.

## 9. The ATIS, checked

Its rules and tests are right for weather that does not move (52 tests pass). With moving fog:
1. **Wrong time.** It says the time of the hourly observation even when the visibility changed after it. An observation
   shall carry the time it was made.
2. **Too many letters.** Every small step of visibility gives a new letter. Between hourly observations a new one is
   made only when a special observation is due (FMH-1): visibility through 3, 2, 1 or 1/2 SM, ceiling through 3,000,
   1,500, 1,000 or 500 ft, or a kind of weather starting or ending. A runway change gives a new letter at once, as now.
3. **Rain.** Visibility in the rain presets (§5).

The METAR on the page is this same observation. ADR 0189 is amended, and crc-sync sends the fields' reports to
`weather.fields` whenever they change.

## 10. Failures

| What fails | What happens |
| --- | --- |
| The website or the SOT, at a restart | DCS starts with the saved package, however old (§7) |
| The new mission file is damaged | It is not used; yesterday's file runs |
| The weather service, for however long | Restarts go on. The planned days run out, then the last one repeats; an admin's change waits and the panel says `PENDING` |
| The SOT, during the day | ATIS and page keep the last answer, marked old |
| crc-sync | The page shows the last reports with their time |
| DCS runs another mission | ATIS and METAR follow DCS as today; the TAF is amended; the admin panel says so |

## 11. Order of work

Each step ships alone and is useful alone.
1. **ATIS:** the three fixes of §9 (crc-sync, SOT).
2. **The weather service** with plan and forecast, the SOT items, its image, deploy and key, and the ten-year test.
3. **The tool** on the DCS machine and its route. From here the weather changes daily.
4. **METAR and TAF** in crc-sync.
5. **The weather page**, then **the admin panel**, as in the approved mockups.

**To check by hand on the server, at step 3 at the latest:** fog keys 24 hours after the start; that DCS takes a mission
with our table; whether fog thickness counts from sea level (LTAG is at 240 ft); visibility in a rain preset; gusts from `groundTurbulence`; a low cloud base
in each preset used for IFR.

## 12. Left to the builder

The climate numbers within §5's shares, the table layouts, the exact TAF grouping, the page's code structure, and test
layout.
