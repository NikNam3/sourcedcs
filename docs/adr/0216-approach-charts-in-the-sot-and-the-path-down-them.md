# 0216: The approach charts are in the SOT, and simulated aircraft fly them

**Status.** Accepted (2026-12-25). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-25-ifr-arrivals-design.md` §4 and §7, approved by the
human on 2026-12-25, its first part. Built on branch `arrivals-path`; not flown in DCS yet. An approach typed on a simulated flight is
still refused ([0214](0214-every-transition-says-what-a-simulated-pilot-does.md)): landing, go-around and the pilot's words come next.

## Context

An arrival has to fly the published approach: the arc or the straight way in, the altitudes, the glidepath, the missed approach. No part
of the system knew one. A strip said `TAC 23` and nothing more, though a chart can hold a high and a low start.

## Decision

1. **A chart is a record in the SOT**, domain `approaches`, item `published`, key `<ICAO>/<runway>/<type>` (`QQQQ/23/TAC`, `TAC-Z` where there
   is more than one), sender `admin`, put by `sot/tools/import-approaches.ts`. Any field of any theater is a record, not code.
   The figures are published data and never in this repository (ADR 0193 §6): tests fly an invented field.
2. **Places, not courses.** A fix is a latitude and longitude. The printed magnetic course is kept to check against: it is of
   the chart's year, and DCS's runway and variation are its own.
3. **The SOT checks what a chart can say about itself, crc-sync that it leads to the runway.** The SOT knows no runways. A record that is off
   the runway end's line, or whose type the facility file does not list for that end, is logged by name and not used. None is guessed.
4. **One record for "ILS or LOC".** The localizer approach is the same chart without the glideslope: `LOC` is a type one can clear (4-8-1).
5. **`HI` and `LO` before the approach** (`HI TAC 23`) name the start (4-8-1 a 1 b). Without the word it is the fix the flight was cleared to, or
   the one on its route; a flight on a heading joins the final course (5-9-1). The strip keeps which of these it was (`start`, `joins`).
   With none of them no approach is flown: the strip does not say how to begin.
6. **Heavies use the low start** (human): the type's `approach` in `config/traffic.json` names it, with its speeds on the arc and on final. A type
   without it flies no approach. How that start is put on the strip comes with the arrivals themselves.
7. **The path is a pure function** of the strip, the chart and where the aircraft is (`src/flight/approach-path.js`). It remembers one thing, the
   leg it is on, kept with the aircraft, so a restart changes nothing. `traffic/fly.js` flies it with the steering, the wind and the hold every
   simulated aircraft has, and DCS gets it as points by the same look-ahead.
   - Until established it keeps the assigned altitude or "maintain until established"; then never below the next fix's altitude, and never
     a climb.
   - A missed approach given early is flown to the missed approach point first, climbing, then on (AIM 5-5-5, 4-8-9).
8. **An aircraft that comes to a hold opposite to it** flies out along the course and turns back towards the side it holds on (AIM 5-3-8).
   This was wrong for the overflights too, and showed once the missed approach was drawn.

## How a chart is checked

`crc-sync/tools/approach-map.js` flies every procedure of a file with the simulated pilot and draws it from above and from the side, with its
missed approach, to lay beside the chart before it is sent (`infra/RUNBOOK.md`, "The approaches").

## Alternatives

- **Charts in the facility files**: they are in the public repository, and a second place for shared data.
- **DCS's own approach**: the AI flies its own circuit, not the chart (the trials, design §3). It is used for the landing alone.
- **A separate approach pilot**: a second way from a strip to a flight path. The holds, the wind and the turns are the same.

## Consequences

- The wire protocol is 17: crc-desktop and crc-sync are released together.
- Strips saved before get `start` and `joins` as null when they are read; nothing has to be cleared.
- A new chart is a file and an import. Each AIRAC cycle someone has to look whether the charts changed.
