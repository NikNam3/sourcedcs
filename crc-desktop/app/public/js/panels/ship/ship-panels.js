'use strict';

// A ship's panels by their dock id (dock.js makes them, dock-handle.js names them). Another one is an entry here and a title there.
// They are offered only to a session with a ship: panels/radar-panel.js.

import { isAtShip, shipIds } from './ship-reads.js';
import { helmPanels } from './helm/helm-panel.js';
import { airPlanPanels } from './airplan/airplan-panel.js';
import { formationPanels } from './formation/formation-panel.js';
import { priflyPanels } from './prifly/prifly-panel.js';
import { deckPanels } from './deck/deck-panel.js';
import { boardPanels } from './board/board-panel.js';
import { racetrackPanels } from './racetrack/racetrack-panel.js';
import { marshalPanels } from './marshal/marshal-panel.js';
import { departurePanels } from './departure/departure-panel.js';
import { finalPanels } from './final/final-panel.js';
import { bridgeRadarPanels } from './radar/bridge-panel.js';
import { approachMapPanels, departureMapPanels, marshalMapPanels } from './radar/air-panel.js';

export const SHIP_PANELS = Object.freeze({ helm: helmPanels, airplan: airPlanPanels, formation: formationPanels, flightdeck: deckPanels, prifly: priflyPanels, statusboard: boardPanels, racetrack: racetrackPanels, marshal: marshalPanels, departure: departurePanels, final: finalPanels,
  bridgeradar: bridgeRadarPanels, marshalmap: marshalMapPanels, approachmap: approachMapPanels, departuremap: departureMapPanels });

/** To read for one who sees a ship from outside: when she launches and recovers. */
const FROM_OUTSIDE = ['airplan'];
export function shipPanelIds() {
  if (shipIds().length === 0) return [];
  return isAtShip() ? Object.keys(SHIP_PANELS) : FROM_OUTSIDE;
}
