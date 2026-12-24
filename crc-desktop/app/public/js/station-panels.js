'use strict';

// The panels that may be open several times and show a station each (the PAR's approach, the airport's field): the open ones, their dockview
// renderers and their tabs. A tab names the station (`PAR 05 LTAG`, `AIRPORT LTAG`); with none it has the panel's number (`PAR 2`). Opening and
// closing them is dock-copies.js. Another such panel is one call of this.

import { PANEL_TITLES } from './dock-handle.js';
import { copyTitle } from './panel-copies.js';

/**
 * @param {string} base the first one's id
 * @param {{ open: (root: HTMLElement, nameTab: (station: string|null) => void) => { render: () => void, close: () => void }, tickMs?: number }} o
 *   `open` makes one panel in `root`, which names its tab at every draw; `tickMs`: they are also drawn this often
 */
export function createStationPanels(base, { open, tickMs = 0 }) {
  const panels = new Set(); // in the order they were opened
  const renderAll = () => panels.forEach(p => p.render());
  let timer = null;

  /** The dockview content renderer of the panel with this id. */
  function create(id) {
    const element = document.createElement('div');
    element.className = `${base}-panel dock-panel`;
    let api = null, title = copyTitle(PANEL_TITLES[base], id);
    const write = () => { if (api && api.title !== title) api.setTitle(title); };
    const panel = open(element, (station) => { title = station ? `${PANEL_TITLES[base]} ${station}` : copyTitle(PANEL_TITLES[base], id); write(); });
    return {
      element,
      init(params) {
        panels.add(panel);
        panel.render();
        queueMicrotask(() => { if (panels.has(panel)) { api = params.api; write(); } }); // dockview sets the title it was given after this returns
        if (tickMs) timer ??= setInterval(renderAll, tickMs);
      },
      dispose() {
        panels.delete(panel);
        api = null;
        panel.close();
        if (!panels.size) { clearInterval(timer); timer = null; }
      },
    };
  }

  return { create, renderAll, all: () => [...panels] };
}
