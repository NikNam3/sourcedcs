'use strict';

// The ship picture's frame, kept in ship-store.js; then the `ship` topic says it changed. A new connection forgets the old one: a session
// without a ship gets no frame.

import { registerEfspMessage } from '../efsp/efsp-message-registry.js';
import { markEfspChanged, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { applyShipPicture, clearShipPictures } from './ship-store.js';

registerEfspMessage('ship-picture', (msg) => {
  applyShipPicture(msg);
  markEfspChanged('ship');
});

onEfspChanged('snapshot', () => {
  clearShipPictures();
  markEfspChanged('ship');
});
