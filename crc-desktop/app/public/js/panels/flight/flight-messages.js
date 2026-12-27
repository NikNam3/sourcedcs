'use strict';

// The flight wire's frames (STATE-MODEL-PLAN-S3 Task 6): each applies its state (flight-store.js) or answers its sender
// (flight-ws.js), and says `flights` changed. Whatever draws flights subscribes to the topic (efsp-change-bus.js).

import { registerEfspMessage } from '../efsp/efsp-message-registry.js';
import { markEfspChanged } from '../efsp/efsp-change-bus.js';
import { applyFlightDelta, applyFlightSnapshot, flightPosition } from './flight-store.js';
import { requestFlightResync, settleFlightAnswer } from './flight-ws.js';

const isEmpty = (x) => (Array.isArray(x) ? x.length === 0 : Object.keys(x).length === 0);

/** A delta says nothing for this session when it only moves the sequence (someone else's strip). */
const saysNothing = (msg) => ['records', 'relations', 'requests', 'places', 'shipAircraft', 'ways'].every(t => isEmpty(msg[t].updated) && isEmpty(msg[t].removed))
  && ['views', 'sections', 'options', 'items'].every(k => isEmpty(msg[k]));

registerEfspMessage('flight-snapshot', (msg) => {
  applyFlightSnapshot(msg);
  markEfspChanged('flights');
});

registerEfspMessage('flight-delta', (msg) => {
  if (applyFlightDelta(msg)) {
    if (!saysNothing(msg)) markEfspChanged('flights');
    return;
  }
  const at = flightPosition();
  if (at && (msg.flightEpoch !== at.epoch || msg.flightSeq > at.seq)) requestFlightResync('a delta was missed');
});

registerEfspMessage('flight-ack', settleFlightAnswer);
registerEfspMessage('flight-suggestions', settleFlightAnswer);
