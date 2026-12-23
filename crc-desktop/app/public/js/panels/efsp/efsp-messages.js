'use strict';
import { registerEfspMessage } from './efsp-message-registry.js';
import { markEfspChanged } from './efsp-change-bus.js';
import { setPositionAsks } from '../sign-on/asks-state.js';
import { applyEfspAlerts, applyEfspPositions, applyEfspSnapshot } from './efsp-state.js';
import { adoptSignedOn, noteEfspPositionsAck, settleEfspAck } from './efsp-ws.js';
import { _showMutationError } from './panel/refusal.js';

// The handlers of the EFSP socket's kept families (CMSG): the snapshot, the Positions, the heartbeat,
// the conflict alert. DESK-GRAPH: a handler applies state and says what changed (`markEfspChanged`, efsp-change-bus.js);
// the panels and the map subscribe to the topics they draw. The frequencies register in their panel's module, the flights in
// panels/flight/flight-messages.js, the airspaces in panels/airspace/airspace-messages.js.

// Sent once at connect: the Positions, the Facility directory, the frequencies.
registerEfspMessage('efsp-snapshot', (msg) => {
  applyEfspSnapshot(msg);
  setPositionAsks([]); // the open ones follow the snapshot
  adoptSignedOn();
  markEfspChanged('snapshot');
});

// Sent every 500ms unconditionally (ws-hub.js's _tick). panels/flight/flight-ws.js reads it as an observer.
registerEfspMessage('efsp-heartbeat', () => {});

// Who holds which Position at one Facility now (crc-sync positions-wire.js), sent to every session on a sign-on change.
registerEfspMessage('efsp-positions', (msg) => {
  applyEfspPositions(msg.facilityId, msg.positions);
  markEfspChanged('positions');
});

registerEfspMessage('efsp-positions-ack', (msg) => {
  noteEfspPositionsAck(msg); // the server's signedOn is the truth (adopted)
  if (msg.refusal) console.warn('[efsp] efsp-set-positions refused:', msg.refusal.code, msg.refusal.detail || '');
  markEfspChanged('positions');
});

// The asks for held Positions this session made or has to answer (crc-sync positions/position-ask-wire.js), whole each time.
registerEfspMessage('efsp-position-asks', (msg) => {
  setPositionAsks(msg.asks);
  markEfspChanged('asks');
});
for (const type of ['efsp-position-draft-ack', 'efsp-position-ask-ack', 'efsp-position-answer-ack']) registerEfspMessage(type, (msg) => { settleEfspAck(msg); });

// crc-sync's docs/adr/0145: the answer to a suppress or restore of one alert. The alert itself comes back in the
// efsp-alerts that follows; only a refusal has something to show.
registerEfspMessage('efsp-alert-suppress-ack', (msg) => {
  if (settleEfspAck(msg)) return;
  if (!msg.ok) _showMutationError(msg.refusal, null);
});

// The tower's runway safety inhibit (S4 Task 13): the state comes back in the efsp-alerts that follows.
registerEfspMessage('efsp-alert-inhibit-ack', (msg) => {
  if (settleEfspAck(msg)) return;
  if (!msg.ok) _showMutationError(msg.refusal, null);
});

// Every alert crc-sync raises for this session, one list (STATE-MODEL-PLAN-S4-ALERTS Task 2), sent when it changes and
// once on connect; one no longer listed is cleared.
registerEfspMessage('efsp-alerts', (msg) => {
  applyEfspAlerts(msg);
  markEfspChanged('alerts'); // the map, the track panel
});
