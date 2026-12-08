'use strict';
import { registerEfspMessage, redrawEfspStore } from './efsp-message-registry.js';
import { markEfspChanged } from './efsp-change-bus.js';
import { renderPositionControls } from '../radar-panel.js';
import { applyEfspAlerts, applyEfspPositions, applyEfspSnapshot, applyEfspStoreSlices } from './efsp-state.js';
import { noteEfspPositionsAck, settleEfspAck } from './efsp-ws.js';
import { _showMutationError } from './panel/refusal.js';

// The handlers of the EFSP socket's kept families (CMSG): the snapshot, the Positions, the store resync, the heartbeat,
// the conflict alert. DESK-GRAPH: a handler applies state and says what changed (`markEfspChanged`, efsp-change-bus.js);
// the panels and the map subscribe to the topics they draw. The airspace and frequency families register in their own
// panel modules. The Board's families (delta, Mutation ack, correlation, MARSA, PAR, ATO, metrics, Undo) went with the
// old Board in state model stage 2 (Task 17); stage 3 builds the client on the flight wire.

// Sent once at connect: the Positions, the Facility directory, the airspaces, the frequencies.
registerEfspMessage('efsp-snapshot', (msg) => {
  applyEfspSnapshot(msg);
  // The panels, the map and the airspace panel all redraw from a snapshot: they subscribe to 'snapshot'.
  markEfspChanged('snapshot');
});

// The answer to this client's efsp-resync (crc-sync docs/adr/0106): `stores`, the slices of the stores this client was
// behind in. Each replaces that store's state, and its family redraws through the store (registerEfspStoreRedraw). The
// in-flight requests are settled by efsp-ws.js's observer, which sees this reply first.
registerEfspMessage('efsp-resync-reply', (msg) => {
  for (const key of applyEfspStoreSlices(msg.stores)) redrawEfspStore(key);
});

// Sent every 500ms unconditionally (ws-hub.js's _tick). The gap check and the retry clock run in efsp-ws.js's observer.
registerEfspMessage('efsp-heartbeat', () => {});

// Who holds which Position at one Facility now (crc-sync positions-wire.js), sent to every session on a sign-on change.
registerEfspMessage('efsp-positions', (msg) => {
  applyEfspPositions(msg.facilityId, msg.positions);
  renderPositionControls();
  markEfspChanged('positions');
});

registerEfspMessage('efsp-positions-ack', (msg) => {
  noteEfspPositionsAck(msg); // the server's signedOn is the truth (adopted)
  if (msg.reason) console.warn('[efsp] efsp-set-positions refused:', msg.reason, msg.detail || '');
  renderPositionControls();
  markEfspChanged('positions');
});

// crc-sync's docs/adr/0145: the answer to a suppress or restore of one conflict alert. The alert itself comes back in the
// efsp-alerts that follows; only a refusal has something to show.
registerEfspMessage('efsp-conflict-suppress-ack', (msg) => {
  if (settleEfspAck(msg)) return;
  if (!msg.ok) _showMutationError(msg.reason || 'Rejected', msg.detail, null);
});

// The short-term conflict picture (crc-sync docs/adr/0118), sent when it changes and once on connect; one no longer
// listed is cleared.
registerEfspMessage('efsp-alerts', (msg) => {
  applyEfspAlerts(msg);
  markEfspChanged('alerts'); // the map, the track panel
});
