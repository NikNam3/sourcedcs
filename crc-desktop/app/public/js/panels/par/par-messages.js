'use strict';

// The PAR picture's frame (crc-sync src/par/wire.js, docs/adr/0190): kept in par-store.js, then the `par` topic says it
// changed. A new connection forgets the old picture: a session with no PAR gets no frame, so nothing
// else would. Whatever draws the PAR subscribes to the topic (efsp-change-bus.js).

import { registerEfspMessage } from '../efsp/efsp-message-registry.js';
import { markEfspChanged, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { applyParPicture, clearParPicture } from './par-store.js';

registerEfspMessage('par-picture', (msg) => {
  applyParPicture(msg, Date.now());
  markEfspChanged('par');
});

onEfspChanged('snapshot', () => {
  clearParPicture();
  markEfspChanged('par');
});
