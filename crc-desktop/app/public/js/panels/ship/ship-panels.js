'use strict';

// A ship's panels by their dock id (dock.js makes them, dock-handle.js names them). Another one is an entry here and a title there.
// They are offered only to a session with a ship (shipIds()): panels/radar-panel.js.

import { helmPanels } from './helm/helm-panel.js';
import { airPlanPanels } from './airplan/airplan-panel.js';
import { formationPanels } from './formation/formation-panel.js';

export const SHIP_PANELS = Object.freeze({ helm: helmPanels, airplan: airPlanPanels, formation: formationPanels });
