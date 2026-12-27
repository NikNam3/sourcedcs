'use strict';

// RADAR: the surface radar of the bridge. The received picture (sweep-picture.js), and over it what its tracker, the planned route and the deck
// add. The conning officer keeps clear of ships with it (OOD duties, OPNAVINST 3120.32D 5.1.1).

import { createShipPanel } from '../ship-panel.js';
import { html } from '../html.js';
import { latestFromServer } from '../../../picture.js';
import { bridgeLines, BRIDGE_INSET, isDangerous, SCALES, BRIDGE_SIZE } from './bridge-lines.js';
import { surfaceContacts } from './contacts.js';
import { createRadarScreen } from './radar-screen.js';

const VECTORS = [3, 6, 12, 30], TRAILS = [0, 3, 6, 12, 30], TWELVE_NM = 4, C = BRIDGE_SIZE / 2;
/** A 6.5 ft Furuno FAR-2127's antenna (its manual, SP-1); weak echoes green, strong ones yellow. */
const LOOK = { rpm: 24, beamDeg: 1.23, landDb: 0,
  echo: (d) => (d < 7 ? [12, 74 + d * 7, 22] : d < 13 ? [70 + (d - 7) * 17, 135 + (d - 7) * 8, 26] : [Math.min(250, 196 + (d - 13) * 5), Math.min(240, 190 + (d - 13) * 5), 44]), trail: (v) => [v * 0.1, v * 0.62, v * 0.6] };

export const bridgeRadarPanels = createShipPanel('bridgeradar', {
  width: BRIDGE_SIZE, height: BRIDGE_SIZE, css: 'ship-radar',
  frame: html`<div class="scopes"><div class="ship-fit" style="--ratio:1"><div class="scope round"><canvas width="${BRIDGE_SIZE - 2 * BRIDGE_INSET}" height="${BRIDGE_SIZE - 2 * BRIDGE_INSET}" data-s="picture"></canvas><svg viewBox="0 0 ${BRIDGE_SIZE} ${BRIDGE_SIZE}"><defs><clipPath id="ship-ppi"><circle cx="${C}" cy="${C}" r="${C - BRIDGE_INSET}"/></clipPath></defs><g data-s="lines"></g></svg></div></div><div class="said" data-s="said"></div></div>`,
  start(panel) {
    const screen = createRadarScreen({ scales: SCALES, size: BRIDGE_SIZE, inset: BRIDGE_INSET, isRound: true, look: LOOK, wake: { stepMin: 0.25, keptMin: 30, isStraight: true },
      start: { scale: TWELVE_NM, vector: 6, trail: 6 }, contactsOf: (look) => surfaceContacts(look, latestFromServer) }, panel.render);
    return { screen, acked: new Set(), stop: screen.stop };
  },
  draw({ look, ui, put, slotOf }) {
    ui.screen.show({ look, svg: slotOf('lines').ownerSVGElement, canvas: slotOf('picture') });
    if (!look.picture.at) { put('lines', html``); return; }
    const tracks = ui.screen.tracks();
    for (const id of ui.acked) if (!ui.screen.contacts.some(c => c.id === id && isDangerous(c, tracks.get(id)))) ui.acked.delete(id);
    put('lines', bridgeLines(look, ui.screen, ui.acked));
  },
  act({ ui, a, v }) {
    if (a === 'contact') ui.acked.add(v);
    if (ui.screen.press(a, v)) return;
    ui.screen.turnTo(a, a === 'vector' ? VECTORS : TRAILS);
  },
});
