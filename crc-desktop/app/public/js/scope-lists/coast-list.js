'use strict';

// The Coast list (STARS's Coast/Suspend, TC-17-61; nothing is suspended here): this controller's own tracks that have coasted for 30 s or more, oldest
// first, with the time since their last radar return.

import { coastingTracks } from '../atc-scope.js';
import { mountListFrame } from './list-frame.js';

export const COAST_LIST_AFTER_MS = 30000;

const clock = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** @param {{callsign:string, mine:boolean, coast:boolean, sinceMs:number}[]} entries */
export function coastListRows(entries) {
  return entries.filter(e => e.mine && e.coast && e.sinceMs >= COAST_LIST_AFTER_MS)
    .sort((a, b) => b.sinceMs - a.sinceMs)
    .map(e => ({ text: `${e.callsign} ${clock(e.sinceMs)}` }));
}

export function mountCoastList(view) {
  return mountListFrame(view, {
    key: 'coast', fallback: { x: 8, y: 160 },
    title: () => 'COAST',
    rows: () => coastListRows(coastingTracks()),
  });
}
