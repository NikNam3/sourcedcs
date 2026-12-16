'use strict';

// A change of an area, and its answer (crc-sync src/airspace/messages.js names the changes). Never rejects: a dead socket answers
// NOT_CONNECTED at once, a dropped one CONNECTION_LOST. Nothing is shown before the server answered.

import { sendForAnswer, settleEfspAck } from '../efsp/efsp-ws.js';
import { registerEfspMessage } from '../efsp/efsp-message-registry.js';

registerEfspMessage('airspace-ack', settleEfspAck);

/** @returns {Promise<{ ok: true } | { ok: false, refusal: { code, detail?, by?, candidates?, conflict? } }>} */
export const sendAirspaceChange = (change) => sendForAnswer({ version: 1, type: 'airspace-change', change });
