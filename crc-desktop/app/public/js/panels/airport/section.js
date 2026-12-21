'use strict';

// One section of the airport panel (V26-PLAN-4A step 9; the mockup docs/wip/V26-AIRPORT-mockup.html): closed, a grey
// line (its title, its value, a note beside); open, its detail below. Its left edge is amber when it is degraded or
// waits, orange when it cannot be used (the EFSP tokens). Clicking the line opens or closes it.

import { element } from '../flight/element.js';

/**
 * @param {string} id @param {string} title
 * @param {{ value: string, extra?: string, tone?: ''|'attn'|'bad', open: boolean, onToggle: (id) => void,
 *   detail?: () => HTMLElement[] }} s
 * @returns {HTMLElement}
 */
export function airportSection(id, title, { value, extra = '', tone = '', open, onToggle, detail = null }) {
  const node = element('div', ['ap-sec', tone].filter(Boolean).join(' '));
  node.dataset.section = id;
  const head = element('button', 'ap-sh');
  head.setAttribute('aria-expanded', String(open));
  head.append(element('span', 'ap-t', title), element('span', 'ap-v', value));
  if (extra) head.append(element('span', 'ap-x', extra));
  head.addEventListener('click', () => onToggle(id));
  node.append(head);
  if (open && detail) node.append(...detail());
  return node;
}

/** The detail's grey lines. */
export function detailLines(lines) {
  const box = element('div', 'ap-sd');
  box.append(...lines.map(text => element('div', '', text)));
  return box;
}
