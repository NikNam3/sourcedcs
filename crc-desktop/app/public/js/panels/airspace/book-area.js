'use strict';

// The `+` popup: an area that can go hot, then its block and until when. Left as they stand they are the whole area and the server's
// hour. A refusal stays here with the text.

import { element } from '../flight/element.js';
import { closePopup, openPopup } from '../flight/popup.js';
import { choiceButton } from '../flight/popup-parts.js';
import { refusalWords } from '../flight/refusal-words.js';
import { airspaceAreas } from './airspace-store.js';
import { sendAirspaceChange } from './airspace-ws.js';
import { editInput } from './field-edit.js';

/** The areas this session may make hot. */
export const bookableAreas = () => airspaceAreas().filter(a => a.bookable && a.mayChange);

function openForm(anchor, area) {
  const said = element('div', 'strips-refusal');
  let underWay = false;

  async function commit() {
    if (underWay) return;
    const text = (input) => input.value.trim().toUpperCase() || null;
    underWay = true;
    const answer = await sendAirspaceChange({ kind: 'book', airspaceId: area.id, block: text(block) === area.limits ? null : text(block), end: text(end) });
    underWay = false;
    if (answer.ok) closePopup(); else said.textContent = refusalWords(answer.refusal);
  }

  const on = { onEnter: commit, onInput: () => { said.textContent = ''; } };
  const block = editInput('Block', area.limits, on);
  const end = editInput('Until', '', on);
  end.placeholder = 'UNTIL';
  end.maxLength = 4;
  const go = element('button', 'strips-primary', 'HOT');
  go.addEventListener('click', commit);
  const line = element('div', 'air-new');
  line.append(element('b', 'air-code', area.id, area.name), block, end, go);
  openPopup(anchor, [line, said]);
  block.focus();
  block.select();
}

/** @param {HTMLElement} anchor */
export function openBookArea(anchor) {
  const choices = bookableAreas().map(a => choiceButton(a.id, `${a.name === a.id ? '' : `${a.name}  `}${a.limits}`, () => openForm(anchor, a)));
  openPopup(anchor, choices);
  choices[0]?.focus();
}
