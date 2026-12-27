'use strict';

// STATUS BOARD: every event and its aircraft, read by all of a ship's Positions. A press on an aircraft offers what this Position can tell it.

import { createShipPanel } from '../ship-panel.js';
import { TOWER_MENU, openAircraftMenu } from '../aircraft-menu.js';
import { BOARD_FRAME, boardSlots } from './board-view.js';

export const boardPanels = createShipPanel('statusboard', {
  width: 880, height: 684, css: 'ship-tower', frame: BOARD_FRAME,
  draw({ look, put }) { for (const [slot, markup] of Object.entries(boardSlots(look))) put(slot, markup); },
  act({ look, a, v, button, order }) {
    const aircraft = a === 'tell' && look.aircraft.find(x => x.id === v);
    if (aircraft) openAircraftMenu(button, aircraft, TOWER_MENU, order);
  },
});
