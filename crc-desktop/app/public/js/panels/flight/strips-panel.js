'use strict';

// The STRIPS panel (STATE-MODEL-PLAN-S3 Task 8; docs/wip/DES-STATE-MODEL.md §6.1, the approved mockup): the header, the
// strips of every Position this session covers, and the line that says why an entry was not taken. It mounts the views and
// redraws them from the flight store; what each shows is theirs, what a click sends is strip-actions.js's.

import { sectionsOf, facilityOfPosition } from '../efsp/facility-topology.js';
import { setSignOnNoticeListener } from '../efsp/efsp-ws.js';
import { ORDER, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { element } from './element.js';
import { flightHats, flightRecords, openRequestsFor, sectionAt, viewMarksAt } from './flight-store.js';
import { renderHead } from './head-view.js';
import { createSectionView } from './section-view.js';
import { selectStrip, selectedStrip } from './selection.js';
import { createCommandLine, focusCommandLine } from './command-line-view.js';
import { checkIn, grantRequest } from './strip-actions.js';
import { sayOnStripLine, stripLine } from './strip-line.js';
import { stripModel } from './strip-model.js';
import { stripRows } from './strip-rows.js';

const STORE = {
  get records() { return flightRecords(); },
  sectionAt,
  orderAt: (id, hat) => viewMarksAt(facilityOfPosition(hat), id)?.order ?? null,
};

let _held = null; // the strip keys in the order they stood when the pointer came over the list

/** The strips in the order the panel shows them. */
export const shownRows = () => stripRows({ hats: flightHats(), sectionsOf, store: STORE, held: _held });
const shownKeys = () => shownRows().flatMap(r => r.strips.map(s => s.key));

function holdOrder(list, redraw) {
  list.addEventListener('pointerenter', () => { _held = shownKeys(); });
  list.addEventListener('pointerleave', () => { _held = null; redraw(); });
}

export function initStripsPanel() {
  const root = document.getElementById('strips-panel');
  const head = element('div', 'strips-head');
  const list = element('div', 'strips-list');
  const line = element('div', 'strips-line');
  line.setAttribute('role', 'status');
  const command = element('div', 'strips-command');
  root.replaceChildren(head, list, line, command);
  createCommandLine(command, shownRows);

  const renderStrips = createSectionView(list, {
    select: (model) => { selectStrip(model.id, model.hat); focusCommandLine(); },
    grant: (model, requestId) => grantRequest(model.hat, openRequestsFor(model.id).find(r => r.id === requestId)),
    checkIn: (model) => checkIn(model.hat, model.id),
    field: () => {},
    menu: () => {},
  });
  const drawStrips = () => { const s = selectedStrip(); renderStrips(shownRows(), stripModel, s && `${s.id}@${s.hat}`); };
  const drawHead = () => renderHead(head, { runway: () => {}, add: () => {} });
  const drawLine = () => { line.textContent = stripLine(); };
  const draw = () => { drawHead(); drawStrips(); drawLine(); };

  holdOrder(list, drawStrips);
  setSignOnNoticeListener(sayOnStripLine);
  onEfspChanged(['flights', 'snapshot', 'positions'], () => { drawHead(); drawStrips(); }, { order: ORDER.PANEL });
  onEfspChanged('selection', drawStrips, { order: ORDER.PANEL });
  onEfspChanged('stripLine', drawLine, { order: ORDER.PANEL });
  draw();
  return { onShow: draw };
}
