'use strict';

// The open asks for held Positions this session made or has to answer, as crc-sync last sent them (positions/position-ask.js):
// `{ id, facilityId, from, to, positions, along }`. A leaf but for who "I" am.

import { getEfspSelf } from '../efsp/efsp-state.js';

let asks = [];
export function setPositionAsks(list) { asks = Array.isArray(list) ? list : []; }

const me = () => getEfspSelf()?.controllerId ?? null;
export const asksByMe = () => asks.filter(a => a.from === me());
export const asksToMe = () => asks.filter(a => a.to === me());
