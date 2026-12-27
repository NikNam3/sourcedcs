'use strict';

// FINAL, the talkdown of one approach controller: azimuth, glidepath, range (CV NATOPS 6.4.7.8). It decides nothing: a trap, a bolter and a wave
// off are seen, not typed. The scopes follow the picked jet, else the nearest one of the approach.

import { createShipPanel } from '../ship-panel.js';
import { html } from '../html.js';
import { keyButton } from '../parts.js';
import { createPast, followed, headingsOf, isOf, jetsOnFinal, lampOf } from './final-model.js';
import { plot } from './final-plot.js';
import { side } from './final-side.js';

const LANES = ['A', 'B'];

export const finalPanels = createShipPanel('final', {
  width: 880, height: 654, css: 'ship-final', frame: html`<div class="final"><div class="ship-fit" style="--ratio:880/654"><div class="plot"><svg viewBox="0 0 880 654"><g data-s="plot"></g><g data-s="side"></g></svg><div class="lanes" data-s="lanes"></div></div></div><div class="said" data-s="said"></div></div>`,
  start: () => ({ lane: LANES[0], picked: null, past: createPast() }),
  draw({ look, ui, put }) {
    ui.past.note(look);
    const jets = jetsOnFinal(look, ui.past), main = followed(jets, ui);
    put('plot', plot(jets, { main, isMine: isOf(ui.lane) }));
    put('side', side(main, headingsOf(main, look), lampOf(look)));
    put('lanes', html`${LANES.map(v => keyButton({ a: 'lane', v, text: v, on: v === ui.lane, tip: `Approach ${v}` }))}`);
  },
  act({ ui, a, v, redraw }) {
    if (a === 'lane') Object.assign(ui, { lane: v, picked: null });
    if (a === 'follow') ui.picked = v;
    redraw();
  },
});
