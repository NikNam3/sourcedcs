'use strict';

// MAP MARSHAL, MAP APPROACH and MAP DEPARTURE: the ship's own air radar (AN/SPN-43, 50 NM), centred on her and moving with her, true north up,
// bearings read magnetic. One screen for all three; what a Position works with differs (air-marks.js, air-tracks.js).

import { createShipPanel } from '../ship-panel.js';
import { askValue } from '../ask-value.js';
import { html } from '../html.js';
import { turnOf } from '../dial.js';
import { kinematics } from '../../../geo.js';
import { history, latestFromServer } from '../../../picture.js';
import { SIZE, INSET } from './air-frame.js';
import { airLines } from './air-lines.js';
import { marksOf } from './air-marks.js';
import { airContacts } from './contacts.js';
import { createRadarScreen } from './radar-screen.js';

const SCALES = [15, 30, 60, 120], RINGS = [0, 2, 5, 10, 20, 40], VECTORS = [0, 1, 2, 3], TRAILS = [0, 0.5, 1, 2], NEXT = { rings: RINGS, vector: VECTORS, trail: TRAILS };
/** From this range on the 50 NM round her fit anyway; she moves on the screen only when the bearing worked on has changed by more than this. */
const MIDDLE_NM = 50, STAY_DEG = 20;
/** Its beam and turning rate are not in our sources: ours. Echoes white, as wide as the beam. */
const LOOK = { rpm: 15, beamDeg: 1.7, landDb: -4, echo: (d) => { const v = Math.min(236, 34 + d * 9); return [v * 0.94, v * 0.98, v]; }, trail: (v) => [v * 0.36, v * 0.4, v * 0.44] };

const speedOf = (unit) => { const past = history.get(String(unit)); return past?.length > 1 ? kinematics(past).speedKt : null; };

const readField = (t) => (/^[A-Z]{4}$/.test(t) ? t : null);
/** Another divert field, or one of those named taken out. */
const askDivert = (button, look, order) => askValue(button, { label: 'Divert field, ICAO', read: readField, pick: (field) => order(look.facts.shipNumbers.values.divertFields.includes(field) ? `X DIV ${field}` : `DIV ${field}`),
  choices: look.facts.shipNumbers.values.divertFields.map(field => ({ text: field, value: field, on: true })) });

/** She stands off the middle, away from where this Position works. */
function stand(ui, toward, share) {
  const { set } = ui.screen, aim = set.isOffset && ui.screen.geo().range < MIDDLE_NM ? toward : null;
  if (aim === ui.aim || (aim !== null && ui.aim !== null && Math.abs(turnOf(aim - ui.aim)) <= STAY_DEG)) return;
  ui.aim = aim;
  set.middle = aim === null ? [0, 0] : [-Math.sin(aim * Math.PI / 180) * share, Math.cos(aim * Math.PI / 180) * share];
}

/** @param {string} base the dock id @param {{ kind: string, scale: number, rings: number, share: number }} o `share`: how far she stands off the middle */
function airRadar(base, { kind, scale, rings, share }) {
  const clip = `ship-air-${base}`;
  return createShipPanel(base, {
    width: SIZE, height: SIZE, css: 'ship-radar',
    frame: html`<div class="scopes"><div class="ship-fit" style="--ratio:1"><div class="scope"><canvas width="${SIZE - 2 * INSET}" height="${SIZE - 2 * INSET}" data-s="picture"></canvas><svg class="air" viewBox="0 0 ${SIZE} ${SIZE}"><defs><clipPath id="${clip}"><rect x="${INSET}" y="${INSET}" width="${SIZE - 2 * INSET}" height="${SIZE - 2 * INSET}"/></clipPath></defs><g data-s="lines"></g></svg></div></div><div class="said" data-s="said"></div></div>`,
    start(panel) {
      const screen = createRadarScreen({ scales: SCALES, size: SIZE, inset: INSET, isRound: false, look: LOOK, wake: { stepMin: 1 / 12, keptMin: 2, isStraight: false },
        start: { scale, rings, vector: 1, trail: 1, sea: 60, isOffset: true }, contactsOf: (look) => airContacts(look, latestFromServer, speedOf) }, panel.render);
      return { screen, aim: null, stop: screen.stop };
    },
    draw({ look, ui, put, slotOf, may }) {
      const { at } = look.picture, { screen } = ui;
      if (!at) { screen.show({ look, svg: slotOf('lines').ownerSVGElement, canvas: slotOf('picture') }); put('lines', html``); return; }
      const variation = turnOf(at.headingDeg - at.magneticDeg), toTrue = (deg) => deg + variation, toMagnetic = (deg) => deg - variation;
      stand(ui, marksOf(kind, look, toTrue).toward, share);
      screen.show({ look, svg: slotOf('lines').ownerSVGElement, canvas: slotOf('picture') });
      put('lines', airLines(look, screen, { kind, toTrue, toMagnetic, clip, mayDivert: kind === 'MARSHAL' && may('DIV').hat !== null }));
    },
    act({ look, ui, a, v, button, order, redraw }) {
      if (ui.screen.press(a, v)) return;
      if (a === 'divert') { askDivert(button, look, order); return; }
      if (a === 'offset') { ui.screen.set.isOffset = !ui.screen.set.isOffset; redraw(); } else ui.screen.turnTo(a, NEXT[a]);
    },
  });
}

export const marshalMapPanels = airRadar('marshalmap', { kind: 'MARSHAL', scale: 1, rings: 10, share: 0.7 });
export const approachMapPanels = airRadar('approachmap', { kind: 'APPROACH', scale: 0, rings: 5, share: 0.65 });
export const departureMapPanels = airRadar('departuremap', { kind: 'DEPARTURE', scale: 1, rings: 10, share: 0.5 });
