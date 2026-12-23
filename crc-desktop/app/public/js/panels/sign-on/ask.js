'use strict';

// A request for Positions this controller holds: who asks for what, what would go along, GIVE and KEEP.

import { element } from '../flight/element.js';
import { sendForAnswer } from '../efsp/efsp-ws.js';
import { refusalWords } from '../flight/refusal-words.js';
import { asksToMe } from './asks-state.js';
import { namesOf } from './view.js';

/** @param {HTMLElement} root @param {Place[]} places */
export function drawAsks(root, places) {
  root.replaceChildren(...asksToMe().map((ask) => {
    const box = element('div', 'sign-on-ask');
    const line = element('div', 'sign-on-line');
    const answer = (word) => sendForAnswer({ version: 1, type: 'efsp-position-answer', askId: ask.id, answer: word })
      .then((out) => { if (!out.ok) line.textContent = refusalWords(out.refusal); });
    box.append(element('b', '', `${ask.from} asks ${namesOf(places, ask.positions)}`));
    if (ask.along.length) box.append(element('div', '', `Goes too: ${namesOf(places, ask.along)}`));
    const buttons = element('div', 'sign-on-buttons');
    for (const word of ['GIVE', 'KEEP']) {
      const button = element('button', '', word);
      button.addEventListener('click', () => answer(word));
      buttons.append(button);
    }
    box.append(buttons, line);
    return box;
  }));
}
