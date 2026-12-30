'use strict';

// FLIGHT DECK, the aircraft handling officer's (CV NATOPS 5.1, 5.10, 7.1): is the landing area clear for the recovery, are the catapults for the
// launch, does the next player find a spot, who launches when and from where. A cold jet is dragged to its place and towed there; a pilot's jet taxies
// by itself and is told when, and to which catapult. In the look of the ISIS boards beside the deck table (DVIDS 1548129). Approved mockup.

import { createShipPanel } from '../ship-panel.js';
import { html } from '../html.js';
import { deckPicture, PICTURE_WIDE, PICTURE_HIGH } from './deck-picture.js';
import { pickedOf, snapped, swapped } from './deck-model.js';
import { tables } from './deck-tables.js';
import { deckKeys } from './deck-keys.js';
import { createDeckDrag } from './deck-drag.js';

const columns = (list) => html`<colgroup>${list.map(w => html`<col style="width:${w}%">`)}</colgroup>`;
const table = (slot, name, widths, heads) => html`<table aria-label="${name}">${columns(widths)}<thead><tr>${heads}</tr></thead><tbody data-s="${slot}"></tbody></table>`;
const LAUNCH = [['NO', 'Order'], ['SIDE', 'Side number'], ['TYPE', ''], ['SPOT', 'Where it stands'], ['CAT', 'Catapult'], ['STATUS', 'How far it is; the time once it is off']];
const over = (text) => html`<th colspan="2">${text}</th>`;
const FRAME = html`<div class="twr isis fdeck"><div class="bhead" data-s="head"></div>
  <div class="ship-fit" style="--ratio:${PICTURE_WIDE}/${PICTURE_HIGH}"><svg data-s="picture" viewBox="0 0 ${PICTURE_WIDE} ${PICTURE_HIGH}" role="img" aria-label="The flight deck from above, bow to the right"></svg></div>
  <div class="dtabs">${table('launch', 'The next launch', [10, 17, 17, 15, 13, 28], LAUNCH.map(([t, tip]) => html`<th title="${tip}">${t}</th>`))}${table('deck', 'Catapults, landing area and elevators', [36, 64], over('DECK'))}
    ${table('parking', 'Parking', [50, 50], over('PARKING'))}<div class="hang">${table('hangar', 'Hangar', [42, 58], over('HANGAR'))}</div></div>
  <table class="dalarm" aria-label="Warnings"><tbody data-s="alarm"></tbody></table><div class="pbar dbar" data-s="keys"></div><div class="said" data-s="said"></div></div>`;

const turned = (jet, by) => `TURN ${jet.side} ${((Math.round(jet.at.h) + by) % 360 + 360) % 360}`;
const WORDS = { stop: 'TOWSTOP', lower: 'LOWER', raise: 'RAISE', away: 'AWAY' };

function act({ look, ui, a, v, order, redraw }) {
  if (a === 'pick') { ui.at.pick = v; redraw(); return; }
  if (a === 'set') { order(`RESPOT ${v}`); return; }
  if (a === 'crew') { order(`DECK ${v}`); return; }
  if (a === 'walk') { order(look.facts.deckFirst.values.walkAskedAt === null ? 'FODWALK' : 'X FODWALK'); return; }
  const jet = pickedOf(look, ui.at.pick);
  if (!jet) return;
  if (a === 'over') order(`AGAIN ${jet.a.side ?? jet.id}`);
  if (a === 'remove') order(`${look.facts.deckFirst.values.remove[jet.a.unit] === undefined ? 'REMOVE' : 'X REMOVE'} ${jet.a.side ?? jet.id}`);
  if (a === 'first') order(`${look.facts.deckFirst.values.first.includes(jet.side) ? 'X FIRST' : 'FIRST'} ${jet.side}`);
  if (WORDS[a]) order(`${WORDS[a]} ${jet.side}`);
  if (a === 'turn') order(turned(jet, Number(v)));
  if (a === 'mark') { if (jet.isCold) order(`${jet.mark === v ? 'X ' : ''}${v} ${jet.side}`); else order(v, jet.id); }
  if (a === 'event') order(Number(v) === jet.a.facts.launch.values.event ? 'X LIST' : `EVT ${v}`, jet.id);
  if (a === 'cat') order(`CAT ${v}`, jet.id);
  if (a === 'swap') for (const { id, order: n } of swapped(look, jet.id, Number(v))) order(`ORD ${n}`, id);
  if (a === 'taxi') tellTaxi({ look, jet, order });
}

/** A catapult that was only proposed is given first. */
async function tellTaxi({ look, jet, order }) {
  const { catapult } = jet.a.facts.launch.values, proposed = look.catapults.find(c => c.id === look.picture.deck?.proposed[jet.id]);
  if (catapult === null && !(proposed && (await order(`CAT ${proposed.no}`, jet.id))?.ok)) return;
  order('TAXI', jet.id);
}

export const deckPanels = createShipPanel('flightdeck', {
  width: 1180, height: 776, css: 'ship-tower', frame: FRAME,
  start({ render: again, order }) {
    const at = { pick: null, held: null, look: null }; // the jet picked, the one held with the pointer, the ship as drawn last
    at.drag = createDeckDrag({ pick: (key) => { at.pick = key; again(); }, hold(held) { at.held = held; again(); }, jetOf: (key) => pickedOf(at.look, key), place: (p, from) => snapped(at.look, p, from),
      drop: (jet, { f, r, h }) => order(`TOW ${jet.side} ${[f, r, ((h % 360) + 360) % 360].map(Math.round).join('/')}`) });
    return { at };
  },
  draw({ look, ui: { at }, put, slotOf, may }) {
    at.look = look;
    at.drag.wire(slotOf('picture'));
    const jet = pickedOf(look, at.pick);
    if (!jet) at.pick = null;
    put('picture', deckPicture(look, { pick: at.pick, drag: at.held }));
    for (const [slot, markup] of Object.entries(tables(look, at.pick))) put(slot, markup);
    put('keys', deckKeys(look, jet, may));
  },
  act,
});
