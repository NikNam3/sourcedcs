# 0186: Alerts the FAA way

**Status.** Accepted (2026-12-21, built on `sm-s3`, ships in v2.6.0). Plan `docs/wip/STATE-MODEL-PLAN-S4-ALERTS.md`,
spec `docs/wip/STATE-MODEL-S4-ALERTS-RESEARCH.md` §5 (the human's rulings of 2026-12-18 and 2026-12-19: "all as the FAA
does it"). [FAA-DERIVED]: JO 7110.65BB 2-1-6, 3-6-4, 5-2-3..5-2-15, 5-5-4, 5-14-6..9, 9-3-2; JO 7210.3 8-2-4/5, 10-3-8,
12-6-7/8/12; P/CG ATPA, LOW ALTITUDE ALERT, SAFETY LOGIC SYSTEM ALERTS; JO 7360.1K Appendix A. **Supersedes** the old
model's conformance, airspace-entry and handoff alerts (`alerting.json`'s `conformance`, `airspaceEntry`, `tofiRegime`,
`handoff`, removed).

## Context

The old Board raised its own alerts on the strip: conformance, airspace entry, handoff timers. None of them is what a
controller at an FAA facility sees, and the strip was the one place the FAA puts no safety alert. The state model
(ADR 0177) holds the facts those systems read, so the alerts can be the FAA's own.

## Decision

1. **Every alert is crc-sync's, a pure function over the picture, the flights' facts and relations and the facility
   directory**, one file per kind in `crc-sync/src/alerts/`. A kind answers `find(tracks, now)` with records
   `{ alert, flights, positions? }`; `alerts/index.js` runs them all, `audience.js` decides who sees each (the flights'
   track control, or the Positions a kind names), `suppression.js` keeps each Position's suppressions. The client draws
   and decides nothing.
2. **One frame, `efsp-alerts`, carries every scope alert** as `alerts[]` of `{ id, kind, tracks, audible, ... }`, plus
   what is off (`lowAltitude: 'OFF'` without a terrain cache) and the inhibits (`runwayInhibited`, `arrivalsOff`,
   `laInhibited`, `towerAt`). Two messages change them: `efsp-alert-suppress` (any alert, 5-14-6 c.1, per Position;
   one person holding two hats suppresses it at both, H176) and `efsp-alert-inhibit` (`TARGET` and `ARRIVALS`, the
   tower's ASDE-X inhibits; `LA`, STARS's per-track inhibit at track control).
3. **The kinds:**
   - STARS **CA/MCI** (`conflict.js`), inhibited by formation and MARSA relations.
   - **LA** (`low-altitude-kind.js`): MSAW's general terrain monitor (`low-altitude.js`: Mode C now or predicted below
     the highest DCS terrain within `radiusNm` plus `marginFt`) and its **approach path monitor** (`approach-path.js`:
     more than `belowDeg` under the end's published ILS glidepath between the FAF and `toNm`; the facility file's
     `ends[E].glidepath`, never the VGSI, set so a fighter aiming at the threshold passes).
   - ASDE-X **runway safety** (`runway-layout.js`, `runway-occupancy.js`, `runway-safety.js`, `runway-kind.js`): `05 CLSD`,
     `05 OCC`, `ARR CONV`, `ARR DEP CONV`, `DEP CLSD`, `DEP OCC`, `TWY LDG`, shown to the field's LC only, from the
     facility file's runway widths and taxiway centrelines.
   - **ARV** (`arrival-runway.js`): lined up with an end other than the one the flight is cleared to.
   - **ATPA** (`atpa.js`, `atpa-kind.js`, `wake-minima.js`): the CWT wake minimum of TBL 5-5-4 or the radar minimum, the
     larger, flown forward to the leader over the threshold; CAUTION 45 s and WARNING 24 s before the loss, at the
     follower's track control. CWT by type is `efsp/aircraft-cwt.js`, every designator `WAKE_BY_TYPE` knows.
4. **What is flight data rides on the flight wire, never in the alert frame:** ERAM's field B character between the
   assigned altitude and the Mode C (`flight-runtime/wire/altitude-mark.js`), the received code, and the **airspace
   probe** (`alerts/airspace-probe.js`, `flight-runtime/probe-view.js`: the first hot block or prohibited area ahead
   that the flight has no entry for, widened by 9-3-2's minima, as an amber `R2501 4 MIN` on the holder's strip).
5. **The display is STARS's:** line 0 tags (`CA`, `MCI`, `LA`, `RWY`) flash red until one click on the target
   acknowledges them, then stay steady; the received code flashes white; a duplicate beacon is a white `DB`; ATPA's
   distance ends line 3 and a cone points at the leader, yellow or red. The LA/CA/MCI and Coast/Suspend lists, and the
   tower's runway box, are movable lists on the scope. No safety alert on a strip.
6. **Unknown is no alert.** No terrain cache: no LA, and the list says `LA OFF`. No glidepath: no approach path
   monitor. No CWT for a type: ATPA does not monitor that pair. No taxiway line: no `TWY LDG`.
7. **Every record carries `audible`.** Sound comes later; acknowledging ends the flashing now and will silence the
   tone then.

## Considered

- **Alerts on the strip** (the old model): refused by the spec; the FAA shows them on the scope.
- **The client deciding an alert from the picture:** two controllers could see different alerts; crc-sync's is the
  one answer (H197).
- **ATPA showing the distance in every monitored follower's block,** as STARS can: left out for now (dark cockpit);
  only a pair with a level is sent.
- **The VGSI as the approach path's reference:** LTAG's charts say the VGSI and the descent angle are not
  coincident; the ILS is what an instrument approach flies.

## Consequences

- `alerting.json` has new sections (`runwaySafety`, `arrivalRunway`, `lowAltitude`, `approachPath`, `airspaceProbe`,
  `atpa`); a `state/` copy with the old ones stops start-up (`checkLayerKeys`). Production's copy is checked before
  v2.6.0.
- The facility file's runways need `widthFt`; a `state/efsp-facility-*.json` copy without it stops start-up.
- LTAG's taxiway centrelines are not traced yet: the human runs `npm run terrain:surface` over the field, then they
  are traced from it and checked; until then no `TWY LDG`.
- The airspace probe flies straight ahead (course, or toward the fix of a lateral DIRECT), not along later route legs.
