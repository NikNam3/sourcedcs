'use strict';

// A setting as one button that says its value: filled while it is on, an outline while it is off. A click goes a value on, a right
// click back. The settings panel and the radio's SETUP use it. A leaf.

const isOn = (v) => v !== false && v !== 0 && v !== 'Off';
const textOf = (v) => (v === true ? 'ON' : isOn(v) ? String(v).toUpperCase() : 'OFF');

/**
 * @param {{ read: () => boolean|number|string, step: (by: 1|-1) => void, label: string, title?: string }} o `label`: what it sets, for a screen reader
 * @returns {{ element: HTMLButtonElement, draw: () => void }} draw: the value may have changed
 */
export function valueButton({ read, step, label, title = '' }) {
  const element = document.createElement('button');
  element.type = 'button';
  if (title) element.title = title;
  function draw() {
    const v = read();
    element.className = isOn(v) ? 'value-btn is-on' : 'value-btn';
    element.textContent = textOf(v);
    element.setAttribute('aria-label', `${label}: ${textOf(v)}`);
  }
  element.addEventListener('click', () => { step(1); draw(); });
  element.addEventListener('contextmenu', (e) => { e.preventDefault(); step(-1); draw(); });
  draw();
  return { element, draw };
}

/** ON or OFF. */
export const onOffButton = ({ read, set, label, title }) => valueButton({ read, step: () => set(!read()), label, title });
