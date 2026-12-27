'use strict';

// The maps in the dock (docs/adr/0199, 0201): opening and closing one, where it lands, and the ones that follow the held Positions.

import { besidePanel, inMainWindow } from '../dock-handle.js';
import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { hasTopology } from '../panels/efsp/facility-topology.js';
import { getSignedOnPositions } from '../panels/efsp/signed-on-state.js';
import { listenForNextMap } from './next-map.js';
import { followMapTabs } from './map-tabs.js';
import { mapsAfter, once, rowMaps, withFacility } from './position-maps.js';
import { cleanMap, freeCopy, isMapId, mapLabel, mapParams, mapTitle, MAX_MAPS, nextMapId, sameMap } from './saved-maps.js';
import { highestMaps } from './top-down.js';
import { lastUsedView } from './views.js';
import { everyDocument, focusAcross } from '../windows.js';

/**
 * @param {object} dock the dockview instance
 * @param {{ sideColumn: () => string|undefined, onFirst: () => void }} at the panel a map stands right of when it is the only one, and what
 *   to do when the first map is there: the panels round it had filled the window
 */
export function createDockMaps(dock, { sideColumn, onFirst }) {
  const panels = () => dock.api.panels.filter(p => isMapId(p.id));
  const idsHere = () => panels().filter(inMainWindow).map(p => p.id);
  const openIds = () => panels().map(p => p.id);
  const opened = () => panels().map(({ id, params }) => ({ id, ...cleanMap(params) }));
  let held = [];
  let rows = [];

  const areaOf = ({ api }) => api.group.api.width * api.group.api.height;
  /** Beside its other copy, else the largest map, on that one's longer side; without a map right of a side column, else above the radio. */
  function position(twin) {
    const inGrid = panels().filter(p => p.api.location.type === 'grid'); // a floating map, or one in its own window, has no side to stand at
    const by = inGrid.find(p => p.id === twin?.id) ?? inGrid.reduce((a, b) => (a && areaOf(a) > areaOf(b) ? a : b), null);
    if (by) return besidePanel(by);
    const column = sideColumn();
    if (column) return { referencePanel: column, direction: 'right' };
    if (inMainWindow(dock.api.getPanel('radio2'))) return { referencePanel: 'radio2', direction: 'above' };
    return dock.api.panels.length ? { direction: 'right' } : undefined; // without a place it would join the active group, maybe in another window
  }

  /** @param {{ type: string, field?: string, facility?: string }} wanted a further copy opens where the other one looks, with its switches */
  function add(wanted, at) {
    const id = nextMapId(openIds());
    if (!id) return;
    const open = opened(), of = withFacility(wanted, getSignedOnPositions());
    const map = { ...of, copy: freeCopy(of, open) };
    const twin = open.find(o => sameMap(o, map));
    const { place, show } = (twin && dock.api.getPanel(twin.id).params) ?? {};
    const to = at ?? position(twin);
    dock.addPanel({ id, component: 'map', title: mapTitle(id, map), params: { ...mapParams(map), ...(place && { place }), ...(show && { show: { ...show } }) }, ...(to && { position: to }) });
    if (!open.length) onFirst();
  }

  function close(id) { const panel = dock.api.getPanel(id); if (panel) dock.api.removePanel(panel); }

  /** Is it the highest map of the Positions held, so one of it stays open? */
  const isHighest = (map) => highestMaps(getSignedOnPositions()).some(h => sameMap(h, map));

  /** A map from a layout that did not say its Facility. */
  function nameFacilities(positions) {
    for (const { id, ...map } of opened()) {
      const { facility } = withFacility(map, positions);
      if (facility === map.facility) continue;
      const { api } = dock.api.getPanel(id);
      api.updateParameters({ facility });
      api.setTitle(mapTitle(id, { ...map, facility }));
    }
  }

  function follow() {
    if (!hasTopology()) return; // which maps a Position works on is not known yet
    const now = getSignedOnPositions();
    nameFacilities(now);
    const change = mapsAfter(held, now, opened());
    change.open = once([...change.open, ...highestMaps(now).filter(h => !opened().some(o => sameMap(o, h)))]);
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
  listenForNextMap(dock);
  followMapTabs(dock, { maps: opened, stays(id) { const open = opened(), map = open.find(o => o.id === id); return isHighest(map) && open.filter(o => sameMap(o, map)).length === 1; } });

  /** The map's row: off closes every copy. */
  function show(map, on) {
    const ids = opened().filter(o => sameMap(o, map)).map(o => o.id);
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
    /** Where the first map would stand, for a display that is there in place of one; null with a map open. */
    placeOfFirst: () => (panels().length ? null : position() ?? {}),
    list: () => panels().map(({ id, title }) => ({ id, title })),
    /** The PANELS panel's rows, open or not, `full`: no more can be opened; `stays`: it cannot be closed. */
    rows() {
      const open = opened(), full = open.length >= MAX_MAPS;
      rows = rowMaps(rows, getSignedOnPositions(), open);
      return rows.map(map => ({ map, label: mapLabel(map), open: open.some(o => sameMap(o, map)), full, stays: isHighest(map) }));
    },
  };
}
