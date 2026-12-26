# 0192: Dynamic weather, planned by its own service

**Status.** Accepted (2026-12-22). The human approved the design
`docs/superpowers/specs/2026-12-22-dynamic-weather-design.md` and the look of both pages (`…-mockups/`). Their rulings: the
SOT stores and does not plan; the SOT is the hub, no service calls another; restarts go on for ever when the weather
service is down, the weather then just stays; a forecast may be wrong. **Extends** [0188](0188-the-missions-weather-lives-in-the-sot.md)
and [0189](0189-the-runway-in-use-and-the-automatic-atis.md).

## Context

The server restarts once a day with a mission whose weather, date and time were set by hand and never changed. The human
wants made-up weather that changes with every restart, fog that moves during the mission, a public page with the current
and forecast weather of the airports and their ATIS, and an admin's say over the next restart. In-game sunset is to be about 00:00Z
real time.

## Decision

1. **`weather/` plans.** A small service without database or port works out each day's weather from a seed, the forecast
   with its errors, and what the DCS machine needs. How the weather is spread is one file, `weather/src/climate.ts`.
2. **The SOT stores**, in the domain `weather`, one value per item, each with one sender:

   | Item | Sender | Read by |
   | --- | --- | --- |
   | `request` | sourcedcs-web | weather, sourcedcs-web |
   | `plan` | weather | sourcedcs-web (admins and squadron leads only) |
   | `forecast` | weather | crc-sync |
   | `package` | weather | sourcedcs-web, for the DCS machine |
   | `start` | sourcedcs-web, for the DCS machine | weather, sourcedcs-web |
   | `fields` | crc-sync | sourcedcs-web (public) |

3. **crc-sync reports.** It already makes the observations and the ATIS; `src/reports/` turns the same observation into the
   METAR and applies the same field rules to the forecast for the TAF and the next 24 hours. The website works no weather out;
   its browser code only does what hangs on the pilot's chosen hours.
4. **The DCS machine fetches.** `tools/dcs-host/prepare-mission.ps1` runs before DCS starts. It asks the website for the package,
   works the start time out by itself, and writes weather, date and time into a copy of the newest mission in
   `Missions\Template`. Without an answer it uses the package it saved, without that the mission as it is. DCS always starts.
5. **The fog is a timeline on the in-game clock** (Zulu), so the package holds for any start time: the script subtracts the
   start it worked out.

## Consequences

- The public API gives out `weather.fields` only. The plan would give away how the forecast turns out.
- A mission of another theater than the package's is started as it was built.
- A restart at another hour than planned flies that mission day's weather, at the time the clock rule gives then.
- With DCS on a mission nobody planned, the forecast up to the next restart is the running mission's own weather.
- The weather service is one more image to deploy. If it fails, nothing else does.

## Amendment, 2026-12-25: a mission reloaded inside the running DCS

`prepare-mission.ps1` ran only when DCS started, so a reload flew the morning's file again: the morning's start time, and an
admin's request left waiting. A DCS hook (`tools/dcs-host/SourceMissionReload.lua`) now runs it at every mission stop
(`-Reload`). A stop can also be DCS closing, so what the reload uses is only prepared; it counts as used, and is reported,
when the next mission starts and DCS names the start time that was written (`-Started`). DCS never waits for the script.
