'use strict';

// A strip field's popup (STATE-MODEL-PLAN-S3 Task 10): a text field and the valid words of that field's facts. A word
// taken or typed is the same entry as on the command line. A refusal stays here with the text. The route is edited whole:
// which word clears it and which re-routes is the server's to say, so the one it offers (`C VIA ` or `VIA `) goes before it.

import { completeWord, matchWords, normal } from './command-line-model.js';
import { focusCommandLine } from './command-line-view.js';
import { element } from './element.js';
import { routeWords } from './fact-text.js';
import { flightRecord, sectionAt } from './flight-store.js';
import { closePopup, openPopup } from './popup.js';
import { textField, wordChips } from './popup-parts.js';
import { refusalWords } from './refusal-words.js';
import { factByToken, isStale, sendTyped, versionsNow } from './strip-actions.js';
import { currentWords } from './suggestions.js';

/** The facts a field's popup offers the words of: the handoff goes with the frequency, the pattern with the runway. */
const FACTS = { frequency: ['frequency', 'control'], surface: ['surface', 'pattern'] };
const ROUTE_WORDS = ['C VIA ', 'VIA '];
const CHECK_IN = 'CI'; // it has its own button

const ofField = (fact) => (w) => (FACTS[fact] ?? [fact]).includes(w.fact) && w.text !== CHECK_IN;
const isRoute = (fact) => fact === 'lateral';

/** What a field's bare text stands for: a number in the speed field is a speed, not an altitude. */
export const fieldEntry = (fact, text) => (fact === 'speed' && /^\d/.test(text) ? `S${text}` : text);

/** The route field's text as an entry: another lateral word as it is, anything else a route. */
function routeEntry(id, hat, text) {
  const words = text.split(' ');
  if (words[0] === 'DCT' ? words.length === 2 : factByToken(id, hat, text) !== null) return text;
  const offered = currentWords().find(w => ROUTE_WORDS.includes(w.text))?.text ?? ROUTE_WORDS[1];
  return `${offered}${text}`;
}

/** @param {{ id: string, hat: string }} strip the selected one @param {string} fact @param {HTMLElement} anchor */
export function openFieldEditor({ id, hat }, fact, anchor) {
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
  const draw = () => chipBox.replaceChildren(...wordChips(shown(), pick));

  async function send(text) {
    const offered = currentWords().find(w => w.text === text || (w.open && text.startsWith(w.text)));
    const ack = await sendTyped(hat, id, text, seen, offered?.fact ?? null);
    if (ack.ok) { closePopup(); return; }
    said.textContent = refusalWords(ack.refusal);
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
  openPopup(anchor, [field, said, chipBox], { onClose: focusCommandLine, stays: () => sectionAt(id, hat) !== null, redraw: draw });
  field.focus();
  field.select();
}
