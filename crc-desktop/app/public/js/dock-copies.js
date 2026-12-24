'use strict';

// A dock panel that may be open several times (panel-copies.js): opening and closing one of its copies. The maps have their own rules for which one is
// which (maps/dock-maps.js) and share the numbers and the place beside another.

import { besidePanel } from './dock-handle.js';
import { copyIds, copyTitle, freeNumber } from './panel-copies.js';

/**
 * @param {() => object} getDock the dockview instance
 * @param {string} base the first one's id
 * @param {{ max: number, first: () => object }} o `first`: dockview's addPanel options of the first one
 */
export function createDockCopies(getDock, base, { max, first }) {
  const ids = copyIds(base, max);
  const at = (n) => getDock().api.getPanel(ids[n - 1]);
  const taken = () => ids.map((_, i) => i + 1).filter(at);

  function open(n) {
    const options = first();
    if (n === 1) { getDock().addPanel(options); return; }
    const { position, floating, ...rest } = options;
    const twin = taken().map(at).find(p => p.api.location.type === 'grid');
    getDock().addPanel({ ...rest, id: ids[n - 1], title: copyTitle(options.title, ids[n - 1]), position: twin ? besidePanel(twin) : position ?? { direction: 'right' } });
  }

  return {
    isOpen: () => taken().length > 0,
    /** Another can be opened. */
    hasRoom: () => taken().length < max,
    /** Opens another, with the lowest number that is free. */
    add() { if (taken().length < max) open(freeNumber(taken())); },
    closeAll() { for (const n of taken()) getDock().api.removePanel(at(n)); },
  };
}
