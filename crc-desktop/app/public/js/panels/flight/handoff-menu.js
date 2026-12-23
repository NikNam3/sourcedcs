'use strict';

// The popup of an opened label's callsign and of the sector it flies into (docs/adr/0203; EuroScope's handoff menu): the request that waits
// for this controller, and to whom the flight can go now. The words are the server's; a refusal stays here.

import { focusCommandLine } from './command-line-view.js';
import { element } from './element.js';
import { openRequestsFor } from './flight-store.js';
import { hatInBay } from './strip-bays.js';
import { closePopup, openPopup } from './popup.js';
import { choiceButton } from './popup-parts.js';
import { refusalWords } from './refusal-words.js';
import { grantRequest, sendTyped } from './strip-actions.js';
import { requestButton } from './strip-marks.js';
import { answers, beingSent, readyWords } from './strip-menu.js';
import { wordNote } from './word-notes.js';

const goesTo = (position) => (w) => w.text.split(' ').at(-1) === position;

/**
 * @param {{ id: string, hat: string }} strip @param {{ getBoundingClientRect: () => DOMRect }} anchor
 * @param {{ facts: string[], asked: boolean, first: string|null, stays: () => boolean, onClose: () => void }} how `facts`: whose words;
 *   `asked`: with the requests; `first`: the Position offered first
 */
export function openHandoffMenu({ id, hat }, anchor, { facts, asked, first, stays, onClose }) {
  const box = element('div', 'strips-choices');
  const said = element('div', 'strips-refusal');
  const then = async (what, sent) => {
    const ack = await sent;
    if (!ack) return; // already under way
    if (ack.ok) closePopup(own); else said.textContent = refusalWords(ack.refusal);
  };
  const draw = () => {
    const requests = asked ? openRequestsFor(id).filter(r => r.to === hat) : [];
    const words = beingSent(id) ? [] : facts.flatMap(fact => readyWords([fact]));
    const buttons = [
      ...requests.map(r => choiceButton('Accept', requestButton(r).label, () => then('', grantRequest(hat, r)))),
      ...(asked ? answers(id, hat, then) : []),
      ...[...words.filter(goesTo(first)), ...words.filter(w => !goesTo(first)(w))].map(w => {
        const button = choiceButton(w.text, '', () => then(w.text, sendTyped(hat, id, w.text)));
        button.title = wordNote(w.text, w);
        return button;
      }),
    ];
    box.replaceChildren(...(buttons.length ? buttons : [element('div', 'strips-nothing', '---')]));
  };
  draw();
  const own = openPopup(anchor, [box, said], { onClose: () => { onClose(); focusCommandLine(); }, stays: () => hatInBay(id, hat) !== null && stays(), redraw: draw });
}
