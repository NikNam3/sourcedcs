'use strict';

// The FILE popup (crc-sync docs/wip/DES-STEREO.md §5): OPS files a stereo flight plan. One line, the callsign, Block 3's
// type (`F16`, `2/F16`) and a mission time hhmm if not now; the route picked from the offered ones (its route as the
// tooltip). crc-sync builds the DD1801 from the SOT's record and files it; the strip comes when the plan posts, like any
// filed plan. With several hats that may file, agency-pick.js asks as which.

import { mayFile } from '../efsp/facility-topology.js';
import { registerEfspMessage } from '../efsp/efsp-message-registry.js';
import { markEfspChanged } from '../efsp/efsp-change-bus.js';
import { sendPlanFile, settleEfspAck } from '../efsp/efsp-ws.js';
import { refusalWords } from './refusal-words.js';
import { setStereoRoutes, stereoRoutes } from '../efsp/stereo-routes.js';
import { createAgencyPick } from './agency-pick.js';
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
  const hats = () => flightHats().filter(mayFile);
  const agency = createAgencyPick(hats, { changed: () => { said.textContent = ''; drawGo(); }, picked: () => field.focus() });
  let stereo = null;
  let drawn = null; // the routes as they are drawn: the buttons stay while they are the same
  const said = element('div', 'strips-refusal');
  const choices = element('div', 'strips-choices');

  async function commit() {
    const filing = readLine(field.value);
    if (!filing) { said.textContent = 'CALLSIGN TYPE, a time if not now'; return; }
    const hat = agency.value();
    if (hat === null) { said.textContent = 'which Position?'; return; }
    if (stereo === null) { said.textContent = stereoRoutes().length ? 'which stereo?' : 'no stereo routes'; return; }
    const ack = await sendPlanFile(hat, { ...filing, stereo });
    if (!ack.ok) { said.textContent = refusalWords(ack.refusal, { whole: true }); return; }
    closePopup(own);
  }

  function drawRoutes() {
    const routes = stereoRoutes();
    if (drawn === JSON.stringify(routes)) return;
    drawn = JSON.stringify(routes);
    if (!routes.some(r => r.name === stereo)) stereo = null;
    choices.replaceChildren(routes.length ? segmentRow(routes.map(r => [r.name, r.name, titleOf(r)]), stereo, (name) => { stereo = name; said.textContent = ''; field.focus(); })
      : element('div', 'strips-refusal', 'no stereo routes'));
  }
  const drawGo = () => { go.textContent = `File${agency.suffix()}`; };

  const field = textField('input', 'Callsign, type and time', '', commit);
  field.placeholder = 'CALLSIGN TYPE hhmm';
  field.addEventListener('input', () => { said.textContent = ''; });
  const go = element('button', 'strips-primary');
  go.addEventListener('click', commit);
  drawRoutes();
  drawGo();
  const own = openPopup(anchor, [field, agency.node, choices, go, said],
    { onClose: focusCommandLine, stays: () => hats().length > 0, redraw: () => { agency.refresh(); drawRoutes(); } });
  field.focus();
}
