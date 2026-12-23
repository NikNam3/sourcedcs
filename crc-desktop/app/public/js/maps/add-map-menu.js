'use strict';

// "+ MAP" in the top bar: which type of map to open.

import { MAP_TYPES } from './map-types.js';

/** @param {HTMLButtonElement} button @param {(type: string) => void} open */
export function mountAddMapMenu(button, open) {
  const menu = document.createElement('div');
  menu.className = 'add-map-menu'; menu.hidden = true;
  const toggle = (on) => {
    if (on) { const { left, bottom } = button.getBoundingClientRect(); menu.style.left = `${left}px`; menu.style.top = `${bottom + 4}px`; }
    menu.hidden = !on;
    button.setAttribute('aria-expanded', String(on));
  };
  for (const [type, { label }] of Object.entries(MAP_TYPES)) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.addEventListener('click', () => { toggle(false); open(type); });
    menu.append(b);
  }
  document.body.append(menu);
  button.addEventListener('click', () => toggle(menu.hidden));
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !button.contains(e.target)) toggle(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggle(false); });
}
