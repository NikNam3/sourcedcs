'use strict';

// DEPARTURE: who leaves the ship and what they report, the recovery tankers and who refuels from them (CV NATOPS 5.13, 6.10).

import { createShipPanel } from '../ship-panel.js';
import { askValue } from '../ask-value.js';
import { DEPARTURE_MENU, TANKER_MENU, askRemark, openAircraftMenu } from '../aircraft-menu.js';
import { readAngels, readRadial } from '../board-parts.js';
import { DEPARTURE_FRAME, departureSlots } from './departure-view.js';

const LEVELS = [190, 200, 210, 220];
const TANKER_ANGELS = [2.5, 5, 10, 15];
const readLevel = (t) => (/^\d{3}$/.test(t) ? t : null);

function act({ look, a, v, button, order, sayAck }) {
  if (a === 'radial') {
    const { departureDeg } = look.facts.shipNumbers.values;
    askValue(button, { label: 'Departure reference radial', read: readRadial, pick: (t) => order(t === null ? 'X DRAD' : `DRAD ${t}`), choices: departureDeg === null ? [] : [{ text: 'NONE', value: null }] });
  }
  const jet = look.aircraft.find(x => x.id === v);
  if (!jet) return;
  const fly = (altitude) => order(altitude, jet.flight.id, jet.isMine ? jet.holder : undefined);
  if (a === 'tell') openAircraftMenu(button, jet, DEPARTURE_MENU, order, sayAck);
  if (a === 'remark') askRemark(button, jet);
  if (a === 'tanker') openAircraftMenu(button, jet, TANKER_MENU, order);
  if (a === 'sour') askValue(button, { choices: [{ text: 'SOUR', value: 'SOUR' }], pick: (w) => order(w, v) });
  if (a === 'give') fly(String(look.picture.proposed.level[v]));
  if (a === 'next') { const { on, word } = look.picture.proposed.next[v]; order(word, on, jet.holder); }
  if (a === 'level') askValue(button, { label: 'Flight level', read: readLevel, choices: LEVELS.map(l => ({ text: `FL${l}`, value: String(l) })), pick: fly });
  if (a === 'altitude') askValue(button, { label: 'Altitude, thousands of feet', read: readAngels, choices: TANKER_ANGELS.map(n => ({ text: n.toFixed(1), value: readAngels(String(n)) })), pick: fly });
}

export const departurePanels = createShipPanel('departure', {
  width: 942, height: 560, css: 'ship-tower', frame: DEPARTURE_FRAME,
  draw({ look, put, may }) { for (const [slot, markup] of Object.entries(departureSlots(look, may))) put(slot, markup); },
  act,
});
