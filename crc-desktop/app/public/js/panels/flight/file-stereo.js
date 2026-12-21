'use strict';

// The FILE popup (crc-sync docs/wip/DES-STEREO.md §5): OPS files a stereo flight plan. One line, the callsign, Block 3's
// type (`F16`, `2/F16`) and a mission time hhmm if not now; the route picked from the offered ones (its route as the
// tooltip). crc-sync builds the DD1801 from the SOT's record and files it; the strip comes when the plan posts, like any
// filed plan. With several hats that may file, the controller picks one.

import { mayFile } from '../efsp/facility-topology.js';
import { registerEfspMessage } from '../efsp/efsp-message-registry.js';
import { markEfspChanged } from '../efsp/efsp-change-bus.js';
import { sendPlanFile, settleEfspAck } from '../efsp/efsp-ws.js';
import { refusalSentence } from '../efsp/panel/refusal.js';
import { setStereoRoutes, stereoRoutes } from '../efsp/stereo-routes.js';
import { focusCommandLine } from './command-line-view.js';
import { element } from './element.js';
import { flightHats } from './flight-store.js';
import { closePopup, openPopup } from './popup.js';
import { segmentRow, textField } from './popup-parts.js';

registerEfspMessage('efsp-stereo-delta', (msg) => { setStereoRoutes(msg.stereoRoutes); markEfspChanged('stereoRoutes'); });
// The answer always has its sender's continuation (sendForAnswer).
registerEfspMessage('efsp-plan-file-ack', settleEfspAck);

const altitudeOf = ({ altitude: a }) => (a.unit === 'A' ? `A${a.value}` : `FL${a.value}`);
const titleOf = (r) => `${r.departure} ${r.route} ${r.destination} ${altitudeOf(r)}`;

/** The typed line as the filing's fields: `CALLSIGN TYPE [hhmm]`. */
function readLine(text) {
  const [callsign, aircraft, at, ...rest] = text.trim().toUpperCase().split(/\s+/);
  if (!callsign || !aircraft || rest.length) return null;
  return { callsign, aircraft, ...(at ? { at } : {}) };
}

/** @param {HTMLElement} anchor */
export function openFileStereo(anchor) {
  const hats = flightHats().filter(mayFile);
  const spec = { hat: hats.length === 1 ? hats[0] : null, stereo: null };
  const said = element('div', 'strips-refusal');
  const choices = element('div', 'strips-choices');

  async function commit() {
    const filing = readLine(field.value);
    if (!filing) { said.textContent = 'CALLSIGN TYPE, a time if not now'; return; }
    if (spec.hat === null) { said.textContent = 'which Position?'; return; }
    if (spec.stereo === null) { said.textContent = stereoRoutes().length ? 'which stereo?' : 'no stereo routes'; return; }
    const ack = await sendPlanFile(spec.hat, { ...filing, stereo: spec.stereo });
    if (!ack.ok) { said.textContent = refusalSentence(ack.refusal.code, ack.refusal.detail); return; }
    closePopup(own);
  }

  const set = (key) => (value) => { spec[key] = value; said.textContent = ''; field.focus(); };
  function drawChoices() {
    const routes = stereoRoutes();
    if (!routes.some(r => r.name === spec.stereo)) spec.stereo = null;
    const byHat = hats.length > 1 ? [segmentRow(hats.map(h => [h, h]), spec.hat, set('hat'))] : [];
    const byRoute = routes.length ? segmentRow(routes.map(r => [r.name, r.name, titleOf(r)]), spec.stereo, set('stereo')) : element('div', 'strips-refusal', 'no stereo routes');
    choices.replaceChildren(...byHat, byRoute);
  }

  const field = textField('input', 'Callsign, type and time', '', commit);
  field.placeholder = 'CALLSIGN TYPE hhmm';
  field.addEventListener('input', () => { said.textContent = ''; });
  const go = element('button', 'strips-primary', 'File');
  go.addEventListener('click', commit);
  drawChoices();
  const own = openPopup(anchor, [field, choices, go, said], { onClose: focusCommandLine, redraw: drawChoices });
  field.focus();
}
