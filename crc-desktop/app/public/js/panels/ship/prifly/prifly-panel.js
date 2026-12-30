'use strict';

// PRIFLY, the Air Boss's: the wind over the deck, the next aircraft, and what the Air Boss sets: the beacon, the end of the window, the Cases, the
// catapults, Delta, the least wind, the deck lights (CV NATOPS 4.1.3, 5.2, 6.5). The beacon goes green only by hand. Approved mockup.

import { createShipPanel } from '../ship-panel.js';
import { askValue } from '../ask-value.js';
import { wantsConfirm } from '../ship-orders.js';
import { hhmm } from '../values.js';
import { readTime } from '../airplan/airplan-model.js';
import { PRIFLY_FRAME, priflySlots } from './prifly-view.js';
import { deckOf, deckReadyAt, launchable, nextRecovery, readEven, readKnots } from './prifly-model.js';

const SURE_MS = 4000;
const MINUTE_MS = 60_000;
const FOUL_MIN = [2, 5, 10, 15];
const DELTAS = [4, 6, 8, 10, 12];
const LATER = [2, 4, 6, 10];
const WINDS = [20, 22, 24, 26, 28];

/** Closing lets the ship turn; with jets waiting for it, it takes a second press. */
async function closeWindow({ look, ui, order, redraw }) {
  const isSure = Boolean(ui.sure);
  clearTimeout(ui.sure?.timer);
  ui.sure = null;
  const ack = await order(`CLOSE ${look.running.id}${isSure ? ' CFM' : ''}`);
  if (wantsConfirm(ack)) ui.sure = { text: (ack.refusal.detail ?? 'WAITING').toUpperCase(), timer: setTimeout(() => { ui.sure = null; redraw(); }, SURE_MS) };
  redraw();
}

/** Red: before the window the landing area is prepared, later it is foul for some minutes. */
function red({ look, button, order }) {
  if (deckOf(look).isClosed) order('PREP');
  else askValue(button, { label: 'Minutes', read: (t) => (/^\d{1,2}$/.test(t) ? Number(t) : null), pick: (m) => order(`FOUL ${m}`), choices: FOUL_MIN.map(m => ({ text: `${m} MIN`, value: m })) });
}

function act(press) {
  const { look, a, v, button, order } = press;
  if (a === 'beacon' && v === 'g' && !deckOf(look).isGreen) order('RDY');
  if (a === 'beacon' && v === 'r') red(press);
  if (a === 'close') closeWindow(press);
  if (a === 'launch') order(`LCASE ${v}`);
  if (a === 'recovery') order(`CASE ${v}`);
  if (a === 'lights') order(`LIGHTS ${v}`);
  if (a === 'cat') order(look.catapults.find(c => c.id === v).state === 'LAUNCHING' ? 'SEC' : 'LCH', v);
  if (a === 'launchall') for (const c of launchable(look)) order('LCH', c.id);
  if (a === 'delta') askValue(button, { label: 'Delta, minutes', read: readEven, pick: (m) => order(`DELTA ${m}`), choices: DELTAS.map(m => ({ text: m, value: m, on: m === look.facts.delta.values.minutes })) });
  if (a === 'least') askValue(button, { label: 'Minimum wind, knots', read: readKnots, pick: (kt) => order(`MINWIND ${kt}`), choices: WINDS.map(kt => ({ text: kt, value: kt, on: kt === look.facts.landingArea.values.minWindKt })) });
  if (a === 'ready') {
    const w = nextRecovery(look), at = deckReadyAt(look);
    askValue(button, { label: 'Ready deck', read: (t) => readTime(t, look.now), pick: (t) => order(`CHG ${w.id} ${hhmm(t)}`), choices: LATER.map(m => ({ text: `+${m}`, value: at + m * MINUTE_MS })) });
  }
}

export const priflyPanels = createShipPanel('prifly', {
  width: 430, height: 700, css: 'ship-tower', frame: PRIFLY_FRAME,
  start: () => ({ sure: null }),
  draw({ look, ui, put, may }) {
    if (!look.running) ui.sure = null;
    for (const [slot, markup] of Object.entries(priflySlots({ look, may, sure: ui.sure?.text ?? null }))) put(slot, markup);
  },
  act,
});
