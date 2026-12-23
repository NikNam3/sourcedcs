'use strict';

// The maps in the dock (docs/adr/0199, 0201): opening and closing one, where it lands, and the ones that follow the held Positions.

import { inMainWindow } from '../dock-handle.js';
import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { hasTopology } from '../panels/efsp/facility-topology.js';
import { getSignedOnPositions } from '../panels/efsp/signed-on-state.js';
import { mapsAfter, rowMaps, sameMap } from './position-maps.js';
import { cleanType } from './map-types.js';
import { isMapId, mapLabel, mapTitle, MAX_MAPS, nextMapId } from './saved-maps.js';
import { lastUsedView } from './views.js';
import { everyDocument, focusAcross } from '../windows.js';

/**
 * @param {object} dock the dockview instance
 * @param {{ sideColumn: () => string|undefined, onFirst: () => void }} at the panel a map stands right of when it is the only one, and what
 *   to do when the first map is there: the panels round it had filled the window
 */
export function createDockMaps(dock, { sideColumn, onFirst }) {
  const panels = () => dock.api.panels.filter(p => isMapId(p.id));
  const openIds = () => panels().map(p => p.id);
  const idsHere = () => panels().filter(inMainWindow).map(p => p.id); // a map in its own window has no place beside it
  const asMap = ({ id, params }) => ({ id, type: cleanType(params?.type), field: params?.field });
  let held = [];
  let rows = [];

  /** Right of the newest map, else right of a side column, else above the radio. */
  function position() {
    const newest = idsHere().at(-1);
    if (newest) return { referencePanel: newest, direction: 'right' };
    const column = sideColumn();
    if (column) return { referencePanel: column, direction: 'right' };
    if (inMainWindow(dock.api.getPanel('radio2'))) return { referencePanel: 'radio2', direction: 'above' };
    return dock.api.panels.length ? { direction: 'right' } : undefined; // without a place it would join the active group, maybe in another window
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
    const typedIn = everyDocument.activeElement;
    change.open.forEach((map, i) => { // a map that goes leaves its place to one that comes
      const leaving = change.close[i];
      add(map, leaving ? { referencePanel: leaving, direction: 'within' } : undefined);
    });
    change.close.forEach(close);
    focusAcross(typedIn);
  }
  onEfspChanged(['positions', 'snapshot'], follow);

  const idsOf = (map) => panels().map(asMap).filter(o => sameMap(o, map)).map(o => o.id);
  function show(map, on) {
    const ids = idsOf(map);
    if (!on) ids.forEach(close);
    else if (!ids.length) add(map);
  }

  return {
    add, close, show,
    /** A place at the side of the map last worked on; with no map open, at that side of the whole grid. */
    beside(direction) {
      const used = lastUsedView()?.id;
      const map = used && inMainWindow(dock.api.getPanel(used)) ? used : idsHere()[0];
      return map ? { referencePanel: map, direction } : { direction };
    },
    list: () => panels().map(({ id, title }) => ({ id, title })),
    /** The PANELS panel's rows, open or not; `full`: it cannot be opened, there are too many. */
    rows() {
      rows = rowMaps(rows, getSignedOnPositions(), panels().map(asMap));
      const full = openIds().length >= MAX_MAPS;
      return rows.map(map => { const open = idsOf(map).length > 0; return { map, label: mapLabel(map), open, full: full && !open }; });
    },
  };
}
