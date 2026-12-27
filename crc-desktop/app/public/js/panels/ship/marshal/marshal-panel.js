'use strict';

// MARSHAL: the board of those that come back: fuel, angels, approach times, who commenced (CV NATOPS 6.4). A value is pressed to be given. What
// the pilot says is on the side number.

import { createShipPanel } from '../ship-panel.js';
import { askValue } from '../ask-value.js';
import { MARSHAL_MENU, askRemark, openAircraftMenu } from '../aircraft-menu.js';
import { checkIn, isUnderWay, take } from '../hand-over.js';
import { readAngels, readFuel, readFuelOrNone, readMinute, readRadial } from '../board-parts.js';
import { readEven } from '../prifly/prifly-model.js';
import { hhmm } from '../values.js';
import { levelsFor } from './marshal-model.js';
import { MARSHAL_FRAME, marshalSlots } from './marshal-view.js';

const DELTAS = [4, 6, 8, 10, 12];

function actOnShip({ look, a, button, order }) {
  if (a === 'delta') askValue(button, { label: 'Delta, minutes', read: readEven, pick: (m) => order(`DELTA ${m}`), choices: DELTAS.map(m => ({ text: m, value: m, on: m === look.facts.delta.values.minutes })) });
  if (a === 'radial') askValue(button, { label: 'Marshal radial', read: readRadial, pick: (t) => order(t === null ? 'X MRAD' : `MRAD ${t}`), choices: look.facts.shipNumbers.state === 'BY_HAND' ? [{ text: 'FOLLOW SHIP', value: null }] : [] });
}

/** One transmission: its angels, then by instruments its approach time and approach, each only where it is proposed. */
async function give({ picture: { proposed } }, jet, order) {
  const { id, flight, holder, facts: { recovery: { values } } } = jet, level = proposed.angels[id];
  if (level !== undefined && !(await order(String(level).padStart(3, '0'), flight.id, holder))?.ok) return;
  const at = proposed.approachAt[id] ?? values.approachAt, isNew = proposed.approachAt[id] !== undefined || proposed.approach[id] !== undefined;
  if (isNew && at !== null) order(['EAT', hhmm(at), proposed.approach[id]].filter(Boolean).join(' '), id);
}

function act(press) {
  const { look, a, v, button, order, sayAck } = press, jet = [...look.aircraft, ...look.visitors].find(x => x.id === v);
  if (!jet) { actOnShip(press); return; }
  if (a === 'tell') openAircraftMenu(button, jet, MARSHAL_MENU, order, sayAck);
  if (a === 'take') take(jet.offer, isUnderWay(jet), sayAck);
  if (a === 'checkin') askValue(button, { label: 'Fuel, thousands of pounds; none: not said', read: readFuelOrNone, pick: (t) => checkIn(jet, t, { ship: look.id, order }) });
  if (a === 'next') { const { on, word } = look.picture.proposed.next[v]; order(word, on, on === v ? undefined : jet.holder); }
  if (a === 'remark') askRemark(button, jet);
  if (a === 'give') give(look, jet, order);
  if (a === 'eat') askValue(button, { label: 'Approach time', read: readMinute, pick: (t) => order(`EAT ${t}`, v) });
  if (a === 'fuel') askValue(button, { label: 'Fuel, thousands of pounds', read: readFuel, pick: (t) => order(`FUEL ${t}`, v) });
  if (a === 'app') askValue(button, { choices: ['A', 'B'].map(x => ({ text: x, value: x, on: x === jet.facts.recovery.values.approach })), pick: (x) => order(`EAT ${hhmm(jet.facts.recovery.values.approachAt)} ${x}`, v) });
  if (a === 'ang' && jet.flight) askValue(button, { label: 'Angels', read: readAngels, choices: levelsFor(look, jet), pick: (t) => order(t, jet.flight.id, jet.isMine ? jet.holder : undefined) });
}

export const marshalPanels = createShipPanel('marshal', {
  width: 880, height: 536, css: 'ship-tower', frame: MARSHAL_FRAME,
  draw({ look, put, may }) { for (const [slot, markup] of Object.entries(marshalSlots(look, may))) put(slot, markup); },
  act,
});
