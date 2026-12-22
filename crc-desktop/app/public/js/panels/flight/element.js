'use strict';

/** One element with its class, text and tooltip: what the strip views build with. */
export function element(tag, className, text = '', title = '') {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  if (title) node.title = title;
  if (tag === 'button') node.type = 'button';
  return node;
}
