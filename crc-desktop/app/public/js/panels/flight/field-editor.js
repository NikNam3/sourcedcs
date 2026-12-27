'use strict';

// A strip field's popup (STATE-MODEL-PLAN-S3 Task 10): a text field and the valid words of that field's facts. A word
// taken or typed is the same entry as on the command line. A refusal stays here with the text. The route is edited whole:
// which word clears it and which re-routes is the server's to say, so the one it offers (`C VIA ` or `VIA `) goes before it.

import { completeWord, matchWords, normal } from './command-line-model.js';
import { focusCommandLine } from './command-line-view.js';
import { element } from './element.js';
import { routeWords } from './fact-text.js';
import { flightRecord } from './flight-store.js';
import { hatInBay } from './strip-bays.js';
import { closePopup, openPopup } from './popup.js';
import { textField, wordChips } from './popup-parts.js';
import { refusalWords } from './refusal-words.js';
import { factByToken, isStale, sendTyped, versionsNow } from './strip-actions.js';
import { currentWords } from './suggestions.js';

/** The facts a field's popup offers the words of: the pattern goes with the runway; a label's heading and next fix and a list's approach are the lateral's. */
const FACTS = { surface: ['surface', 'pattern'], heading: ['lateral'], direct: ['lateral'], approach: ['lateral'] };
/** What a number typed into a field stands for where it is not an altitude: the letter that goes before it. */
const BEFORE_NUMBER = { speed: 'S', heading: 'H' };
const ROUTE_WORDS = ['C VIA ', 'VIA '];

const ofField = (fact) => (w) => factsOfField(fact).includes(w.fact);
const isRoute = (fact) => fact === 'lateral';

/** What a field's bare text stands for: a number in the speed field is a speed, not an altitude. */
export const fieldEntry = (fact, text) => (/^\d/.test(text) ? `${BEFORE_NUMBER[fact] ?? ''}${text}` : text);
/** The facts a field writes. */
export const factsOfField = (field) => FACTS[field] ?? [field];

/** The route field's text as an entry: another lateral word as it is, anything else a route. */
function routeEntry(id, hat, text) {
  const words = text.split(' ');
  if (words[0] === 'DCT' ? words.length === 2 : factByToken(id, hat, text) !== null) return text;
  const offered = currentWords().find(w => ROUTE_WORDS.includes(w.text))?.text ?? ROUTE_WORDS[1];
  return `${offered}${text}`;
}

/** @param {{ id: string, hat: string }} strip the selected one @param {string} fact a fact, or a label's `heading` or `direct`
 * @param {{ getBoundingClientRect: () => DOMRect }} anchor
 * @param {{ list?: object, refused?: { text: string, ack: object }, stays?: () => boolean, onClose?: () => void }} [how] a label's: `list`
 *   (value-list.js) to pick from, and an entry already `refused`, to say why and to change it */
export function openFieldEditor({ id, hat }, fact, anchor, { list = null, refused = null, stays = () => true, onClose = () => {} } = {}) {
  const route = isRoute(fact) ? routeWords(flightRecord(id)).join(' ') : '';
  const said = element('div', 'strips-refusal');
  const chipBox = element('div', 'strips-popup-chips');
  let seen = versionsNow(id);
  let entries = null; // whole entries the server asked to choose from

  const words = () => currentWords().filter(ofField(fact));
  const shown = () => {
    if (entries) return entries.map(text => ({ text, open: false }));
    const text = normal(field.value);
    return matchWords(text === '' || normal(route) === text ? '' : text, words(), true);
  };
  const draw = () => {
    const listed = list ? list.draw(words(), { word: pick, value: (text) => commit(text) }) : [];
    chipBox.replaceChildren(...wordChips(shown().filter(w => !listed.includes(w.text)), pick));
  };

  async function send(text) {
    const ack = await sendTyped(hat, id, text, seen);
    if (ack.ok) closePopup(own); else say(ack);
  }

  function say(ack) {
    const { action } = ack.refusal;
    said.textContent = `${action ? `${action}: ` : ''}${refusalWords(ack.refusal)}`;
    if (isStale(ack)) seen = versionsNow(id); // the controller was told: Enter again is based on the new value
    entries = ack.refusal.entries?.length ? ack.refusal.entries : null;
    draw();
  }

  function pick(word) {
    if (!word.open) { send(word.text); return; }
    field.value = word.text;
    typed();
    field.focus();
  }

  function commit(value) {
    const text = normal(value).trim();
    if (!text || text === route) { closePopup(); return; }
    send(isRoute(fact) ? routeEntry(id, hat, text) : completeWord(fieldEntry(fact, text), words()));
  }

  function typed() {
    seen = versionsNow(id);
    said.textContent = '';
    entries = null;
    draw();
  }

  const field = textField(isRoute(fact) ? 'textarea' : 'input', isRoute(fact) ? 'Route' : 'Entry', route, commit);
  field.addEventListener('input', typed);
  draw();
  const own = openPopup(anchor, [field, said, ...(list ? [list.node] : []), chipBox], { onClose: () => { onClose(); focusCommandLine(); }, stays: () => hatInBay(id, hat) !== null && stays(), redraw: draw });
  list?.shown();
  if (refused) { field.value = refused.text; say(refused.ack); }
  field.focus();
  field.select();
}
