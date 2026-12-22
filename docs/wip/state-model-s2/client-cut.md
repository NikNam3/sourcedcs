# State model stage 2: the client cut list (Task 17, Step 1)

What `docs/wip/STATE-MODEL-PLAN-S2.md` Task 17 removes from crc-desktop, and what stays. The human's ruling **2A**: the old
EFSP strip UI, its tests and the EFSP Playwright specs are deleted in stage 2; stage 3 builds the client fresh on the
flight wire (`flight-snapshot`, `flight-delta`, `flight-ack`; `flight-entry`, `flight-answer`, ...). The server side of
the old model is already gone (Tasks 14 to 16), so nothing the deleted modules send or read is on the wire any more:
no Board, no Strip, no Bay, no correlation, MARSA, runway-status, carrier, release, ATO, metrics or PAR frame.

Marks:

- **KEEP**: still wired; "(trimmed)" means its Strip, Board or dropped-slice readers go.
- **CUT**: deleted. "stage 3" marks the strip UI the new client rebuilds; "stage 4" what ruling 1A rebuilds on facts
  (runway status, PAR, metrics, SFA, conformance, the airspace-entry alert); "H204" the carrier, which is off.

## Kept (the brief's list): airspace, frequency, radio, map, scope, terrain, ATIS, sign-on

| file | mark | why |
|---|---|---|
| `js/*.js` outside the lists below (map, scope, geojson, LOS, terrain, sync, settings, dock, ...) | KEEP (trimmed) | the map and the scope; their reads of Strips, correlations, track remarks, the track highlight, the carrier and the label menu go |
| `js/radio/**` | KEEP | the SRS client (ADRs 0158-0161) |
| `js/panels/{topbar,settings-panel,radar-panel,los-panel,airport-selector,track-panel,tools-panel,aprt-panel,aprt-airport,aprt-atis-freqs}.js` | KEEP (trimmed) | the coverage/sign-on panel (Acting As), Track Info, ATIS; the radar panel's Strip warnings and the APRT panel's runway-status read go |
| `panels/efsp/airspace-*.js`, `jurisdiction-geometry.js`, `jurisdiction-section.js` | KEEP (trimmed) | the AIRSPACE panel; the Strip and the airspace-traffic readers go (the `efsp-alerts` slice is gone, Task 16), and the TAC_C2 row, the transit decider (`TRANSIT_TYPES`, `MRU_ROLES`, `transitDeciders`) and the carrier-state editors of `airspace-capabilities.js` follow the server (H204) |
| `panels/efsp/frequency-{add-line,as,panel,state}.js` | KEEP (trimmed) | the FREQUENCIES panel; an SFA pool is read from its SFA rows, no longer from the SFA Bay |
| `panels/efsp/{facility-topology,roles,acting-as-model,acting-pick,signed-on-state}.js` | KEEP (trimmed) | sign-on: the snapshot's Facility directory and the Positions; the Strip HANDOFF, TOFI, feed and approach-button reads go |
| `panels/efsp/combination-rules.js` | KEEP (trimmed) | only the radar panel's Position text (frequencies, "held by"); the LC/GC combination line went with the panel |
| `panels/efsp/{efsp-state,efsp-ws,efsp-messages,efsp-message-registry,efsp-change-bus,sync-cursor}.js` | KEEP (trimmed) | the EFSP socket's kept families: snapshot, positions, airspace, frequency, heartbeat, resync of the `airspaces` store, conflict suppress; the Board, its cursors, the pending-Mutation replay and every Strip sender go. The Positions now arrive in their own `efsp-positions` frame (one Facility whole), so `efsp-messages.js` gains that handler in place of the Board delta's positions |
| `panels/efsp/{alerts-state,conflict-suppress}.js` | KEEP (trimmed) | the conflict alert (CA/MCI) is the one monitor left; `efsp-alerts` carries only `conflictAlert` (Task 16) |
| `panels/efsp/panel/refusal.js` | KEEP (trimmed) | the refusal sentence and the one banner the airspace and frequency panels fall back to; the Strip attribution, the attestation and the Strip-only codes go |

## Cut

| file(s) | mark | why |
|---|---|---|
| `panels/efsp/efsp-panel.js`, `bay-view.js`, `bay-views.js`, `bay-kinds.js`, `board-data.js`, `bay/**` | CUT (stage 3) | the FLIGHT STRIPS panel, its Bays, Racks, popovers and the client authority mirror |
| `panels/efsp/panel/**` except `refusal.js` | CUT (stage 3) | the panel's toolbar, Position tabs, create-strip, dot commands, undo slot, control attestation, combination line, staleness |
| `panels/efsp/strip-*.js`, `route-row.js`, `entry-block.js`, `altitude-text.js`, `annotation-editor.js`, `flag-writer.js`, `highlight-colour.js`, `track-highlight.js`, `track-remarks.js`, `plan-note.js`, `rack-pick.js` | CUT (stage 3) | the Strip's face, fields, menu, drag, remarks and highlight |
| `panels/efsp/efsp-nla.js`, `nla-also.js`, `dot-command.js`, `efsp-gestures.js`, `efsp-arrivals.js`, `pattern-rules.js`, `divert-rules.js`, `formation-rules.js`, `control-release-rules.js`, `transit-rules.js`, `transit-actions.js`, `vfr.js`, `flight-following.js`, `mtr-*.js`, `ordnance-advisory.js`, `efsp-flight-plan-lookup.js`, `efsp-stereo-routes.js` | CUT (stage 3) | the client mirror of the old Board's rules; the new client holds no rule (DES §7) |
| `panels/efsp/correlation-*.js`, `marsa-*.js`, `label-menu.js`, `label-assign-rules.js`, `airspace-entry-list.js` | CUT (stage 3) | correlations are flight bindings now (S5); MARSA is a relation (stage 4 exemptions); the label menu wrote Strip cells; the airspace card's flight list read the dropped `airspaceTraffic` slice |
| `js/scope-gestures/**` | CUT (stage 3) | the heading drag and altitude wheel wrote the Strip's cell (ADR 0164) |
| `panels/efsp/release/**` | CUT (stage 3) | departure releases are flight facts now |
| `panels/efsp/ato-*.js` | CUT (stage 3) | the ATO import made Strips |
| `panels/efsp/carrier-*.js`, `marshal-*.js` | CUT (H204) | the carrier is off |
| `panels/efsp/runway-status-*.js`, `js/panels/aprt-runway.js` | CUT (stage 4) | the runway-status store is gone (1A); the APRT centreline falls back to the magnetic conversion |
| `panels/efsp/par-*.js`, `sfa-state.js`, `scramble.js`, `time-chains.js`, `strip-alerts.js` | CUT (stage 4) | PAR, SFA, alert scramble, time chains, conformance (1A) |
| `panels/efsp/efsp-metrics-client.js`, `js/panels/metrics-panel.js` | CUT (stage 4) | metrics and traffic counts (1A); `efsp-metrics-request` is no longer accepted. crc-sync's own cost stays at `GET /api/server/resources` |
| `js/force-caps.js` | CUT (stage 3) | the Strip field's capital-letter input; nothing kept reads it |
| `panels/efsp/jurisdiction-fallback.js` | CUT | the snapshot carries no `fallbackFacility` (Task 16): outside every area is nobody's |
| `css/{efsp-pattern-final,runway-status-panel,carrier-management-panel,marshal-panel,carrier-map-panel,par-panel,metrics-panel}.css`, the Strip rules of `css/efsp-panel.css`, the label-menu rules of `overlays.css`, the FPL/FF rules of `track-panel.css`, the entry/transit/flight-list rules of `airspace-panel.css` | CUT | the cut panels' styles |
| the dock panels `efsp`, `runwayStatus`, `carrier`, `marshal`, `carrierMap`, `par`, `metrics` (`dock.js`, `dock-handle.js`, `index.html`) | CUT | a saved layout that still names one fails `fromJSON` and the default layout is built (dock.js's existing fallback) |

## Tests

- **Deleted:** every test of a cut module and every test that reads a deleted crc-sync file (Task 15's list: the parity
  tests `bay-descriptor`, `client-mirror`, `client-rule-tables`, `efsp-block-map`, `facility-topology`, `vfr`; the client
  rule tests; `nla-also-client`, `overflight-shared-state-names`, `create-strip-resend-window`, `acting-position`,
  `aprt-runway`, ...).
- **Kept, repointed:** `tests/helpers/topology-fixture.mjs` and `server-config.mjs` build the directory, the topology,
  the airspace rows and the frequency rows from the new crc-sync modules (`facility/load.js`, `efsp/kept-facility.js`,
  `efsp/facility-topology.js`, `authority/airspace.js`); `airspace-capabilities-parity`, `airspace-editor`,
  `airspace-panel-views`, `facility-topology-store`, `frequency-panel`, `frequency-state` follow the shipped Facilities
  (INCIRLIK, CENTER, RANGES: no TACTICAL, no CARRIER). `ws-message-contract` reads crc-sync's wire surface live (`tools/wire-surface.js` `computeSurface`);
  the flight frames and messages are listed as stage 3's. `efsp-refusal-banner` becomes the refusal-sentence test over
  the kept codes (the flight codes are worded by the stage-3 client).
- **Playwright (`e2e/`):** every spec that seeds, reads or drives a Strip, a Bay, a handoff, NLA, the carrier, the ATO
  import, metrics, PAR or runway status is deleted, with the helpers only they used. `openPanel` signs on without the
  FLIGHT STRIPS panel. Not run in this task (the brief).
