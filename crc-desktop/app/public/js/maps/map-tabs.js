'use strict';

// The tabs of the maps (docs/adr/0210): the map that stays open has no close button, and one that cannot be seen is orange while a
// handoff or point-out waits on it.

import { offeredPositions } from '../atc-scope.js';
import { onEfspChanged } from '../panels/efsp/efsp-change-bus.js';
import { placeOf } from './top-down.js';

/**
 * @param {object} dock the dockview instance
 * @param {{ maps: () => { id: string, type: string, field?: string, facility?: string }[], stays: (id: string) => boolean }} of the open maps
 */
export function followMapTabs(dock, { maps, stays }) {
  function mark() {
    const open = maps(), offered = offeredPositions();
    const seen = open.filter(({ id }) => dock.api.getPanel(id).api.isVisible);
    const waitsUnseen = (map) => offered.some(p => placeOf(p, map, open) !== 'ASIDE' && seen.every(s => placeOf(p, s, seen) === 'ASIDE'));
    for (const map of open) {
      const { classList } = dock.api.getPanel(map.id).view.tab.element;
      classList.toggle('map-tab-stays', stays(map.id));
      classList.toggle('map-tab-offer', waitsUnseen(map));
    }
  }
  onEfspChanged(['positions', 'snapshot', 'flights', 'map'], mark);
  dock.api.onDidLayoutChange(mark);
}
