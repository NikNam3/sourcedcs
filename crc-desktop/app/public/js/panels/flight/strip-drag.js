'use strict';

// Reordering by hand (STATE-MODEL-PLAN-S3 Task 10): a strip dropped on another of the same list takes its place. The
// order is the Facility's own mark on the flight, so every strip of the list whose place changed gets one.

import { facilityOfPosition } from '../efsp/facility-topology.js';
import { viewMarksAt } from './flight-store.js';
import { sendView } from './flight-ws.js';
import { showOutcome } from './strip-actions.js';

/** @returns {{ id, hat, order: number }[]|null} the list's strips in their new places, or null when nothing moves */
export function movedOrders(rows, draggedKey, targetKey) {
  const row = rows.find(r => r.strips.some(s => s.key === draggedKey));
  const to = row ? row.strips.findIndex(s => s.key === targetKey) : -1;
  if (to < 0 || draggedKey === targetKey) return null;
  const dragged = row.strips.find(s => s.key === draggedKey);
  const others = row.strips.filter(s => s !== dragged);
  return [...others.slice(0, to), dragged, ...others.slice(to)].map(({ id, hat }, order) => ({ id, hat, order }));
}

/**
 * @param {() => object[]} shownRows
 * @param {() => void} onMoved the server took the new places
 * @returns {{ dragStart: (key: string) => void, dragEnd: () => void, mayDrop: (key: string) => boolean, drop: (key: string) => void }}
 */
export function createStripDrag(shownRows, onMoved) {
  let dragged = null;
  return {
    dragStart(key) { dragged = key; },
    dragEnd() { dragged = null; },
    mayDrop: (key) => dragged !== null && movedOrders(shownRows(), dragged, key) !== null,
    async drop(key) {
      const orders = dragged && movedOrders(shownRows(), dragged, key);
      dragged = null;
      if (!orders) return;
      const changed = orders.filter(({ id, hat, order }) => viewMarksAt(facilityOfPosition(hat), id)?.order !== order);
      const acks = await Promise.all(changed.map(async ({ id, hat, order }) => ({ id, ack: await sendView(hat, id, { order }) })));
      const refused = acks.find(a => !a.ack.ok);
      if (refused) showOutcome(refused.id, '', refused.ack);
      onMoved();
    },
  };
}
