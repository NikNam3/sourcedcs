'use strict';

// The `⋯` menu of a strip (STATE-MODEL-PLAN-S3 Task 10): what is not a field of it. Each choice closes the menu; what
// the server does not take is said on the panel's line.

import { facilityOfPosition } from '../efsp/facility-topology.js';
import { bindingStrip, startBinding } from './bind-pick.js';
import { focusCommandLine } from './command-line-view.js';
import { element } from './element.js';
import { flightRecord, openRequestsFor, sectionAt, viewMarksAt } from './flight-store.js';
import { sendAnswer, sendBind, sendEnd, sendView } from './flight-ws.js';
import { closePopup, openPopup } from './popup.js';
import { choiceButton, textField } from './popup-parts.js';
import { enter, showOutcome, undo } from './strip-actions.js';
import { currentWords } from './suggestions.js';
import { wordNote } from './word-notes.js';

/** The Facility's own marks: they mean what the controllers agree on. */
const COLOURS = ['#c9a227', '#3f9d6b', '#5b8def', '#b06ad9', '#d9695f'];

function colourRow(onPick) {
  const row = element('div', 'strips-colours');
  row.append(...[...COLOURS, null].map(colour => {
    const b = element('button', 'strips-colour', colour ? '' : '×', colour ? 'mark' : 'no mark');
    if (colour) b.style.background = colour;
    b.addEventListener('click', () => onPick(colour));
    return b;
  }));
  return row;
}

/** Unable and Stand by answer the oldest request to this hat, the one its blue button grants. */
function answers(id, hat, then) {
  const request = openRequestsFor(id).find(r => r.to === hat);
  if (!request) return [];
  return [choiceButton('Unable', 'UN', () => then('UN', sendAnswer(hat, request.id, 'unable'))),
    choiceButton('Stand by', 'SB', () => then('SB', sendAnswer(hat, request.id, 'standBy')))];
}

/** Into an airspace and out of it: there is no field for it on the strip. */
function airspaceEntries(id, hat) {
  return currentWords().filter(w => w.fact === 'airspaceEntry' && !w.open).map(w => {
    const button = choiceButton(w.text, '', () => { closePopup(); enter(hat, id, w.text); });
    button.title = wordNote(w.text, w);
    return button;
  });
}

/** @param {{ id: string, hat: string }} strip @param {HTMLElement} anchor */
export function openStripMenu({ id, hat }, anchor) {
  const record = flightRecord(id);
  const bound = record.bindings.track !== undefined;
  const then = async (what, ack) => { closePopup(); showOutcome(id, what, await ack); };
  const mark = (marks) => then('', sendView(hat, id, marks));
  const { remarks = '' } = viewMarksAt(facilityOfPosition(hat), id) ?? {};
  const field = textField('input', 'Remarks', remarks, (text) => mark({ remarks: text.trim().toUpperCase() || null }));
  field.placeholder = 'REMARKS';
  const entries = element('div', 'strips-choices');
  const drawEntries = () => entries.replaceChildren(...airspaceEntries(id, hat));
  drawEntries();
  openPopup(anchor, [
    ...answers(id, hat, then),
    entries,
    choiceButton('Undo', 'Ctrl Z', () => { closePopup(); undo(hat, id); }),
    bound ? choiceButton('Unbind', '', () => then('UNBIND', sendBind(hat, id, null)))
      : choiceButton('Bind', '', () => { closePopup(); startBinding(id, hat); }),
    choiceButton('Drop strip', '', () => then('DROP', sendEnd(hat, id))),
    colourRow((colour) => mark({ colour })),
    field,
  ], { onClose: () => { if (!bindingStrip()) focusCommandLine(); }, stays: () => sectionAt(id, hat) !== null, redraw: drawEntries });
}
