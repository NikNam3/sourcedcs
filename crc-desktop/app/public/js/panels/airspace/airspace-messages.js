'use strict';

// The airspace frames: the server's last word goes into the store as it came, and what draws it hears `airspace`.

import { registerEfspMessage } from '../efsp/efsp-message-registry.js';
import { markEfspChanged } from '../efsp/efsp-change-bus.js';
import { applyAirspaces } from './airspace-store.js';

function take(msg) {
  applyAirspaces(msg);
  markEfspChanged('airspace');
}

registerEfspMessage('airspace-snapshot', take);
registerEfspMessage('airspace-delta', take);
