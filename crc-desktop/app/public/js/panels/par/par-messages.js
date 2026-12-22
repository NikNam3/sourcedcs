'use strict';

// The PAR picture's frame (crc-sync src/par/wire.js, docs/adr/0190): kept in par-store.js, then the `par` topic says it
// changed. Whatever draws the PAR subscribes to the topic (efsp-change-bus.js).

import { registerEfspMessage } from '../efsp/efsp-message-registry.js';
import { markEfspChanged } from '../efsp/efsp-change-bus.js';
import { applyParPicture } from './par-store.js';

registerEfspMessage('par-picture', (msg) => {
  applyParPicture(msg, Date.now());
  markEfspChanged('par');
});
