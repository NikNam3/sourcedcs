# Major v3 backlog

Ideas the human has deferred to the next major version. Not scheduled; nothing here is briefed. Each entry names the
decision that put it here.

## Release scope (H159, 2026-10-21)

v3 brings: the rest of the AIRAC data (H152; the published waypoints are in, ADR 0193, which lists what is not),
and **upgraded carrier panels** (carrier is off since the state model, H204). Neither is briefed yet. Konya (ADR 0212) and the
primary-only tracker (ADR 0213) are built.

## Performance (U-PERF, S-ARCH-95; none matters at squadron load)
- Board `_persist` after every Mutation is ~50 % of crc-sync's busy time in the soak and grows with the Board (whole-snapshot JSON); a fix (debounced/incremental save) needs an ADR beside ADR 0081 (save before ack).
- `getFacilityConfig` deep-clones the whole facility on every call; `forwarding-obligations.js` and `par-monitor.js` read one flag.
- Obligations rerun after every delivery; CA is O(n²) in tracks; the `par` ticker rebuilds approach geometry with PAR unheld.
- Client frame time never measured (no Electron trace).

## Correlation leftovers (U-BEACON-ONLY, S-ARCH-102)

- Drop `confidence` from the persisted correlation shape allow list (`crc-sync/src/efsp/stores.js`) at the next Board reset (D1: kept so the deployed Board survives the H165 deploy).
- `correlation-store.js` `reconcile()` rewrites `record.warning` on every unmatched tick without broadcasting (`raisedAt` moves, `lostTrackId` goes null from the second tick): server copy drifts from clients. Small fix.

## Airspace leftovers (U-SUA, S-ARCH-108)

- sourcedcs-web booking still offers PROHIBITED areas (always in force, ADR 0144): drop them from the booking list.
- After a decider acknowledges a completed transit, `COORD <name>` returns if the filed route still crosses the area (`filedThrough` checks the whole route, not the remaining part): needs a remaining-route check.

## Not in v3: deferred with no date (the human, 2026-12-24)

SFA, the METRICS panel, traffic counts, the alert scramble and surveillance hints, all cut in the state-model rework
(`docs/wip/STATE-MODEL-S4-HANDOFF.md` §3).
