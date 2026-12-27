'use strict';

// Markup of the ship's panels, which are drawn anew once a second: a template whose values are escaped, unless they are such markup
// themselves. `putMarkup` puts it into the page, the only place that does. A leaf but for the escaper.
//   html`<b>${callsign}</b>`     lists are joined; null, undefined, false and '' are nothing

import { escapeHtml } from '../../html-escape.js';

class Markup {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}

function part(value) {
  if (value instanceof Markup) return value.text;
  if (Array.isArray(value)) return value.map(part).join('');
  return value === null || value === undefined || value === false ? '' : escapeHtml(value);
}

export const html = (strings, ...values) => new Markup(strings.reduce((text, s, i) => text + part(values[i - 1]) + s));
export const NOTHING = html``;

/** What `html` made, and nothing else, as the content of an element. */
export function putMarkup(node, markup) {
  if (!(markup instanceof Markup)) throw new TypeError('putMarkup() takes markup made by html``');
  node.innerHTML = markup.text;
}
