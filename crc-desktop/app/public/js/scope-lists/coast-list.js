'use strict';

// The Coast list (STARS's Coast/Suspend, TC-17-61; nothing is suspended here): this controller's own flights whose coasting track crc-sync has put
// in it (its docs/adr/0213), oldest first, with the time since their last radar return.

import { atcRelation } from '../atc-relation.js';
import { flightHats, flightRecords } from '../panels/flight/flight-store.js';
import { mountListFrame } from './list-frame.js';

const clock = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** @param {object[]} records the flights this session sees @param {Set<string>} hats its Positions */
export function coastListRows(records, hats, now = Date.now()) {
  return records.filter(r => r.coast?.state === 'LIST' && atcRelation(r, {}, hats, () => null).mine)
    .sort((a, b) => a.coast.at - b.coast.at)
    .map(r => ({ text: `${r.callsign} ${clock(Math.max(0, now - r.coast.at))}` }));
}

export function mountCoastList(view) {
  return mountListFrame(view, {
    key: 'coast', fallback: { x: 8, y: 160 },
    title: () => 'COAST',
    rows: () => coastListRows(flightRecords(), new Set(flightHats())),
  });
}
