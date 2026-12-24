'use strict';

// What the settings' tabs are made of: a heading, a row and its controls.

import { element } from '../flight/element.js';

export const settingHeading = (text) => element('div', 'set-heading', text);

/** @param {string} name @param {HTMLElement[]} controls @param {string} [title] */
export function settingRow(name, controls, title = '') {
  const e = element('div', 'set-row'), label = element('span', 'set-name', name);
  if (title) label.title = title;
  e.append(label, ...controls);
  return e;
}

export function settingButton(text, onClick, title = '') {
  const b = element('button', 'set-btn', text);
  b.type = 'button';
  if (title) b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

/** Back to how it was delivered. */
export const backButton = (onClick) => { const b = settingButton('↺', onClick, 'Back to how it was delivered'); b.className = 'set-back'; return b; };

export function textField(label, value = '') {
  const input = element('input', 'set-text');
  input.type = 'text'; input.spellcheck = false; input.value = value;
  input.setAttribute('aria-label', label);
  return input;
}
