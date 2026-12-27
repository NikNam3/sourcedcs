'use strict';

// The panels that follow the held Positions, as the maps do (maps/dock-maps.js): each Position just taken opens its own (crc-sync
// facility/position-maps.js says which), and one that only a Position given up had opened goes with it. The dock starts it.

import { onEfspChanged } from './efsp/efsp-change-bus.js';
import { hasTopology, panelsOf } from './efsp/facility-topology.js';
import { getSignedOnPositions } from './efsp/signed-on-state.js';

/** @param {string[]} before the Positions held until now @param {string[]} now @returns {{ open: string[], close: string[] }} With none held nothing changes: it may be a lost link */
export function panelsAfter(before, now) {
  if (!now.length) return { open: [], close: [] };
  const own = now.flatMap(panelsOf), opened = now.filter(p => !before.includes(p)).flatMap(panelsOf);
  return { open: [...new Set(opened)], close: [...new Set(before.flatMap(panelsOf))].filter(id => !own.includes(id)) };
}

/** @param {{ isOpen: (id) => boolean, toggle: (id, open: boolean) => void }} dock */
export function followPositionPanels({ isOpen, toggle }) {
  let held = [];
  onEfspChanged(['positions', 'snapshot'], () => {
    if (!hasTopology()) return;
    const now = getSignedOnPositions(), change = panelsAfter(held, now);
    if (now.length) held = now;
    change.open.filter(id => !isOpen(id)).forEach(id => toggle(id, true));
    change.close.filter(isOpen).forEach(id => toggle(id, false));
  });
}
