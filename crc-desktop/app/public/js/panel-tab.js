'use strict';

// The tab of a panel that may be open several times: it names the station the panel shows (`PAR 05 LTAG`, `AIRPORT LTAG`); with none it has its
// number (`PAR 2`).

import { PANEL_TITLES } from './dock-handle.js';
import { copyTitle } from './panel-copies.js';

/** @param {string} base the first one's id @param {string} id this one's */
export function stationTab(base, id) {
  let api = null, title = copyTitle(PANEL_TITLES[base], id);
  const write = () => { if (api && api.title !== title) api.setTitle(title); };
  return {
    /** From the panel's init: dockview sets the title it was given after that returns. */
    attach(panelApi) { queueMicrotask(() => { api = panelApi; write(); }); },
    name(station) { title = station ? `${PANEL_TITLES[base]} ${station}` : copyTitle(PANEL_TITLES[base], id); write(); },
    detach() { api = null; },
  };
}
