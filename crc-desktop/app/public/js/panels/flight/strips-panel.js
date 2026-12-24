'use strict';

// The STRIPS panel (STATE-MODEL-PLAN-S3 Task 8; docs/wip/DES-STATE-MODEL.md §6.1, the approved mockup): the header, the
// strips of every Position this session covers (strip-bays.js), and the line that says why an entry was not taken. It mounts the views and
// redraws them from the flight store; what each shows is theirs, what a click sends is strip-actions.js's.

import { facilityOfPosition } from '../efsp/facility-topology.js';
import { setSignOnNoticeListener } from '../efsp/efsp-ws.js';
import { ORDER, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { element } from './element.js';
import { flightRecords, openRequestsFor, sectionAt, viewMarksAt } from './flight-store.js';
import { openFieldEditor } from './field-editor.js';
import { renderHead } from './head-view.js';
import { openFileStereo } from './file-stereo.js';
import { openNewStrip } from './new-strip.js';
import { openRunwayMenu } from './runway-menu.js';
import { createSectionView } from './section-view.js';
import { clearSelection, selectStrip, selectedStrip } from './selection.js';
import { createCommandLine, focusCommandLine } from './command-line-view.js';
import { checkIn, grantRequest } from './strip-actions.js';
import { shownBays, stripHat } from './strip-bays.js';
import { createStripDrag } from './strip-drag.js';
import { sayOnStripLine, stripLine } from './strip-line.js';
import { openStripMenu } from './strip-menu.js';
import { stripModel } from './strip-model.js';
import { stripRows } from './strip-rows.js';

const STORE = {
  get records() { return flightRecords(); },
  hatOf: stripHat,
  sectionAt,
  orderAt: (id, hat) => viewMarksAt(facilityOfPosition(hat), id)?.order ?? null,
};

let _moved = false; // a drag was taken: the order it made is shown at the next change and held from there
let _held = null; // the strip keys in the order they stood when the pointer came over the list

/** The strips in the order the panel shows them. */
export const shownRows = () => stripRows({ bays: shownBays(), store: STORE, held: _held });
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

  const drag = createStripDrag(shownRows, () => { _moved = true; });
  const renderStrips = createSectionView(list, {
    select: (model) => { const s = selectedStrip(); if (s?.id === model.id && s.hat === model.hat) clearSelection(); else selectStrip(model.id, model.hat); focusCommandLine(); },
    grant: (model, requestId) => { const r = openRequestsFor(model.id).find(o => o.id === requestId); if (r) grantRequest(r.to, r); },
    checkIn: (model) => checkIn(model.checkIn, model.id),
    field: (model, fact, anchor) => { selectStrip(model.id, model.hat); openFieldEditor(model, fact, anchor); },
    menu: (model, anchor) => { selectStrip(model.id, model.hat); openStripMenu(model, anchor); },
    drag,
  });
  const drawStrips = () => {
    if (_moved) { _moved = false; if (_held) { _held = null; _held = shownKeys(); } }
    const s = selectedStrip(); renderStrips(shownRows(), stripModel, (strip) => strip.id === s?.id && strip.hats.includes(s.hat));
  };
  const drawHead = () => renderHead(head, { runway: openRunwayMenu, file: openFileStereo, add: openNewStrip });
  const drawLine = () => { line.textContent = stripLine(); };
  const draw = () => { drawHead(); drawStrips(); drawLine(); };

  holdOrder(list, drawStrips);
  setSignOnNoticeListener(sayOnStripLine);
  onEfspChanged(['flights', 'snapshot', 'positions'], () => { drawHead(); drawStrips(); }, { order: ORDER.PANEL });
  onEfspChanged(['selection', 'asks'], drawStrips, { order: ORDER.PANEL });
  onEfspChanged('stripLine', drawLine, { order: ORDER.PANEL });
  draw();
  return { onShow: draw };
}
