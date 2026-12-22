# State model stage 2: the cut list (Task 14, Step 1)

Every file under `crc-sync/src/efsp/**` and `crc-sync/src/app/**`, marked for the switch-over of
`docs/wip/STATE-MODEL-PLAN-S2.md` Task 14. After the switch-over, `createApp` (`src/app.js`) requires no CUT and no
REBUILT file, directly or through another module (`tests/flight-runtime-app.test.mjs` checks the require closure
against this list). Task 15 deletes every CUT and REBUILT file; Task 16 deletes the files marked "Task 16".

- **KEEP**: still wired after Task 14 (the kept stores of P3: airspaces, the code allocator, the position stores, the
  station frequencies; the radar picture; Task 11's keep list; what those require). "(changed)" means Task 14 edits it.
- **REBUILT (task)**: its job is done by the new runtime (`src/flight/**`, `src/flight-runtime/**`, `src/facility/**`),
  built in that task; the file is no longer required.
- **CUT**: its job is gone in stage 2. "stage 4" marks what the human's ruling 1A rebuilds on facts in stage 4
  (conformance, the airspace-entry alert, the CA/MCI exemptions, SFA, PAR final, metrics, traffic counts, alert
  scramble, time chains, the runway-status extras); "H204" marks the carrier and tactical runtime, which is off.

Sources: the plan's "The human's rulings for this stage" (1A), "Deferred past stage 2", P3 (common.md), Task 11's
report (its keep list), Task 13's report (the switch points), Task 16 (what it deletes later).

## src/app/

| file | mark | why |
|---|---|---|
| `app/active-runway.js` | CUT (stage 4) | the wind-derived active runway is a runway-status-store extra (1A: "the ATIS active runway is gone until then") |
| `app/airport-weather.js` | KEEP | GET /api/apt-weather; no Board |
| `app/archive.js` | KEEP (changed) | now the mission reset of the flight store (S6: archive every record of the ended session); the Board archiver sweep is gone |
| `app/feed-handlers.js` | KEEP (changed) | the gRPC/SRS events; the correlation reconciler's picture reset gives way to the world feed's re-read of the picture |
| `app/http-routes.js` | KEEP (changed) | the metrics and traffic-count routes go (1A) |
| `app/late-binding.js` | KEEP (changed) | the cycles are now wsHub and the flight runtime (the hint-monitor cycle is gone) |
| `app/monitors.js` | KEEP (changed) | only the conflict alert is left, on the Task 13 adapters; every other monitor is cut |
| `app/radar-picture.js` | KEEP (changed) | identity reads the flight records (Task 13 adapter); no carrier Strips |
| `app/ship-wind.js` | CUT (H204) | the carrier tick's wind over deck |
| `app/sim-wiring.js` | KEEP (changed) | the mission reset now resets the flight store; no wind-derived runway |
| `app/sot-collections.js` | KEEP (changed) | the flight plans' answer feeds the plan link (`planLink.onPlans`) |
| `app/tickers.js` | KEEP (changed) | the Board tickers go; `flight-recheck` (Task 10) and `flight-plans` (Task 11) come |

## src/efsp/ (top level)

| file | mark | why |
|---|---|---|
| `efsp/airborne.js` | KEEP | the track view's phase (Task 8: `instantPhase`, `footprintElevationM`) |
| `efsp/aircraft-data.js` | KEEP | Task 11 (`designatorFor`, `isWakeCategory`); flight-plan-lookup |
| `efsp/airspace-calendar.js` | KEEP | the booking calendar (information only) |
| `efsp/airspace-entry-alert.js` | CUT (stage 4) | 1A: the airspace-entry alert |
| `efsp/airspace-schema.js` | KEEP | the standing airspace list and its schema |
| `efsp/airspace-store.js` | KEEP | the airspace registry; Task 8's areas adapter and Task 13's MCI inhibit read it |
| `efsp/alert-scramble.js` | CUT (stage 4) | 1A: alert scramble |
| `efsp/altitude-band.js` | KEEP | airspace/route-geometry.js requires it |
| `efsp/archiver.js` | REBUILT (Task 9) | the store archives at a mission reset (`store/archive.js`) |
| `efsp/board-store.js` | REBUILT (Task 9) | the flight store and stage 1's machines replace the Board |
| `efsp/bay-kinds.js` | CUT | Bays are gone (DES §6.1 sections replace them) |
| `efsp/block-map.js` | CUT | the Block Maps are gone (facts replace Blocks) |
| `efsp/carrier-store.js` | CUT (H204) | Task 16 names it; unwired now |
| `efsp/carrier-tick.js` | CUT (H204) | Task 16 names it; unwired now |
| `efsp/code-allocator.js` | KEEP | the beacon code allocator (Q35), persisted in `state/efsp-stores.json` |
| `efsp/combination.js` | CUT | combined-position warnings and hat offers read Strips (hats are `staffing.hatsOf`, Task 8) |
| `efsp/conformance.js` | CUT (stage 4) | 1A: conformance |
| `efsp/coordination.js` | CUT | the old coordination primitives (relations replace them, stage 1) |
| `efsp/correlation-match.js` | KEEP | the track indices `world-feed/bindings.js` binds by code with (Task 10) |
| `efsp/correlation-reconciler.js` | REBUILT (Task 10) | the world feed's 1 Hz pass |
| `efsp/correlation-store.js` | REBUILT (Task 10) | bindings are record fields (S5) |
| `efsp/divert-destination.js` | CUT | a Board op's destination rule |
| `efsp/efsp-ws.js` | REBUILT (Task 12, Task 14) | the flight wire (`flight-runtime/wire/`) and the kept wire (`efsp/kept-wire.js`, `efsp/positions-wire.js`) |
| `efsp/facility-bays.js` | REBUILT (Task 3) | the facility loader (`src/facility/`) |
| `efsp/facility-config.js` | REBUILT (Task 3) | `src/facility/` (the kept keys through `efsp/kept-facility.js`, P3) |
| `efsp/facility-directory.js` | REBUILT (Task 3) | `facility/directory.js` |
| `efsp/facility-files.js` | REBUILT (Task 3) | `facility/files.js` |
| `efsp/facility-frequencies.js` | KEEP | the frequency getters over the kept keys (`efsp/kept-facility.js`) |
| `efsp/facility-load.js` | REBUILT (Task 3) | `facility/load.js` |
| `efsp/facility-lookup.js` | KEEP | the two helpers the kept getters read |
| `efsp/facility-positions.js` | KEEP (changed) | the Position getters over the kept keys; its MCI default now comes from `facility/schema-kept.js` |
| `efsp/facility-ranges.js` | KEEP | the derived RANGES Facility the airspace registry validates against |
| `efsp/facility-rules.js` | CUT | the Board's rules object |
| `efsp/facility-schema-bays.js` | REBUILT (Task 3) | `facility/schema*.js` |
| `efsp/facility-schema-carrier.js` | CUT (H204) | the carrier file's keys |
| `efsp/facility-schema-plans.js` | REBUILT (Task 3) | `facility/schema-kept.js` (planFields, planPostLeadMin, planPurgeMin) |
| `efsp/facility-schema-receivers.js` | REBUILT (Task 3) | `facility/schema-transfers.js` |
| `efsp/facility-schema-roles.js` | REBUILT (Task 3) | `facility/schema.js` |
| `efsp/facility-schema-topology.js` | REBUILT (Task 3, Task 7) | `transfers`, `outbound`, `inbound` |
| `efsp/facility-schema.js` | REBUILT (Task 3) | `facility/schema.js`; its kept constants moved to `facility/schema-kept.js` |
| `efsp/final-position.js` | CUT (stage 4) | 1A: PAR final |
| `efsp/flight-data-store.js` | REBUILT (Task 9) | the flight record (stage 1) in the flight store |
| `efsp/flight-plan-lookup.js` | KEEP | GET /api/flight-plan-lookup over the SOT's answer (no Board) |
| `efsp/forwarding-obligations.js` | CUT | the old forwarding-obligation alerts (requests and relations replace them) |
| `efsp/frequency-config.js` | KEEP (changed) | who works which station frequency (kept keys); its SFA uses now come from `facility/schema-kept.js` |
| `efsp/frequency-send.js` | KEEP | one change to the SOT's frequencies.all |
| `efsp/handoff-guards.js` | CUT | Board handoff guards (relations and control replace them) |
| `efsp/handoff-offer.js` | CUT | Board handoff offers |
| `efsp/index.js` | KEEP (changed) | the kept EFSP facade: airspaces, the code allocator, the position stores, the frequencies |
| `efsp/instrumentation-config.js` | KEEP | the Mutation log's retention (the airspace registry's audit) |
| `efsp/kept-facility.js` | KEEP (new, Task 14) | the old facility-config getters over `directory.kept(facilityId)` (P3) |
| `efsp/kept-wire.js` | KEEP (new, Task 14) | the kept wire families, the kept snapshot and heartbeat |
| `efsp/marsa-store.js` | CUT (stage 4) | 1A: the MARSA exemption; MARSA itself is a stage-1 relation |
| `efsp/metrics.js` | CUT (stage 4) | 1A: metrics |
| `efsp/mission-reset.js` | REBUILT (Task 9) | `store.resetForMission` (S6) |
| `efsp/mutation-log.js` | KEEP | the airspace registry's audit (ADR 0083); Board lines are gone |
| `efsp/nla-also.js` | CUT | the NLA is gone (field descriptions replace it, Task 6) |
| `efsp/nla-handoff.js` | CUT | the NLA |
| `efsp/nla-status-monitor.js` | CUT | the NLA |
| `efsp/nla.js` | CUT | the NLA |
| `efsp/order-key.js` | CUT | Rack order keys (view marks `order` replace them, Task 9) |
| `efsp/par-final.js` | CUT (stage 4) | 1A: PAR final |
| `efsp/permission.js` | REBUILT (stage 1, Task 6) | `src/flight/authority.js` and the writer rules |
| `efsp/plan-ref.js` | REBUILT (Task 11) | `flight-runtime/plans/plan-ref.js`, `notes.js` |
| `efsp/position-coverage.js` | KEEP | the radar picture: which radars a controller looks through |
| `efsp/position-store.js` | KEEP | sign-on and hats (P3, staffing.js) |
| `efsp/position-stores.js` | KEEP (new, Task 14) | one PositionStore per Facility from `directory.consolidationOf` (P3) |
| `efsp/positions-wire.js` | KEEP (new, Task 14) | `efsp-set-positions`, sign-off, the Positions on the wire |
| `efsp/read-scope.js` | REBUILT (Task 12) | the session view (`wire/session-view.js`, `item-scope.js`) |
| `efsp/receipt-bay.js` | CUT | Bays |
| `efsp/receiver-pick.js` | REBUILT (Task 7) | `src/flight/receivers.js`, CHOOSE |
| `efsp/refusal-codes.js` | CUT | Task 15 rewrites the refusal-code test from the kept families and `REFUSALS` |
| `efsp/regime-locator.js` | CUT | the TOFI regime |
| `efsp/required-rules.js` | CUT | the Board's rules list |
| `efsp/runway-status-store.js` | CUT (stage 4) | 1A: the runway-status store's extras; runway status is a stage-1 place fact |
| `efsp/runway-status.js` | CUT (stage 4) | as above |
| `efsp/self-held.js` | CUT | Board self-coordination |
| `efsp/service-frequencies.js` | KEEP | the SOT's frequencies.all, followed |
| `efsp/sfa-frequencies.js` | KEEP (changed) | the SFA pool's frequency rules (the pool is a kept key, S1); its limits now come from `facility/schema-kept.js` |
| `efsp/sfa.js` | KEEP | `SFA_USE`, read by sfa-frequencies.js; the SFA approach itself (Bays, Racks) is cut with the Board (1A) |
| `efsp/stereo-routes.js` | KEEP | GET /api/stereo-routes (no Board) |
| `efsp/store-throw.js` | KEEP | synced-store.js requires it |
| `efsp/stores.js` | KEEP (changed) | the registry, trimmed to the airspaces and the code allocator, persisted in `state/efsp-stores.json` |
| `efsp/surveillance-hints-config.js` | KEEP | the track view's phase thresholds (Task 8) |
| `efsp/surveillance-hints.js` | REBUILT (Task 10) | the world feed's airborne and landed events |
| `efsp/synced-store.js` | KEEP | the airspace store's base |
| `efsp/time-chains.js` | CUT (stage 4) | 1A: time chains |
| `efsp/tofi-regime-monitor.js` | CUT (H204) | tactical |
| `efsp/topology-grants.js` | REBUILT (Task 3, Task 7) | the transfers check |
| `efsp/topology.js` | REBUILT (Task 3, Task 7) | `facility/directory.js`, `flight/receivers.js` |
| `efsp/track-control.js` | REBUILT (Task 13) | `flight-runtime/adapters/track-control.js` |
| `efsp/traffic-count.js` | CUT (stage 4) | 1A: traffic counts |
| `efsp/us-special-codes.js` | KEEP | the allocator and Task 8's `isSharedCode` |
| `efsp/vfr.js` | CUT | flight rules are a fact (stage 1) |
| `efsp/warnings.js` | CUT | Board op warnings |
| `efsp/zulu-time.js` | KEEP | Task 11 (through plan-time.js) |

## src/efsp/airspace/

| file | mark | why |
|---|---|---|
| `airspace/containment.js` | KEEP | the registry's geometry |
| `airspace/fallback-facility.js` | KEEP (Task 16) | the fallback Facility; Task 16 deletes it |
| `airspace/jurisdiction.js` | KEEP | whose airspace a point is in |
| `airspace/route-geometry.js` | KEEP | the point index (Task 8's `isFix`, `passed`) |

## src/efsp/ato/

| file | mark | why |
|---|---|---|
| `ato/ato-board.js` | CUT (H204) | ATO onto the Board |
| `ato/ato-ingest.js` | CUT (H204) | the ATO import |
| `ato/ato-mapping.js` | CUT (H204) | |
| `ato/ato-origin.js` | CUT (H204) | |
| `ato/ato-sets.js` | CUT (H204) | |
| `ato/ato-structure.js` | CUT (H204) | |
| `ato/callsign-fit.js` | CUT (H204) | |
| `ato/usmtf-time.js` | CUT (H204) | |
| `ato/usmtf-tokenize.js` | CUT (H204) | |

## src/efsp/authority/

| file | mark | why |
|---|---|---|
| `authority/airspace.js` | KEEP (changed) | the airspace rows; the role rows move in from the Position families |
| `authority/classes.js` | CUT | Strip-op classes |
| `authority/fallback-owners.js` | KEEP (Task 16) | the fallback Facility's owners; Task 16 deletes it |
| `authority/index.js` | REBUILT (stage 1, Task 6) | the authority registry: `src/flight/authority.js`, writer rules |
| `authority/narrowing.js` | CUT | |
| `authority/op-kinds.js` | CUT | |
| `authority/positions/carrier.js` | CUT (H204) | |
| `authority/positions/civil-atc.js` | REBUILT (stage 1, Task 6) | role grants are the writer rules; its airspace rows moved to `authority/airspace.js` |
| `authority/positions/incirlik-military.js` | REBUILT (stage 1, Task 6) | as above |
| `authority/positions/tactical.js` | CUT (H204) | |
| `authority/primitives.js` | CUT | |
| `authority/roles.js` | KEEP | the role vocabulary (Task 11's keep list) |
| `authority/strip-types/arrival.js` | CUT | strip types are gone |
| `authority/strip-types/cv-launch.js` | CUT (H204) | |
| `authority/strip-types/cv-recovery.js` | CUT (H204) | |
| `authority/strip-types/departure.js` | CUT | |
| `authority/strip-types/final.js` | CUT (stage 4) | PAR final |
| `authority/strip-types/mission.js` | CUT | |
| `authority/strip-types/nla-common.js` | CUT | |
| `authority/strip-types/overflight.js` | CUT | |
| `authority/strip-types/vfr.js` | CUT | |
| `authority/transfers.js` | REBUILT (Task 3, Task 7) | `transfers` in the facility file |

## src/efsp/board/

| file | mark | why |
|---|---|---|
| `board/audit.js` | REBUILT (Task 9) | items and the history log |
| `board/board-state.js` | REBUILT (Task 9) | the store's world and sync log |
| `board/coordination.js` | CUT | |
| `board/handoff-control.js` | REBUILT (stage 1) | control fact and its rows |
| `board/ops/*.js` | REBUILT (stage 1, Task 2) | every file (approve-airspace-entry, assign-code, cancel-flight-following, carrier-handoff, change-flight-rules, clear-airspace-entry, control-release, convert-to-arrival, coordination, create-strip, divert, drop-strip, final-call, index, invoke-nla, join-formation, move-strip, new-code, pattern, set-block, set-flag, set-state, split-formation, start-flight-following, terminate-radar-service, tofi, transfer-strip, undo, vfr-handoff): facts, relations and entries replace the ops |
| `board/persistence.js` | REBUILT (Task 9) | `store/persist.js` |
| `board/placement.js` | CUT | Racks |
| `board/plan-system.js` | REBUILT (Task 11) | the plan link |
| `board/rule-rack.js` | CUT | Racks |
| `board/strip-ops.js` | REBUILT (stage 1) | the engine |
| `board/strip-util.js` | CUT | |
| `board/tofi.js` | CUT (H204) | |
| `board/vfr-transfer.js` | CUT | |

## src/efsp/carrier/ (Task 16 keeps the pure modules for the ship machine, H204)

| file | mark | why |
|---|---|---|
| `carrier/angles.js` | KEEP | pure |
| `carrier/ato-bind.js` | CUT (H204) | Task 16 names it |
| `carrier/carrier-state.js` | KEEP | pure |
| `carrier/create-seed.js` | KEEP | pure |
| `carrier/flight-record.js` | KEEP | pure |
| `carrier/handoffs.js` | KEEP | pure |
| `carrier/hull-binding.js` | KEEP | pure (not called: no carrier Facility) |
| `carrier/hull-config.js` | KEEP | position-coverage.js's `radarIsHull` |
| `carrier/index.js` | KEEP | pure barrel |
| `carrier/marshal-stack.js` | KEEP | pure |
| `carrier/recovery-case.js` | KEEP | pure |
| `carrier/recovery-tuning.js` | KEEP | |
| `carrier/ship-state.js` | KEEP | hull-config.js requires it |
| `carrier/strip-types.js` | KEEP | pure |
| `carrier/sun.js` | KEEP | pure |

## src/efsp/release/

| file | mark | why |
|---|---|---|
| `release/apply.js` | REBUILT (stage 1) | the release request and the `releaseSwitch` place fact |
| `release/ops/answer-release.js` | REBUILT (stage 1) | |
| `release/ops/request-release.js` | REBUILT (stage 1) | |
| `release/ops/set-release-mode.js` | REBUILT (stage 1) | |
| `release/release-auto-request.js` | REBUILT (stage 1, S12) | the effect rows |
| `release/release-for.js` | REBUILT (stage 1) | |
| `release/release-gate.js` | REBUILT (stage 1) | runway checks |
| `release/release-position.js` | REBUILT (Task 3) | `directory.releaseOwner` |
| `release/release-standing.js` | REBUILT (stage 1) | |
| `release/release-store.js` | REBUILT (Task 9) | place facts in the store |
| `release/release-unstaffed.js` | REBUILT (Task 9) | `store/release-revert.js` (H189, H190) |
| `release/release-wire.js` | REBUILT (Task 12) | |

## src/efsp/plan-post/

| file | mark | why |
|---|---|---|
| `plan-post/plan-apply.js` | REBUILT (Task 11) | |
| `plan-post/plan-decide.js` | REBUILT (Task 11) | |
| `plan-post/plan-fields.js` | REBUILT (Task 11) | |
| `plan-post/plan-inputs.js` | REBUILT (Task 11) | |
| `plan-post/plan-poster.js` | REBUILT (Task 11) | |
| `plan-post/plan-post-rule.js` | REBUILT (Task 11) | `plans/post.js` |
| `plan-post/plan-routing.js` | REBUILT (Task 11) | `plans/routing.js` |
| `plan-post/plan-time.js` | KEEP | Task 11's keep list |
| `plan-post/plan-version.js` | REBUILT (Task 11) | `plans/notes.js` |
| `plan-post/plan-wiring.js` | REBUILT (Task 11) | `plans/plan-link.js` |

## src/efsp/sync/, undo/, wire/

| file | mark | why |
|---|---|---|
| `sync/replay-cache.js` | KEEP | the kept families' idempotency (airspace, frequency) |
| `sync/sync-log.js` | KEEP | the airspace store and the flight store |
| `undo/append-only.js` | REBUILT (Task 9) | S7 undo |
| `undo/scopes.js` | REBUILT (Task 9) | |
| `undo/undo-history.js` | REBUILT (Task 9) | |
| `wire/families/airspace.js` | KEEP (changed) | its frame builder comes from `wire/kept-frames.js` |
| `wire/families/ato.js` | CUT (H204) | |
| `wire/families/carrier.js` | CUT (H204) | Task 16 names it |
| `wire/families/correlation.js` | REBUILT (Task 12) | `flight-bind` |
| `wire/families/frequency.js` | KEEP | the station frequency ops |
| `wire/families/index.js` | KEEP (changed) | the registry, trimmed to airspace and frequency |
| `wire/families/marsa.js` | REBUILT (stage 1, Task 12) | MARSA is a relation, written by `flight-entry` |
| `wire/families/release.js` | REBUILT (Task 12) | `flight-entry`, `flight-answer` |
| `wire/families/runway-status.js` | CUT (stage 4) | the runway-status extras; runway status is a place fact (`flight-entry`) |
| `wire/frames.js` | REBUILT (Task 12, Task 14) | `flight-runtime/wire/frames.js`; the kept builders moved to `wire/kept-frames.js` |
| `wire/kept-frames.js` | KEEP (new, Task 14) | the kept frames: airspace and frequency deltas, Positions, the conflict-suppress ack |
| `wire/message-facility.js` | CUT | the Board messages' Facility |
| `wire/skeleton.js` | KEEP | the kept families' skeleton |
| `wire/slots.js` | KEEP | the skeleton's broadcast order |

## Outside the two folders (same rule, for the require closure)

- `src/surveillance/par-monitor.js`, `src/surveillance/par.js`, `src/surveillance/par-tuning.js`: no longer required
  (PAR final, stage 4); Task 15 deletes or keeps them with the PAR work.
- `src/test-reset.js`: KEEP (changed): the NLA guard hook is gone.
- The facility files: `config/efsp-facility-incirlik.json` and `config/efsp-facility-center.json` become Task 3's
  format (the `tests/fixtures/facility-s2/` copies); `config/efsp-facility-carrier.json` and
  `config/efsp-facility-tactical.json` are deleted (H204); `crc-desktop/e2e/fixtures/facilities/efsp-facility-konya.json`
  becomes Task 3's Konya (a test fixture only, its LTAZ coordinates are invented).
