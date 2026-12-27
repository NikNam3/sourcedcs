'use strict';

// HELM, for the Officer of the Deck: who steers, course and speed, named and laid out as on the Navy's helm screens (NTSB MAR-19/01 fig. 5
// and 6). Approved mockup; the rudder and the side of a turn are not in it, because nobody can order DCS those.

import { createShipPanel } from '../ship-panel.js';
import { askValue } from '../ask-value.js';
import { wantsConfirm } from '../ship-orders.js';
import { HELM_FRAME, helmSlots } from './helm-view.js';
import { isByHand, inForce, pressed, readCourse, readSpeed, wordsOf } from './helm-model.js';

const REST_MS = 700;   // the keys have come to rest
const SURE_MS = 4000;
const ORDER = 'HELM';

/** Sends what the keys have reached, once they rest. She was taken by hand knowingly, so the deck is not asked about again. */
function settle(ui, look, order) {
  clearTimeout(ui.rest);
  ui.rest = setTimeout(async () => {
    const want = ui.want;
    await order(wordsOf(want, { isConfirmed: true }));
    if (ui.want === want) ui.want = null;
    ui.render();
  }, REST_MS);
}

async function takeByHand({ look, ui, order, redraw }) {
  if (isByHand(look)) return;
  const isConfirmed = ui.isAsking;
  clearTimeout(ui.sure);
  ui.isAsking = false;
  const { courseDeg, kt } = inForce(look);
  const ack = await order(wordsOf(courseDeg === null || kt === null ? {} : { courseDeg, kt }, { isConfirmed }));
  if (wantsConfirm(ack)) {
    ui.isAsking = true;
    ui.sure = setTimeout(() => { ui.isAsking = false; redraw(); }, SURE_MS);
  }
  redraw();
}

function act({ look, ui, a, v, button, order, redraw }) {
  if (a === 'mode' && v === 'HAND') { takeByHand({ look, ui, order, redraw }); return; }
  if (a === 'mode') { clearTimeout(ui.sure); ui.isAsking = false; if (isByHand(look)) order(`X ${ORDER}`); redraw(); return; }
  const set = (want) => { ui.want = want; settle(ui, look, order); redraw(); };
  if (a === 'crs?') { askValue(button, { label: 'Course', read: readCourse, pick: (courseDeg) => set({ ...ui.want, courseDeg }) }); return; }
  if (a === 'kt?') { askValue(button, { label: 'Knots', read: readSpeed, pick: (kt) => set({ ...ui.want, kt }) }); return; }
  const want = pressed({ look, want: ui.want, a, v });
  if (want) set(want);
}

export const helmPanels = createShipPanel('helm', {
  width: 880, css: 'ship-bridge', frame: HELM_FRAME,
  start: ({ render }) => ({ want: null, isAsking: false, render }),
  draw({ look, ui, put, may }) {
    if (!isByHand(look)) ui.want = null;
    const { deckDeg } = look.picture;
    for (const [slot, markup] of Object.entries(helmSlots({ look, want: ui.want, isAsking: ui.isAsking, mine: may(ORDER), deckDeg }))) put(slot, markup);
  },
  act,
});
