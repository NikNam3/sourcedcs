'use strict';

// What an opened label's popup offers to pick from, beside typing (docs/adr/0203): the levels, the speeds, the fixes of the route. Picked is
// entered as typed: which of them is taken is the server's to say.

import { element } from './element.js';
import { threes } from './fact-text.js';
import { choiceButton } from './popup-parts.js';

const STEPS = { vertical: { from: 10, to: 600, by: 10 }, speed: { from: 100, to: 600, by: 10 } };

const lastWord = (text) => text.split(' ').at(-1);

export const hasSteps = (field) => Object.hasOwn(STEPS, field);

/** The levels or speeds, highest first, scrolled to the one nearest `near`. */
export function stepList(field, near) {
  const { from, to, by } = STEPS[field];
  const node = element('div', 'strips-values');
  const nearest = Math.min(to, Math.max(from, Math.round(near / by) * by));
  const draw = (words, on) => {
    if (node.children.length) return []; // it never changes; drawn again it would lose its place
    for (let n = to; n >= from; n -= by) {
      const button = choiceButton(threes(n), '', () => on.value(threes(n)));
      button.classList.toggle('is-near', n === nearest);
      node.append(button);
    }
    return [];
  };
  return { node, draw, shown() { const at = node.querySelector('.is-near'); node.scrollTop = at.offsetTop - (node.clientHeight - at.offsetHeight) / 2; } };
}

/** The fixes ahead that the server takes a word for now, each with its time. @param {() => { name: string, time: string }[]} ahead */
export function fixList(ahead) {
  const node = element('div', 'strips-values');
  const draw = (words, on) => {
    const listed = ahead().flatMap(({ name, time }) => { const word = words.find(w => !w.open && lastWord(w.text) === name); return word ? [{ word, name, time }] : []; });
    node.replaceChildren(...listed.map(({ word, name, time }) => choiceButton(name, time || ' ', () => on.word(word))));
    return listed.map(l => l.word.text);
  };
  /** The times go on as those on the map do; the buttons stay, so a click under way is not lost. */
  const tick = () => {
    if (!node.isConnected) return;
    const times = new Map(ahead().map(({ name, time }) => [name, time]));
    for (const button of node.children) button.lastChild.textContent = times.get(button.firstChild.textContent) ?? '';
    setTimeout(tick, 1000);
  };
  return { node, draw, shown: tick };
}
