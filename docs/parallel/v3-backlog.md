# Major v3 backlog

Ideas the human has deferred to the next major version. Not scheduled; nothing here is briefed. Each entry names the
decision that put it here.

## Release scope (H159, 2026-10-21)

v3 brings: the rest of the AIRAC data (H152; the published waypoints are in, ADR 0193, which lists what is not),
**upgraded carrier panels** (carrier is off since the state model, H204), and a second airfield (Konya, H156 RP-Q2) on the
role-based Positions of ADR 0132. Nothing of these is briefed yet.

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

## Primary-only tracking (the human, 2026-11-09)

- A Strip correlated without a transponder is bound to the contact's id (ADR 0142 rung 1) and nothing more: there is no
  primary-only tracker. If the contact leaves the picture and comes back as a new contact (a coverage gap, a respawn) the
  binding is gone and nothing re-acquires it; two primary contacts are never told apart by where they were predicted to
  be. v3: a real primary-only tracker (predict each bound contact's position, re-associate a returning or swapped contact
  within a gate, warn when the association is uncertain), as an ADR beside 0142. Today this matters for carrier Case II/III
  flights checked in from the CARRIER MAP without a squawk (ADR 0156: the warning there names it).

## Release checks moved past v2.6.0 (H311, 2026-12-21)
- **Before v3:** rebuild the soak (`crc-sync/tools/soak/`, the manual four-hour workflow) on the flight wire. It was deleted
  with the old Board (H236); v2.6.0 ships without it. The freeze goldens are not rebuilt (the human, 2026-12-24):
  `tests/flight-scenarios/` checks the expected behaviour.

## Not in v3: deferred with no date (the human, 2026-12-24)

SFA, the METRICS panel, traffic counts, the alert scramble and surveillance hints, all cut in the state-model rework
(`docs/wip/STATE-MODEL-S4-HANDOFF.md` §3).
