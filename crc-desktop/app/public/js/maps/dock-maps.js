'use strict';

// The maps in the dock (docs/adr/0199, 0201): opening and closing one, where it lands, and the ones that follow the held Positions.

import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { hasTopology } from '../panels/efsp/facility-topology.js';
import { getSignedOnPositions } from '../panels/efsp/signed-on-state.js';
import { mapsAfter, offeredMaps } from './position-maps.js';
import { isMapId, mapTitle, MAX_MAPS, nextMapId } from './saved-maps.js';
import { lastUsedView } from './views.js';

/**
 * @param {object} dock the dockview instance
 * @param {{ sideColumn: () => string|undefined, onFirst: () => void }} at the panel a map stands right of when it is the only one, and what
 *   to do when the first map is there: the panels round it had filled the window
 */
export function createDockMaps(dock, { sideColumn, onFirst }) {
  const panels = () => dock.api.panels.filter(p => isMapId(p.id));
  const openIds = () => panels().map(p => p.id);
  const asMap = ({ id, params }) => ({ id, type: params?.type, field: params?.field });
  let held = [];

  /** Right of the newest map, else right of a side column, else above the radio. */
  function position() {
    const newest = openIds().at(-1);
    if (newest) return { referencePanel: newest, direction: 'right' };
    const column = sideColumn();
    if (column) return { referencePanel: column, direction: 'right' };
    return dock.api.getPanel('radio2') ? { referencePanel: 'radio2', direction: 'above' } : undefined;
  }

  function add({ type, field }, at = position()) {
    const id = nextMapId(openIds());
    if (!id) return;
    const first = openIds().length === 0;
    dock.addPanel({ id, component: 'map', title: mapTitle(id, type, field), params: { type, ...(field && { field }) }, ...(at && { position: at }) });
    if (first) onFirst();
  }

  function close(id) { const panel = dock.api.getPanel(id); if (panel) dock.api.removePanel(panel); }

  function follow() {
    if (!hasTopology()) return; // which maps a Position works on is not known yet
    const now = getSignedOnPositions();
    const change = mapsAfter(held, now, panels().map(asMap));
    held = now;
    if (!change.open.length && !change.close.length) return;
    const typedIn = document.activeElement;
    change.open.forEach((map, i) => { // a map that goes leaves its place to one that comes
      const leaving = change.close[i];
      add(map, leaving ? { referencePanel: leaving, direction: 'within' } : undefined);
    });
    change.close.forEach(close);
    typedIn?.focus();
  }
  onEfspChanged(['positions', 'snapshot'], follow);

  return {
    add, close,
    /** A place at the side of the map last worked on; with no map open, at that side of the whole grid. */
    beside(direction) {
      const used = lastUsedView()?.id;
      const map = used && dock.api.getPanel(used) ? used : openIds()[0];
      return map ? { referencePanel: map, direction } : { direction };
    },
    /** What the PANELS panel lists: the open maps, those the Positions held may open, and whether another fits. */
    list: () => ({ maps: panels().map(({ id, title }) => ({ id, title })), full: openIds().length >= MAX_MAPS,
      offered: offeredMaps(getSignedOnPositions()) }),
  };
}
