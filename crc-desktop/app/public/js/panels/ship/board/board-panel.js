'use strict';

// STATUS BOARD: every event and its aircraft, read and written by all of a ship's Positions. A press on a value writes it: event, side number, callsign,
// fuel; on UP it says so. Anywhere else in the line it offers what this Position can tell the aircraft.

import { createShipPanel } from '../ship-panel.js';
import { askValue } from '../ask-value.js';
import { readFuel } from '../board-parts.js';
import { eventsAhead } from '../deck/deck-keys.js';
import { isUnderWay, take } from '../hand-over.js';
import { BOARD_MENU, openAircraftMenu } from '../aircraft-menu.js';
import { BOARD_FRAME, boardSlots } from './board-view.js';

const readBy = (re) => (t) => (re.test(t) ? t : null);
/** What a press on a value asks, the word it is sent with and what stands there now. */
const CELLS = {
  event: { label: 'Event', word: 'EVT', read: readBy(/^[1-9]\d?$/), now: (x) => x.facts.launch.values.event },
  side: { label: 'Side number', word: 'SIDE', read: readBy(/^\d{1,3}$/), now: (x) => x.side },
  callsign: { label: 'Callsign', word: 'CS', read: readBy(/^[A-Z][A-Z0-9-]{1,11}$/), now: (x) => x.flight.callsign },
  fuel: { label: 'Fuel, thousands of pounds', word: 'FUEL', read: readFuel, now: () => null },
};

export const boardPanels = createShipPanel('statusboard', {
  width: 880, height: 684, css: 'ship-tower', frame: BOARD_FRAME,
  draw({ look, put, may }) { for (const [slot, markup] of Object.entries(boardSlots(look, may))) put(slot, markup); },
  act({ look, a, v, button, order, sayAck }) {
    const aircraft = [...look.aircraft, ...look.visitors].find(x => x.id === v), cell = CELLS[a];
    if (!aircraft) return;
    if (a === 'take') { take(aircraft.offer, isUnderWay(aircraft), sayAck); return; }
    if (a === 'up') { order('UP', v); return; }
    if (!cell) { openAircraftMenu(button, aircraft, BOARD_MENU, order, sayAck); return; }
    const send = (t) => order(`${cell.word} ${t}`, v), now = cell.now(aircraft);
    askValue(button, { label: cell.label, read: cell.read, typed: String(now ?? ''), pick: send, choices: a === 'event' ? eventsAhead(look).map(e => ({ text: e, value: e, on: e === now })) : [] });
  },
});
