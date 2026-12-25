'use strict';

// The `⋯` menu of a strip (STATE-MODEL-PLAN-S3 Task 10): what is not a field of it. Each choice closes the menu; what
// the server does not take is said on the panel's line.

import { facilityOfPosition } from '../efsp/facility-topology.js';
import { bindingStrip, startBinding } from './bind-pick.js';
import { focusCommandLine } from './command-line-view.js';
import { element } from './element.js';
import { flightRecord, openRequestsFor, viewMarksAt } from './flight-store.js';
import { hatInBay } from './strip-bays.js';
import { sendAnswer, sendBind, sendEnd, sendView } from './flight-ws.js';
import { closePopup, openPopup } from './popup.js';
import { choiceButton, textField } from './popup-parts.js';
import { CHECK_IN, enter, showOutcome, undo } from './strip-actions.js';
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
export function answers(id, hat, then) {
  const request = openRequestsFor(id).find(r => r.to === hat);
  if (!request) return [];
  return [choiceButton('Unable', 'UN', () => then('UN', sendAnswer(hat, request.id, 'unable'))),
    choiceButton('Stand by', 'SB', () => then('SB', sendAnswer(hat, request.id, 'standBy')))];
}

/** The facts without a field on the strip: to whom the flight goes next, then into an airspace and out of it. */
export const SEND = ['frequency', 'control'];
const AIRSPACE = ['airspaceEntry'];

/** Is the flight on its way to another Position already? */
export const beingSent = (id) => flightRecord(id).facts.control.values.receiving !== null || openRequestsFor(id).some(r => r.fact === 'control');

/** The words of those facts that are whole and valid now, in the server's order. */
export const readyWords = (facts) => currentWords().filter(w => !w.open && w.text !== CHECK_IN && facts.includes(w.fact));

function wordEntries(id, hat) {
  return [...(beingSent(id) ? [] : readyWords(SEND)), ...readyWords(AIRSPACE)].map(w => {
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
  const drawEntries = () => entries.replaceChildren(...wordEntries(id, hat));
  drawEntries();
  openPopup(anchor, [
    ...answers(id, hat, then),
    entries,
    ...readyWords(['say']).map(w => choiceButton('Say again', w.text, () => { closePopup(); enter(hat, id, w.text); })),
    choiceButton('Undo', 'Ctrl Z', () => { closePopup(); undo(hat, id); }),
    bound ? choiceButton('Unbind', '', () => then('UNBIND', sendBind(hat, id, null)))
      : choiceButton('Bind', '', () => { closePopup(); startBinding(id, hat); }),
    choiceButton('Drop strip', '', () => then('DROP', sendEnd(hat, id))),
    colourRow((colour) => mark({ colour })),
    field,
  ], { onClose: () => { if (!bindingStrip()) focusCommandLine(); }, stays: () => hatInBay(id, hat) !== null, redraw: drawEntries });
}
