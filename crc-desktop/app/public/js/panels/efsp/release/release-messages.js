'use strict';
import { registerEfspMessage, registerEfspStoreRedraw } from '../efsp-message-registry.js';
import { markEfspChanged } from '../efsp-change-bus.js';
import { settleEfspAck } from '../efsp-ws.js';
import { _showMutationError } from '../panel/refusal.js';
import { applyReleaseDelta, noteReleaseRecord } from './release-store-client.js';
import { noteSwitchChanges } from './release-notice.js';

// The release family's frames (crc-sync docs/adr/0174): the delta on its own seq (`releaseSeq`/`releaseEpoch`, the
// sixth synced store, efsp-state.js STORE_SYNC) and the ack. A switch that moved is told to tower and CD once
// (release-notice.js); H189's revert to AUTO when the last release Position leaves is the same switch change.

registerEfspMessage('efsp-release-delta', (msg) => {
  applyReleaseDelta(msg);
  noteSwitchChanges();
  markEfspChanged('releases');
});
registerEfspStoreRedraw('releases', () => markEfspChanged('releases'));

registerEfspMessage('efsp-release-ack', (msg) => {
  if (msg.ok && msg.request) noteReleaseRecord(msg.request);
  const handled = settleEfspAck(msg); // the card's own continuation re-enables its buttons
  if (!msg.ok && !handled) _showMutationError(msg.reason || 'Rejected', msg.detail, msg.request ? { flightDataId: msg.request.flightDataId } : null);
  markEfspChanged('releases');
});
