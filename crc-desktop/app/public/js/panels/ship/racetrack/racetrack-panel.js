'use strict';

// RACETRACK: who is where on the way to the deck. Marshal, the approach controllers and the Air Boss read the same one. A press on an aircraft
// offers what this Position can tell it.

import { createShipPanel } from '../ship-panel.js';
import { TOWER_MENU, openAircraftMenu } from '../aircraft-menu.js';
import { RACETRACK_FRAME, racetrackSlots } from './racetrack-view.js';

export const racetrackPanels = createShipPanel('racetrack', {
  width: 614, height: 810, css: 'ship-tower', frame: RACETRACK_FRAME,
  draw({ look, put }) { put('picture', racetrackSlots(look).picture); },
  act({ look, a, v, button, order, sayAck }) {
    const aircraft = a === 'tell' && look.aircraft.find(x => x.id === v);
    if (aircraft) openAircraftMenu(button, aircraft, TOWER_MENU, order, sayAck);
  },
});
